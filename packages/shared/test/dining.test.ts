import { describe, expect, it } from "vitest";
import { canCancelItem, canMoveRound, diningSettingsSchema, methodsFor, paymentInputSchema, spotsInputSchema, tabTotals } from "../src/index.js";

describe("salão", () => {
  it("soma a conta com serviço e ignora item cancelado e pagamento estornado", () => {
    const items = [{ total: 1005, cancelled: false }, { total: 5000, cancelled: true }];
    const payments = [{ amount: 500, voided: false }, { amount: 606, voided: true }];
    expect(tabTotals(items, 1000, payments)).toEqual({ subtotal: 1005, service: 101, total: 1106, paid: 500, balance: 606 });
    expect(tabTotals([{ total: 1000, cancelled: true }], 1000, [{ amount: 500, voided: false }]).balance).toBe(-500);
  });

  it("o garçom recebe só o que a loja liberou", () => {
    expect(methodsFor("waiter", [])).toEqual([]);
    expect(methodsFor("waiter", ["pix"])).toEqual(["pix"]);
    expect(methodsFor("cashier", [])).toEqual(["cash", "pix", "card"]);
    expect(methodsFor("owner", [])).toHaveLength(3);
  });

  it("a cozinha só anda para a frente, e item pronto só sai da conta pelo caixa", () => {
    expect(canMoveRound("sent", "ready")).toBe(true);
    expect(canMoveRound("sent", "served")).toBe(true);
    expect(canMoveRound("ready", "sent")).toBe(false);
    expect(canMoveRound("served", "ready")).toBe(false);
    expect(canCancelItem("waiter", "sent")).toBe(true);
    expect(canCancelItem("waiter", "ready")).toBe(false);
    expect(canCancelItem("cashier", "served")).toBe(true);
  });

  it("valida faixas de mesas, formas de pagamento e troco", () => {
    expect(spotsInputSchema.safeParse({ kind: "table", from: 1, to: 20 }).success).toBe(true);
    expect(spotsInputSchema.safeParse({ kind: "table", from: 5, to: 1 }).success).toBe(false);
    expect(spotsInputSchema.safeParse({ kind: "card", from: 1, to: 900 }).success).toBe(false);
    expect(spotsInputSchema.safeParse({ kind: "table", name: " " }).success).toBe(false);
    expect(diningSettingsSchema.parse({ enabled: true, waiterMethods: ["card", "cash", "card"], serviceBps: 0 }).waiterMethods).toEqual(["cash", "card"]);
    const key = "7d0c1f0e-6a35-4c55-9d5e-0f4d1c1a2b3c";
    expect(paymentInputSchema.safeParse({ method: "cash", amount: 900, received: 1000, idempotencyKey: key }).success).toBe(true);
    expect(paymentInputSchema.safeParse({ method: "cash", amount: 900, received: 800, idempotencyKey: key }).success).toBe(false);
    expect(paymentInputSchema.safeParse({ method: "pix", amount: 900, received: 1000, idempotencyKey: key }).success).toBe(false);
  });
});
