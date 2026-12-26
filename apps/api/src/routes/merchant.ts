import { randomBytes, randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, asc, eq, gt, inArray, notInArray, or } from "drizzle-orm";
import {
  dailyMenus,
  diningSettings,
  mealGroups,
  menuCategories,
  orderEvents,
  orders,
  products,
  stores,
  transitionOrder,
  type Database,
} from "@citfood/db";
import {
  DEFAULT_LATE_LIMITS,
  categoryInputSchema,
  haversineMeters,
  lateLimitsSchema,
  manualOpen,
  neighborhoodFeesSchema,
  openStatus,
  dailyMenuInputSchema,
  mealGroupInputSchema,
  productInputSchema,
  slugify,
  storeHoursSchema,
  storeInputSchema,
  transitionSchema,
  resolveMeal,
  type MealRule,
  type MenuOption,
  type OptionGroup,
  type ProductInput,
  type StoreInput,
} from "@citfood/shared";
import { dailyMenuEditor, dailyMenuOf, editableDays, mealGroupsOf } from "../services/daily-menu.js";
import type { Geocoder } from "../services/geocoder.js";
import { HttpError, parse, parseId, resolveCoords } from "../services/http.js";
import { ownStoreOf } from "../services/own-store.js";
import { FINISHED } from "../services/place-order.js";
import { storePhotos } from "../services/photos.js";
import type { StoreRow } from "../services/quote.js";
import { loadMenu } from "./catalog.js";
import { orderView, withItems } from "./orders.js";

const MAX_CATEGORIES = 40;
const MAX_PRODUCTS = 400;
const MAX_MEAL_GROUPS = 20;

const ownStoreView = ({ ownerId: _o, lastOrderNumber: _n, lat: _la, lng: _ln, ...s }: StoreRow) => ({
  ...s,
  isOpen: s.status === "active" && openStatus(s).open,
});

/** Folga para corrigir a posição no mapa sem mudar de endereço. */
const SAME_PLACE_M = 500;

/** O admin aprovou este nome neste lugar: mudar um deles volta a loja para análise (D-034). */
const needsReview = (s: StoreRow, next: Pick<StoreRow, "name" | "street" | "number" | "city" | "state" | "lat" | "lng">) =>
  (["name", "street", "number", "city", "state"] as const).some((k) => s[k] !== next[k]) || haversineMeters(s, next) > SAME_PLACE_M;

const keep = (id: string | undefined, known: Set<string>) => (id && known.delete(id) ? id : randomUUID());

