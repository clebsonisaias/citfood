import { describe, expect, it } from "vitest";
import { ORDER_STATUSES } from "../src/order-state.js";
import { LOST_STATUSES, SOLD_STATUSES, fillHours, peakHours } from "../src/summary.js";

describe("resumo do dia", () => {
  it("cada situação conta uma vez só: vendido, perdido ou ainda sem pagamento", () => {
    expect([...SOLD_STATUSES, ...LOST_STATUSES, "PENDING_PAYMENT"].sort()).toEqual([...ORDER_STATUSES].sort());
  });

  it("completa as horas vazias e atravessa a meia-noite na ordem do dia da loja", () => {
    expect(fillHours([{ hour: 1, orders: 2 }, { hour: 22, orders: 3 }])).toEqual([
      { hour: 22, orders: 3 },
      { hour: 23, orders: 0 },
      { hour: 0, orders: 0 },
      { hour: 1, orders: 2 },
    ]);
    expect(fillHours([])).toEqual([]);
  });

  it("mostra todos os horários de pico empatados e nenhum quando não houve pedido", () => {
    expect(peakHours([{ hour: 11, orders: 4 }, { hour: 12, orders: 4 }, { hour: 13, orders: 1 }])).toEqual([11, 12]);
    expect(peakHours([])).toEqual([]);
  });
});
