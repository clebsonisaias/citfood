import { z } from "zod";
import { optionListSchema, type MealRule, type MenuOption, type OptionGroup } from "./catalog.js";

/**
 * Marmita montada pelo cliente (D-030). A loja tem grupos de comida ("Feijão", "Proteína") e marca, a cada dia,
 * quais itens saem. Cada marmita diz quantos itens de cada grupo leva. No dia, isso vira grupos de opções comuns,
 * então sacola, preço e pedido funcionam como em qualquer item.
 */
export interface MealGroup {
  id: string;
  name: string;
  options: MenuOption[];
}

export const mealGroupInputSchema = z.object({
  name: z.string().trim().min(1, { error: "Informe o nome do grupo" }).max(60),
  options: optionListSchema,
});

export const dailyMenuInputSchema = z.object({
  itemIds: z.array(z.uuid()).max(400),
  /** Total de porções do dia por comida (D-041); comida ausente = sem limite. Sem o campo, fica o que já estava. */
  portions: z.record(z.uuid(), z.number().int().min(0).max(9999)).optional(),
});
export type Portions = Record<string, number>;

/** Porções que restam por comida limitada: total do dia menos o que já está em pedidos. */
export const portionsLeft = (portions: Portions, sold: ReadonlyMap<string, number>) =>
  new Map(Object.entries(portions).map(([id, total]) => [id, Math.max(0, total - (sold.get(id) ?? 0))]));

/** Porções de cada comida que os itens usam: cada unidade da marmita leva uma porção de cada escolha. */
export function portionsUsed(lines: readonly { quantity: number; optionIds: readonly string[] }[]): Map<string, number> {
  const used = new Map<string, number>();
  for (const l of lines) for (const id of l.optionIds) used.set(id, (used.get(id) ?? 0) + l.quantity);
  return used;
}

/** Até quantos dias à frente a loja pode deixar o cardápio pronto (hoje incluído). */
export const DAILY_MENU_DAYS = 7;
/** O "hoje" do cardápio vira às 4h, para não trocar o cardápio de quem atende depois da meia-noite. */
export const DAY_STARTS_AT_HOUR = 4;

/** Dia do cardápio (AAAA-MM-DD) no fuso da loja. */
export function menuDay(now: Date, timeZone: string): string {
  const shifted = new Date(now.getTime() - DAY_STARTS_AT_HOUR * 3_600_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(shifted);
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

interface MealProduct {
  available: boolean;
  optionGroups: OptionGroup[];
  mealRules: MealRule[];
}

/** Regras que o cardápio do dia não consegue atender: faltam itens para o mínimo. */
export function unmetRules(rules: MealRule[], groups: MealGroup[], itemIds: ReadonlySet<string>) {
  return rules.flatMap((r) => {
    const group = groups.find((g) => g.id === r.groupId);
    const have = group ? servedOptions(r, group, itemIds).length : 0;
    return have < r.min ? [{ group: group?.name ?? "", min: r.min, have }] : [];
  });
}

const servedOptions = (r: MealRule, group: MealGroup, itemIds: ReadonlySet<string>) =>
  group.options.filter((o) => itemIds.has(o.id) && !r.excluded.includes(o.id));

/**
 * Troca as regras da marmita pelos grupos com os itens do dia. Sem cardápio publicado, ou sem itens para o mínimo,
 * a marmita fica indisponível. Grupo opcional sem item no dia some. Itens comuns passam sem mudança.
 */
export function resolveMeal<P extends MealProduct>(product: P, groups: MealGroup[], itemIds: ReadonlySet<string>): P {
  const { mealRules: rules } = product;
  if (rules.length === 0) return product;
  const daily = rules.flatMap((r): OptionGroup[] => {
    const group = groups.find((g) => g.id === r.groupId);
    const options = group ? servedOptions(r, group, itemIds) : [];
    return group && options.length
      ? [{ id: group.id, name: group.name, min: r.min, max: Math.min(r.max, options.length), options }]
      : [];
  });
  const available = product.available && daily.length > 0 && unmetRules(rules, groups, itemIds).length === 0;
  return { ...product, available, optionGroups: [...daily, ...product.optionGroups] };
}
