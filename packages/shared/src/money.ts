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
