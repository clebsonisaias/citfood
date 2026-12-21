import { describe, expect, it } from "vitest";
import { applyBps, formatBRL } from "../src/money.js";

describe("money", () => {
  it("calcula comissão em bps com arredondamento", () => {
    expect(applyBps(10_000, 1_200)).toBe(1_200); // 12% de R$ 100
    expect(applyBps(999, 1_250)).toBe(125); // 124,875 → 125
    expect(applyBps(0, 1_500)).toBe(0);
  });
  it("rejeita valores não inteiros e bps fora do intervalo", () => {
    expect(() => applyBps(10.5, 100)).toThrow(RangeError);
    expect(() => applyBps(100, -1)).toThrow(RangeError);
    expect(() => applyBps(100, 10_001)).toThrow(RangeError);
  });
  it("formata em reais", () => {
    expect(formatBRL(184230)).toBe("R$ 1.842,30");
  });
});
