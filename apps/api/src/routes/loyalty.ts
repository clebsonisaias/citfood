import type { FastifyInstance } from "fastify";
import { and, count, eq, isNull, sum } from "drizzle-orm";
import { loyaltyCards, loyaltyRewards, stores, type Database } from "@citfood/db";
import { loyaltyInputSchema } from "@citfood/shared";
import { HttpError, parse } from "../services/http.js";

export async function loyaltyRoutes(app: FastifyInstance, opts: { db: Database }) {
  const { db } = opts;
  const auth = { preHandler: app.requireUser };

  /** Cartões e prêmios do cliente. Com o programa desligado, só aparece a loja em que há prêmio para usar. */
  app.get("/me/loyalty", auth, async (req) => {
    const customerId = req.user!.id;
    const [cards, rewards] = await Promise.all([
      db
        .select({ storeId: stores.id, name: stores.name, slug: stores.slug, program: stores.loyalty, stamps: loyaltyCards.stamps })
        .from(loyaltyCards)
        .innerJoin(stores, eq(stores.id, loyaltyCards.storeId))
        .where(and(eq(loyaltyCards.customerId, customerId), eq(stores.status, "active"))),
      db
        .select({ storeId: loyaltyRewards.storeId, value: loyaltyRewards.value })
        .from(loyaltyRewards)
        .where(and(eq(loyaltyRewards.customerId, customerId), isNull(loyaltyRewards.usedOrderId)))
        .orderBy(loyaltyRewards.createdAt),
    ]);
    return {
      cards: cards
        .map(({ storeId, name, slug, program, stamps }) => ({
          store: { name, slug },
          program,
          // Se a loja diminuiu a meta, o cartão cheio vira prêmio no próximo pedido.
          stamps: program ? Math.min(stamps, program.ordersNeeded - 1) : stamps,
          rewards: rewards.filter((r) => r.storeId === storeId).map((r) => r.value),
        }))
        .filter((c) => c.program || c.rewards.length > 0),
    };
  });

  /** Prêmios já ganhos e ainda não usados: quanto a loja pode ter que dar de desconto. */
  app.get("/merchant/loyalty", auth, async (req) => {
    const [store] = await db.select({ id: stores.id, loyalty: stores.loyalty }).from(stores).where(eq(stores.ownerId, req.user!.id));
    if (!store) throw new HttpError(404, "NO_STORE");
    const [open] = await db
      .select({ n: count(), value: sum(loyaltyRewards.value).mapWith(Number) })
      .from(loyaltyRewards)
      .where(and(eq(loyaltyRewards.storeId, store.id), isNull(loyaltyRewards.usedOrderId)));
    const customers = await db.$count(loyaltyCards, eq(loyaltyCards.storeId, store.id));
    return { loyalty: store.loyalty, customers, openRewards: open!.n, openValue: open!.value ?? 0 };
  });

  app.put("/merchant/loyalty", auth, async (req) => {
    const { loyalty } = parse(loyaltyInputSchema, req.body);
    const [store] = await db
      .update(stores)
      .set({ loyalty, updatedAt: new Date() })
      .where(eq(stores.ownerId, req.user!.id))
      .returning({ id: stores.id });
    if (!store) throw new HttpError(404, "NO_STORE");
    return { loyalty };
  });
}
