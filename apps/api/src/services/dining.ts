import type { FastifyRequest } from "fastify";
import { and, asc, eq, inArray } from "drizzle-orm";
import {
  DINING_TOPIC,
  diningSettings,
  diningStaff,
  outbox,
  stores,
  tabItems,
  tabPayments,
  tabRounds,
  tabs,
  type Database,
  type DiningEventPayload,
  type Tx,
} from "@citfood/db";
import { tabTotals, type DiningRole } from "@citfood/shared";
import { HttpError, parseId } from "./http.js";
import type { StoreRow } from "./quote.js";

export type TabRow = typeof tabs.$inferSelect;
export type DiningSettingsRow = typeof diningSettings.$inferSelect;

/** Avisa as telas do salão, na mesma transação da mudança. */
export async function recordDining(tx: Tx, storeId: string) {
  const payload: DiningEventPayload = { storeId };
  await tx.insert(outbox).values({ topic: DINING_TOPIC, payload: JSON.stringify(payload) });
}

export interface DiningAccess {
  store: StoreRow;
  settings: DiningSettingsRow;
  role: DiningRole;
  userId: string;
  name: string;
}

/** Quem está pedindo e o que pode fazer nesta loja. Para quem não é da equipe, a loja não existe. */
export async function diningAccess(db: Database, req: FastifyRequest<{ Params: { storeId: string } }>): Promise<DiningAccess> {
  const user = req.user!;
  const storeId = parseId(req.params.storeId);
  const [row] = await db
    .select({ store: stores, settings: diningSettings, staff: { name: diningStaff.name, role: diningStaff.role } })
    .from(stores)
    .leftJoin(diningSettings, eq(diningSettings.storeId, stores.id))
    .leftJoin(diningStaff, and(eq(diningStaff.storeId, stores.id), eq(diningStaff.userId, user.id)))
    .where(eq(stores.id, storeId));
  const owner = row?.store.ownerId === user.id && user.roles.includes("merchant");
  if (!row || (!owner && !row.staff)) throw new HttpError(404, "NOT_FOUND");
  if (!row.settings?.enabled) throw new HttpError(409, "DINING_OFF");
  return {
    store: row.store,
    settings: row.settings,
    role: owner ? "owner" : row.staff!.role,
    userId: user.id,
    name: owner ? user.name : row.staff!.name,
  };
}

/** Trava a comanda, para dois aparelhos não receberem ou lançarem ao mesmo tempo. */
export async function lockTab(tx: Tx, storeId: string, rawId: string): Promise<TabRow> {
  const [tab] = await tx
    .select()
    .from(tabs)
    .where(and(eq(tabs.id, parseId(rawId)), eq(tabs.storeId, storeId)))
    .for("update");
  if (!tab) throw new HttpError(404, "NOT_FOUND");
  return tab;
}

export function assertOpen(tab: TabRow) {
  if (tab.status !== "open") throw new HttpError(409, "TAB_CLOSED");
}

/** Envios, itens e pagamentos de várias comandas, com os totais de cada uma. */
export async function tabDetails(db: Database | Tx, list: TabRow[]) {
  if (!list.length) return [];
  const ids = list.map((t) => t.id);
  const rounds = await db.select().from(tabRounds).where(inArray(tabRounds.tabId, ids)).orderBy(asc(tabRounds.createdAt));
  const items = rounds.length
    ? await db.select().from(tabItems).where(inArray(tabItems.roundId, rounds.map((r) => r.id))).orderBy(asc(tabItems.position))
    : [];
  const payments = await db.select().from(tabPayments).where(inArray(tabPayments.tabId, ids)).orderBy(asc(tabPayments.createdAt));
  return list.map((tab) => {
    const own = rounds.filter((r) => r.tabId === tab.id);
    const roundIds = new Set(own.map((r) => r.id));
    const paid = payments.filter((p) => p.tabId === tab.id);
    return {
      tab,
      rounds: own.map((r) => ({ ...r, items: items.filter((i) => i.roundId === r.id) })),
      payments: paid,
      totals: tabTotals(
        items.filter((i) => roundIds.has(i.roundId)).map((i) => ({ total: i.total, cancelled: !!i.cancelledAt })),
        tab.serviceBps,
        paid.map((p) => ({ amount: p.amount, voided: !!p.voidedAt })),
      ),
    };
  });
}

type Detail = Awaited<ReturnType<typeof tabDetails>>[number];

export const itemView = (i: Detail["rounds"][number]["items"][number]) => ({
  id: i.id,
  name: i.name,
  quantity: i.quantity,
  unitPrice: i.unitPrice,
  total: i.total,
  options: i.options,
  notes: i.notes,
  cancelled: i.cancelledAt ? { by: i.cancelledByName, reason: i.cancelReason } : null,
});

export const tabView = ({ tab, rounds, payments, totals }: Detail) => ({
  id: tab.id,
  spot: { id: tab.spotId, kind: tab.spotKind, name: tab.spotName },
  note: tab.note,
  status: tab.status,
  serviceBps: tab.serviceBps,
  billRequestedAt: tab.billRequestedAt,
  openedByName: tab.openedByName,
  createdAt: tab.createdAt,
  closedAt: tab.closedAt,
  totals,
  rounds: rounds.map((r) => ({ id: r.id, status: r.status, sentByName: r.sentByName, createdAt: r.createdAt, items: r.items.map(itemView) })),
  payments: payments.map((p) => ({
    id: p.id,
    method: p.method,
    amount: p.amount,
    received: p.received,
    takenByName: p.takenByName,
    createdAt: p.createdAt,
    voided: p.voidedAt ? { by: p.voidedByName, reason: p.voidReason } : null,
  })),
});

/** Fecha a conta quando não falta nada, gravando os totais daquele momento. */
export async function closeTab(tx: Tx, tab: TabRow, userId: string) {
  const [d] = await tabDetails(tx, [tab]);
  const { totals } = d!;
  if (totals.balance > 0) throw new HttpError(409, "TAB_UNPAID", { balance: totals.balance });
  if (totals.balance < 0) throw new HttpError(409, "TAB_OVERPAID", { over: -totals.balance });
  await tx
    .update(tabs)
    .set({ status: "closed", closedAt: new Date(), closedBy: userId, subtotal: totals.subtotal, service: totals.service })
    .where(eq(tabs.id, tab.id));
  // Pago e encerrado: nada mais espera na cozinha.
  await tx.update(tabRounds).set({ status: "served", updatedAt: new Date() }).where(and(eq(tabRounds.tabId, tab.id), eq(tabRounds.status, "ready")));
}
