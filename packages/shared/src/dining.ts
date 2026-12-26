import { z } from "zod";
import { applyBps, type Cents } from "./money.js";
import { cartLineSchema } from "./order-schemas.js";

/** Atendimento no salão (D-070): mesas, comandas, cozinha, pagamento e chamado do garçom. */
export const DINING_METHODS = ["cash", "pix", "card"] as const;
export type DiningMethod = (typeof DINING_METHODS)[number];

/** Quem trabalha no salão. O dono da loja faz tudo sem precisar de cadastro aqui. */
export const STAFF_ROLES = ["waiter", "cashier"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];
export type DiningRole = StaffRole | "owner";

/** Mesa, ou comanda numerada que anda com o cliente. */
export const SPOT_KINDS = ["table", "card"] as const;
export type SpotKind = (typeof SPOT_KINDS)[number];

export const CALL_KINDS = ["waiter", "bill"] as const;
export type CallKind = (typeof CALL_KINDS)[number];
/** Chamado sem resposta por mais tempo que isto aparece em vermelho. */
export const CALL_LATE_SECONDS = 60;

export const ROUND_STATUSES = ["sent", "ready", "served"] as const;
export type RoundStatus = (typeof ROUND_STATUSES)[number];
const ROUND_NEXT: Record<RoundStatus, readonly RoundStatus[]> = { sent: ["ready", "served"], ready: ["served"], served: [] };
export const canMoveRound = (from: RoundStatus, to: RoundStatus) => ROUND_NEXT[from].includes(to);

/** O garçom recebe só o que a loja liberou; caixa e dono recebem tudo. */
export const methodsFor = (role: DiningRole, waiterMethods: readonly DiningMethod[]): readonly DiningMethod[] =>
  role === "waiter" ? waiterMethods : DINING_METHODS;

/** Depois que o pedido fica pronto, só o caixa ou o dono tira um item da conta. */
export const canCancelItem = (role: DiningRole, round: RoundStatus) => role !== "waiter" || round === "sent";

export interface TabTotals {
  subtotal: Cents;
  service: Cents;
  total: Cents;
  paid: Cents;
  /** Quanto falta; negativo se um item saiu da conta depois de pago. */
  balance: Cents;
}

export function tabTotals(
  items: readonly { total: Cents; cancelled: boolean }[],
  serviceBps: number,
  payments: readonly { amount: Cents; voided: boolean }[],
): TabTotals {
  const subtotal = items.reduce((n, i) => n + (i.cancelled ? 0 : i.total), 0);
  const service = applyBps(subtotal, serviceBps);
  const paid = payments.reduce((n, p) => n + (p.voided ? 0 : p.amount), 0);
  return { subtotal, service, total: subtotal + service, paid, balance: subtotal + service - paid };
}

const uniqueMethods = z.array(z.enum(DINING_METHODS)).max(3).transform((m) => DINING_METHODS.filter((x) => m.includes(x)));
export const diningSettingsSchema = z.object({
  enabled: z.boolean(),
  /** Vazio = o garçom manda a conta para o caixa. */
  waiterMethods: uniqueMethods,
  serviceBps: z.number().int().min(0).max(2000),
});

const spotName = z.string().trim().min(1, { error: "Informe o número ou o nome" }).max(30);
/** Uma faixa ("mesas 1 a 20") ou um nome solto ("Varanda"). */
export const spotsInputSchema = z.union([
  z
    .object({ kind: z.enum(SPOT_KINDS), from: z.number().int().min(1).max(9999), to: z.number().int().min(1).max(9999) })
    .refine((s) => s.to >= s.from && s.to - s.from < 200, { error: "Use uma faixa de até 200 números" }),
  z.object({ kind: z.enum(SPOT_KINDS), name: spotName }),
]);
export const staffInputSchema = z.object({
  name: z.string().trim().min(2, { error: "Informe o nome" }).max(60),
  role: z.enum(STAFF_ROLES),
});

const note = z.string().trim().max(60).nullish().transform((s) => s || null);
export const openTabSchema = z.object({ spotId: z.uuid(), note });
export const updateTabSchema = z.object({
  note: note.optional(),
  /** A taxa de serviço é opcional para o cliente. */
  service: z.boolean().optional(),
  spotId: z.uuid().optional(),
  /** Manda a conta para o caixa, ou desfaz. */
  billRequested: z.boolean().optional(),
});
export const roundInputSchema = z.object({
  items: z.array(cartLineSchema).min(1).max(50),
  /** Total que o garçom viu: se o cardápio mudou, o pedido não vai para a conta. */
  expectedTotal: z.number().int().min(0),
  idempotencyKey: z.uuid(),
});
export const paymentInputSchema = z
  .object({
    method: z.enum(DINING_METHODS),
    amount: z.number().int().min(1).max(10_000_000),
    /** Dinheiro entregue pelo cliente, para o troco. */
    received: z.number().int().min(1).max(10_000_000).nullish(),
    idempotencyKey: z.uuid(),
  })
  .refine((p) => !p.received || (p.method === "cash" && p.received >= p.amount), { error: "O valor recebido é menor que o pagamento" });
export const roundStatusSchema = z.object({ to: z.enum(ROUND_STATUSES) });
export const reasonSchema = z.object({ reason: z.string().trim().min(3, { error: "Informe o motivo" }).max(200) });
export const callInputSchema = z.object({ kind: z.enum(CALL_KINDS).default("waiter") });

/** Enviado pela central dos botões. Sem `button`, só diz que a central está no ar. */
export const buttonSignalSchema = z.object({
  button: z.string().trim().min(1).max(64).regex(/^[\w:.-]+$/).optional(),
  /** Falso = o botão só informou a pilha. */
  pressed: z.boolean().default(true),
  battery: z.number().int().min(0).max(100).nullish(),
});
export const LOW_BATTERY = 20;
/** Sem sinal da central por este tempo, o painel avisa que os botões podem não funcionar. */
export const BUTTON_HUB_SILENT_MINUTES = 5;

/** Movimento do salão num dia, separado das vendas de entrega. */
export interface DiningSummary {
  tabs: number;
  total: number;
  service: number;
  methods: Record<DiningMethod, number>;
  /** Comandas ainda abertas agora, só no dia de hoje. */
  open: { tabs: number; total: number };
}
