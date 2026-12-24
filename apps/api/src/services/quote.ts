import { and, eq, inArray } from "drizzle-orm";
import { addresses, products, stores, type Database, type Tx } from "@citfood/db";
import {
  CartError,
  haversineMeters,
  neighborhoodFee,
  openStatus,
  priceCart,
  resolveMeal,
  quoteDeliveryFee,
  type CartLine,
  type DeliveryQuote,
} from "@citfood/shared";
import { dailyMenuOf } from "./daily-menu.js";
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

/** Confere a loja, o cardápio, a área e o pedido mínimo e devolve os valores calculados no servidor. */
export async function quoteOrder(db: Database | Tx, store: StoreRow | undefined, address: AddressRow, items: CartLine[]) {
  if (!store || store.status !== "active") throw new HttpError(404, "STORE_NOT_FOUND");
  if (!openStatus(store).open) throw new HttpError(409, "STORE_CLOSED");

  const rows = await db
    .select()
    .from(products)
    .where(and(eq(products.storeId, store.id), inArray(products.id, items.map((i) => i.productId))));
  const daily = rows.some((p) => p.mealRules.length) ? await dailyMenuOf(db, store) : null;
  const menu = daily ? rows.map((p) => resolveMeal(p, daily.groups, daily.itemIds)) : rows;
  let cart;
  try {
    cart = priceCart(items, new Map(menu.map((p) => [p.id, p])));
  } catch (e) {
    if (e instanceof CartError) throw new HttpError(409, e.code, { productId: e.productId });
    throw e;
  }
  const delivery = deliveryQuote(store, address);
  if (!delivery.available) throw new HttpError(409, "OUT_OF_RANGE", { distanceM: delivery.distanceM });
  if (cart.subtotal < store.minOrder)
    throw new HttpError(409, "BELOW_MINIMUM", { minOrder: store.minOrder, subtotal: cart.subtotal });
  return {
    lines: cart.lines,
    subtotal: cart.subtotal,
    deliveryFee: delivery.fee,
    distanceM: delivery.distanceM,
    total: cart.subtotal + delivery.fee,
  };
}
