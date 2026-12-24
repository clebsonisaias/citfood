import { z } from "zod";
import { centsSchema } from "./catalog.js";
import type { Cents } from "./money.js";

/** Cartão fidelidade da loja (D-051): a cada `ordersNeeded` pedidos entregues, um prêmio de até `reward` em desconto. */
export const loyaltyProgramSchema = z.object({
  ordersNeeded: z.number().int().min(2, { error: "Use pelo menos 2 pedidos" }).max(50, { error: "Use no máximo 50 pedidos" }),
  reward: centsSchema.min(100, { error: "O prêmio precisa ser de pelo menos R$ 1,00" }),
});
export type LoyaltyProgram = z.infer<typeof loyaltyProgramSchema>;

/** `null` desliga o cartão. Prêmios já ganhos continuam valendo. */
export const loyaltyInputSchema = z.object({ loyalty: loyaltyProgramSchema.nullable() });

/** Soma um pedido entregue ao cartão. Ao completar, o cartão recomeça com o que sobrou. */
export function addStamp(stamps: number, program: LoyaltyProgram): { stamps: number; earned: boolean } {
  const next = stamps + 1;
  return next >= program.ordersNeeded ? { stamps: next - program.ordersNeeded, earned: true } : { stamps: next, earned: false };
}

/** O prêmio paga itens, nunca a entrega, e o que sobra dele não vira troco. */
export const rewardDiscount = (value: Cents, subtotal: Cents): Cents => Math.min(value, subtotal);
