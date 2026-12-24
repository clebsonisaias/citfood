import { describe, expect, it } from "vitest";
import {
  CartError,
  createOrderSchema,
  isValidDocument,
  optionGroupInputSchema,
  phoneSchema,
  priceCart,
  resolveOptions,
  slugify,
  type OptionGroup,
  type PricedProduct,
} from "../src/index.js";

const size: OptionGroup = {
  id: "g1",
  name: "Tamanho",
  min: 1,
  max: 1,
  options: [
    { id: "p", name: "300 ml", price: 0 },
    { id: "g", name: "500 ml", price: 600 },
  ],
};
const extras: OptionGroup = {
  id: "g2",
  name: "Extras",
  min: 0,
  max: 2,
  options: [
    { id: "a", name: "Granola", price: 150 },
    { id: "b", name: "Banana", price: 200 },
    { id: "c", name: "Leite em pó", price: 250 },
  ],
};
const acai: PricedProduct = { id: "acai", name: "Açaí", price: 1500, available: true, optionGroups: [size, extras] };
const menu = new Map([[acai.id, acai]]);

describe("preço da sacola", () => {
  it("soma adicionais por unidade e multiplica pela quantidade", () => {
    const r = priceCart([{ productId: "acai", quantity: 2, optionIds: ["g", "a"] }], menu);
    expect(r.lines[0]).toMatchObject({ unitPrice: 2250, total: 4500 });
    expect(r.subtotal).toBe(4500);
  });
  it("respeita mínimo, máximo, repetição e opção desconhecida", () => {
    expect(resolveOptions([size, extras], [])).toBeNull();
    expect(resolveOptions([size, extras], ["p", "g"])).toBeNull();
    expect(resolveOptions([size, extras], ["p", "a", "b", "c"])).toBeNull();
    expect(resolveOptions([size, extras], ["p", "a", "a"])).toBeNull();
    expect(resolveOptions([size, extras], ["p", "zzz"])).toBeNull();
    expect(resolveOptions([size, extras], ["p", "a", "b"])).toHaveLength(3);
  });
  it("recusa item inexistente ou esgotado", () => {
    expect(() => priceCart([{ productId: "x", quantity: 1, optionIds: [] }], menu)).toThrow(CartError);
    const off = new Map([["acai", { ...acai, available: false }]]);
    expect(() => priceCart([{ productId: "acai", quantity: 1, optionIds: ["p"] }], off)).toThrow("PRODUCT_UNAVAILABLE");
  });
});

describe("validações do catálogo", () => {
  it("confere CPF, CNPJ numérico e CNPJ alfanumérico", () => {
    expect(isValidDocument("529.982.247-25")).toBe(true);
    expect(isValidDocument("529.982.247-24")).toBe(false);
    expect(isValidDocument("11.222.333/0001-81")).toBe(true);
    expect(isValidDocument("11.222.333/0001-80")).toBe(false);
    expect(isValidDocument("12.ABC.345/01DE-35")).toBe(true);
    expect(isValidDocument("00000000000000")).toBe(false);
  });
  it("telefone aceita máscara e guarda dígitos", () => {
    expect(phoneSchema.parse("(98) 99123-4567")).toBe("98991234567");
    expect(phoneSchema.safeParse("1234").success).toBe(false);
  });
  it("slug sem acentos", () => {
    expect(slugify("Açaí do Zé & Cia.")).toBe("acai-do-ze-cia");
    expect(slugify("★")).toBe("loja");
  });
  it("grupo não pode exigir mais do que oferece", () => {
    const g = { name: "Tamanho", min: 2, max: 2, options: [{ name: "P", price: 0 }] };
    expect(optionGroupInputSchema.safeParse(g).success).toBe(false);
  });
  it("pedido não aceita quantidade zero nem sacola vazia", () => {
    const id = "3f1b8a52-7d0f-4c8e-9a35-0c5f3b1d2e4f";
    const base = { storeId: id, addressId: id, phone: "98991234567", expectedTotal: 1, idempotencyKey: id };
    expect(createOrderSchema.safeParse({ ...base, items: [] }).success).toBe(false);
    expect(createOrderSchema.safeParse({ ...base, items: [{ productId: id, quantity: 0 }] }).success).toBe(false);
    expect(createOrderSchema.safeParse({ ...base, items: [{ productId: id, quantity: 1 }] }).success).toBe(true);
  });
});
