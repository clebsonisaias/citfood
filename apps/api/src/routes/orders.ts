import type { FastifyInstance } from "fastify";
import { and, asc, count, desc, eq, inArray, notExists, notInArray, sql } from "drizzle-orm";
import {
  orderEvents,
  orderItems,
  orders,
  hasDeliveredOrder,
  recordOrderEvent,
  stores,
  transitionOrder,
  users,
  type Database,
  type Order,
} from "@citfood/db";
import { alias } from "drizzle-orm/pg-core";
import { MERCHANT_RESPONSE_MINUTES, TERMINAL_STATUSES, createOrderSchema, phoneVariants, quoteInputSchema } from "@citfood/shared";
import { HttpError, parse, parseId } from "../services/http.js";
import { spendReward, withReward } from "../services/loyalty.js";
import { ownAddress, quoteOrder } from "../services/quote.js";

/** Pedidos em andamento por cliente: limita trote, já que dinheiro não exige pagamento antes. */
const MAX_OPEN_ORDERS = 3;
/** Quem nunca recebeu um pedido faz um de cada vez (D-032). */
const MAX_OPEN_ORDERS_NEW = 1;
/** Pedidos sem resposta de contas novas que uma loja acumula: contém uma enxurrada de contas falsas. */
const MAX_UNANSWERED_NEW = 10;
export const FINISHED = [...TERMINAL_STATUSES];

/** Junta itens a uma lista de pedidos com uma consulta só. */
export async function withItems<T extends { id: string }>(db: Database, list: T[]) {
  const rows = list.length
    ? await db
        .select()
        .from(orderItems)
        .where(inArray(orderItems.orderId, list.map((o) => o.id)))
        .orderBy(asc(orderItems.position))
    : [];
  return list.map((o) => ({
    ...o,
    items: rows
      .filter((i) => i.orderId === o.id)
      .map(({ name, quantity, unitPrice, total, options, notes }) => ({ name, quantity, unitPrice, total, options, notes })),
  }));
}

/** Campos do pedido comuns a cliente, loja e admin (sem chave de envio, coordenadas ou comissão). */
export const orderView = (o: Order) => ({
  id: o.id,
  number: o.number,
  status: o.status,
  customerName: o.customerName,
  customerPhone: o.customerPhone,
  address: o.address,
  distanceM: o.distanceM,
  locationVerified: o.locationVerified,
  subtotal: o.subtotal,
  deliveryFee: o.deliveryFee,
  discount: o.discount,
  total: o.total,
  paymentMethod: o.paymentMethod,
  changeFor: o.changeFor,
  etaMinutes: o.etaMinutes,
  respondBy: o.respondBy,
  cancelReason: o.cancelReason,
  createdAt: o.createdAt,
});

