import type { FastifyInstance, FastifyReply } from "fastify";
import { eq, sql } from "drizzle-orm";
import type { Redis } from "ioredis";
import { userRoles, users, type Database } from "@citfood/db";
import { changePasswordSchema, loginSchema, registerSchema } from "@citfood/shared";
import type { Config } from "../config.js";
import { SESSION_COOKIE, createSession, deleteSession, deleteUserSessions, loadRoles } from "../auth/sessions.js";
import { hashPassword, verifyPassword } from "../auth/password.js";
import { countAttempt } from "../auth/attempts.js";
import { HttpError, parse } from "../services/http.js";

export async function authRoutes(app: FastifyInstance, opts: { db: Database; redis: Redis; config: Config }) {
  const { db, redis, config } = opts;
  const limit = { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } };

  const setSessionCookie = (reply: FastifyReply, token: string, expires: Date) =>
    reply.setCookie(SESSION_COOKIE, token, {
      httpOnly: true,
      secure: config.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      domain: config.COOKIE_DOMAIN,
      expires,
    });

  app.post("/auth/register", limit, async (req, reply) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "VALIDATION", issues: parsed.error.issues });
    const { name, email, password, phone } = parsed.data;

    const passwordHash = await hashPassword(password);
    const created = await db.transaction(async (tx) => {
      const [u] = await tx
        .insert(users)
        .values({ name, email, phone, passwordHash })
        .onConflictDoNothing()
        .returning({ id: users.id });
      if (!u) return null;
      await tx.insert(userRoles).values({ userId: u.id, role: "customer" });
      return u;
    });
    if (!created) return reply.code(409).send({ error: "EMAIL_IN_USE" });

    const { token, expiresAt } = await createSession(db, created.id, config.SESSION_TTL_DAYS, req.headers["user-agent"]);
    setSessionCookie(reply, token, expiresAt);
    return reply.code(201).send({ user: { id: created.id, name, email, roles: ["customer"] } });
  });

  app.post("/auth/login", limit, async (req, reply) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "VALIDATION", issues: parsed.error.issues });
    const { email, password } = parsed.data;

    const clearAttempts = await countAttempt(redis, email);
    const [u] = await db
      .select()
      .from(users)
      .where(sql`lower(${users.email}) = ${email}`)
      .limit(1);
    const ok = await verifyPassword(u?.passwordHash, password);
    if (!u || !ok || u.status !== "active") return reply.code(401).send({ error: "INVALID_CREDENTIALS" });
    await clearAttempts();

    const { token, expiresAt } = await createSession(db, u.id, config.SESSION_TTL_DAYS, req.headers["user-agent"]);
    setSessionCookie(reply, token, expiresAt);
    return { user: { id: u.id, name: u.name, email: u.email, roles: await loadRoles(db, u.id) } };
  });

  app.post("/auth/logout", async (req, reply) => {
    const token = req.cookies[SESSION_COOKIE];
    if (token) await deleteSession(db, token);
    reply.clearCookie(SESSION_COOKIE, { path: "/", domain: config.COOKIE_DOMAIN });
    return reply.code(204).send();
  });

  /** Encerra todas as sessões, inclusive esta. */
  app.post("/auth/logout-all", { preHandler: app.requireUser }, async (req, reply) => {
    await deleteUserSessions(db, req.user!.id);
    app.disconnectUser(req.user!.id);
    reply.clearCookie(SESSION_COOKIE, { path: "/", domain: config.COOKIE_DOMAIN });
    return reply.code(204).send();
  });

  /** Troca a senha, encerra as sessões dos outros aparelhos e renova a deste. */
  app.post("/auth/password", { ...limit, preHandler: app.requireUser }, async (req, reply) => {
    const { current, next } = parse(changePasswordSchema, req.body);
    const user = req.user!;
    const clearAttempts = await countAttempt(redis, user.email);
    const [u] = await db.select({ passwordHash: users.passwordHash }).from(users).where(eq(users.id, user.id));
    if (!(await verifyPassword(u?.passwordHash, current))) throw new HttpError(400, "WRONG_PASSWORD");
    await clearAttempts();
    const passwordHash = await hashPassword(next);
    const { token, expiresAt } = await db.transaction(async (tx) => {
      await tx.update(users).set({ passwordHash, updatedAt: new Date() }).where(eq(users.id, user.id));
      await deleteUserSessions(tx, user.id);
      return createSession(tx, user.id, config.SESSION_TTL_DAYS, req.headers["user-agent"]);
    });
    app.disconnectUser(user.id);
    setSessionCookie(reply, token, expiresAt);
    return reply.code(204).send();
  });

  app.get("/auth/me", { preHandler: app.requireUser }, async (req) => ({ user: req.user }));

  // Só admin concede papéis de parceiro/entregador/admin.
  app.post<{ Params: { id: string }; Body: { role?: string } }>(
    "/admin/users/:id/roles",
    { preHandler: app.requireRole("admin") },
    async (req, reply) => {
      const role = req.body?.role;
      if (role !== "merchant" && role !== "courier" && role !== "admin" && role !== "customer")
        return reply.code(400).send({ error: "VALIDATION" });
      if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) return reply.code(400).send({ error: "VALIDATION" });
      const [u] = await db.select({ id: users.id }).from(users).where(eq(users.id, req.params.id)).limit(1);
      if (!u) return reply.code(404).send({ error: "NOT_FOUND" });
      await db.insert(userRoles).values({ userId: u.id, role }).onConflictDoNothing();
      return { roles: await loadRoles(db, u.id) };
    },
  );
}
