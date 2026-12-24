import { z } from "zod";
import type { OrderStatus } from "./order-state.js";
import { slotEnd } from "./scheduling.js";

const minutes = z.number().int().min(1).max(240);
export const lateLimitsSchema = z.object({ kitchen: minutes, ready: minutes, route: minutes });
/** Tempo máximo, em minutos, em cada etapa do quadro. */
export type LateLimits = z.infer<typeof lateLimitsSchema>;
export const DEFAULT_LATE_LIMITS: LateLimits = { kitchen: 25, ready: 10, route: 30 };

const STAGE: Partial<Record<OrderStatus, keyof LateLimits>> = {
  ACCEPTED: "kitchen",
  PREPARING: "kitchen",
  READY: "ready",
  PICKED_UP: "route",
};

export type LateReason = keyof LateLimits | "promise";
export interface Lateness {
  reason: LateReason;
  /** Minutos completos além do limite. */
  overBy: number;
}

/**
 * Atraso de um pedido em andamento. O prazo prometido ao cliente (aceite + tempo da loja) vem antes do limite da etapa.
 * Pedido novo não entra: ele já tem a contagem para a recusa automática. Pedido agendado conta pela janela
 * escolhida: preparar antes não é atraso, e ainda estar na cozinha quando ela começa é.
 */
export function orderLateness(
  o: { status: OrderStatus; etaMinutes: number; acceptedAt: Date | null; stageSince: Date; scheduledFor?: Date | null },
  limits: LateLimits,
  now: Date,
): Lateness | null {
  const stage = STAGE[o.status];
  if (!stage) return null;
  const over = (since: Date, limit: number) => (now.getTime() - since.getTime()) / 60_000 - limit;
  if (o.scheduledFor) {
    const window = over(slotEnd(o.scheduledFor), 0);
    if (window >= 0) return { reason: "promise", overBy: Math.floor(window) };
    if (stage !== "route") {
      const start = over(o.scheduledFor, 0);
      return start >= 0 ? { reason: stage, overBy: Math.floor(start) } : null;
    }
    const route = over(o.stageSince, limits.route);
    return route >= 0 ? { reason: "route", overBy: Math.floor(route) } : null;
  }
  const promise = o.acceptedAt ? over(o.acceptedAt, o.etaMinutes) : -1;
  if (promise >= 0) return { reason: "promise", overBy: Math.floor(promise) };
  // Aceitar e começar o preparo contam juntos: o relógio da cozinha não recomeça.
  const inStage = over(stage === "kitchen" && o.acceptedAt ? o.acceptedAt : o.stageSince, limits[stage]);
  return inStage >= 0 ? { reason: stage, overBy: Math.floor(inStage) } : null;
}
