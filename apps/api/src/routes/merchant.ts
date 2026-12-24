import { randomBytes, randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, asc, eq, gt, notInArray, or } from "drizzle-orm";
import { menuCategories, orders, products, stores, transitionOrder, type Database } from "@citfood/db";
import {
  categoryInputSchema,
  productInputSchema,
  slugify,
  storeInputSchema,
  transitionSchema,
  type OptionGroup,
  type ProductInput,
  type StoreInput,
} from "@citfood/shared";
import type { Geocoder } from "../services/geocoder.js";
import { HttpError, parse, parseId, resolveCoords } from "../services/http.js";
import type { StoreRow } from "../services/quote.js";
import { loadMenu } from "./catalog.js";
import { FINISHED, orderView, withItems } from "./orders.js";

const MAX_CATEGORIES = 40;
const MAX_PRODUCTS = 400;

const ownStoreView = ({ ownerId: _o, lastOrderNumber: _n, lat: _la, lng: _ln, ...s }: StoreRow) => s;

/** Mantém o id de grupos e opções que já existiam no item, para não invalidar sacolas abertas. */
function assignOptionIds(input: ProductInput["optionGroups"], current: OptionGroup[]): OptionGroup[] {
  const groupIds = new Set(current.map((g) => g.id));
  const optionIds = new Set(current.flatMap((g) => g.options.map((o) => o.id)));
  const keep = (id: string | undefined, known: Set<string>) => (id && known.delete(id) ? id : randomUUID());
  return input.map((g) => ({
    ...g,
    id: keep(g.id, groupIds),
    options: g.options.map((o) => ({ ...o, id: keep(o.id, optionIds) })),
  }));
}

/**
 * Rotas da loja. Todas partem da loja do próprio usuário (posse). O papel de parceiro só chega com a aprovação
 * do admin; antes disso, o dono pode preparar cadastro e cardápio, mas não abrir a loja nem mexer em pedidos.
 */
