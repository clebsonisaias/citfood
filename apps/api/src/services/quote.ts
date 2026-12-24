import { and, eq, inArray, notInArray } from "drizzle-orm";
import { addresses, mealPlans, orders, products, stores, type Database, type Tx } from "@citfood/db";
import {
  CartError,
  haversineMeters,
  neighborhoodFee,
  openStatus,
  portionsUsed,
  priceCart,
  resolveMeal,
  quoteDeliveryFee,
  slotDay,
  storeTimeZone,
  type CartLine,
  type DeliveryQuote,
} from "@citfood/shared";
import { DEAD, dailyMenuOf, today } from "./daily-menu.js";
import { HttpError } from "./http.js";

export type StoreRow = typeof stores.$inferSelect;
export type AddressRow = typeof addresses.$inferSelect;

export const deliveryQuote = (store: StoreRow, to: AddressRow): DeliveryQuote =>
  quoteDeliveryFee(haversineMeters(store, to), {
    baseKm: store.feeBaseKm,
    baseFee: store.feeBase,
    perKmFee: store.feePerKm,
    maxKm: store.maxKm,
    fixedFee: neighborhoodFee(store.neighborhoodFees, store, to),
  });

/** Endereço do próprio usuário; o de outra pessoa é tratado como inexistente. */
export async function ownAddress(db: Database | Tx, userId: string, addressId: string): Promise<AddressRow> {
  const [a] = await db
    .select()
    .from(addresses)
    .where(and(eq(addresses.id, addressId), eq(addresses.userId, userId)));
  if (!a) throw new HttpError(404, "ADDRESS_NOT_FOUND");
  return a;
}

/** Itens da loja com as opções do dia, prontos para `priceItems`. */
export async function menuFor(db: Database | Tx, store: StoreRow, productIds: string[], day: string) {
  const rows = await db
    .select()
    .from(products)
    .where(and(eq(products.storeId, store.id), inArray(products.id, productIds)));
  const daily = rows.some((p) => p.mealRules.length) ? await dailyMenuOf(db, store, day) : null;
  return {
    products: new Map((daily ? rows.map((p) => resolveMeal(p, daily.groups, daily.itemIds)) : rows).map((p) => [p.id, p])),
    foods: new Map(daily?.groups.flatMap((g) => g.options.map((o) => [o.id, o.name] as const))),
    left: daily?.left ?? new Map<string, number>(),
  };
}
export type DayMenu = Awaited<ReturnType<typeof menuFor>>;

/** Item do pedido; em pedido de empresa, com o nome de quem vai comer. */
export type OrderLine = CartLine & { person?: string | null };

/** Preço dos itens, com as comidas de cada marmita, conferindo se há porções para todos eles juntos. */
export function priceItems(items: OrderLine[], menu: DayMenu) {
  let cart;
  try {
    cart = priceCart(items, menu.products);
  } catch (e) {
    if (e instanceof CartError) throw new HttpError(409, e.code, { productId: e.productId });
    throw e;
  }
  const lines = cart.lines.map((l, i) => ({
    ...l,
    foodIds: items[i]!.optionIds.filter((id) => menu.foods.has(id)),
    person: items[i]!.person ?? null,
  }));
  for (const [id, used] of portionsUsed(lines.map((l) => ({ quantity: l.quantity, optionIds: l.foodIds })))) {
    const left = menu.left.get(id);
    if (left !== undefined && used > left) throw new HttpError(409, "PORTIONS_LEFT", { name: menu.foods.get(id), left });
  }
  return { lines, subtotal: cart.subtotal };
}

/** Loja que aceita agendamento e dia do cardápio da janela escolhida. */
export function scheduledDay(store: StoreRow, scheduledFor: Date): string {
  const day = store.scheduling && slotDay(store.scheduling, scheduledFor, new Date(), storeTimeZone(store.state));
  if (!day) throw new HttpError(409, "SLOT_UNAVAILABLE");
  return day;
}

/** Plano do próprio cliente, valendo para o dia e com uma única marmita dele no pedido. */
async function planFor(db: Database | Tx, store: StoreRow, userId: string, planId: string, day: string, items: CartLine[]) {
  const [plan] = await db
    .select()
    .from(mealPlans)
    .where(and(eq(mealPlans.id, planId), eq(mealPlans.customerId, userId), eq(mealPlans.storeId, store.id)));
  if (!plan) throw new HttpError(404, "PLAN_NOT_FOUND");
  if (plan.endedAt || !plan.days.includes(day)) throw new HttpError(409, "PLAN_DAY_INVALID");
  const own = items.filter((i) => i.productId === plan.productId);
  if (own.length !== 1 || own[0]!.quantity !== 1) throw new HttpError(409, "PLAN_ONE_PER_DAY");
  if (await db.$count(orders, and(eq(orders.planId, plan.id), eq(orders.menuDay, day), notInArray(orders.status, [...DEAD]))))
    throw new HttpError(409, "PLAN_DAY_USED");
  return plan;
}

export interface QuoteOptions {
  userId: string;
  /** Início da janela de entrega; sem ela, a loja precisa estar aberta agora. */
  scheduledFor?: string | null;
  planId?: string | null;
}

/** Confere a loja, o horário, o cardápio, a área e o pedido mínimo e devolve os valores calculados no servidor. */
export async function quoteOrder(db: Database | Tx, store: StoreRow | undefined, address: AddressRow, items: OrderLine[], opts: QuoteOptions) {
  if (!store || store.status !== "active") throw new HttpError(404, "STORE_NOT_FOUND");
  const scheduledFor = opts.scheduledFor ? new Date(opts.scheduledFor) : null;
  if (!scheduledFor && !openStatus(store).open) throw new HttpError(409, "STORE_CLOSED");
  if (!scheduledFor && opts.planId) throw new HttpError(409, "PLAN_DAY_INVALID");
  const menuDay = scheduledFor ? scheduledDay(store, scheduledFor) : today(store);

  const menu = await menuFor(db, store, items.map((i) => i.productId), menuDay);
  const plan = opts.planId ? await planFor(db, store, opts.userId, opts.planId, menuDay, items) : null;
  const planned = plan?.productId ? menu.products.get(plan.productId) : undefined;
  if (plan && planned) menu.products.set(planned.id, { ...planned, price: plan.unitPrice });
  const cart = priceItems(items, menu);
  // Sem marmita não há cardápio do dia que diga se a loja trabalha nessa data (feriado, por exemplo).
  if (scheduledFor && !cart.lines.some((l) => l.foodIds.length)) throw new HttpError(409, "SCHEDULE_NEEDS_MEAL");

  const delivery = deliveryQuote(store, address);
  if (!delivery.available) throw new HttpError(409, "OUT_OF_RANGE", { distanceM: delivery.distanceM });
  // O mínimo do plano é o próprio plano: cada dia tem uma marmita só.
  if (!plan && cart.subtotal < store.minOrder)
    throw new HttpError(409, "BELOW_MINIMUM", { minOrder: store.minOrder, subtotal: cart.subtotal });
  return {
    lines: cart.lines,
    subtotal: cart.subtotal,
    deliveryFee: delivery.fee,
    distanceM: delivery.distanceM,
    total: cart.subtotal + delivery.fee,
    scheduledFor,
    menuDay,
  };
}
