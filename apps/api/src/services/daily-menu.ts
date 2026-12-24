import { and, asc, desc, eq, gte, lt } from "drizzle-orm";
import { dailyMenus, mealGroups, type Database, type Tx } from "@citfood/db";
import { DAILY_MENU_DAYS, addDays, menuDay, storeTimeZone, type MealGroup } from "@citfood/shared";
import type { StoreRow } from "./quote.js";

const today = (store: StoreRow) => menuDay(new Date(), storeTimeZone(store.state));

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

/** Grupos da loja e os itens que saem hoje. */
export async function dailyMenuOf(db: Database | Tx, store: StoreRow) {
  const [groups, [row]] = await Promise.all([
    mealGroupsOf(db, store.id),
    db
      .select({ itemIds: dailyMenus.itemIds })
      .from(dailyMenus)
      .where(and(eq(dailyMenus.storeId, store.id), eq(dailyMenus.day, today(store)))),
  ]);
  return { groups, itemIds: new Set(row?.itemIds) };
}

/** Dados da tela do lojista: hoje e os próximos dias, mais o último cardápio já usado, para repetir. */
export async function dailyMenuEditor(db: Database, store: StoreRow) {
  const days = editableDays(store);
  const columns = { day: dailyMenus.day, itemIds: dailyMenus.itemIds };
  const [groups, saved, [previous]] = await Promise.all([
    mealGroupsOf(db, store.id),
    db.select(columns).from(dailyMenus).where(and(eq(dailyMenus.storeId, store.id), gte(dailyMenus.day, days[0]!))),
    db
      .select(columns)
      .from(dailyMenus)
      .where(and(eq(dailyMenus.storeId, store.id), lt(dailyMenus.day, days[0]!)))
      .orderBy(desc(dailyMenus.day))
      .limit(1),
  ]);
  return {
    groups,
    days: days.map((day) => ({ day, itemIds: saved.find((s) => s.day === day)?.itemIds ?? [] })),
    previous: previous ?? null,
  };
}
