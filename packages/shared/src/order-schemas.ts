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
  /** Início da janela de entrega. Vazio = o quanto antes. */
  scheduledFor: z.iso.datetime().nullish(),
  /** Marmita do dia de um plano semanal. */
  planId: z.uuid().nullish(),
  /** Usar o prêmio do cartão fidelidade, se houver um. */
  useReward: z.boolean().default(false),
});

/** Marmita de uma pessoa no pedido de empresa. */
export const groupEntrySchema = cartLineSchema.extend({
  name: z.string().trim().min(2, { error: "Informe seu nome" }).max(60),
  quantity: z.number().int().min(1).max(5),
});
export const groupQuoteSchema = z.object({ addressId: z.uuid() });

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
/** Fechamento do pedido de empresa: os itens já estão no servidor, e o próprio grupo impede o envio repetido. */
export const sendGroupSchema = createOrderSchema.pick({ addressId: true, phone: true, changeFor: true, expectedTotal: true });

export const transitionSchema = z.object({
  to: z.enum(ORDER_STATUSES),
  reason: z.string().trim().min(3).max(200).nullish(),
});
