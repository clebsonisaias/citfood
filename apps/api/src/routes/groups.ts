import { randomBytes } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, asc, count, desc, eq, gt } from "drizzle-orm";
import { groupEntries, groupOrders, stores, users, type Database, type Tx } from "@citfood/db";
import {
  MAX_GROUP_ENTRIES,
  createGroupSchema,
  groupEntrySchema,
  groupQuoteSchema,
  orderDeadline,
  sendGroupSchema,
} from "@citfood/shared";
import { publishedDays } from "../services/daily-menu.js";
import { HttpError, parse, parseId } from "../services/http.js";
import { placeOrder } from "../services/place-order.js";
import { menuFor, ownAddress, priceItems, quoteOrder, scheduledDay, type DayMenu, type StoreRow } from "../services/quote.js";

type GroupRow = typeof groupOrders.$inferSelect;
type EntryRow = typeof groupEntries.$inferSelect;

/** Pedidos de empresa abertos ao mesmo tempo por organizador. */
const MAX_OPEN_GROUPS = 3;

const deadlineOf = (g: GroupRow, store: StoreRow) => orderDeadline(g.scheduledFor, store.scheduling?.leadMinutes ?? 0);
const toLine = (e: EntryRow) => ({ productId: e.productId, quantity: e.quantity, optionIds: e.optionIds, notes: e.notes, person: e.name });

/** Preço atual de cada marmita, ou o motivo de ela não poder mais ir (a comida acabou, por exemplo). */
function entryView(e: EntryRow, menu: DayMenu) {
  const base = { id: e.id, name: e.name, productName: e.productName, optionNames: e.optionNames, quantity: e.quantity, notes: e.notes };
  try {
    return { ...base, total: priceItems([toLine(e)], menu).subtotal, problem: null };
  } catch (err) {
    if (err instanceof HttpError) return { ...base, total: 0, problem: err.code };
    throw err;
  }
}

/**
 * Pedido de empresa. O link traz um segredo de 128 bits: com ele, qualquer pessoa vê o pedido e inclui a própria
 * marmita sem criar conta. Ver as marmitas dos outros, enviar e cancelar é só do organizador.
 */
