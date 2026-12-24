import type { FastifyInstance } from "fastify";
import { and, desc, eq, sql } from "drizzle-orm";
import { orders, stores, transitionOrder, userRoles, users, type Database, type Tx } from "@citfood/db";
import { adminStoreSchema, emailSchema, openStatus, roleSchema, transitionSchema, userStatusSchema } from "@citfood/shared";
import { HttpError, parse, parseId } from "../services/http.js";
import { deleteUserSessions, loadRoles } from "../auth/sessions.js";
import { orderView } from "./orders.js";

export async function adminRoutes(app: FastifyInstance, opts: { db: Database }) {
  const { db } = opts;
  const admin = { preHandler: app.requireRole("admin") };

  app.get("/admin/stores", admin, async () => {
    const rows = await db
      .select({ store: stores, ownerName: users.name, ownerEmail: users.email })
      .from(stores)
      .innerJoin(users, eq(users.id, stores.ownerId))
      .orderBy(desc(stores.createdAt));
    return {
      stores: rows.map(({ store: { lat: _la, lng: _ln, lastOrderNumber, ...s }, ...o }) => ({
        ...s,
        ...o,
        isOpen: s.status === "active" && openStatus(s).open,
        orderCount: lastOrderNumber,
      })),
    };
  });

  app.patch<{ Params: { id: string } }>("/admin/stores/:id", admin, async (req) => {
    const { seenAt, ...input } = parse(adminStoreSchema, req.body);
    const id = parseId(req.params.id);
    const updated = await db.transaction(async (tx) => {
      if (seenAt) {
        const [now] = await tx.select({ updatedAt: stores.updatedAt }).from(stores).where(eq(stores.id, id)).for("update");
        if (now && now.updatedAt.getTime() !== Date.parse(seenAt)) throw new HttpError(409, "STORE_CHANGED");
      }
      const [s] = await tx
        .update(stores)
        .set({ ...input, ...(input.status === "blocked" ? { isOpen: false } : {}), updatedAt: new Date() })
        .where(eq(stores.id, id))
        .returning();
      // Aprovar a loja é o que torna o dono um parceiro.
      if (s && input.status === "active")
        await tx.insert(userRoles).values({ userId: s.ownerId, role: "merchant" }).onConflictDoNothing();
      return s;
    });
    if (!updated) throw new HttpError(404, "NOT_FOUND");
    return { store: { id: updated.id, status: updated.status, commissionBps: updated.commissionBps } };
  });

  /** Tirar o acesso do dono também tira a loja do ar: ninguém responderia aos pedidos. */
  const blockStoreOf = (tx: Tx, ownerId: string) =>
    tx.update(stores).set({ status: "blocked", isOpen: false, updatedAt: new Date() }).where(eq(stores.ownerId, ownerId));

  /** Admin não bloqueia nem rebaixa a si mesmo, para a plataforma não ficar sem admin. */
  const otherUser = async (tx: Tx, self: string, rawId: string) => {
    const id = parseId(rawId);
    if (id === self) throw new HttpError(409, "OWN_ACCOUNT");
    const [u] = await tx.select({ id: users.id }).from(users).where(eq(users.id, id)).for("update");
    if (!u) throw new HttpError(404, "USER_NOT_FOUND");
    return id;
  };

  /** Busca por e-mail exato: o painel não lista clientes. O e-mail vai no corpo para não aparecer em logs. */
  app.post<{ Body: { email?: unknown } }>("/admin/users/find", admin, async (req) => {
    const email = parse(emailSchema, req.body?.email);
    const [u] = await db
      .select({ id: users.id, name: users.name, email: users.email, phone: users.phone, status: users.status, createdAt: users.createdAt })
      .from(users)
      .where(sql`lower(${users.email}) = ${email}`);
    if (!u) throw new HttpError(404, "USER_NOT_FOUND");
    return { user: { ...u, roles: await loadRoles(db, u.id) } };
  });

  app.patch<{ Params: { id: string } }>("/admin/users/:id", admin, async (req) => {
    const { status } = parse(userStatusSchema, req.body);
    const id = await db.transaction(async (tx) => {
      const id = await otherUser(tx, req.user!.id, req.params.id);
      await tx.update(users).set({ status, updatedAt: new Date() }).where(eq(users.id, id));
      if (status === "blocked") {
        await deleteUserSessions(tx, id);
        await blockStoreOf(tx, id);
      }
      return id;
    });
    if (status === "blocked") app.disconnectUser(id);
    return { status };
  });

  app.delete<{ Params: { id: string; role: string } }>("/admin/users/:id/roles/:role", admin, async (req) => {
    const role = parse(roleSchema.exclude(["customer"]), req.params.role);
    const id = await db.transaction(async (tx) => {
      const id = await otherUser(tx, req.user!.id, req.params.id);
      const removed = await tx.delete(userRoles).where(and(eq(userRoles.userId, id), eq(userRoles.role, role))).returning();
      if (removed.length && role === "merchant") await blockStoreOf(tx, id);
      return id;
    });
    app.disconnectUser(id);
    return { roles: await loadRoles(db, id) };
  });

  app.get("/admin/orders", admin, async () => {
    const rows = await db
      .select({ order: orders, storeName: stores.name })
      .from(orders)
      .innerJoin(stores, eq(stores.id, orders.storeId))
      .orderBy(desc(orders.createdAt))
      .limit(100);
    return { orders: rows.map((r) => ({ ...orderView(r.order), storeName: r.storeName })) };
  });

  app.post<{ Params: { id: string } }>("/admin/orders/:id/cancel", admin, async (req) => {
    const { reason } = parse(transitionSchema, { ...(req.body as object), to: "CANCELLED" });
    if (!reason) throw new HttpError(400, "REASON_REQUIRED");
    const updated = await transitionOrder(db, {
      orderId: parseId(req.params.id),
      to: "CANCELLED",
      actor: "admin",
      actorUserId: req.user!.id,
      reason,
    });
    if (!updated) throw new HttpError(404, "NOT_FOUND");
    return { status: updated.status };
  });
}