export async function orderRoutes(app: FastifyInstance, opts: { db: Database }) {
  const { db } = opts;
  const auth = { preHandler: app.requireUser };
  const limited = (max: number) => ({ config: { rateLimit: { max, timeWindow: "1 minute" } }, preHandler: app.requireUser });

  app.post("/orders/quote", limited(60), async (req) => {
    const input = parse(quoteInputSchema, req.body);
    const address = await ownAddress(db, req.user!.id, input.addressId);
    const [store] = await db.select().from(stores).where(eq(stores.id, input.storeId));
    return withReward(db, req.user!.id, input, await quoteOrder(db, store, address, input.items));
  });

  app.post("/orders", limited(10), async (req, reply) => {
    const input = parse(createOrderSchema, req.body);
    const user = req.user!;

    const { order, created } = await db.transaction(async (tx) => {
      // A trava na loja ordena os números dos pedidos; a do cliente faz valer o limite e o reenvio.
      const [store] = await tx.select().from(stores).where(eq(stores.id, input.storeId)).for("update");
      await tx.select({ id: users.id }).from(users).where(eq(users.id, user.id)).for("update");

      const [repeated] = await tx
        .select()
        .from(orders)
        .where(and(eq(orders.customerId, user.id), eq(orders.idempotencyKey, input.idempotencyKey)));
      if (repeated) return { order: repeated, created: false };

      const open = await tx.$count(orders, and(eq(orders.customerId, user.id), notInArray(orders.status, FINISHED)));
      if (open >= MAX_OPEN_ORDERS) throw new HttpError(409, "TOO_MANY_OPEN_ORDERS");
      const phones = phoneVariants(input.phone);
      // Contas diferentes com o mesmo telefone dividem o limite; a trava faz valer com envios simultâneos.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${phones[0]!}, 0))`);
      const samePhone = await tx.$count(orders, and(inArray(orders.customerPhone, phones), notInArray(orders.status, FINISHED)));
      if (samePhone >= MAX_OPEN_ORDERS) throw new HttpError(409, "TOO_MANY_OPEN_ORDERS");
      if (!(await hasDeliveredOrder(tx, user.id))) {
        if (open >= MAX_OPEN_ORDERS_NEW) throw new HttpError(409, "FIRST_ORDER_OPEN");
        const past = alias(orders, "past");
        const received = tx
          .select({ id: past.id })
          .from(past)
          .where(and(eq(past.customerId, orders.customerId), eq(past.status, "DELIVERED")));
        const [waiting] = await tx
          .select({ n: count() })
          .from(orders)
          .where(and(eq(orders.storeId, input.storeId), eq(orders.status, "PLACED"), notExists(received)));
        if (waiting!.n >= MAX_UNANSWERED_NEW) throw new HttpError(409, "STORE_BUSY");
      }

      const address = await ownAddress(tx, user.id, input.addressId);
      const quote = await withReward(tx, user.id, input, await quoteOrder(tx, store, address, input.items));
      if (quote.total !== input.expectedTotal) throw new HttpError(409, "PRICE_CHANGED", { quote });
      if (input.changeFor && input.changeFor < quote.total)
        throw new HttpError(400, "CHANGE_TOO_LOW", { total: quote.total });

      const [numbered] = await tx
        .update(stores)
        .set({ lastOrderNumber: sql`${stores.lastOrderNumber} + 1` })
        .where(eq(stores.id, store!.id))
        .returning({ number: stores.lastOrderNumber });
      await tx.update(users).set({ phone: input.phone, updatedAt: new Date() }).where(eq(users.id, user.id));

      const { street, number, complement, neighborhood, city, state, zip } = address;
      const [row] = await tx
        .insert(orders)
        .values({
          storeId: store!.id,
          customerId: user.id,
          number: numbered!.number,
          status: "PLACED", // dinheiro na entrega não passa por PENDING_PAYMENT
          customerName: user.name,
          customerPhone: input.phone,
          address: { street, number, complement, neighborhood, city, state, zip },
          lat: address.lat,
          lng: address.lng,
          locationVerified: address.locationVerified,
          distanceM: quote.distanceM,
          subtotal: quote.subtotal,
          deliveryFee: quote.deliveryFee,
          discount: quote.discount,
          total: quote.total,
          commissionBps: store!.commissionBps,
          paymentMethod: "cash",
          changeFor: input.changeFor ?? null,
          etaMinutes: store!.etaMinutes,
          respondBy: new Date(Date.now() + MERCHANT_RESPONSE_MINUTES * 60_000),
          idempotencyKey: input.idempotencyKey,
        })
        .returning();
      await tx.insert(orderItems).values(quote.lines.map((l, position) => ({ ...l, orderId: row!.id, position })));
      if (quote.reward && quote.discount) await spendReward(tx, quote.reward.id, row!.id);
      await recordOrderEvent(tx, row!, { from: null, to: "PLACED", actor: "customer", actorUserId: user.id });
      return { order: row!, created: true };
    });
    return reply.code(created ? 201 : 200).send({ order: { id: order.id, number: order.number, status: order.status } });
  });

  app.get("/orders", auth, async (req) => {
    const rows = await db
      .select({ order: orders, storeName: stores.name })
      .from(orders)
      .innerJoin(stores, eq(stores.id, orders.storeId))
      .where(eq(orders.customerId, req.user!.id))
      .orderBy(desc(orders.createdAt))
      .limit(30);
    const list = rows.map((r) => ({ ...orderView(r.order), storeName: r.storeName }));
    return { orders: await withItems(db, list) };
  });

  app.get<{ Params: { id: string } }>("/orders/:id", auth, async (req) => {
    const [row] = await db
      .select({ order: orders, store: { name: stores.name, slug: stores.slug, phone: stores.phone } })
      .from(orders)
      .innerJoin(stores, eq(stores.id, orders.storeId))
      .where(and(eq(orders.id, parseId(req.params.id)), eq(orders.customerId, req.user!.id)));
    if (!row) throw new HttpError(404, "NOT_FOUND");
    const [order] = await withItems(db, [orderView(row.order)]);
    const events = await db
      .select({ to: orderEvents.to, createdAt: orderEvents.createdAt })
      .from(orderEvents)
      .where(eq(orderEvents.orderId, row.order.id))
      .orderBy(asc(orderEvents.createdAt));
    return { order: { ...order!, store: row.store, events } };
  });

  app.post<{ Params: { id: string } }>("/orders/:id/cancel", auth, async (req) => {
    const updated = await transitionOrder(db, {
      orderId: parseId(req.params.id),
      to: "CANCELLED",
      actor: "customer",
      actorUserId: req.user!.id,
      reason: "Cancelado pelo cliente.",
      scope: { customerId: req.user!.id },
    });
    if (!updated) throw new HttpError(404, "NOT_FOUND");
    return { status: updated.status };
  });
}
