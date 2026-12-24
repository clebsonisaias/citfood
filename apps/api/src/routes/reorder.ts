import type { FastifyInstance } from "fastify";
import { and, asc, eq, inArray } from "drizzle-orm";
import { orderItems, orders, products, stores, type Database } from "@citfood/db";
import { reorderItem, resolveMeal } from "@citfood/shared";
import { dailyMenuOf } from "../services/daily-menu.js";
import { HttpError, parseId } from "../services/http.js";

export async function reorderRoutes(app: FastifyInstance, opts: { db: Database }) {
  const { db } = opts;

  /** Itens de um pedido antigo com o cardápio e os preços de agora, prontos para a sacola (D-050). Não cria pedido. */
  app.get<{ Params: { id: string } }>("/orders/:id/reorder", { preHandler: app.requireUser }, async (req) => {
    const [row] = await db
      .select({ orderId: orders.id, store: stores })
      .from(orders)
      .innerJoin(stores, eq(stores.id, orders.storeId))
      .where(and(eq(orders.id, parseId(req.params.id)), eq(orders.customerId, req.user!.id)));
    if (!row) throw new HttpError(404, "NOT_FOUND");
    const { store } = row;
    if (store.status !== "active") throw new HttpError(404, "STORE_NOT_FOUND");

    const past = await db.select().from(orderItems).where(eq(orderItems.orderId, row.orderId)).orderBy(asc(orderItems.position));
    const ids = past.flatMap((i) => (i.productId ? [i.productId] : []));
    const current = ids.length
      ? await db.select().from(products).where(and(eq(products.storeId, store.id), inArray(products.id, ids)))
      : [];
    const daily = current.some((p) => p.mealRules.length) ? await dailyMenuOf(db, store) : null;
    const menu = new Map(current.map((p) => [p.id, daily ? resolveMeal(p, daily.groups, daily.itemIds) : p]));

    const results = past.map((i) => reorderItem(i, i.productId ? menu.get(i.productId) : undefined));
    return {
      store: { id: store.id, slug: store.slug, name: store.name },
      items: results.flatMap((r) => ("line" in r ? [r.line] : [])),
      problems: results.flatMap((r) => ("problem" in r ? [r.problem] : [])),
    };
  });
}
