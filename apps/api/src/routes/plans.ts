import type { FastifyInstance } from "fastify";
import { and, desc, eq, gte, inArray, isNull, notInArray } from "drizzle-orm";
import { mealPlans, orders, products, stores, users, type Database } from "@citfood/db";
import { createPlanSchema, openSlots, planDays, planPrice, storeTimeZone, zonedTime } from "@citfood/shared";
import { DEAD, publishedDays, today } from "../services/daily-menu.js";
import { HttpError, parse, parseId } from "../services/http.js";
import type { StoreRow } from "../services/quote.js";

type PlanRow = typeof mealPlans.$inferSelect;

/** Situação de cada dia do plano. "waiting" = o cardápio desse dia ainda não saiu. */
async function planView(db: Database, plan: PlanRow, store: StoreRow) {
  const zone = storeTimeZone(store.state);
  const now = new Date();
  const [placed, published] = await Promise.all([
    db
      .select({ id: orders.id, number: orders.number, status: orders.status, day: orders.menuDay })
      .from(orders)
      .where(and(eq(orders.planId, plan.id), notInArray(orders.status, [...DEAD]))),
    publishedDays(db, store.id, plan.days),
  ]);
  const first = today(store);
  return {
    id: plan.id,
    productId: plan.productId,
    productName: plan.productName,
    unitPrice: plan.unitPrice,
    fullPrice: plan.fullPrice,
    minute: plan.minute,
    active: !plan.endedAt && plan.lastDay >= first,
    ended: !!plan.endedAt,
    store: { id: store.id, slug: store.slug, name: store.name, state: store.state },
    days: plan.days.map((day) => {
      const order = placed.find((o) => o.day === day);
      if (order) return { day, state: "ordered" as const, order: { id: order.id, number: order.number, status: order.status }, slots: [] };
      const slots = store.scheduling ? openSlots(store.scheduling, day, now, zone) : [];
      const state = plan.endedAt
        ? ("ended" as const)
        : day < first || (store.scheduling && !slots.length)
          ? ("missed" as const)
          : slots.length && published.has(day) && plan.productId && store.status === "active"
            ? ("open" as const)
            : ("waiting" as const);
      return { day, state, order: null, slots: state === "open" ? slots : [] };
    }),
  };
}

export async function planRoutes(app: FastifyInstance, opts: { db: Database }) {
  const { db } = opts;
  const auth = { preHandler: app.requireUser };

  app.post("/plans", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } }, preHandler: app.requireUser }, async (req, reply) => {
    const input = parse(createPlanSchema, req.body);
    const [store] = await db.select().from(stores).where(and(eq(stores.id, input.storeId), eq(stores.status, "active")));
    if (!store) throw new HttpError(404, "STORE_NOT_FOUND");
    const { scheduling } = store;
    if (!scheduling?.planDiscount) throw new HttpError(409, "PLAN_OFF");
    const [product] = await db
      .select()
      .from(products)
      .where(and(eq(products.id, input.productId), eq(products.storeId, store.id)));
    if (!product?.available || !product.mealRules.length) throw new HttpError(409, "PRODUCT_UNAVAILABLE");

    const zone = storeTimeZone(store.state);
    const now = new Date();
    const allowed = new Set(planDays(scheduling, now, zone));
    const fits = (day: string) =>
      allowed.has(day) && openSlots(scheduling, day, now, zone).some((s) => s.getTime() === zonedTime(day, input.minute, zone).getTime());
    if (!input.days.every(fits)) throw new HttpError(409, "SLOT_UNAVAILABLE");
    const unitPrice = planPrice(product.price, scheduling.planDiscount);
    if (unitPrice !== input.expectedPrice) throw new HttpError(409, "PRICE_CHANGED", { unitPrice });

    const plan = await db.transaction(async (tx) => {
      await tx.select({ id: users.id }).from(users).where(eq(users.id, req.user!.id)).for("update");
      const active = and(
        eq(mealPlans.customerId, req.user!.id),
        eq(mealPlans.storeId, store.id),
        isNull(mealPlans.endedAt),
        gte(mealPlans.lastDay, today(store)),
      );
      if (await tx.$count(mealPlans, active)) throw new HttpError(409, "PLAN_ACTIVE");
      const [row] = await tx
        .insert(mealPlans)
        .values({
          storeId: store.id,
          customerId: req.user!.id,
          productId: product.id,
          productName: product.name,
          unitPrice,
          fullPrice: product.price,
          days: input.days,
          lastDay: input.days.at(-1)!,
          minute: input.minute,
        })
        .returning();
      return row!;
    });
    return reply.code(201).send({ plan: { id: plan.id } });
  });

  app.get("/plans", auth, async (req) => {
    const rows = await db
      .select({ plan: mealPlans, store: stores })
      .from(mealPlans)
      .innerJoin(stores, eq(stores.id, mealPlans.storeId))
      .where(eq(mealPlans.customerId, req.user!.id))
      .orderBy(desc(mealPlans.createdAt))
      .limit(10);
    const views = await Promise.all(rows.map((r) => planView(db, r.plan, r.store)));
    return { plans: views.filter((p) => p.active) };
  });

  app.get<{ Params: { id: string } }>("/plans/:id", auth, async (req) => {
    const [row] = await db
      .select({ plan: mealPlans, store: stores })
      .from(mealPlans)
      .innerJoin(stores, eq(stores.id, mealPlans.storeId))
      .where(and(eq(mealPlans.id, parseId(req.params.id)), eq(mealPlans.customerId, req.user!.id)));
    if (!row) throw new HttpError(404, "NOT_FOUND");
    return { plan: await planView(db, row.plan, row.store) };
  });

  /** O cliente ou a loja encerra o plano. Marmitas já pedidas seguem normalmente. */
  app.post<{ Params: { id: string } }>("/plans/:id/end", auth, async (req) => {
    const ownStores = db.select({ id: stores.id }).from(stores).where(eq(stores.ownerId, req.user!.id));
    const id = parseId(req.params.id);
    const [plan] = await db
      .select({ customerId: mealPlans.customerId })
      .from(mealPlans)
      .where(eq(mealPlans.id, id));
    const [done] = await db
      .update(mealPlans)
      .set({ endedAt: new Date() })
      .where(
        and(
          eq(mealPlans.id, id),
          isNull(mealPlans.endedAt),
          plan?.customerId === req.user!.id ? undefined : inArray(mealPlans.storeId, ownStores),
        ),
      )
      .returning({ id: mealPlans.id });
    if (!done) throw new HttpError(404, "NOT_FOUND");
    return { ended: true };
  });
}
