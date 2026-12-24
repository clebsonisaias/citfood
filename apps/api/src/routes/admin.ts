import type { FastifyInstance } from "fastify";
import { desc, eq } from "drizzle-orm";
import { orders, stores, transitionOrder, userRoles, users, type Database } from "@citfood/db";
import { adminStoreSchema, openStatus, transitionSchema } from "@citfood/shared";
import { HttpError, parse, parseId } from "../services/http.js";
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
    const input = parse(adminStoreSchema, req.body);
    const id = parseId(req.params.id);
    const updated = await db.transaction(async (tx) => {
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
