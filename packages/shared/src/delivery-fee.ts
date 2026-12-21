import { assertCents, type Cents } from "./money.js";

/**
 * Regra de taxa de entrega de uma loja.
 * - Até `baseKm`: cobra `baseFee`.
 * - Acima: soma `perKmFee` por km (ou fração) excedente.
 * - Acima de `maxKm`: fora da área.
 */
export interface DeliveryFeeRule {
  baseKm: number;
  baseFee: Cents;
  perKmFee: Cents;
  maxKm: number;
  /** Fator de rota sobre a linha reta (ruas não são retas). Padrão 1,3. */
  routeFactor?: number;
}

export type DeliveryQuote =
  | { available: true; distanceM: number; fee: Cents }
  | { available: false; distanceM: number; reason: "OUT_OF_RANGE" };

export function quoteDeliveryFee(straightLineM: number, rule: DeliveryFeeRule): DeliveryQuote {
  if (!(straightLineM >= 0)) throw new RangeError("Distância inválida");
  assertCents(rule.baseFee);
  assertCents(rule.perKmFee);
  const distanceM = Math.round(straightLineM * (rule.routeFactor ?? 1.3));
  const km = distanceM / 1000;
  if (km > rule.maxKm) return { available: false, distanceM, reason: "OUT_OF_RANGE" };
  const extraKm = Math.max(0, Math.ceil(km - rule.baseKm - 1e-9));
  return { available: true, distanceM, fee: rule.baseFee + extraKm * rule.perKmFee };
}
