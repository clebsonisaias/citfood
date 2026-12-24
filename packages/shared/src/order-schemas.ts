import { z } from "zod";
import { ORDER_STATUSES } from "./order-state.js";
import { phoneSchema } from "./schemas.js";

export const cartLineSchema = z.object({
  productId: z.uuid(),
  quantity: z.number().int().min(1).max(50),
  optionIds: z.array(z.uuid()).max(100).default([]),
  notes: z.string().trim().max(200).nullish(),
});

export const quoteInputSchema = z.object({
  storeId: z.uuid(),
  addressId: z.uuid(),
  items: z.array(cartLineSchema).min(1).max(50),
  /** Usar o prêmio do cartão fidelidade, se houver um. */
  useReward: z.boolean().default(false),
});

export const createOrderSchema = quoteInputSchema.extend({
  phone: phoneSchema,
  /** "Troco para": quanto o cliente vai entregar, em centavos. Vazio = não precisa de troco. */
  changeFor: z.number().int().min(1).max(10_000_000).nullish(),
  /** Total que o cliente viu. Se o servidor calcular outro, o pedido não é criado. */
  expectedTotal: z.number().int().min(0),
  /** Gerado pelo app: repetir o envio não cria outro pedido. */
  idempotencyKey: z.uuid(),
});
export type CreateOrderInput = z.infer<typeof createOrderSchema>;

export const transitionSchema = z.object({
  to: z.enum(ORDER_STATUSES),
  reason: z.string().trim().min(3).max(200).nullish(),
});
