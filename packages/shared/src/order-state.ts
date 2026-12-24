export const ORDER_STATUSES = [
  "PENDING_PAYMENT",
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "READY",
  "PICKED_UP",
  "DELIVERED",
  "REJECTED",
  "CANCELLED",
  "EXPIRED",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Tempo que a loja tem para responder a um pedido novo antes da recusa automática. */
export const MERCHANT_RESPONSE_MINUTES = 8;

export type Actor = "customer" | "merchant" | "courier" | "admin" | "system";

export const TERMINAL_STATUSES: ReadonlySet<OrderStatus> = new Set(["DELIVERED", "REJECTED", "CANCELLED", "EXPIRED"]);

/** Transições válidas e quem pode executá-las. Admin pode cancelar em qualquer estado não terminal. */
const TRANSITIONS: Record<OrderStatus, Partial<Record<OrderStatus, readonly Actor[]>>> = {
  PENDING_PAYMENT: { PLACED: ["system"], EXPIRED: ["system"], CANCELLED: ["customer", "admin"] },
  PLACED: { ACCEPTED: ["merchant"], REJECTED: ["merchant", "system"], CANCELLED: ["customer", "admin"] },
  ACCEPTED: { PREPARING: ["merchant"], CANCELLED: ["admin"] },
  PREPARING: { READY: ["merchant"], CANCELLED: ["admin"] },
  READY: { PICKED_UP: ["courier", "merchant"], CANCELLED: ["admin"] },
  // Sem app do entregador (D-014), a própria loja confirma a entrega.
  PICKED_UP: { DELIVERED: ["courier", "merchant", "admin"], CANCELLED: ["admin"] },
  DELIVERED: {},
  REJECTED: {},
  CANCELLED: {},
  EXPIRED: {},
};

export function canTransition(from: OrderStatus, to: OrderStatus, actor: Actor): boolean {
  return TRANSITIONS[from][to]?.includes(actor) ?? false;
}

export function nextStatuses(from: OrderStatus, actor: Actor): OrderStatus[] {
  return (Object.entries(TRANSITIONS[from]) as [OrderStatus, readonly Actor[]][])
    .filter(([, actors]) => actors.includes(actor))
    .map(([to]) => to);
}

export class InvalidTransitionError extends Error {
  constructor(
    readonly from: OrderStatus,
    readonly to: OrderStatus,
    readonly actor: Actor,
  ) {
    super(`Transição inválida: ${from} → ${to} por ${actor}`);
    this.name = "InvalidTransitionError";
  }
}

export function assertTransition(from: OrderStatus, to: OrderStatus, actor: Actor): void {
  if (!canTransition(from, to, actor)) throw new InvalidTransitionError(from, to, actor);
}

/**
 * O cliente cancela sozinho até o aceite. Um pedido agendado (D-040) pode ser cancelado mesmo aceito, até o prazo
 * da loja (`respondBy`), porque o preparo ainda não começou.
 */
export const customerCanCancel = (o: { status: OrderStatus; scheduledFor: Date | null; respondBy: Date }, now: Date) =>
  canTransition(o.status, "CANCELLED", "customer") || (o.status === "ACCEPTED" && !!o.scheduledFor && now < o.respondBy);
