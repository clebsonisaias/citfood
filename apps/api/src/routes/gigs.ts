import type { FastifyInstance } from "fastify";
import { and, asc, desc, eq, gt, inArray, isNull, ne, sql } from "drizzle-orm";
import { gigApplications, gigs, stores, type Database } from "@citfood/db";
import {
  GIG_REPEAT_DAYS,
  MAX_OPEN_APPLICATIONS,
  MAX_OPEN_GIGS,
  gigApplySchema,
  gigDecisionSchema,
  gigInputSchema,
  gigPeriod,
} from "@citfood/shared";
import { HttpError, parse, parseId } from "../services/http.js";
import { ownStoreOf } from "../services/own-store.js";

const DAY_MS = 86_400_000;
type GigRow = typeof gigs.$inferSelect;

export async function gigRoutes(app: FastifyInstance, opts: { db: Database }) {
  const { db } = opts;
  const auth = { preHandler: app.requireUser };
  const limited = (max: number) => ({ config: { rateLimit: { max, timeWindow: "1 minute" } }, preHandler: app.requireUser });

  const chosenCount = sql<number>`(select count(*)::int from ${gigApplications} a where a.gig_id = ${gigs.id} and a.status = 'chosen')`;
  const gigView = ({ storeId: _s, ...g }: GigRow) => g;

  /** Vagas abertas, para qualquer pessoa. O telefone da loja só aparece para quem foi escolhido. */
  app.get("/gigs", async () => {
    const rows = await db
      .select({
        gig: gigs,
        chosen: chosenCount,
        store: { name: stores.name, slug: stores.slug, neighborhood: stores.neighborhood, city: stores.city, state: stores.state },
      })
      .from(gigs)
      .innerJoin(stores, eq(stores.id, gigs.storeId))
      .where(and(eq(stores.status, "active"), isNull(gigs.cancelledAt), gt(gigs.startsAt, new Date()), sql`${chosenCount} < ${gigs.slots}`))
      .orderBy(asc(gigs.startsAt))
      .limit(200);
    return { gigs: rows.map(({ gig, chosen, store }) => ({ ...gigView(gig), left: gig.slots - chosen, store })) };
  });

  app.post<{ Params: { id: string } }>("/gigs/:id/apply", limited(20), async (req, reply) => {
    const { name, phone, issuesInvoice, experience } = parse(gigApplySchema, req.body);
    const id = parseId(req.params.id);
    const userId = req.user!.id;
    await db.transaction(async (tx) => {
      // Trava por pessoa, para o limite valer com envios ao mesmo tempo.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`diaria:${userId}`}))`);
      const [found] = await tx
        .select({ gig: gigs, ownerId: stores.ownerId })
        .from(gigs)
        .innerJoin(stores, eq(stores.id, gigs.storeId))
        .where(and(eq(gigs.id, id), eq(stores.status, "active")))
        .for("update", { of: gigs });
      if (!found) throw new HttpError(404, "GIG_NOT_FOUND");
      const { gig, ownerId } = found;
      if (ownerId === userId) throw new HttpError(409, "GIG_OWN_STORE");
      const chosen = await tx.$count(gigApplications, and(eq(gigApplications.gigId, id), eq(gigApplications.status, "chosen")));
      if (gig.cancelledAt || gig.startsAt <= new Date() || chosen >= gig.slots) throw new HttpError(409, "GIG_CLOSED");
      if (gig.needsInvoice && !issuesInvoice) throw new HttpError(409, "GIG_NEEDS_INVOICE");
      const [mine] = await tx.select().from(gigApplications).where(and(eq(gigApplications.gigId, id), eq(gigApplications.userId, userId)));
      if (mine && mine.status !== "withdrawn") throw new HttpError(409, "GIG_APPLIED");
      const [open] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(gigApplications)
        .innerJoin(gigs, eq(gigs.id, gigApplications.gigId))
        .where(and(eq(gigApplications.userId, userId), eq(gigApplications.status, "applied"), isNull(gigs.cancelledAt), gt(gigs.startsAt, new Date())));
      if (open!.n >= MAX_OPEN_APPLICATIONS) throw new HttpError(409, "GIG_APPLICATIONS_LIMIT");
      const values = { name, phone, experience, issuesInvoice: gig.contract === "autonomous" && issuesInvoice };
      await tx
        .insert(gigApplications)
        .values({ gigId: id, userId, ...values })
        .onConflictDoUpdate({
          target: [gigApplications.gigId, gigApplications.userId],
          set: { ...values, status: "applied", createdAt: new Date(), updatedAt: new Date() },
        });
    });
    return reply.code(201).send({ ok: true });
  });

  app.get("/me/gig-applications", auth, async (req) => {
    const rows = await db
      .select({ application: gigApplications, gig: gigs, store: stores })
      .from(gigApplications)
      .innerJoin(gigs, eq(gigs.id, gigApplications.gigId))
      .innerJoin(stores, eq(stores.id, gigs.storeId))
      .where(and(eq(gigApplications.userId, req.user!.id), ne(gigApplications.status, "withdrawn"), gt(gigs.endsAt, new Date(Date.now() - GIG_REPEAT_DAYS * DAY_MS))))
      .orderBy(desc(gigs.startsAt))
      .limit(100);
    return {
      applications: rows.map(({ application: a, gig, store: s }) => {
        const chosen = a.status === "chosen" && !gig.cancelledAt;
        return {
          id: a.id,
          status: a.status,
          gig: gigView(gig),
          store: { name: s.name, slug: s.slug, neighborhood: s.neighborhood, city: s.city, state: s.state },
          /** Só para quem foi escolhido. */
          contact: chosen ? { phone: s.phone, street: s.street, number: s.number, complement: s.complement } : null,
        };
      }),
    };
  });

  app.delete<{ Params: { id: string } }>("/me/gig-applications/:id", auth, async (req, reply) => {
    const id = parseId(req.params.id);
    await db.transaction(async (tx) => {
      const [found] = await tx
        .select({ startsAt: gigs.startsAt })
        .from(gigApplications)
        .innerJoin(gigs, eq(gigs.id, gigApplications.gigId))
        .where(and(eq(gigApplications.id, id), eq(gigApplications.userId, req.user!.id)))
        .for("update", { of: gigs });
      if (!found) throw new HttpError(404, "NOT_FOUND");
      if (found.startsAt <= new Date()) throw new HttpError(409, "GIG_CLOSED");
      // Quem foi recusado continua recusado: sair e voltar não reabre a candidatura.
      await tx
        .update(gigApplications)
        .set({ status: "withdrawn", updatedAt: new Date() })
        .where(and(eq(gigApplications.id, id), inArray(gigApplications.status, ["applied", "chosen"])));
    });
    return reply.code(204).send();
  });

  /** Vagas da loja, com quem se candidatou. As que terminaram ficam por 30 dias. */
  app.get("/merchant/gigs", auth, async (req) => {
    const store = await ownStoreOf(db, req);
    const list = await db
      .select()
      .from(gigs)
      .where(and(eq(gigs.storeId, store.id), gt(gigs.endsAt, new Date(Date.now() - GIG_REPEAT_DAYS * DAY_MS))))
      .orderBy(asc(gigs.startsAt));
    const people = list.length
      ? await db
          .select()
          .from(gigApplications)
          .where(and(inArray(gigApplications.gigId, list.map((g) => g.id)), ne(gigApplications.status, "withdrawn")))
          .orderBy(asc(gigApplications.createdAt))
      : [];
    // Outras diárias da mesma pessoa nesta loja, 30 dias antes ou depois: repetição pode virar vínculo de emprego.
    const worked = people.length
      ? await db
          .select({ userId: gigApplications.userId, gigId: gigs.id, startsAt: gigs.startsAt })
          .from(gigApplications)
          .innerJoin(gigs, eq(gigs.id, gigApplications.gigId))
          .where(
            and(
              eq(gigs.storeId, store.id),
              isNull(gigs.cancelledAt),
              eq(gigApplications.status, "chosen"),
              inArray(gigApplications.userId, [...new Set(people.map((p) => p.userId))]),
              gt(gigs.startsAt, new Date(Date.now() - 3 * GIG_REPEAT_DAYS * DAY_MS)),
            ),
          )
      : [];
    return {
      gigs: list.map((g) => ({
        ...gigView(g),
        applications: people
          .filter((p) => p.gigId === g.id)
          .map((p) => ({
            id: p.id,
            name: p.name,
            phone: p.phone,
            issuesInvoice: p.issuesInvoice,
            experience: p.experience,
            status: p.status,
            otherDays: worked.filter(
              (w) => w.userId === p.userId && w.gigId !== g.id && Math.abs(w.startsAt.getTime() - g.startsAt.getTime()) <= GIG_REPEAT_DAYS * DAY_MS,
            ).length,
          })),
      })),
    };
  });

  app.post("/merchant/gigs", limited(20), async (req, reply) => {
    const { day, from, to, ...input } = parse(gigInputSchema, req.body);
    const store = await ownStoreOf(db, req);
    const gig = await db.transaction(async (tx) => {
      const [fresh] = await tx.select({ status: stores.status, state: stores.state }).from(stores).where(eq(stores.id, store.id)).for("update");
      if (fresh?.status !== "active") throw new HttpError(409, "STORE_NOT_ACTIVE");
      const now = new Date();
      const period = gigPeriod({ day, from, to }, fresh.state, now);
      if (!period) throw new HttpError(409, "GIG_DAY_INVALID");
      if ((await tx.$count(gigs, and(eq(gigs.storeId, store.id), isNull(gigs.cancelledAt), gt(gigs.startsAt, now)))) >= MAX_OPEN_GIGS)
        throw new HttpError(409, "GIG_LIMIT");
      const [row] = await tx.insert(gigs).values({ ...input, ...period, storeId: store.id }).returning();
      return row!;
    });
    return reply.code(201).send({ gig: gigView(gig) });
  });

  app.post<{ Params: { id: string } }>("/merchant/gigs/:id/cancel", auth, async (req) => {
    const store = await ownStoreOf(db, req);
    const id = parseId(req.params.id);
    const [row] = await db
      .update(gigs)
      .set({ cancelledAt: new Date() })
      .where(and(eq(gigs.id, id), eq(gigs.storeId, store.id), isNull(gigs.cancelledAt), gt(gigs.startsAt, new Date())))
      .returning({ id: gigs.id });
    if (!row) throw new HttpError(409, "GIG_CLOSED");
    return { ok: true };
  });

  /** Escolher, recusar ou desfazer. A trava na vaga impede escolher mais gente do que o anunciado. */
  app.put<{ Params: { id: string } }>("/merchant/gig-applications/:id", auth, async (req) => {
    const { status } = parse(gigDecisionSchema, req.body);
    const store = await ownStoreOf(db, req);
    const id = parseId(req.params.id);
    await db.transaction(async (tx) => {
      const [gig] = await tx
        .select({ gig: gigs })
        .from(gigs)
        .innerJoin(gigApplications, eq(gigApplications.gigId, gigs.id))
        .where(and(eq(gigApplications.id, id), eq(gigs.storeId, store.id)))
        .for("update", { of: gigs })
        .then((r) => r.map((x) => x.gig));
      if (!gig) throw new HttpError(404, "NOT_FOUND");
      if (gig.cancelledAt || gig.endsAt <= new Date()) throw new HttpError(409, "GIG_CLOSED");
      const others = await tx.$count(
        gigApplications,
        and(eq(gigApplications.gigId, gig.id), eq(gigApplications.status, "chosen"), ne(gigApplications.id, id)),
      );
      if (status === "chosen" && others >= gig.slots) throw new HttpError(409, "GIG_FULL");
      const [row] = await tx
        .update(gigApplications)
        .set({ status, updatedAt: new Date() })
        .where(and(eq(gigApplications.id, id), ne(gigApplications.status, "withdrawn")))
        .returning({ id: gigApplications.id });
      if (!row) throw new HttpError(409, "GIG_WITHDRAWN");
    });
    return { status };
  });
}
