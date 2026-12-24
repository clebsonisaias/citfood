import { describe, expect, it } from "vitest";
import { DEFAULT_LATE_LIMITS, orderLateness, type OrderStatus } from "../src/index.js";

const start = new Date("2026-12-24T20:00:00Z");
const min = (n: number) => new Date(start.getTime() + n * 60_000);
const check = (status: OrderStatus, stageSince: number, now: number, etaMinutes = 90) =>
  orderLateness({ status, etaMinutes, acceptedAt: start, stageSince: min(stageSince) }, DEFAULT_LATE_LIMITS, min(now));

describe("atraso do pedido", () => {
  it("avisa no limite da etapa e conta aceite e preparo juntos", () => {
    expect(check("ACCEPTED", 0, 24)).toBeNull();
    expect(check("PREPARING", 20, 25)).toEqual({ reason: "kitchen", overBy: 0 });
    expect(check("READY", 24, 33)).toBeNull();
    expect(check("READY", 24, 37)).toEqual({ reason: "ready", overBy: 3 });
    expect(check("PICKED_UP", 30, 65)).toEqual({ reason: "route", overBy: 5 });
  });
  it("o prazo prometido ao cliente vem primeiro", () => {
    expect(check("PICKED_UP", 40, 47, 45)).toEqual({ reason: "promise", overBy: 2 });
  });
  it("ignora pedido novo e encerrado", () => {
    expect(orderLateness({ status: "PLACED", etaMinutes: 1, acceptedAt: null, stageSince: start }, DEFAULT_LATE_LIMITS, min(60))).toBeNull();
    expect(check("DELIVERED", 0, 300)).toBeNull();
  });
});
