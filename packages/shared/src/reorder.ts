import type { MenuOption } from "./catalog.js";
import { resolveOptions, type PricedLine, type PricedProduct } from "./pricing.js";

export type PastItem = Pick<PricedLine, "name" | "quantity" | "options" | "notes">;

export interface ReorderLine {
  productId: string;
  name: string;
  quantity: number;
  optionIds: string[];
  optionNames: string[];
  unitPrice: number;
  notes: string;
}

/** Item que não dá para repetir igual: saiu do cardápio, ou alguma escolha não existe ou não sai hoje. */
export interface ReorderProblem {
  name: string;
  /** Escolhas que faltam; vazio = o item inteiro está indisponível ou mudou de regra. */
  missing: string[];
}

const plain = (s: string) => s.trim().toLowerCase();

/**
 * Remonta um item antigo com o cardápio de agora. O pedido guarda nomes, não ids, então as escolhas são achadas
 * pelo nome do grupo e da opção. Nada é trocado por conta própria: se falta algo, o item volta como problema.
 */
export function reorderItem(item: PastItem, product: PricedProduct | undefined): { line: ReorderLine } | { problem: ReorderProblem } {
  if (!product?.available) return { problem: { name: item.name, missing: [] } };
  const missing: string[] = [];
  const picked = new Set<string>();
  for (const old of item.options) {
    const found: MenuOption | undefined = product.optionGroups
      .filter((g) => plain(g.name) === plain(old.group))
      .flatMap((g) => g.options)
      .find((o) => plain(o.name) === plain(old.name) && !picked.has(o.id));
    if (found) picked.add(found.id);
    else missing.push(old.name);
  }
  const chosen = missing.length ? null : resolveOptions(product.optionGroups, [...picked]);
  if (!chosen) return { problem: { name: item.name, missing } };
  return {
    line: {
      productId: product.id,
      name: product.name,
      quantity: item.quantity,
      optionIds: chosen.map((c) => c.option.id),
      optionNames: chosen.map((c) => c.option.name),
      unitPrice: chosen.reduce((sum, c) => sum + c.option.price, product.price),
      notes: item.notes ?? "",
    },
  };
}
