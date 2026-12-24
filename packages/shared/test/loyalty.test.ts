import { describe, expect, it } from "vitest";
import {
  addStamp,
  isStopRequest,
  loyaltyInputSchema,
  menuLine,
  reorderItem,
  rewardDiscount,
  whatsappForms,
  whatsappNumber,
  type PricedProduct,
} from "../src/index.js";

describe("cartão fidelidade", () => {
  it("completa na meta e recomeça; meta reduzida vira prêmio no pedido seguinte", () => {
    const program = { ordersNeeded: 10, reward: 2000 };
    expect(addStamp(8, program)).toEqual({ stamps: 9, earned: false });
    expect(addStamp(9, program)).toEqual({ stamps: 0, earned: true });
    expect(addStamp(7, { ordersNeeded: 5, reward: 2000 })).toEqual({ stamps: 3, earned: true });
  });
  it("desconto nunca passa dos itens", () => {
    expect(rewardDiscount(2000, 5000)).toBe(2000);
    expect(rewardDiscount(2000, 1500)).toBe(1500);
  });
  it("valida meta e prêmio, e aceita desligar", () => {
    expect(loyaltyInputSchema.safeParse({ loyalty: null }).success).toBe(true);
    expect(loyaltyInputSchema.safeParse({ loyalty: { ordersNeeded: 1, reward: 2000 } }).success).toBe(false);
    expect(loyaltyInputSchema.safeParse({ loyalty: { ordersNeeded: 10, reward: 0 } }).success).toBe(false);
  });
});

describe("pedir de novo", () => {
  const product: PricedProduct = {
    id: "p",
    name: "Marmita M",
    price: 2000,
    available: true,
    optionGroups: [
      { id: "g1", name: "Feijão", min: 1, max: 1, options: [{ id: "preto", name: "Preto", price: 0 }] },
      { id: "g2", name: "Proteína", min: 1, max: 2, options: [{ id: "frango", name: "Frango", price: 0 }, { id: "carne", name: "Carne", price: 300 }] },
    ],
  };
  const past = (...names: [string, string][]) => ({
    name: "Marmita M",
    quantity: 2,
    notes: "sem sal",
    options: names.map(([group, name]) => ({ group, name, price: 0 })),
  });

  it("usa os ids e os preços de agora", () => {
    expect(reorderItem(past(["Feijão", "Preto"], ["proteína", "carne "]), product)).toEqual({
      line: { productId: "p", name: "Marmita M", quantity: 2, optionIds: ["preto", "carne"], optionNames: ["Preto", "Carne"], unitPrice: 2300, notes: "sem sal" },
    });
  });
  it("não troca nada por conta própria: diz o que falta", () => {
    expect(reorderItem(past(["Feijão", "Carioca"], ["Proteína", "Carne"]), product)).toEqual({ problem: { name: "Marmita M", missing: ["Carioca"] } });
    expect(reorderItem(past(["Feijão", "Preto"]), product)).toEqual({ problem: { name: "Marmita M", missing: [] } });
    expect(reorderItem(past(), { ...product, available: false })).toEqual({ problem: { name: "Marmita M", missing: [] } });
    expect(reorderItem(past(), undefined)).toEqual({ problem: { name: "Marmita M", missing: [] } });
  });
});

describe("cardápio no WhatsApp", () => {
  it("põe o telefone no formato do WhatsApp e aceita com ou sem nono dígito", () => {
    for (const p of ["98988887777", "+5598988887777", "5598988887777"]) expect(whatsappNumber(p)).toBe("5598988887777");
    expect(whatsappNumber("+351912345678")).toBeNull();
    expect(whatsappForms("559888887777")).toEqual(["5598988887777", "559888887777"]);
    expect(whatsappForms("5598988887777")).toEqual(["5598988887777", "559888887777"]);
  });
  it("monta o cardápio numa linha, só com o que sai, e corta se for longo", () => {
    const o = (id: string, name: string) => ({ id, name, price: 0 });
    const groups = [
      { name: "Feijão", options: [o("a", "Preto"), o("b", "Carioca")] },
      { name: "Salada", options: [o("c", "Alface")] },
      { name: "Proteína", options: [o("d", "Frango\n grelhado"), o("e", "Carne")] },
    ];
    expect(menuLine(groups, new Set(["a", "d", "e"]))).toBe("Feijão: Preto · Proteína: Frango grelhado, Carne");
    expect(menuLine(groups, new Set())).toBe("");
    expect(menuLine(groups, new Set(["a", "d"]), 12)).toBe("Feijão: Pre…");
  });
  it("reconhece o pedido de saída sem confundir com conversa", () => {
    for (const t of ["SAIR", " sair. ", "Parar!", "Parar de receber"]) expect(isStopRequest(t)).toBe(true);
    for (const t of ["", "vai sair que horas?", "quero cancelar o pedido"]) expect(isStopRequest(t)).toBe(false);
  });
});
