import Fastify, { type FastifyError } from "fastify";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import type { Redis } from "ioredis";
import type { Database } from "@citfood/db";
import { InvalidTransitionError } from "@citfood/shared";
import type { Config } from "./config.js";
import authPlugin from "./plugins/auth.js";
import realtimePlugin from "./plugins/realtime.js";
import { createGeocoder, type Geocoder } from "./services/geocoder.js";
import { HttpError, sendError } from "./services/http.js";
import { adminRoutes } from "./routes/admin.js";
import { catalogRoutes } from "./routes/catalog.js";
import { merchantRoutes } from "./routes/merchant.js";
import { orderRoutes } from "./routes/orders.js";
import { agendaRoutes } from "./routes/agenda.js";
import { groupRoutes } from "./routes/groups.js";
import { planRoutes } from "./routes/plans.js";
import { loyaltyRoutes } from "./routes/loyalty.js";
import { menuAlertRoutes } from "./routes/menu-alerts.js";
import { reorderRoutes } from "./routes/reorder.js";
import { photoRoutes } from "./routes/photos.js";
import { summaryRoutes } from "./routes/summary.js";
import { diningRoutes } from "./routes/dining.js";
import { diningSetupRoutes } from "./routes/dining-setup.js";
import { callRoutes } from "./routes/calls.js";
import { gigRoutes } from "./routes/gigs.js";
import { healthRoutes } from "./routes/health.js";
import { authRoutes } from "./routes/auth.js";

export interface AppDeps {
  config: Config;
  db: Database;
  sql: { unsafe: (q: string) => Promise<unknown> };
  redis: Redis;
  /** Substituível nos testes; por padrão usa ViaCEP e Nominatim. */
  geocoder?: Geocoder;
  logger?: boolean;
}

export async function buildApp(deps: AppDeps) {
  const { config } = deps;
  const app = Fastify({
    logger: deps.logger ?? config.NODE_ENV !== "test",
    trustProxy: (_address, hop) => hop < config.TRUST_PROXY_HOPS,
    bodyLimit: 1_048_576,
  });

  await app.register(helmet);
  await app.register(cors, { 
    origin: config.WEB_ORIGIN,
    credentials: true,
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"],
    maxAge: 600,
  });
  await app.register(cookie);
  await app.register(rateLimit, { global: false, redis: deps.redis, nameSpace: "cf-rl:" });

  // Proteção CSRF: requisições que alteram estado vindas do navegador precisam de Origin permitida.
  app.addHook("onRequest", async (req, reply) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return;
    const origin = req.headers.origin;
    if (origin && !config.WEB_ORIGIN.includes(origin)) return reply.code(403).send({ error: "BAD_ORIGIN" });
  });

  app.setErrorHandler((err: FastifyError, req, reply) => {
    if (err instanceof HttpError) return sendError(reply, err);
    if (err instanceof InvalidTransitionError)
      return reply.code(409).send({ error: "INVALID_TRANSITION", status: err.from });
    if (err.statusCode && err.statusCode < 500) return reply.code(err.statusCode).send({ error: err.code ?? "BAD_REQUEST" });
    req.log.error({ err }, "erro inesperado");
    return reply.code(500).send({ error: "INTERNAL" });
  });

  const geocoder =
    deps.geocoder ??
    createGeocoder({
      redis: deps.redis,
      nominatimUrl: config.NOMINATIM_URL,
      viaCepUrl: config.VIACEP_URL,
      userAgent: `CITfood/1.0 (+${config.WEB_ORIGIN[0]})`,
    });

  await app.register(authPlugin, { db: deps.db });
  await app.register(healthRoutes, { sql: deps.sql, redis: deps.redis });
  await app.register(authRoutes, { db: deps.db, redis: deps.redis, config });
  await app.register(catalogRoutes, { db: deps.db, geocoder });
  await app.register(orderRoutes, { db: deps.db });
  await app.register(reorderRoutes, { db: deps.db });
  await app.register(loyaltyRoutes, { db: deps.db });
  await app.register(menuAlertRoutes, { db: deps.db, config });
  await app.register(merchantRoutes, { db: deps.db, geocoder });
  await app.register(planRoutes, { db: deps.db });
  await app.register(groupRoutes, { db: deps.db });
  await app.register(agendaRoutes, { db: deps.db });
  await app.register(photoRoutes, { db: deps.db });
  await app.register(summaryRoutes, { db: deps.db });
  await app.register(diningSetupRoutes, { db: deps.db });
  await app.register(diningRoutes, { db: deps.db });
  await app.register(callRoutes, { db: deps.db });
  await app.register(gigRoutes, { db: deps.db });
  await app.register(adminRoutes, { db: deps.db });
  await app.register(realtimePlugin, { db: deps.db, redis: deps.redis, webOrigins: config.WEB_ORIGIN });

  return app;
}
