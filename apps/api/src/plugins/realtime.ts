import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";
import { createAdapter } from "@socket.io/redis-adapter";
import { eq } from "drizzle-orm";
import type { Redis } from "ioredis";
import { Server } from "socket.io";
import { diningStaff, stores, type Database } from "@citfood/db";
import { SESSION_COOKIE, loadUserBySession } from "../auth/sessions.js";

declare module "fastify" {
  interface FastifyInstance {
    /** Derruba as conexões abertas da conta, depois de encerrar as sessões. */
    disconnectUser: (userId: string) => void;
  }
}

/**
 * Avisos em tempo real. O socket só diz "o pedido X mudou"; o app busca os dados pela API, que confere o acesso.
 * Quem publica é o worker, a partir da tabela outbox, pelo Redis.
 */
export default fp(async function realtimePlugin(
  app: FastifyInstance,
  opts: { db: Database; redis: Redis; webOrigins: string[] },
) {
  const pub = opts.redis.duplicate();
  const sub = opts.redis.duplicate();
  for (const c of [pub, sub]) c.on("error", (err) => app.log.error({ err }, "redis do tempo real"));
  const io = new Server(app.server, {
    serveClient: false,
    cors: { origin: opts.webOrigins, credentials: true },
    // CORS não vale para WebSocket: sem esta checagem, outro site usaria o cookie do usuário.
    allowRequest: (req, done) => done(null, !!req.headers.origin && opts.webOrigins.includes(req.headers.origin)),
    adapter: createAdapter(pub, sub),
  });

  io.use(async (socket, next) => {
    try {
      const token = app.parseCookie(socket.handshake.headers.cookie ?? "")[SESSION_COOKIE];
      const user = token ? await loadUserBySession(opts.db, token) : null;
      if (!user) return next(new Error("UNAUTHENTICATED"));
      const rooms = [`user:${user.id}`];
      if (user.roles.includes("merchant")) {
        const [store] = await opts.db.select({ id: stores.id }).from(stores).where(eq(stores.ownerId, user.id));
        if (store) rooms.push(`store:${store.id}`);
      }
      // A equipe do salão ouve só o que muda no salão, e não os pedidos de entrega.
      const jobs = await opts.db.select({ id: diningStaff.storeId }).from(diningStaff).where(eq(diningStaff.userId, user.id));
      rooms.push(...jobs.map((j) => `salon:${j.id}`));
      await socket.join(rooms);
      next();
    } catch (err) {
      app.log.error({ err }, "conexão de tempo real");
      next(new Error("UNAVAILABLE"));
    }
  });

  app.decorate("disconnectUser", (userId: string) => {
    io.in(`user:${userId}`).disconnectSockets(true);
  });

  app.addHook("preClose", async () => {
    io.local.disconnectSockets(true);
  });
  app.addHook("onClose", async () => {
    await io.close();
    pub.disconnect();
    sub.disconnect();
  });
});
