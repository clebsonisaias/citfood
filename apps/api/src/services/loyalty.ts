import { and, asc, eq, isNull } from "drizzle-orm";
import { loyaltyRewards, type Database, type Tx } from "@citfood/db";
import { rewardDiscount } from "@citfood/shared";

/** Prêmio mais antigo do cliente nesta loja que ainda não foi usado. */
async function openReward(db: Database | Tx, storeId: string, customerId: string) {
  const [r] = await db
    .select({ id: loyaltyRewards.id, value: loyaltyRewards.value })
    .from(loyaltyRewards)
    .where(and(eq(loyaltyRewards.storeId, storeId), eq(loyaltyRewards.customerId, customerId), isNull(loyaltyRewards.usedOrderId)))
    .orderBy(asc(loyaltyRewards.createdAt))
    .limit(1);
  return r ?? null;
}

/**
 * Aplica o prêmio de fidelidade ao orçamento. O pedido mínimo e a taxa já foram conferidos sem o desconto.
 * `reward` volta mesmo sem uso, para a sacola oferecer.
 */
export async function withReward<Q extends { subtotal: number; total: number }>(
  db: Database | Tx,
  customerId: string,
  input: { storeId: string; useReward: boolean },
  quote: Q,
) {
  const reward = await openReward(db, input.storeId, customerId);
  const discount = reward && input.useReward ? rewardDiscount(reward.value, quote.subtotal) : 0;
  return { ...quote, reward, discount, total: quote.total - discount };
}

/** Prende o prêmio ao pedido. Quem chama já travou o cliente, então o prêmio lido no orçamento continua livre. */
export async function spendReward(tx: Tx, rewardId: string, orderId: string): Promise<void> {
  const [used] = await tx
    .update(loyaltyRewards)
    .set({ usedOrderId: orderId })
    .where(and(eq(loyaltyRewards.id, rewardId), isNull(loyaltyRewards.usedOrderId)))
    .returning({ id: loyaltyRewards.id });
  if (!used) throw new Error("prêmio de fidelidade já usado");
}
