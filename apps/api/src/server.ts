import { Redis } from "ioredis";
import { createDb, runMigrations } from "@citfood/db";
import { loadConfig } from "./config.js";
import { buildApp } from "./app.js";

const config = loadConfig();
// Migrações na subida (uma instância de API no MVP). Desligue com MIGRATE_ON_START=false.
if (process.env.MIGRATE_ON_START !== "false") await runMigrations(config.DATABASE_URL);
const { db, sql, close } = createDb(config.DATABASE_URL);
const redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: 2 });
const app = await buildApp({ config, db, sql, redis });

const shutdown = async () => {
  await app.close();
  await close();
  redis.disconnect();
  process.exit(0);
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

await app.listen({ port: config.API_PORT, host: "0.0.0.0" });