export async function groupRoutes(app: FastifyInstance, opts: { db: Database }) {
  const { db } = opts;
  // O limite é por IP, e uma empresa inteira costuma sair pelo mesmo.
  const open = (max: number) => ({ config: { rateLimit: { max, timeWindow: "1 minute" } } });
  const organizer = { ...open(30), preHandler: app.requireUser };

  async function find(conn: Database | Tx, token: string, lock = false) {
    const query = conn.select().from(groupOrders).where(eq(groupOrders.token, token));
    const [group] = await (lock ? query.for("update") : query);
    if (!group) throw new HttpError(404, "GROUP_NOT_FOUND");
    const [store] = await conn.select().from(stores).where(eq(stores.id, group.storeId));
    return { group, store: store! };
  }
  async function findOwn(conn: Database | Tx, req: FastifyRequest<{ Params: { token: string } }>, lock = false) {
    const found = await find(conn, req.params.token, lock);
    if (found.group.organizerId !== req.user!.id) throw new HttpError(404, "GROUP_NOT_FOUND");
    return found;
  }
  const entriesOf = (conn: Database | Tx, groupId: string) =>
    conn.select().from(groupEntries).where(eq(groupEntries.groupId, groupId)).orderBy(asc(groupEntries.createdAt));
  const assertOpen = (g: GroupRow, store: StoreRow) => {
    if (g.status !== "open" || store.status !== "active" || !store.scheduling?.groups || deadlineOf(g, store) < new Date())
      throw new HttpError(409, "GROUP_CLOSED");
  };

  app.post("/groups", organizer, async (req, reply) => {
    const input = parse(createGroupSchema, req.body);
    const [store] = await db.select().from(stores).where(and(eq(stores.id, input.storeId), eq(stores.status, "active")));
    if (!store) throw new HttpError(404, "STORE_NOT_FOUND");
    if (!store.scheduling?.groups) throw new HttpError(409, "GROUPS_OFF");
    const scheduledFor = new Date(input.scheduledFor);
    const menuDay = scheduledDay(store, scheduledFor);
    if (!(await publishedDays(db, store.id, [menuDay])).size) throw new HttpError(409, "DAY_UNAVAILABLE");
    const token = randomBytes(16).toString("base64url");
    await db.transaction(async (tx) => {
      await tx.select({ id: users.id }).from(users).where(eq(users.id, req.user!.id)).for("update");
      const mine = and(eq(groupOrders.organizerId, req.user!.id), eq(groupOrders.status, "open"), gt(groupOrders.scheduledFor, new Date()));
      if ((await tx.$count(groupOrders, mine)) >= MAX_OPEN_GROUPS) throw new HttpError(409, "TOO_MANY_GROUPS");
      await tx.insert(groupOrders).values({ token, storeId: store.id, organizerId: req.user!.id, title: input.title, scheduledFor, menuDay });
    });
    return reply.code(201).send({ group: { token } });
  });

  /** Pedidos de empresa que a pessoa organiza e ainda não enviou. */
  app.get("/groups", { preHandler: app.requireUser }, async (req) => {
    const rows = await db
      .select({ token: groupOrders.token, title: groupOrders.title, scheduledFor: groupOrders.scheduledFor, storeName: stores.name, state: stores.state, entries: count(groupEntries.id) })
      .from(groupOrders)
      .innerJoin(stores, eq(stores.id, groupOrders.storeId))
      .leftJoin(groupEntries, eq(groupEntries.groupId, groupOrders.id))
      .where(and(eq(groupOrders.organizerId, req.user!.id), eq(groupOrders.status, "open"), gt(groupOrders.scheduledFor, new Date())))
      .groupBy(groupOrders.id, stores.id)
      .orderBy(desc(groupOrders.scheduledFor));
    return { groups: rows };
  });

  /** `mine` são os ids das marmitas incluídas neste aparelho. */
  app.get<{ Params: { token: string }; Querystring: { mine?: string } }>("/groups/:token", open(240), async (req) => {
    const { group, store } = await find(db, req.params.token);
    const isOrganizer = req.user?.id === group.organizerId;
    const all = await entriesOf(db, group.id);
    const mine = new Set((req.query.mine ?? "").split(",").slice(0, 20));
    const visible = isOrganizer ? all : all.filter((e) => mine.has(e.id));
    const menu = await menuFor(db, store, [...new Set(visible.map((e) => e.productId))], group.menuDay);
    const deadline = deadlineOf(group, store);
    return {
      group: {
        title: group.title,
        status: group.status,
        scheduledFor: group.scheduledFor,
        menuDay: group.menuDay,
        deadline,
        acceptsEntries: group.status === "open" && store.status === "active" && !!store.scheduling?.groups && deadline >= new Date(),
        isOrganizer,
        orderId: isOrganizer ? group.orderId : null,
        count: all.reduce((n, e) => n + e.quantity, 0),
        store: { id: store.id, slug: store.slug, name: store.name, state: store.state },
        entries: visible.map((e) => ({ ...entryView(e, menu), mine: mine.has(e.id) })),
      },
    };
  });

  app.post<{ Params: { token: string } }>("/groups/:token/entries", open(60), async (req, reply) => {
    const { name, ...line } = parse(groupEntrySchema, req.body);
    const entry = await db.transaction(async (tx) => {
      const { group, store } = await find(tx, req.params.token, true);
      assertOpen(group, store);
      if ((await tx.$count(groupEntries, eq(groupEntries.groupId, group.id))) >= MAX_GROUP_ENTRIES) throw new HttpError(409, "GROUP_FULL");
      const priced = priceItems([line], await menuFor(tx, store, [line.productId], group.menuDay)).lines[0]!;
      const [row] = await tx
        .insert(groupEntries)
        .values({
          groupId: group.id,
          name,
          productId: line.productId,
          productName: priced.name,
          quantity: line.quantity,
          optionIds: line.optionIds,
          optionNames: priced.options.map((o) => o.name),
          notes: line.notes || null,
        })
        .returning({ id: groupEntries.id });
      return row!;
    });
    return reply.code(201).send({ entry });
  });

  app.delete<{ Params: { token: string; id: string } }>("/groups/:token/entries/:id", open(60), async (req, reply) => {
    await db.transaction(async (tx) => {
      const { group } = await find(tx, req.params.token, true);
      if (group.status !== "open") throw new HttpError(409, "GROUP_CLOSED");
      await tx.delete(groupEntries).where(and(eq(groupEntries.id, parseId(req.params.id)), eq(groupEntries.groupId, group.id)));
    });
    return reply.code(204).send();
  });

  app.post<{ Params: { token: string } }>("/groups/:token/quote", organizer, async (req) => {
    const { addressId } = parse(groupQuoteSchema, req.body);
    const { group, store } = await findOwn(db, req);
    assertOpen(group, store);
    const entries = await entriesOf(db, group.id);
    if (!entries.length) throw new HttpError(409, "GROUP_EMPTY");
    const address = await ownAddress(db, req.user!.id, addressId);
    return quoteOrder(db, store, address, entries.map(toLine), { userId: req.user!.id, scheduledFor: group.scheduledFor.toISOString() });
  });

  app.post<{ Params: { token: string } }>("/groups/:token/send", organizer, async (req, reply) => {
    const input = parse(sendGroupSchema, req.body);
    const order = await db.transaction(async (tx) => {
      const { group, store } = await findOwn(tx, req, true);
      if (group.orderId) return { id: group.orderId };
      assertOpen(group, store);
      const entries = await entriesOf(tx, group.id);
      if (!entries.length) throw new HttpError(409, "GROUP_EMPTY");
      const placed = await placeOrder(tx, req.user!, {
        ...input,
        storeId: group.storeId,
        items: entries.map(toLine),
        scheduledFor: group.scheduledFor.toISOString(),
        groupName: group.title,
        // O prêmio é do cliente; no pedido de empresa quem paga são os colegas.
        useReward: false,
        idempotencyKey: group.id,
      });
      await tx.update(groupOrders).set({ status: "sent", orderId: placed.order.id }).where(eq(groupOrders.id, group.id));
      return { id: placed.order.id };
    });
    return reply.code(201).send({ order });
  });

  app.post<{ Params: { token: string } }>("/groups/:token/cancel", organizer, async (req) => {
    await db.transaction(async (tx) => {
      const { group } = await findOwn(tx, req, true);
      if (group.status !== "open") throw new HttpError(409, "GROUP_CLOSED");
      await tx.update(groupOrders).set({ status: "cancelled" }).where(eq(groupOrders.id, group.id));
    });
    return { status: "cancelled" };
  });
}
