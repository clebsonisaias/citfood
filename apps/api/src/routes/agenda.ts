import type { FastifyInstance } from "fastify";
import { and, asc, count, eq, gte, inArray, isNull, notInArray } from "drizzle-orm";
import { mealPlans, orderItems, orders, stores, users, type Database } from "@citfood/db";
import { PLAN_DAYS_AHEAD, addDays, schedulingInputSchema } from "@citfood/shared";
import { DEAD, today } from "../services/daily-menu.js";
import { HttpError, parse } from "../services/http.js";
import { ownStoreOf } from "../services/own-store.js";

/** Soma quantidades por chave, na ordem em que aparecem. */
const tally = () => {
  const m = new Map<string, number>();
  return { add: (k: string, n: number) => m.set(k, (m.get(k) ?? 0) + n), list: () => [...m].map(([name, quantity]) => ({ name, quantity })) };
};

/** Encomendas da loja: configuração, quanto preparar em cada dia e planos ativos. */
export async function agendaRoutes(app: FastifyInstance, opts: { db: Database }) {
  const { db } = opts;

  app.put("/merchant/store/scheduling", { preHandler: app.requireUser }, async (req) => {
    const { scheduling } = parse(schedulingInputSchema, req.body);
    const store = await ownStoreOf(db, req);
    await db.update(stores).set({ scheduling, updatedAt: new Date() }).where(eq(stores.id, store.id));
    return { scheduling };
  });

  app.get<{ Querystring: { day?: string } }>("/merchant/agenda", { preHandler: app.requireRole("merchant") }, async (req) => {
    const store = await ownStoreOf(db, req);
    const first = today(store);
    const days = Array.from({ length: PLAN_DAYS_AHEAD }, (_, i) => addDays(first, i));
    const day = req.query.day ?? first;
    if (!days.includes(day)) throw new HttpError(409, "DAY_UNAVAILABLE");
    const alive = and(eq(orders.storeId, store.id), notInArray(orders.status, [...DEAD]));

    const [perDay, rows, plans] = await Promise.all([
      db.select({ day: orders.menuDay, n: count() }).from(orders).where(and(alive, inArray(orders.menuDay, days))).groupBy(orders.menuDay),
      db
        .select({
          orderId: orders.id,
          scheduledFor: orders.scheduledFor,
          name: orderItems.name,
          quantity: orderItems.quantity,
          options: orderItems.options,
        })
        .from(orderItems)
        .innerJoin(orders, eq(orders.id, orderItems.orderId))
        .where(and(alive, eq(orders.menuDay, day)))
        .orderBy(asc(orders.scheduledFor), asc(orders.createdAt), asc(orderItems.position)),
      db
        .select({
          id: mealPlans.id,
          customerName: users.name,
          customerPhone: users.phone,
          productName: mealPlans.productName,
          days: mealPlans.days,
        })
        .from(mealPlans)
        .innerJoin(users, eq(users.id, mealPlans.customerId))
        .where(and(eq(mealPlans.storeId, store.id), isNull(mealPlans.endedAt), gte(mealPlans.lastDay, first)))
        .orderBy(asc(mealPlans.createdAt)),
    ]);
    const made = plans.length
      ? await db
          .select({ planId: orders.planId, day: orders.menuDay })
          .from(orders)
          .where(and(alive, inArray(orders.planId, plans.map((p) => p.id))))
      : [];

    const items = tally();
    const groups = new Map<string, ReturnType<typeof tally>>();
    const slots = new Map<string, { scheduledFor: Date | null; orders: Set<string>; items: number }>();
    for (const r of rows) {
      items.add(r.name, r.quantity);
      for (const o of r.options) {
        if (!groups.has(o.group)) groups.set(o.group, tally());
        groups.get(o.group)!.add(o.name, r.quantity);
      }
      const key = r.scheduledFor?.toISOString() ?? "";
      if (!slots.has(key)) slots.set(key, { scheduledFor: r.scheduledFor, orders: new Set(), items: 0 });
      const slot = slots.get(key)!;
      slot.orders.add(r.orderId);
      slot.items += r.quantity;
    }
    const has = (planId: string, d: string) => made.some((m) => m.planId === planId && m.day === d);
    return {
      day,
      state: store.state,
      days: days.map((d) => ({ day: d, orders: perDay.find((p) => p.day === d)?.n ?? 0 })),
      items: items.list(),
      foods: [...groups].map(([group, t]) => ({ group, items: t.list().sort((a, b) => b.quantity - a.quantity) })),
      slots: [...slots.values()].map((s) => ({ scheduledFor: s.scheduledFor, orders: s.orders.size, items: s.items })),
      /** Clientes de plano com este dia combinado que ainda não montaram a marmita. */
      plansWaiting: plans.filter((p) => p.days.includes(day) && !has(p.id, day)).length,
      plans: plans.map((p) => ({ ...p, made: p.days.filter((d) => has(p.id, d)) })),
    };
  });
}
