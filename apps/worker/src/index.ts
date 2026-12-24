import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import { Emitter } from "@socket.io/redis-emitter";
import { ORDER_TOPIC, createDb, rejectUnansweredOrders, relayOutbox, type OrderEventPayload } from "@citfood/db";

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
await queue.upsertJobScheduler("reject-unanswered", { every: 15_000 }, { name: "reject-unanswered" });

const worker = new Worker(
  QUEUE,
  async (job) => {
    if (job.name === "heartbeat") {
      await sql`select 1`;
      return { at: new Date().toISOString() };
    }
    if (job.name === "reject-unanswered") return { rejected: await rejectUnansweredOrders(db) };
    throw new Error(`Job desconhecido: ${job.name}`);
  },
  { connection, removeOnComplete: { count: 100 }, removeOnFail: { count: 500 } },
);
worker.on("failed", (job, err) => console.error(`[worker] ${job?.name} falhou:`, err.message));

const emitter = new Emitter(connection);
const publish = (topic: string, payload: string) => {
  if (topic !== ORDER_TOPIC) return console.warn(`[worker] tópico sem destino: ${topic}`);
  const e = JSON.parse(payload) as OrderEventPayload;
  emitter.to([`store:${e.storeId}`, `user:${e.customerId}`]).emit("order", { orderId: e.orderId, status: e.status });
};

// Laço próprio em vez de fila: um aviso de pedido novo não pode esperar mais que cerca de um segundo.
let stopping = false;
const relayLoop = (async () => {
  while (!stopping) {
    let sent = 0;
    try {
      sent = await relayOutbox(db, publish);
    } catch (err) {
      console.error("[worker] outbox falhou:", (err as Error).message);
    }
    if (!sent) await new Promise((r) => setTimeout(r, 1_000));
  }
})();
console.log("[worker] pronto");

const shutdown = async () => {
  stopping = true;
  await relayLoop;
  await worker.close();
  await queue.close();
  await close();
  connection.disconnect();
  process.exit(0);
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
