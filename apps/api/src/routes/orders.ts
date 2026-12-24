import type { FastifyInstance } from "fastify";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { orderEvents, orderItems, orders, stores, transitionOrder, type Database, type Order } from "@citfood/db";
import { createOrderSchema, customerCanCancel, quoteInputSchema } from "@citfood/shared";
import { HttpError, parse, parseId } from "../services/http.js";
import { withReward } from "../services/loyalty.js";
import { placeOrder } from "../services/place-order.js";
import { ownAddress, quoteOrder } from "../services/quote.js";

/** Junta itens a uma lista de pedidos com uma consulta só. */
export async function withItems<T extends { id: string }>(db: Database, list: T[]) {
  const rows = list.length
    ? await db
        .select()
        .from(orderItems)
        .where(inArray(orderItems.orderId, list.map((o) => o.id)))
        .orderBy(asc(orderItems.position))
    : [];
  return list.map((o) => ({
    ...o,
    items: rows
      .filter((i) => i.orderId === o.id)
      .map(({ name, quantity, unitPrice, total, options, notes, person }) => ({ name, quantity, unitPrice, total, options, notes, person })),
  }));
}

/** Campos do pedido comuns a cliente, loja e admin (sem chave de envio, coordenadas ou comissão). */
export const orderView = (o: Order) => ({
  id: o.id,
  number: o.number,
  status: o.status,
  customerName: o.customerName,
  customerPhone: o.customerPhone,
  address: o.address,
  distanceM: o.distanceM,
  locationVerified: o.locationVerified,
  subtotal: o.subtotal,
  deliveryFee: o.deliveryFee,
  discount: o.discount,
  total: o.total,
  paymentMethod: o.paymentMethod,
  changeFor: o.changeFor,
  etaMinutes: o.etaMinutes,
  respondBy: o.respondBy,
  /** Início da janela de entrega; null = o quanto antes. */
  scheduledFor: o.scheduledFor,
  planId: o.planId,
  groupName: o.groupName,
  cancelReason: o.cancelReason,
  createdAt: o.createdAt,
});

export async function orderRoutes(app: FastifyInstance, opts: { db: Database }) {
  const { db } = opts;
  const auth = { preHandler: app.requireUser };
  const limited = (max: number) => ({ config: { rateLimit: { max, timeWindow: "1 minute" } }, preHandler: app.requireUser });

  app.post("/orders/quote", limited(60), async (req) => {
    const input = parse(quoteInputSchema, req.body);
    const address = await ownAddress(db, req.user!.id, input.addressId);
    const [store] = await db.select().from(stores).where(eq(stores.id, input.storeId));
    return withReward(db, req.user!.id, input, await quoteOrder(db, store, address, input.items, { ...input, userId: req.user!.id }));
  });

  app.post("/orders", limited(10), async (req, reply) => {
    const input = parse(createOrderSchema, req.body);
    const user = req.user!;

    const { order, created } = await db.transaction((tx) => placeOrder(tx, user, input));
    return reply.code(created ? 201 : 200).send({ order: { id: order.id, number: order.number, status: order.status } });
  });

  app.get("/orders", auth, async (req) => {
    const rows = await db
      .select({ order: orders, storeName: stores.name })
      .from(orders)
      .innerJoin(stores, eq(stores.id, orders.storeId))
      .where(eq(orders.customerId, req.user!.id))
      .orderBy(desc(orders.createdAt))
      .limit(30);
    const list = rows.map((r) => ({ ...orderView(r.order), storeName: r.storeName }));
    return { orders: await withItems(db, list) };
  });

  app.get<{ Params: { id: string } }>("/orders/:id", auth, async (req) => {
    const [row] = await db
      .select({ order: orders, store: { name: stores.name, slug: stores.slug, phone: stores.phone } })
      .from(orders)
      .innerJoin(stores, eq(stores.id, orders.storeId))
      .where(and(eq(orders.id, parseId(req.params.id)), eq(orders.customerId, req.user!.id)));
    if (!row) throw new HttpError(404, "NOT_FOUND");
    const [order] = await withItems(db, [orderView(row.order)]);
    const events = await db
      .select({ to: orderEvents.to, createdAt: orderEvents.createdAt })
      .from(orderEvents)
      .where(eq(orderEvents.orderId, row.order.id))
      .orderBy(asc(orderEvents.createdAt));
    return { order: { ...order!, canCancel: customerCanCancel(row.order, new Date()), store: row.store, events } };
  });

  app.post<{ Params: { id: string } }>("/orders/:id/cancel", auth, async (req) => {
    const updated = await transitionOrder(db, {
      orderId: parseId(req.params.id),
      to: "CANCELLED",
      actor: "customer",
      actorUserId: req.user!.id,
      reason: "Cancelado pelo cliente.",
      scope: { customerId: req.user!.id },
    });
    if (!updated) throw new HttpError(404, "NOT_FOUND");
    return { status: updated.status };
  });
}
