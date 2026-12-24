import { and, countDistinct, eq, gt, gte, lte } from "drizzle-orm";
import { assertTransition, customerCanCancel, manualOpen, type Actor, type OrderStatus } from "@citfood/shared";
import type { Database } from "./client.js";
import { returnReward, stampCard } from "./loyalty.js";
import { ORDER_TOPIC, type OrderEventPayload } from "./outbox.js";
import { orderEvents, orders, outbox, stores } from "./schema.js";

export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type Order = typeof orders.$inferSelect;

/** Grava a linha do tempo, o cartão fidelidade e o evento para o tempo real, na mesma transação da mudança. */
export async function recordOrderEvent(
  tx: Tx,
  order: Pick<Order, "id" | "storeId" | "customerId">,
  e: { from: OrderStatus | null; to: OrderStatus; actor: Actor; actorUserId?: string | null; reason?: string | null },
) {
  if (e.to === "DELIVERED") await stampCard(tx, order);
  await tx.insert(orderEvents).values({ orderId: order.id, ...e });
  if (e.to === "REJECTED" || e.to === "CANCELLED" || e.to === "EXPIRED") await returnReward(tx, order.id);
  const payload: OrderEventPayload = { orderId: order.id, storeId: order.storeId, customerId: order.customerId, status: e.to };
  await tx.insert(outbox).values({ topic: ORDER_TOPIC, payload: JSON.stringify(payload) });
}

/**
 * Único caminho para mudar o status de um pedido. Trava a linha, confere a transição e registra o evento.
 * `scope` limita à loja ou ao cliente dono do pedido; fora dele, devolve null (como se não existisse).
 */
export async function transitionOrder(
  db: Database,
  input: {
    orderId: string;
    to: OrderStatus;
    actor: Actor;
    actorUserId?: string | null;
    reason?: string | null;
    scope?: { storeId?: string; customerId?: string };
  },
): Promise<Order | null> {
  return db.transaction(async (tx) => {
    const [order] = await tx.select().from(orders).where(eq(orders.id, input.orderId)).for("update");
    if (!order) return null;
    if (input.scope?.storeId && order.storeId !== input.scope.storeId) return null;
    if (input.scope?.customerId && order.customerId !== input.scope.customerId) return null;
    if (!(input.to === "CANCELLED" && input.actor === "customer" && customerCanCancel(order, new Date())))
      assertTransition(order.status, input.to, input.actor);
    const [updated] = await tx
      .update(orders)
      .set({
        status: input.to,
        updatedAt: new Date(),
        ...(input.to === "CANCELLED" || input.to === "REJECTED" ? { cancelReason: input.reason ?? null } : {}),
      })
      .where(eq(orders.id, order.id))
      .returning();
    await recordOrderEvent(tx, order, {
      from: order.status,
      to: input.to,
      actor: input.actor,
      actorUserId: input.actorUserId,
      reason: input.reason,
    });
    return updated!;
  });
}

export const NO_ANSWER_REASON = "O restaurante não respondeu a tempo.";

const UNATTENDED_WINDOW_MS = 60 * 60_000;
const UNATTENDED_CUSTOMERS = 2;

/** O cliente já recebeu algum pedido? Contas sem histórico têm limites menores (D-032). */
export const hasDeliveredOrder = async (tx: Tx, customerId: string) =>
  (await tx.$count(orders, and(eq(orders.customerId, customerId), eq(orders.status, "DELIVERED")))) > 0;

/**
 * Um pedido sem resposta basta para fechar a loja? Não, se ela mexeu em outro pedido desde então ou se só uma
 * conta sem histórico ficou sem resposta: senão, um pedido falso tiraria a loja do ar (D-032).
 */
async function isUnattended(tx: Tx, order: Order, now: Date): Promise<boolean> {
  const [answered] = await tx
    .select({ id: orderEvents.id })
    .from(orderEvents)
    .innerJoin(orders, eq(orders.id, orderEvents.orderId))
    .where(and(eq(orders.storeId, order.storeId), eq(orderEvents.actor, "merchant"), gt(orderEvents.createdAt, order.createdAt)))
    .limit(1);
  if (answered) return false;
  if (await hasDeliveredOrder(tx, order.customerId)) return true;
  const [ignored] = await tx
    .select({ customers: countDistinct(orders.customerId) })
    .from(orders)
    .where(
      and(
        eq(orders.storeId, order.storeId),
        eq(orders.status, "REJECTED"),
        eq(orders.cancelReason, NO_ANSWER_REASON),
        gte(orders.updatedAt, new Date(now.getTime() - UNATTENDED_WINDOW_MS)),
      ),
    );
  return ignored!.customers >= UNATTENDED_CUSTOMERS;
}

/**
 * Recusa pedidos que a loja não respondeu no prazo e, se ela não está atendendo, fecha a loja,
 * para que outros clientes não peçam. Com horários, ela volta na próxima abertura.
 */
export async function rejectUnansweredOrders(db: Database, now = new Date()): Promise<number> {
  const late = await db
    .select({ id: orders.id, storeId: orders.storeId })
    .from(orders)
    .where(and(eq(orders.status, "PLACED"), lte(orders.respondBy, now)))
    .limit(100);
  let count = 0;
  for (const o of late) {
    const done = await db.transaction(async (tx) => {
      const [order] = await tx
        .select()
        .from(orders)
        .where(and(eq(orders.id, o.id), eq(orders.status, "PLACED")))
        .for("update");
      if (!order) return null; // a loja respondeu neste meio-tempo
      assertTransition(order.status, "REJECTED", "system");
      await tx
        .update(orders)
        .set({ status: "REJECTED", cancelReason: NO_ANSWER_REASON, updatedAt: now })
        .where(eq(orders.id, order.id));
      await recordOrderEvent(tx, order, { from: "PLACED", to: "REJECTED", actor: "system", reason: NO_ANSWER_REASON });
      return order;
    });
    if (!done) continue;
    count++;
    await db.transaction(async (tx) => {
      const [store] = await tx.select().from(stores).where(eq(stores.id, o.storeId)).for("update");
      if (store && (await isUnattended(tx, done, now)))
        await tx.update(stores).set({ ...manualOpen(store, false, now), updatedAt: now }).where(eq(stores.id, store.id));
    });
  }
  return count;
}
