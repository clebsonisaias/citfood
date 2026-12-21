import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import { createDb } from "@citfood/db";

// Esqueleto do worker. Nas próximas entregas: publicar outbox → Socket.IO/Web Push,
// expirar pedidos não pagos, ofertar corridas e conciliar pagamentos.
const { DATABASE_URL, REDIS_URL } = process.env;
if (!DATABASE_URL || !REDIS_URL) {
  console.error("DATABASE_URL e REDIS_URL são obrigatórias");
  process.exit(1);
}

const connection = new Redis(REDIS_URL, { maxRetriesPerRequest: null });
const { sql, close } = createDb(DATABASE_URL, { max: 2 });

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
  { connection },
);
worker.on("failed", (job, err) => console.error(`[worker] ${job?.name} falhou:`, err.message));
console.log("[worker] pronto");

const shutdown = async () => {
  await worker.close();
  await queue.close();
  await close();
  connection.disconnect();
  process.exit(0);
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