/** Mantém o id de grupos e opções que já existiam no item, para não invalidar sacolas abertas. */
function assignOptionIds(input: ProductInput["optionGroups"], current: OptionGroup[]): OptionGroup[] {
  const groupIds = new Set(current.map((g) => g.id));
  const optionIds = new Set(current.flatMap((g) => g.options.map((o) => o.id)));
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

  const ownStore = (req: FastifyRequest) => ownStoreOf(db, req);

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
    if (!store) return { store: null, menu: [], daily: null, dining: false };
    const [menu, daily, photoOf, [dining]] = await Promise.all([
      loadMenu(db, store.id),
      dailyMenuEditor(db, store),
      storePhotos(db, [store.id]),
      db.select({ enabled: diningSettings.enabled }).from(diningSettings).where(eq(diningSettings.storeId, store.id)),
    ]);
    return { store: { ...ownStoreView(store), photoId: photoOf.get(store.id) ?? null }, menu, daily, dining: dining?.enabled ?? false };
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
    const columns = await storeColumns(input, store);
    const review = store.status === "active" && needsReview(store, columns);
    const [updated] = await db
      .update(stores)
      .set({
        ...columns,
        ...(review ? { status: "pending" as const, isOpen: false, manualUntil: null } : {}),
        updatedAt: new Date(),
      })
      // Se o admin aprovou ou bloqueou neste instante, a loja recarrega e confere antes de salvar.
      .where(and(eq(stores.id, store.id), eq(stores.status, store.status)))
      .returning();
    if (!updated) throw new HttpError(409, "STORE_CHANGED");
    return { store: ownStoreView(updated) };
  });

  /** Condições para receber pedidos, pelo botão ou pelos horários. */
  async function assertCanOpen(store: StoreRow) {
    if (store.status !== "active") throw new HttpError(409, "STORE_NOT_ACTIVE");
    if (!(await db.$count(products, and(eq(products.storeId, store.id), eq(products.available, true)))))
      throw new HttpError(409, "EMPTY_MENU");
  }

  /** Loja só de marmita: abrir pelo botão exige o cardápio de hoje. Com horários, ela abre e as marmitas esperam. */
  async function assertSomethingToSell(store: StoreRow) {
    const items = await db
      .select()
      .from(products)
      .where(and(eq(products.storeId, store.id), eq(products.available, true)));
    if (items.some((p) => p.mealRules.length === 0)) return;
    const { groups, itemIds } = await dailyMenuOf(db, store);
    if (!items.some((p) => resolveMeal(p, groups, itemIds).available)) throw new HttpError(409, "NO_DAILY_MENU");
  }

  /** Horários de funcionamento; `null` ou lista vazia volta para o botão. */
  app.put("/merchant/store/hours", merchant, async (req) => {
    const { hours } = parse(storeHoursSchema, req.body);
    const store = await ownStore(req);
    if (hours) await assertCanOpen(store);
    const [updated] = await db
      .update(stores)
      // Desligar os horários não muda a situação da loja neste momento; ligar faz valer o horário já.
      .set({ hours, isOpen: openStatus(store).open, manualUntil: null, updatedAt: new Date() })
      .where(eq(stores.id, store.id))
      .returning();
    return { store: ownStoreView(updated!) };
  });

  app.put("/merchant/store/neighborhoods", owner, async (req) => {
    const { fees } = parse(neighborhoodFeesSchema, req.body);
    const store = await ownStore(req);
    await db.update(stores).set({ neighborhoodFees: fees, updatedAt: new Date() }).where(eq(stores.id, store.id));
    return { fees };
  });

  app.put("/merchant/store/late-limits", owner, async (req) => {
    const lateLimits = parse(lateLimitsSchema, req.body);
    const store = await ownStore(req);
    await db.update(stores).set({ lateLimits, updatedAt: new Date() }).where(eq(stores.id, store.id));
    return { lateLimits };
  });

  app.post<{ Body: { open?: unknown } }>("/merchant/store/open", merchant, async (req) => {
    const open = req.body?.open;
    if (typeof open !== "boolean") throw new HttpError(400, "VALIDATION");
    const store = await ownStore(req);
    if (open) {
      await assertCanOpen(store);
      await assertSomethingToSell(store);
    }
    // A condição no status evita reabrir uma loja que o admin bloqueou neste instante.
    const [updated] = await db
      .update(stores)
      .set({ ...manualOpen(store, open), updatedAt: new Date() })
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

  // Cardápio do dia
  const groupOf = async (storeId: string, rawId: string) => {
    const [g] = await db
      .select()
      .from(mealGroups)
      .where(and(eq(mealGroups.id, parseId(rawId)), eq(mealGroups.storeId, storeId)));
    if (!g) throw new HttpError(404, "NOT_FOUND");
    return g;
  };
  const withIds = (input: { id?: string; name: string; price: number }[], current: MenuOption[]): MenuOption[] => {
    const known = new Set(current.map((o) => o.id));
    return input.map((o) => ({ ...o, id: keep(o.id, known) }));
  };

  app.post("/merchant/meal-groups", owner, async (req, reply) => {
    const { name, options } = parse(mealGroupInputSchema, req.body);
    const store = await ownStore(req);
    if ((await db.$count(mealGroups, eq(mealGroups.storeId, store.id))) >= MAX_MEAL_GROUPS)
      throw new HttpError(409, "MENU_LIMIT");
    const [g] = await db
      .insert(mealGroups)
      .values({ storeId: store.id, name, options: withIds(options, []) })
      .returning({ id: mealGroups.id, name: mealGroups.name, options: mealGroups.options });
    return reply.code(201).send({ group: g });
  });

  app.put<{ Params: { id: string } }>("/merchant/meal-groups/:id", owner, async (req) => {
    const { name, options } = parse(mealGroupInputSchema, req.body);
    const store = await ownStore(req);
    const g = await groupOf(store.id, req.params.id);
    const group = { id: g.id, name, options: withIds(options, g.options) };
    await db.update(mealGroups).set({ name, options: group.options }).where(eq(mealGroups.id, g.id));
    return { group };
  });

  app.delete<{ Params: { id: string } }>("/merchant/meal-groups/:id", owner, async (req, reply) => {
    const store = await ownStore(req);
    const g = await groupOf(store.id, req.params.id);
    const items = await db.select({ mealRules: products.mealRules }).from(products).where(eq(products.storeId, store.id));
    if (items.some((p) => p.mealRules.some((r) => r.groupId === g.id))) throw new HttpError(409, "MEAL_GROUP_IN_USE");
    await db.delete(mealGroups).where(eq(mealGroups.id, g.id));
    return reply.code(204).send();
  });

  /** Publica o cardápio inteiro de um dia de uma vez. Lista vazia tira o cardápio do ar. */
  app.put<{ Params: { day: string } }>("/merchant/daily-menu/:day", owner, async (req) => {
    const input = parse(dailyMenuInputSchema, req.body);
    const store = await ownStore(req);
    const { day } = req.params;
    if (!editableDays(store).includes(day)) throw new HttpError(409, "DAY_NOT_EDITABLE");
    const groups = await mealGroupsOf(db, store.id);
    const wanted = new Set(input.itemIds);
    // Itens apagados em outra tela saem da lista em silêncio.
    const itemIds = groups.flatMap((g) => g.options.map((o) => o.id)).filter((id) => wanted.has(id));
    const kept = new Set(itemIds);
    const portions = input.portions && Object.fromEntries(Object.entries(input.portions).filter(([id]) => kept.has(id)));
    if (itemIds.length === 0)
      await db.delete(dailyMenus).where(and(eq(dailyMenus.storeId, store.id), eq(dailyMenus.day, day)));
    else
      await db
        .insert(dailyMenus)
        .values({ storeId: store.id, day, itemIds, portions })
        .onConflictDoUpdate({ target: [dailyMenus.storeId, dailyMenus.day], set: { itemIds, portions, updatedAt: new Date() } });
    return { day, itemIds };
  });

  /** A marmita só pode citar grupos da própria loja; itens que não existem mais saem das exceções. */
  async function ownMealRules(storeId: string, rules: MealRule[]): Promise<MealRule[]> {
    if (rules.length === 0) return rules;
    const groups = await mealGroupsOf(db, storeId);
    return rules.map((r) => {
      const group = groups.find((g) => g.id === r.groupId);
      if (!group) throw new HttpError(409, "MEAL_GROUP_NOT_FOUND");
      return { ...r, excluded: r.excluded.filter((id) => group.options.some((o) => o.id === id)) };
    });
  }

  app.post("/merchant/products", owner, async (req, reply) => {
    const input = parse(productInputSchema, req.body);
    const store = await ownStore(req);
    await categoryOf(store.id, input.categoryId);
    if ((await db.$count(products, eq(products.storeId, store.id))) >= MAX_PRODUCTS) throw new HttpError(409, "MENU_LIMIT");
    const mealRules = await ownMealRules(store.id, input.mealRules);
    const [p] = await db
      .insert(products)
      .values({ ...input, mealRules, optionGroups: assignOptionIds(input.optionGroups, []), storeId: store.id })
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
    const mealRules = await ownMealRules(p.storeId, input.mealRules);
    await db
      .update(products)
      .set({ ...input, mealRules, optionGroups: assignOptionIds(input.optionGroups, p.optionGroups), updatedAt: new Date() })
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
    const events = rows.length
      ? await db
          .select({ orderId: orderEvents.orderId, to: orderEvents.to, createdAt: orderEvents.createdAt })
          .from(orderEvents)
          .where(inArray(orderEvents.orderId, rows.map((o) => o.id)))
          .orderBy(asc(orderEvents.createdAt))
      : [];
    const list = rows.map((o) => {
      const own = events.filter((e) => e.orderId === o.id);
      return {
        ...orderView(o),
        acceptedAt: own.find((e) => e.to === "ACCEPTED")?.createdAt ?? null,
        stageSince: own.at(-1)?.createdAt ?? o.createdAt,
      };
    });
    const { open, manual, changesAt } = openStatus(store);
    return {
      isOpen: store.status === "active" && open,
      manual,
      changesAt,
      autoHours: !!store.hours,
      state: store.state,
      lateLimits: store.lateLimits ?? DEFAULT_LATE_LIMITS,
      /** Relógio do servidor: o do aparelho da loja pode estar errado. */
      now: new Date(),
      orders: await withItems(db, list),
    };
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
