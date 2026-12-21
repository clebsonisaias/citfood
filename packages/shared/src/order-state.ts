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

export type Actor = "customer" | "merchant" | "courier" | "admin" | "system";

export const TERMINAL_STATUSES: ReadonlySet<OrderStatus> = new Set(["DELIVERED", "REJECTED", "CANCELLED", "EXPIRED"]);

/** Transições válidas e quem pode executá-las. Admin pode cancelar em qualquer estado não terminal. */
const TRANSITIONS: Record<OrderStatus, Partial<Record<OrderStatus, readonly Actor[]>>> = {
  PENDING_PAYMENT: { PLACED: ["system"], EXPIRED: ["system"], CANCELLED: ["customer", "admin"] },
  PLACED: { ACCEPTED: ["merchant"], REJECTED: ["merchant", "system"], CANCELLED: ["customer", "admin"] },
  ACCEPTED: { PREPARING: ["merchant"], CANCELLED: ["admin"] },
  PREPARING: { READY: ["merchant"], CANCELLED: ["admin"] },
  READY: { PICKED_UP: ["courier", "merchant"], CANCELLED: ["admin"] },
  PICKED_UP: { DELIVERED: ["courier", "admin"], CANCELLED: ["admin"] },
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
