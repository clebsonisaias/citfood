import { describe, expect, it } from "vitest";
import { applyBps, formatBRL, parseBRL, toBRLInput } from "../src/money.js";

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

describe("valor digitado", () => {
  it("lê reais no formato brasileiro", () => {
    expect(parseBRL("12,50")).toBe(1250);
    expect(parseBRL("R$ 1.234,5")).toBe(123450);
    expect(parseBRL("10")).toBe(1000);
    expect(parseBRL("0,07")).toBe(7);
  });
  it("não adivinha formatos ambíguos", () => {
    for (const t of ["", "12.50", "1,234", "-5", "abc"]) expect(parseBRL(t)).toBeNull();
  });
  it("ida e volta para o campo", () => {
    for (const v of [0, 7, 1250, 123456]) expect(parseBRL(toBRLInput(v))).toBe(v);
  });
});
