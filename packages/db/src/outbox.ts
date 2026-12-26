import { inArray, isNull } from "drizzle-orm";
import type { OrderStatus } from "@citfood/shared";
import type { Database } from "./client.js";
import { outbox } from "./schema.js";

export const ORDER_TOPIC = "order.status";

/** Algo mudou no salão da loja (comanda, cozinha ou chamado). */
export const DINING_TOPIC = "dining.changed";

export interface DiningEventPayload {
  storeId: string;
}

export interface OrderEventPayload {
  orderId: string;
  storeId: string;
  customerId: string;
  status: OrderStatus;
}

/**
 * Entrega os eventos pendentes a `publish` e marca como publicados. Se `publish` falhar, nada é marcado
 * e o lote volta na próxima rodada (entrega pelo menos uma vez).
 */
export async function relayOutbox(
  db: Database,
  publish: (topic: string, payload: string) => Promise<void> | void,
  limit = 100,
): Promise<number> {
  return db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(outbox)
      .where(isNull(outbox.publishedAt))
      .orderBy(outbox.createdAt)
      .limit(limit)
      .for("update", { skipLocked: true });
    if (!rows.length) return 0;
    for (const r of rows) await publish(r.topic, r.payload);
    await tx
      .update(outbox)
      .set({ publishedAt: new Date() })
      .where(inArray(outbox.id, rows.map((r) => r.id)));
    return rows.length;
  });
}
