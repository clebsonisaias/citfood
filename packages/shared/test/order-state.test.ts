import { describe, expect, it } from "vitest";
import {
  ORDER_STATUSES,
  TERMINAL_STATUSES,
  assertTransition,
  canTransition,
  nextStatuses,
  InvalidTransitionError,
} from "../src/order-state.js";

describe("máquina de estados do pedido", () => {
  it("fluxo feliz completo", () => {
    expect(canTransition("PENDING_PAYMENT", "PLACED", "system")).toBe(true);
    expect(canTransition("PLACED", "ACCEPTED", "merchant")).toBe(true);
    expect(canTransition("ACCEPTED", "PREPARING", "merchant")).toBe(true);
    expect(canTransition("PREPARING", "READY", "merchant")).toBe(true);
    expect(canTransition("READY", "PICKED_UP", "courier")).toBe(true);
    expect(canTransition("PICKED_UP", "DELIVERED", "courier")).toBe(true);
  });
  it("cliente só cancela antes da loja aceitar", () => {
    expect(canTransition("PLACED", "CANCELLED", "customer")).toBe(true);
    expect(canTransition("ACCEPTED", "CANCELLED", "customer")).toBe(false);
  });
  it("loja confirma a entrega (sem app do entregador), mas só depois de sair", () => {
    expect(canTransition("PICKED_UP", "DELIVERED", "merchant")).toBe(true);
    expect(canTransition("READY", "DELIVERED", "merchant")).toBe(false);
  });
  it("loja não aceita pedido não pago", () => {
    expect(canTransition("PENDING_PAYMENT", "ACCEPTED", "merchant")).toBe(false);
  });
  it("estados terminais não têm saída", () => {
    for (const s of TERMINAL_STATUSES) {
      for (const to of ORDER_STATUSES) {
        for (const a of ["customer", "merchant", "courier", "admin", "system"] as const) {
          expect(canTransition(s, to, a)).toBe(false);
        }
      }
    }
  });
  it("admin pode cancelar qualquer estado não terminal", () => {
    for (const s of ORDER_STATUSES.filter((x) => !TERMINAL_STATUSES.has(x))) {
      expect(canTransition(s, "CANCELLED", "admin")).toBe(true);
    }
  });
  it("lista próximos estados por ator e lança erro tipado", () => {
    expect(nextStatuses("PLACED", "merchant").sort()).toEqual(["ACCEPTED", "REJECTED"]);
    expect(() => assertTransition("DELIVERED", "PLACED", "admin")).toThrow(InvalidTransitionError);
  });
});
