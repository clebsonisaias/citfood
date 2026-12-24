import type { MenuOption, OptionGroup } from "./catalog.js";
import type { Cents } from "./money.js";

export interface PricedProduct {
  id: string;
  name: string;
  price: Cents;
  available: boolean;
  optionGroups: OptionGroup[];
}

export interface CartLine {
  productId: string;
  quantity: number;
  optionIds: string[];
  notes?: string | null;
}

export interface PricedLine {
  productId: string;
  name: string;
  quantity: number;
  /** Preço de uma unidade já com adicionais. */
  unitPrice: Cents;
  total: Cents;
  options: { group: string; name: string; price: Cents }[];
  notes: string | null;
}

export type CartErrorCode = "PRODUCT_UNAVAILABLE" | "OPTIONS_INVALID";

export class CartError extends Error {
  constructor(
    readonly code: CartErrorCode,
    readonly productId: string,
  ) {
    super(`${code}: ${productId}`);
    this.name = "CartError";
  }
}

/** Escolhas de um item conferidas contra os grupos (mínimo, máximo, repetição). `null` se inválidas. */
export function resolveOptions(groups: OptionGroup[], optionIds: string[]): { group: string; option: MenuOption }[] | null {
  const wanted = new Set(optionIds);
  if (wanted.size !== optionIds.length) return null;
  const chosen: { group: string; option: MenuOption }[] = [];
  for (const g of groups) {
    const picked = g.options.filter((o) => wanted.has(o.id));
    if (picked.length < g.min || picked.length > g.max) return null;
    chosen.push(...picked.map((option) => ({ group: g.name, option })));
  }
  return chosen.length === wanted.size ? chosen : null;
}

/** Calcula os itens com os preços do cardápio. Nunca usa preço enviado pelo cliente. */
export function priceCart(lines: CartLine[], products: ReadonlyMap<string, PricedProduct>): { lines: PricedLine[]; subtotal: Cents } {
  const priced = lines.map((line): PricedLine => {
    const p = products.get(line.productId);
    if (!p || !p.available) throw new CartError("PRODUCT_UNAVAILABLE", line.productId);
    const chosen = resolveOptions(p.optionGroups, line.optionIds);
    if (!chosen) throw new CartError("OPTIONS_INVALID", line.productId);
    const unitPrice = chosen.reduce((sum, c) => sum + c.option.price, p.price);
    return {
      productId: p.id,
      name: p.name,
      quantity: line.quantity,
      unitPrice,
      total: unitPrice * line.quantity,
      options: chosen.map((c) => ({ group: c.group, name: c.option.name, price: c.option.price })),
      notes: line.notes || null,
    };
  });
  return { lines: priced, subtotal: priced.reduce((sum, l) => sum + l.total, 0) };
}
