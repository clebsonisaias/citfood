import { and, asc, desc, eq, gte, inArray, isNull, lt, notInArray, sql } from "drizzle-orm";
import { dailyMenus, mealGroups, orderItems, orders, tabItems, tabRounds, type Database, type Tx } from "@citfood/db";
import { DAILY_MENU_DAYS, addDays, menuDay, openSlots, portionsLeft, storeTimeZone, type MealGroup } from "@citfood/shared";
import type { StoreRow } from "./quote.js";

export const today = (store: StoreRow) => menuDay(new Date(), storeTimeZone(store.state));

/** Dias que a loja pode preencher: hoje e os próximos. */
export const editableDays = (store: StoreRow) => {
  const first = today(store);
  return Array.from({ length: DAILY_MENU_DAYS }, (_, i) => addDays(first, i));
};

export const mealGroupsOf = (db: Database | Tx, storeId: string): Promise<MealGroup[]> =>
  db
    .select({ id: mealGroups.id, name: mealGroups.name, options: mealGroups.options })
    .from(mealGroups)
    .where(eq(mealGroups.storeId, storeId))
    .orderBy(asc(mealGroups.createdAt));

/** Pedidos que não gastam porções nem contam para a cozinha. */
export const DEAD = ["REJECTED", "CANCELLED", "EXPIRED"] as const;

/**
 * Porções de cada comida já em pedidos e em comandas do salão, por dia do cardápio. É uma conta sobre os pedidos, e não um contador:
 * recusar ou cancelar devolve as porções sem nenhum passo a mais (D-041).
 */
export async function soldPortions(db: Database | Tx, storeId: string, days: string[]): Promise<Map<string, Map<string, number>>> {
  const food = sql<string>`jsonb_array_elements_text(${orderItems.foodIds})`;
  const each = db
    .select({ day: orders.menuDay, food: food.as("food"), quantity: orderItems.quantity })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(and(eq(orders.storeId, storeId), inArray(orders.menuDay, days), notInArray(orders.status, [...DEAD])))
    .as("each_food");
  const rows = await db
    .select({ day: each.day, food: each.food, n: sql<number>`sum(${each.quantity})::int` })
    .from(each)
    .groupBy(each.day, each.food);
  const tabFood = sql<string>`jsonb_array_elements_text(${tabItems.foodIds})`;
  const eachTab = db
    .select({ day: tabRounds.menuDay, food: tabFood.as("food"), quantity: tabItems.quantity })
    .from(tabItems)
    .innerJoin(tabRounds, eq(tabRounds.id, tabItems.roundId))
    .where(and(eq(tabRounds.storeId, storeId), inArray(tabRounds.menuDay, days), isNull(tabItems.cancelledAt)))
    .as("each_tab_food");
  const inTabs = await db
    .select({ day: eachTab.day, food: eachTab.food, n: sql<number>`sum(${eachTab.quantity})::int` })
    .from(eachTab)
    .groupBy(eachTab.day, eachTab.food);
  const sold = new Map(days.map((d) => [d, new Map<string, number>()]));
  for (const r of [...rows, ...inTabs]) {
    const day = sold.get(r.day!);
    day?.set(r.food, (day.get(r.food) ?? 0) + r.n);
  }
  return sold;
}

/** Grupos da loja e as comidas ainda à venda no dia (hoje, se não informado). As esgotadas já saem da lista. */
export async function dailyMenuOf(db: Database | Tx, store: StoreRow, day = today(store)) {
  const [groups, [row]] = await Promise.all([
    mealGroupsOf(db, store.id),
    db
      .select({ itemIds: dailyMenus.itemIds, portions: dailyMenus.portions })
      .from(dailyMenus)
      .where(and(eq(dailyMenus.storeId, store.id), eq(dailyMenus.day, day))),
  ]);
  const limited = !!row && Object.keys(row.portions).length > 0;
  const left = limited ? portionsLeft(row.portions, (await soldPortions(db, store.id, [day])).get(day)!) : new Map<string, number>();
  return { groups, itemIds: new Set(row?.itemIds.filter((id) => left.get(id) !== 0)), left };
}

/** Quais dos dias já têm cardápio publicado. */
export async function publishedDays(db: Database | Tx, storeId: string, days: string[]): Promise<Set<string>> {
  if (!days.length) return new Set();
  const rows = await db
    .select({ day: dailyMenus.day })
    .from(dailyMenus)
    .where(and(eq(dailyMenus.storeId, storeId), inArray(dailyMenus.day, days)));
  return new Set(rows.map((r) => r.day));
}

/** Dias que o cliente pode agendar agora: com cardápio publicado e alguma janela dentro da antecedência. */
export async function schedulableDays(db: Database | Tx, store: StoreRow, now = new Date()) {
  const { scheduling } = store;
  if (!scheduling) return [];
  const zone = storeTimeZone(store.state);
  const days = editableDays(store)
    .map((day) => ({ day, slots: openSlots(scheduling, day, now, zone) }))
    .filter((d) => d.slots.length > 0);
  const published = await publishedDays(db, store.id, days.map((d) => d.day));
  return days.filter((d) => published.has(d.day));
}

/** Dados da tela do lojista: hoje e os próximos dias, mais o último cardápio já usado, para repetir. */
export async function dailyMenuEditor(db: Database, store: StoreRow) {
  const days = editableDays(store);
  const columns = { day: dailyMenus.day, itemIds: dailyMenus.itemIds, portions: dailyMenus.portions };
  const [groups, saved, [previous], sold] = await Promise.all([
    mealGroupsOf(db, store.id),
    db.select(columns).from(dailyMenus).where(and(eq(dailyMenus.storeId, store.id), gte(dailyMenus.day, days[0]!))),
    db
      .select(columns)
      .from(dailyMenus)
      .where(and(eq(dailyMenus.storeId, store.id), lt(dailyMenus.day, days[0]!)))
      .orderBy(desc(dailyMenus.day))
      .limit(1),
    soldPortions(db, store.id, days),
  ]);
  return {
    groups,
    days: days.map((day) => {
      const menu = saved.find((s) => s.day === day);
      return { day, itemIds: menu?.itemIds ?? [], portions: menu?.portions ?? {}, sold: Object.fromEntries(sold.get(day)!) };
    }),
    previous: previous ?? null,
  };
}
