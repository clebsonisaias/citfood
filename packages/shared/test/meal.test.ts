import { describe, expect, it } from "vitest";
import {
  addDays,
  mealRulesSchema,
  menuDay,
  priceCart,
  resolveMeal,
  unmetRules,
  type MealGroup,
  type MealRule,
} from "../src/index.js";

const beans: MealGroup = {
  id: "feijao",
  name: "Feijão",
  options: [
    { id: "preto", name: "Feijão preto", price: 0 },
    { id: "carioca", name: "Feijão carioca", price: 0 },
    { id: "branco", name: "Feijão branco", price: 0 },
  ],
};
const protein: MealGroup = {
  id: "proteina",
  name: "Proteína",
  options: [
    { id: "frango", name: "Frango", price: 0 },
    { id: "bife", name: "Bife", price: 300 },
    { id: "peixe", name: "Peixe", price: 500 },
  ],
};
const groups = [beans, protein];
const rule = (groupId: string, min: number, max: number, excluded: string[] = []): MealRule => ({ groupId, min, max, excluded });
const meal = (...mealRules: MealRule[]) => ({ id: "m", name: "Marmita", price: 1800, available: true, optionGroups: [], mealRules });
const ids = (p: { optionGroups: { options: { id: string }[] }[] }) => p.optionGroups.map((g) => g.options.map((o) => o.id));

describe("marmita com cardápio do dia", () => {
  it("mostra só o que sai no dia", () => {
    const p = meal(rule("feijao", 1, 1), rule("proteina", 1, 1));
    expect(ids(resolveMeal(p, groups, new Set(["preto", "carioca", "branco", "frango"])))[0]).toEqual(["preto", "carioca", "branco"]);
    expect(ids(resolveMeal(p, groups, new Set(["carioca", "branco", "frango"])))[0]).toEqual(["carioca", "branco"]);
  });
  it("cada marmita tem seu limite e o que não leva", () => {
    const today = new Set(["carioca", "frango", "bife", "peixe"]);
    const small = resolveMeal(meal(rule("proteina", 1, 1, ["peixe"])), groups, today);
    const big = resolveMeal(meal(rule("proteina", 2, 2)), groups, today);
    const price = (p: typeof small, optionIds: string[]) =>
      priceCart([{ productId: "m", quantity: 1, optionIds }], new Map([["m", p]])).subtotal;
    expect(price(small, ["bife"])).toBe(2100);
    expect(() => price(small, ["peixe"])).toThrow("OPTIONS_INVALID");
    expect(() => price(small, ["frango", "bife"])).toThrow("OPTIONS_INVALID");
    expect(price(big, ["bife", "peixe"])).toBe(2600);
    expect(() => price(big, ["bife"])).toThrow("OPTIONS_INVALID");
  });
  it("fica indisponível sem cardápio ou sem itens para o mínimo", () => {
    const p = meal(rule("feijao", 0, 1), rule("proteina", 2, 2));
    expect(resolveMeal(p, groups, new Set()).available).toBe(false);
    expect(resolveMeal(p, groups, new Set(["preto", "bife"])).available).toBe(false);
    expect(unmetRules(p.mealRules, groups, new Set(["bife"]))).toEqual([{ group: "Proteína", min: 2, have: 1 }]);
    expect(resolveMeal({ ...p, available: false }, groups, new Set(["bife", "peixe"])).available).toBe(false);
    expect(resolveMeal(meal(rule("feijao", 0, 1)), groups, new Set()).available).toBe(false);
  });
  it("some com grupo opcional vazio, ajusta o máximo e mantém os adicionais do item", () => {
    const extra = { id: "x", name: "Extras", min: 0, max: 1, options: [{ id: "ovo", name: "Ovo", price: 200 }] };
    const r = resolveMeal({ ...meal(rule("feijao", 0, 1), rule("proteina", 1, 3)), optionGroups: [extra] }, groups, new Set(["frango", "bife"]));
    expect(r.available).toBe(true);
    expect(r.optionGroups.map((g) => [g.name, g.max])).toEqual([["Proteína", 2], ["Extras", 1]]);
  });
  it("não muda itens comuns", () => {
    const p = meal();
    expect(resolveMeal(p, groups, new Set())).toBe(p);
  });
  it("recusa grupo repetido e mínimo maior que o máximo", () => {
    const groupId = "3f1b8a52-7d0f-4c8e-9a35-0c5f3b1d2e4f";
    expect(mealRulesSchema.safeParse([{ groupId, min: 1, max: 1 }]).success).toBe(true);
    expect(mealRulesSchema.safeParse([{ groupId, min: 2, max: 1 }]).success).toBe(false);
    expect(mealRulesSchema.safeParse([{ groupId, min: 1, max: 1 }, { groupId, min: 1, max: 1 }]).success).toBe(false);
  });
  it("o dia vira às 4h no fuso da loja", () => {
    expect(menuDay(new Date("2026-12-25T06:59:00Z"), "America/Sao_Paulo")).toBe("2026-12-24"); // 3h59
    expect(menuDay(new Date("2026-12-25T07:00:00Z"), "America/Sao_Paulo")).toBe("2026-12-25"); // 4h
    expect(menuDay(new Date("2026-12-25T07:00:00Z"), "America/Manaus")).toBe("2026-12-24");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});