export async function merchantRoutes(app: FastifyInstance, opts: { db: Database; geocoder: Geocoder }) {
  const { db, geocoder } = opts;
  const owner = { preHandler: app.requireUser };
  const merchant = { preHandler: app.requireRole("merchant") };

  async function ownStore(req: FastifyRequest): Promise<StoreRow> {
    const [store] = await db.select().from(stores).where(eq(stores.ownerId, req.user!.id));
    if (!store) throw new HttpError(404, "NO_STORE");
    return store;
  }

  async function storeColumns(input: StoreInput, current?: StoreRow) {
    const { address, ...fields } = input;
    const { coords, ...place } = address;
    const samePlace =
      current && !coords && (["street", "number", "city", "state"] as const).every((k) => current[k] === place[k]);
    const point = samePlace ? { lat: current.lat, lng: current.lng } : await resolveCoords(geocoder, address);
    return { ...fields, ...place, lat: point.lat, lng: point.lng };
  }

  app.get("/merchant/store", owner, async (req) => {
    const [store] = await db.select().from(stores).where(eq(stores.ownerId, req.user!.id));
    if (!store) return { store: null, menu: [] };
    return { store: ownStoreView(store), menu: await loadMenu(db, store.id) };
  });

  app.post("/merchant/store", owner, async (req, reply) => {
    const input = parse(storeInputSchema, req.body);
    const ownerId = req.user!.id;
    if (await db.$count(stores, eq(stores.ownerId, ownerId))) throw new HttpError(409, "STORE_EXISTS");
    const columns = await storeColumns(input);
    const base = slugify(input.name);
    // Nome repetido ganha um sufixo; a restrição do banco decide em caso de corrida.
    for (const slug of [base, `${base}-${randomBytes(2).toString("hex")}`, `${base}-${randomBytes(4).toString("hex")}`]) {
      const [store] = await db
        .insert(stores)
        .values({ ...columns, ownerId, slug })
        .onConflictDoNothing()
        .returning();
      if (store) return reply.code(201).send({ store: ownStoreView(store) });
    }
    throw new HttpError(409, "STORE_EXISTS");
  });

  app.put("/merchant/store", owner, async (req) => {
    const input = parse(storeInputSchema, req.body);
    const store = await ownStore(req);
    if (store.status !== "pending" && input.document !== store.document) throw new HttpError(409, "DOCUMENT_LOCKED");
    const [updated] = await db
      .update(stores)
      .set({ ...(await storeColumns(input, store)), updatedAt: new Date() })
      .where(eq(stores.id, store.id))
      .returning();
    return { store: ownStoreView(updated!) };
  });

  app.post<{ Body: { open?: unknown } }>("/merchant/store/open", merchant, async (req) => {
    const open = req.body?.open;
    if (typeof open !== "boolean") throw new HttpError(400, "VALIDATION");
    const store = await ownStore(req);
    if (open) {
      if (store.status !== "active") throw new HttpError(409, "STORE_NOT_ACTIVE");
      if (!(await db.$count(products, and(eq(products.storeId, store.id), eq(products.available, true)))))
        throw new HttpError(409, "EMPTY_MENU");
    }
    // A condição no status evita reabrir uma loja que o admin bloqueou neste instante.
    const [updated] = await db
      .update(stores)
      .set({ isOpen: open, updatedAt: new Date() })
      .where(and(eq(stores.id, store.id), open ? eq(stores.status, "active") : undefined))
      .returning({ isOpen: stores.isOpen });
    if (!updated) throw new HttpError(409, "STORE_NOT_ACTIVE");
    return updated;
  });

  // Cardápio
  const categoryOf = async (storeId: string, id: string) => {
    const [c] = await db
      .select({ id: menuCategories.id })
      .from(menuCategories)
      .where(and(eq(menuCategories.id, id), eq(menuCategories.storeId, storeId)));
    if (!c) throw new HttpError(404, "CATEGORY_NOT_FOUND");
  };

  app.post("/merchant/categories", owner, async (req, reply) => {
    const { name } = parse(categoryInputSchema, req.body);
    const store = await ownStore(req);
    if ((await db.$count(menuCategories, eq(menuCategories.storeId, store.id))) >= MAX_CATEGORIES)
      throw new HttpError(409, "MENU_LIMIT");
    const [c] = await db
      .insert(menuCategories)
      .values({ storeId: store.id, name })
      .returning({ id: menuCategories.id, name: menuCategories.name });
    return reply.code(201).send({ category: c });
  });

  app.put<{ Params: { id: string } }>("/merchant/categories/:id", owner, async (req) => {
    const { name } = parse(categoryInputSchema, req.body);
    const store = await ownStore(req);
    const id = parseId(req.params.id);
    await categoryOf(store.id, id);
    await db.update(menuCategories).set({ name }).where(eq(menuCategories.id, id));
    return { category: { id, name } };
  });

  app.delete<{ Params: { id: string } }>("/merchant/categories/:id", owner, async (req, reply) => {
    const store = await ownStore(req);
    const id = parseId(req.params.id);
    await categoryOf(store.id, id);
    if (await db.$count(products, eq(products.categoryId, id))) throw new HttpError(409, "CATEGORY_NOT_EMPTY");
    await db.delete(menuCategories).where(eq(menuCategories.id, id));
    return reply.code(204).send();
  });

  app.post("/merchant/products", owner, async (req, reply) => {
    const input = parse(productInputSchema, req.body);
    const store = await ownStore(req);
    await categoryOf(store.id, input.categoryId);
    if ((await db.$count(products, eq(products.storeId, store.id))) >= MAX_PRODUCTS) throw new HttpError(409, "MENU_LIMIT");
    const [p] = await db
      .insert(products)
      .values({ ...input, optionGroups: assignOptionIds(input.optionGroups, []), storeId: store.id })
      .returning({ id: products.id });
    return reply.code(201).send({ product: p });
  });

  const productOf = async (req: FastifyRequest, rawId: string) => {
    const store = await ownStore(req);
    const [p] = await db
      .select()
      .from(products)
      .where(and(eq(products.id, parseId(rawId)), eq(products.storeId, store.id)));
    if (!p) throw new HttpError(404, "NOT_FOUND");
    return p;
  };

  app.put<{ Params: { id: string } }>("/merchant/products/:id", owner, async (req) => {
    const input = parse(productInputSchema, req.body);
    const p = await productOf(req, req.params.id);
    await categoryOf(p.storeId, input.categoryId);
    await db
      .update(products)
      .set({ ...input, optionGroups: assignOptionIds(input.optionGroups, p.optionGroups), updatedAt: new Date() })
      .where(eq(products.id, p.id));
    return { product: { id: p.id } };
  });

  app.post<{ Params: { id: string }; Body: { available?: unknown } }>(
    "/merchant/products/:id/available",
    owner,
    async (req) => {
      const available = req.body?.available;
      if (typeof available !== "boolean") throw new HttpError(400, "VALIDATION");
      const p = await productOf(req, req.params.id);
      await db.update(products).set({ available, updatedAt: new Date() }).where(eq(products.id, p.id));
      return { available };
    },
  );

  app.delete<{ Params: { id: string } }>("/merchant/products/:id", owner, async (req, reply) => {
    const p = await productOf(req, req.params.id);
    await db.delete(products).where(eq(products.id, p.id));
    return reply.code(204).send();
  });

  // Pedidos: em andamento e os encerrados nas últimas 24 horas.
  app.get("/merchant/orders", merchant, async (req) => {
    const store = await ownStore(req);
    const since = new Date(Date.now() - 86_400_000);
    const rows = await db
      .select()
      .from(orders)
      .where(and(eq(orders.storeId, store.id), or(notInArray(orders.status, FINISHED), gt(orders.updatedAt, since))))
      .orderBy(asc(orders.createdAt));
    return { isOpen: store.isOpen, orders: await withItems(db, rows.map(orderView)) };
  });

  app.post<{ Params: { id: string } }>("/merchant/orders/:id/status", merchant, async (req) => {
    const { to, reason } = parse(transitionSchema, req.body);
    if (to === "REJECTED" && !reason) throw new HttpError(400, "REASON_REQUIRED");
    const store = await ownStore(req);
    const updated = await transitionOrder(db, {
      orderId: parseId(req.params.id),
      to,
      actor: "merchant",
      actorUserId: req.user!.id,
      reason,
      scope: { storeId: store.id },
    });
    if (!updated) throw new HttpError(404, "NOT_FOUND");
    return { status: updated.status };
  });
}
