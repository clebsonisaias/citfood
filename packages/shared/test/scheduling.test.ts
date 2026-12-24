import { describe, expect, it } from "vitest";
import {
  DEFAULT_LATE_LIMITS,
  createPlanSchema,
  customerCanCancel,
  formatSlot,
  openSlots,
  orderLateness,
  planDays,
  planPrice,
  portionsLeft,
  portionsUsed,
  schedulingSchema,
  slotDay,
  zonedTime,
  type OrderStatus,
  type Scheduling,
} from "../src/index.js";

const SP = "America/Sao_Paulo";
const AC = "America/Rio_Branco";
/** Segunda a sexta, das 11:00 às 13:00, pedidos com 1 hora de antecedência. */
const lunch: Scheduling = { days: [1, 2, 3, 4, 5], from: 660, to: 780, leadMinutes: 60, planDiscount: 10, groups: true };
const iso = (l: Date[]) => l.map((d) => d.toISOString().slice(11, 16));

describe("marmita agendada", () => {
  it("converte o horário da loja, inclusive na virada da semana", () => {
    expect(zonedTime("2026-12-25", 690, SP).toISOString()).toBe("2026-12-25T14:30:00.000Z");
    expect(zonedTime("2026-12-27", 240, AC).toISOString()).toBe("2026-12-27T09:00:00.000Z"); // domingo cedo
    expect(zonedTime("2026-12-26", 1439, SP).toISOString()).toBe("2026-12-27T02:59:00.000Z"); // sábado tarde
  });
  it("oferece só janelas dentro da antecedência e nos dias da loja", () => {
    const at = (t: string) => iso(openSlots(lunch, "2026-12-24", new Date(`2026-12-24T${t}:00Z`), SP));
    expect(at("10:00")).toEqual(["14:00", "14:30", "15:00", "15:30"]);
    expect(at("13:00")).toEqual(["14:00", "14:30", "15:00", "15:30"]);
    expect(at("13:01")).toEqual(["14:30", "15:00", "15:30"]);
    expect(at("15:00")).toEqual([]);
    expect(openSlots(lunch, "2026-12-26", new Date("2026-12-24T10:00:00Z"), SP)).toEqual([]);
  });
  it("só aceita o início exato de uma janela", () => {
    const now = new Date("2026-12-24T10:00:00Z");
    expect(slotDay(lunch, new Date("2026-12-25T14:30:00Z"), now, SP)).toBe("2026-12-25");
    expect(slotDay(lunch, new Date("2026-12-25T14:31:00Z"), now, SP)).toBeNull();
    expect(slotDay(lunch, new Date("2026-12-25T16:00:00Z"), now, SP)).toBeNull();
  });
  it("escreve a janela no fuso da loja", () => {
    expect(formatSlot(new Date("2026-12-25T14:30:00Z"), SP)).toBe("sexta-feira, 25/12, 11:30 às 12:00");
  });
  it("valida a configuração", () => {
    expect(schedulingSchema.parse({ ...lunch, days: [5, 1, 1] }).days).toEqual([1, 5]);
    for (const bad of [{ days: [] }, { to: 680 }, { leadMinutes: 10 }, { planDiscount: 0 }, { from: 60 }])
      expect(schedulingSchema.safeParse({ ...lunch, ...bad }).success).toBe(false);
  });
  it("cliente cancela o agendado aceito só até o prazo", () => {
    const respondBy = new Date("2026-12-25T13:00:00Z");
    const o = (status: OrderStatus, scheduled = true) => ({ status, respondBy, scheduledFor: scheduled ? new Date("2026-12-25T14:00:00Z") : null });
    const before = new Date("2026-12-25T12:59:00Z");
    expect(customerCanCancel(o("ACCEPTED"), before)).toBe(true);
    expect(customerCanCancel(o("ACCEPTED"), respondBy)).toBe(false);
    expect(customerCanCancel(o("ACCEPTED", false), before)).toBe(false);
    expect(customerCanCancel(o("PREPARING"), before)).toBe(false);
    expect(customerCanCancel(o("PLACED"), respondBy)).toBe(true);
  });
  it("atraso conta pela janela, não pelo aceite", () => {
    const slot = new Date("2026-12-25T14:00:00Z");
    const accepted = new Date("2026-12-24T20:00:00Z");
    const late = (status: OrderStatus, now: string, stageSince = accepted) =>
      orderLateness({ status, etaMinutes: 40, acceptedAt: accepted, stageSince, scheduledFor: slot }, DEFAULT_LATE_LIMITS, new Date(`2026-12-25T${now}:00Z`));
    expect(late("ACCEPTED", "13:59")).toBeNull();
    expect(late("READY", "13:59")).toBeNull();
    expect(late("PREPARING", "14:05")).toEqual({ reason: "kitchen", overBy: 5 });
    expect(late("PICKED_UP", "14:10", new Date("2026-12-25T13:50:00Z"))).toBeNull();
    expect(late("PICKED_UP", "14:32", new Date("2026-12-25T13:50:00Z"))).toEqual({ reason: "promise", overBy: 2 });
  });
});

describe("plano semanal", () => {
  it("lista os dias de entrega das próximas duas semanas", () => {
    const days = planDays(lunch, new Date("2026-12-24T16:00:00Z"), SP); // quinta, depois da última janela
    expect(days).toHaveLength(9);
    expect([days[0], days.at(-1)]).toEqual(["2026-12-25", "2027-01-06"]);
  });
  it("calcula o preço com desconto em centavos inteiros", () => {
    expect(planPrice(1800, 10)).toBe(1620);
    expect(planPrice(1999, 15)).toBe(1699);
  });
  it("exige cinco dias diferentes", () => {
    const id = "3f1b8a52-7d0f-4c8e-9a35-0c5f3b1d2e4f";
    const plan = (days: string[]) => createPlanSchema.safeParse({ storeId: id, productId: id, days, minute: 720, expectedPrice: 1 });
    const five = ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-04"];
    expect(plan([...five].reverse()).data?.days).toEqual(five);
    expect(plan(five.slice(1)).success).toBe(false);
    expect(plan([...five.slice(1), five[1]!]).success).toBe(false);
  });
});

describe("porções", () => {
  it("soma por comida e nunca fica negativa", () => {
    const used = portionsUsed([{ quantity: 2, optionIds: ["preto", "frango"] }, { quantity: 1, optionIds: ["preto"] }]);
    expect([...used]).toEqual([["preto", 3], ["frango", 2]]);
    expect([...portionsLeft({ preto: 10, frango: 1 }, used)]).toEqual([["preto", 7], ["frango", 0]]);
  });
});
