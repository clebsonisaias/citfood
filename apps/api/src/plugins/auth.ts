import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import fp from "fastify-plugin";
import type { Database } from "@citfood/db";
import type { PublicUser, Role } from "@citfood/shared";
import { SESSION_COOKIE, loadUserBySession } from "../auth/sessions.js";

declare module "fastify" {
  interface FastifyRequest {
    user: PublicUser | null;
  }
  interface FastifyInstance {
    requireUser: (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
    requireRole: (...roles: Role[]) => (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

export default fp(async function authPlugin(app: FastifyInstance, opts: { db: Database }) {
  app.decorateRequest("user", null);

  app.addHook("onRequest", async (req) => {
    const token = req.cookies[SESSION_COOKIE];
    req.user = token ? await loadUserBySession(opts.db, token) : null;
  });

  app.decorate("requireUser", async (req: FastifyRequest, reply: FastifyReply) => {
    if (!req.user) return reply.code(401).send({ error: "UNAUTHENTICATED" });
  });

  app.decorate(
    "requireRole",
    (...roles: Role[]) =>
      async (req: FastifyRequest, reply: FastifyReply) => {
        if (!req.user) return reply.code(401).send({ error: "UNAUTHENTICATED" });
        if (!req.user.roles.some((r) => roles.includes(r))) return reply.code(403).send({ error: "FORBIDDEN" });
      },
  );
});
