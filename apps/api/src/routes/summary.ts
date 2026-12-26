import type { FastifyInstance } from "fastify";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { diningSettings, orderItems, orders, stores, tabPayments, tabs, type Database } from "@citfood/db";
import { DAILY_MENU_DAYS, DAY_STARTS_AT_HOUR, LOST_STATUSES, SOLD_STATUSES, fillHours, menuDay, storeTimeZone, type DaySummary, type DiningMethod } from "@citfood/shared";
import { tabDetails } from "../services/dining.js";
import { HttpError, parse } from "../services/http.js";

const TOP_ITEMS = 10;
const querySchema = z.object({ day: z.iso.date().optional() });

export async function summaryRoutes(app: FastifyInstance, opts: { db: Database }) {
  const { db } = opts;

  /** Vendas de um dia da loja, que vai das 4h às 4h no fuso dela, como o cardápio do dia (D-031). */
  app.get("/merchant/summary", { preHandler: app.requireRole("merchant") }, async (req): Promise<DaySummary> => {
    const query = parse(querySchema, req.query);
    const [store] = await db
      .select({ id: stores.id, state: stores.state })
      .from(stores)
      .where(eq(stores.ownerId, req.user!.id));
    if (!store) throw new HttpError(404, "NO_STORE");
    const zone = storeTimeZone(store.state);
    const today = menuDay(new Date(), zone);
    const day = query.day ?? today;
    if (day > today) throw new HttpError(400, "VALIDATION");

    /** O agendado é venda do dia e da hora da entrega, que é quando o dinheiro entra (D-062). */
    const moment = sql`coalesce(${orders.scheduledFor}, ${orders.createdAt})`;
    const startOf = (plusDays: number) =>
      sql`((${day}::date + ${plusDays}::int + make_interval(hours => ${DAY_STARTS_AT_HOUR}::int)) at time zone ${zone})`;
    const ofDay = and(
      eq(orders.storeId, store.id),
      sql`${moment} >= ${startOf(0)}`,
      sql`${moment} < ${startOf(1)}`,
      // Folga para o índice: agenda-se no máximo para os próximos dias do cardápio.
      sql`${orders.createdAt} >= ${startOf(-DAILY_MENU_DAYS)}`,
    );
    const sold = and(ofDay, inArray(orders.status, [...SOLD_STATUSES]));
    const sum = (column: typeof orders.total | typeof orders.deliveryFee | typeof orderItems.total | typeof orderItems.quantity) =>
      sql<number>`coalesce(sum(${column}), 0)`.mapWith(Number);
    const count = sql<number>`count(*)`.mapWith(Number);
    // O fuso entra como texto fixo (vem de uma lista nossa) para o GROUP BY reconhecer a mesma expressão.
    const hour = sql<number>`extract(hour from ${moment} at time zone ${sql.raw(`'${zone}'`)})`.mapWith(Number);

    const [byStatus, items, hours] = await Promise.all([
      db
        .select({ status: orders.status, orders: count, total: sum(orders.total), fees: sum(orders.deliveryFee) })
        .from(orders)
        .where(ofDay)
        .groupBy(orders.status),
      db
        .select({ name: orderItems.name, quantity: sum(orderItems.quantity), total: sum(orderItems.total) })
        .from(orderItems)
        .innerJoin(orders, eq(orders.id, orderItems.orderId))
        .where(sold)
        .groupBy(orderItems.name)
        .orderBy(desc(sum(orderItems.quantity)), desc(sum(orderItems.total)), orderItems.name)
        .limit(TOP_ITEMS),
      db.select({ hour, orders: count }).from(orders).where(sold).groupBy(hour),
    ]);

    // O salão conta no dia em que a comanda foi paga e fica separado: não tem entrega nem comissão (D-070).
    const closed = and(
      eq(tabs.storeId, store.id),
      eq(tabs.status, "closed"),
      sql`${tabs.closedAt} >= ${startOf(0)}`,
      sql`${tabs.closedAt} < ${startOf(1)}`,
    );
    const [[room], paid, openTabs, [settings]] = await Promise.all([
      db
        .select({
          tabs: sql<number>`count(*) filter (where ${tabs.subtotal} > 0)`.mapWith(Number),
          total: sql<number>`coalesce(sum(${tabs.subtotal} + ${tabs.service}), 0)`.mapWith(Number),
          service: sql<number>`coalesce(sum(${tabs.service}), 0)`.mapWith(Number),
        })
        .from(tabs)
        .where(closed),
      db
        .select({ method: tabPayments.method, total: sql<number>`sum(${tabPayments.amount})`.mapWith(Number) })
        .from(tabPayments)
        .innerJoin(tabs, eq(tabs.id, tabPayments.tabId))
        .where(and(closed, isNull(tabPayments.voidedAt)))
        .groupBy(tabPayments.method),
      day === today
        ? db.select().from(tabs).where(and(eq(tabs.storeId, store.id), eq(tabs.status, "open")))
        : Promise.resolve([]),
      db.select({ enabled: diningSettings.enabled }).from(diningSettings).where(eq(diningSettings.storeId, store.id)),
    ]);
    const openDetails = await tabDetails(db, openTabs);
    const paidIn = (m: DiningMethod) => paid.find((p) => p.method === m)?.total ?? 0;
    const dining =
      settings?.enabled || room!.tabs > 0
        ? {
            ...room!,
            methods: { cash: paidIn("cash"), pix: paidIn("pix"), card: paidIn("card") },
            open: { tabs: openDetails.length, total: openDetails.reduce((n, t) => n + t.totals.total, 0) },
          }
        : null;

    const add = (rows: typeof byStatus) => ({
      orders: rows.reduce((n, r) => n + r.orders, 0),
      total: rows.reduce((n, r) => n + r.total, 0),
    });
    const soldRows = byStatus.filter((r) => SOLD_STATUSES.includes(r.status));
    return {
      day,
      today,
      ...add(soldRows),
      deliveryFees: soldRows.reduce((n, r) => n + r.fees, 0),
      open: add(soldRows.filter((r) => r.status !== "DELIVERED")),
      lost: add(byStatus.filter((r) => LOST_STATUSES.includes(r.status))),
      items,
      hours: fillHours(hours),
      dining,
    };
  });
}
