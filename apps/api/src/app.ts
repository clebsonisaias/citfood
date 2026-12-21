import Fastify from "fastify";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import type { Redis } from "ioredis";
import type { Database } from "@citfood/db";
import type { Config } from "./config.js";
import authPlugin from "./plugins/auth.js";
import { healthRoutes } from "./routes/health.js";
import { authRoutes } from "./routes/auth.js";

export interface AppDeps {
  config: Config;
  db: Database;
  sql: { unsafe: (q: string) => Promise<unknown> };
  redis: Redis;
  logger?: boolean;
}

export async function buildApp(deps: AppDeps) {
  const { config } = deps;
  const app = Fastify({ logger: deps.logger ?? config.NODE_ENV !== "test", trustProxy: true, bodyLimit: 1_048_576 });

  await app.register(helmet);
  await app.register(cors, { origin: config.WEB_ORIGIN, credentials: true });
  await app.register(cookie);
  await app.register(rateLimit, { global: false, redis: deps.redis, nameSpace: "cf-rl:" });

  // Proteção CSRF: requisições que alteram estado vindas do navegador precisam de Origin permitida.
  app.addHook("onRequest", async (req, reply) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return;
    const origin = req.headers.origin;
    if (origin && !config.WEB_ORIGIN.includes(origin)) return reply.code(403).send({ error: "BAD_ORIGIN" });
  });

  await app.register(authPlugin, { db: deps.db });
  await app.register(healthRoutes, { sql: deps.sql, redis: deps.redis });
  await app.register(authRoutes, { db: deps.db, config });

  return app;
}
