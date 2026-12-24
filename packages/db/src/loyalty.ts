import { and, eq, sql } from "drizzle-orm";
import { addStamp } from "@citfood/shared";
import type { Order, Tx } from "./orders.js";
import { loyaltyCards, loyaltyRewards, stores } from "./schema.js";

/**
 * Pedido entregue: soma no cartão e, se completou, cria o prêmio. Pedido pago com prêmio não conta.
 * A loja é lida com trava antes do resto, na mesma ordem da criação do pedido, para as duas não se bloquearem.
 */
export async function stampCard(tx: Tx, order: Pick<Order, "id" | "storeId" | "customerId">): Promise<void> {
  const [store] = await tx.select({ loyalty: stores.loyalty }).from(stores).where(eq(stores.id, order.storeId)).for("key share");
  if (!store?.loyalty) return;
  if (await tx.$count(loyaltyRewards, eq(loyaltyRewards.usedOrderId, order.id))) return;
  const card = { storeId: order.storeId, customerId: order.customerId };
  // O upsert trava o cartão: duas entregas ao mesmo tempo contam as duas.
  const [current] = await tx
    .insert(loyaltyCards)
    .values(card)
    .onConflictDoUpdate({ target: [loyaltyCards.storeId, loyaltyCards.customerId], set: { stamps: sql`${loyaltyCards.stamps}` } })
    .returning({ stamps: loyaltyCards.stamps });
  const next = addStamp(current!.stamps, store.loyalty);
  await tx
    .update(loyaltyCards)
    .set({ stamps: next.stamps, updatedAt: new Date() })
    .where(and(eq(loyaltyCards.storeId, card.storeId), eq(loyaltyCards.customerId, card.customerId)));
  if (next.earned) await tx.insert(loyaltyRewards).values({ ...card, value: store.loyalty.reward, earnedOrderId: order.id });
}

/** Pedido recusado ou cancelado devolve o prêmio que tinha usado. */
export async function returnReward(tx: Tx, orderId: string): Promise<void> {
  await tx.update(loyaltyRewards).set({ usedOrderId: null }).where(eq(loyaltyRewards.usedOrderId, orderId));
}
