import { and, eq, lte } from "drizzle-orm";
import { assertTransition, manualOpen, type Actor, type OrderStatus } from "@citfood/shared";
import type { Database } from "./client.js";
import { ORDER_TOPIC, type OrderEventPayload } from "./outbox.js";
import { orderEvents, orders, outbox, stores } from "./schema.js";

export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type Order = typeof orders.$inferSelect;

/** Grava a linha do tempo e o evento para o tempo real, na mesma transação da mudança. */
export async function recordOrderEvent(
  tx: Tx,
  order: Pick<Order, "id" | "storeId" | "customerId">,
  e: { from: OrderStatus | null; to: OrderStatus; actor: Actor; actorUserId?: string | null; reason?: string | null },
) {
  await tx.insert(orderEvents).values({ orderId: order.id, ...e });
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

/**
 * Recusa pedidos que a loja não respondeu no prazo e fecha a loja,
 * para que outros clientes não peçam a quem não está atendendo. Com horários, ela volta na próxima abertura.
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
      if (!order) return false; // a loja respondeu neste meio-tempo
      assertTransition(order.status, "REJECTED", "system");
      await tx
        .update(orders)
        .set({ status: "REJECTED", cancelReason: NO_ANSWER_REASON, updatedAt: now })
        .where(eq(orders.id, order.id));
      await recordOrderEvent(tx, order, { from: "PLACED", to: "REJECTED", actor: "system", reason: NO_ANSWER_REASON });
      return true;
    });
    if (!done) continue;
    count++;
    await db.transaction(async (tx) => {
      const [store] = await tx.select().from(stores).where(eq(stores.id, o.storeId)).for("update");
      if (store) await tx.update(stores).set({ ...manualOpen(store, false, now), updatedAt: now }).where(eq(stores.id, store.id));
    });
  }
  return count;
}
