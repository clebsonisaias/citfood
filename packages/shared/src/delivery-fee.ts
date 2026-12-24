import { z } from "zod";
import { centsSchema } from "./catalog.js";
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
  /** Taxa fixa do bairro do cliente; substitui o cálculo por km, mas não a distância máxima. */
  fixedFee?: Cents | null;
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
  if (rule.fixedFee != null) return { available: true, distanceM, fee: assertCents(rule.fixedFee) };
  const extraKm = Math.max(0, Math.ceil(km - rule.baseKm - 1e-9));
  return { available: true, distanceM, fee: rule.baseFee + extraKm * rule.perKmFee };
}

export interface NeighborhoodFee {
  name: string;
  fee: Cents;
}

/** Compara nomes de lugar sem diferenciar acento, maiúscula, pontuação ou espaço a mais. */
const placeKey = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export const neighborhoodFeesSchema = z.object({
  fees: z
    .array(z.object({ name: z.string().trim().min(2, { error: "Informe o nome do bairro" }).max(120), fee: centsSchema }))
    .max(150)
    .refine((l) => l.every((f) => placeKey(f.name)), { error: "Informe o nome do bairro" })
    .refine((l) => new Set(l.map((f) => placeKey(f.name))).size === l.length, { error: "Há um bairro repetido" }),
});

type Place = { neighborhood: string; city: string; state: string };
/** Taxa do bairro do cliente, ou null se a loja não definiu uma. Só vale na cidade da loja: "Centro" existe em todas. */
export function neighborhoodFee(fees: readonly NeighborhoodFee[], store: Omit<Place, "neighborhood">, to: Place): Cents | null {
  if (store.state !== to.state || placeKey(store.city) !== placeKey(to.city)) return null;
  const key = placeKey(to.neighborhood);
  return fees.find((f) => placeKey(f.name) === key)?.fee ?? null;
}
