import type { DiningSummary } from "./dining.js";
import { DAY_STARTS_AT_HOUR } from "./meal.js";
import { ORDER_STATUSES, type OrderStatus } from "./order-state.js";

/** Pedidos que não viraram venda. */
export const LOST_STATUSES: readonly OrderStatus[] = ["REJECTED", "CANCELLED", "EXPIRED"];
/** Contam como venda desde que chegam à loja, para o resumo servir também no meio do dia. */
export const SOLD_STATUSES: readonly OrderStatus[] = ORDER_STATUSES.filter(
  (s) => s !== "PENDING_PAYMENT" && !LOST_STATUSES.includes(s),
);

export interface HourCount {
  /** Hora do relógio da loja, de 0 a 23. */
  hour: number;
  orders: number;
}

export interface DaySummary {
  day: string;
  /** Dia em andamento no fuso da loja; não há resumo depois dele. */
  today: string;
  orders: number;
  total: number;
  /** Parte do total que é taxa de entrega. */
  deliveryFees: number;
  /** Pedidos do total ainda não entregues. */
  open: { orders: number; total: number };
  /** Recusados e cancelados: fora do total. */
  lost: { orders: number; total: number };
  items: { name: string; quantity: number; total: number }[];
  hours: HourCount[];
  /** null = a loja não atende no salão e não teve comandas no dia. */
  dining: DiningSummary | null;
}

/** Posição da hora no dia da loja, que começa às 4h: 23h vem antes de 1h. */
const position = (hour: number) => (hour - DAY_STARTS_AT_HOUR + 24) % 24;

/** Horas seguidas, da primeira à última com pedido, com zero nas vazias. */
export function fillHours(counts: readonly HourCount[]): HourCount[] {
  if (!counts.length) return [];
  const places = counts.map((c) => position(c.hour));
  const first = Math.min(...places);
  return Array.from({ length: Math.max(...places) - first + 1 }, (_, i) => {
    const hour = (first + i + DAY_STARTS_AT_HOUR) % 24;
    return { hour, orders: counts.find((c) => c.hour === hour)?.orders ?? 0 };
  });
}

/** Horas com mais pedidos; empates aparecem juntos. */
export function peakHours(counts: readonly HourCount[]): number[] {
  const max = Math.max(0, ...counts.map((c) => c.orders));
  return max ? counts.filter((c) => c.orders === max).map((c) => c.hour) : [];
}
