import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";

export async function healthRoutes(app: FastifyInstance, opts: { sql: { unsafe: (q: string) => Promise<unknown> }; redis: Redis }) {
  app.get("/health", async (_req, reply) => {
    const check = async (fn: () => Promise<unknown>) => {
      try {
        await Promise.race([fn(), new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 2000))]);
        return "ok" as const;
      } catch {
        return "fail" as const;
      }
    };
    const [database, redis] = await Promise.all([check(() => opts.sql.unsafe("select 1")), check(() => opts.redis.ping())]);
    const ok = database === "ok" && redis === "ok";
    return reply.code(ok ? 200 : 503).send({ status: ok ? "ok" : "degraded", database, redis });
  });
}
