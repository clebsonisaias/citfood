/** Valores monetários são sempre inteiros em centavos. */
export type Cents = number;

export function assertCents(value: number): Cents {
  if (!Number.isSafeInteger(value)) throw new RangeError(`Valor em centavos inválido: ${value}`);
  return value;
}

/** Aplica uma taxa em pontos-base (1% = 100 bps), arredondando para o centavo mais próximo (meio para cima). */
export function applyBps(amount: Cents, bps: number): Cents {
  assertCents(amount);
  if (!Number.isInteger(bps) || bps < 0 || bps > 10_000) throw new RangeError(`bps inválido: ${bps}`);
  return Math.round((amount * bps) / 10_000);
}

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export function formatBRL(amount: Cents): string {
  // Intl usa espaço não separável; normalizamos para espaço comum.
  return brl.format(assertCents(amount) / 100).replace(/\u00a0/g, " ");
}

/** Lê um valor digitado em reais ("12,50", "R$ 1.234,5", "10") e devolve centavos, ou null se não for um valor. */
export function parseBRL(text: string): Cents | null {
  const s = text.replace(/R\$|\s/g, "");
  if (!/^(\d+|\d{1,3}(\.\d{3})+)(,\d{1,2})?$/.test(s)) return null;
  const [reais, cents = ""] = s.replace(/\./g, "").split(",");
  const value = Number(reais) * 100 + Number(cents.padEnd(2, "0"));
  return Number.isSafeInteger(value) ? value : null;
}

/** Centavos no formato de campo de formulário: 1250 → "12,50". */
export const toBRLInput = (amount: Cents) => (assertCents(amount) / 100).toFixed(2).replace(".", ",");
