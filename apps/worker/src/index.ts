import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import { Emitter } from "@socket.io/redis-emitter";
import { DINING_TOPIC, ORDER_TOPIC, createDb, purgeGigApplications, rejectUnansweredOrders, relayOutbox, sendMenuAlerts, type DiningEventPayload, type OrderEventPayload } from "@citfood/db";
import { createSender, whatsAppConfig } from "./whatsapp.js";

// Publica a outbox no tempo real e recusa pedidos sem resposta da loja.
// Nas próximas entregas: Web Push, ofertar corridas e conciliar pagamentos.
const { DATABASE_URL, REDIS_URL } = process.env;
if (!DATABASE_URL || !REDIS_URL) {
  console.error("DATABASE_URL e REDIS_URL são obrigatórias");
  process.exit(1);
}

const connection = new Redis(REDIS_URL, { maxRetriesPerRequest: null });
const { db, sql, close } = createDb(DATABASE_URL, { max: 2 });

const QUEUE = "citfood-maintenance";
const queue = new Queue(QUEUE, { connection });
await queue.upsertJobScheduler("heartbeat", { every: 60_000 }, { name: "heartbeat" });

const worker = new Worker(
  QUEUE,
  async (job) => {
    if (job.name === "heartbeat") {
      await sql`select 1`;
      return { at: new Date().toISOString() };
    }
    throw new Error(`Job desconhecido: ${job.name}`);
  },
  { connection, removeOnComplete: { count: 100 }, removeOnFail: { count: 500 } },
);
worker.on("failed", (job, err) => console.error(`[worker] ${job?.name} falhou:`, err.message));

const emitter = new Emitter(connection);
const publish = (topic: string, payload: string) => {
  if (topic === DINING_TOPIC) {
    const { storeId } = JSON.parse(payload) as DiningEventPayload;
    return void emitter.to([`store:${storeId}`, `salon:${storeId}`]).emit("dining");
  }
  if (topic !== ORDER_TOPIC) return console.warn(`[worker] tópico sem destino: ${topic}`);
  const e = JSON.parse(payload) as OrderEventPayload;
  emitter.to([`store:${e.storeId}`, `user:${e.customerId}`]).emit("order", { orderId: e.orderId, status: e.status });
};

/**
 * Laços próprios em vez de fila: dependem só do banco, então continuam se o Redis perder os agendamentos,
 * e o aviso de pedido novo sai em cerca de um segundo.
 */
let stopping = false;
async function loop(name: string, waitMs: number, run: () => Promise<number>) {
  while (!stopping) {
    let handled = 0;
    try {
      handled = await run();
    } catch (err) {
      console.error(`[worker] ${name} falhou:`, (err as Error).message);
    }
    if (handled) continue;
    for (let waited = 0; waited < waitMs && !stopping; waited += 500) await new Promise((r) => setTimeout(r, 500));
  }
}
const whatsApp = whatsAppConfig(process.env);
if (!whatsApp) console.log("[worker] cardápio no WhatsApp desligado: falta a conta da Meta");
const loops = Promise.all([
  loop("outbox", 1_000, () => relayOutbox(db, publish)),
  loop("recusa por falta de resposta", 15_000, () => rejectUnansweredOrders(db)),
  loop("limpeza das candidaturas antigas", 3_600_000, async () => {
    await purgeGigApplications(db);
    return 0;
  }),
  ...(whatsApp
    ? [loop("cardápio no WhatsApp", 60_000, () => sendMenuAlerts(db, createSender(whatsApp), { maxPerDay: whatsApp.maxPerDay }))]
    : []),
]);
console.log("[worker] pronto");

const shutdown = async () => {
  stopping = true;
  await loops;
  await worker.close();
  await queue.close();
  await close();
  connection.disconnect();
  process.exit(0);
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
