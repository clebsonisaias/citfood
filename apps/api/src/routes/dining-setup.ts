import { randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { and, asc, desc, eq, gt } from "drizzle-orm";
import {
  diningButtons,
  diningCalls,
  diningSettings,
  diningSpots,
  diningStaff,
  stores,
  tabs,
  type Database,
} from "@citfood/db";
import { diningSettingsSchema, spotsInputSchema, staffInputSchema } from "@citfood/shared";
import { z } from "zod";
import { hashToken } from "../auth/sessions.js";
import { recordDining } from "../services/dining.js";
import { HttpError, parse, parseId } from "../services/http.js";
import { ownStoreOf } from "../services/own-store.js";

const MAX_SPOTS = 400;
const MAX_STAFF = 60;
const INVITE_HOURS = 48;
const secret = (bytes: number) => randomBytes(bytes).toString("base64url");

/** Configuração do salão, só para o dono: regra de recebimento, mesas, equipe e botões. */
export async function diningSetupRoutes(app: FastifyInstance, opts: { db: Database }) {
  const { db } = opts;
  const merchant = { preHandler: app.requireRole("merchant") };

  app.get("/merchant/dining", merchant, async (req) => {
    const store = await ownStoreOf(db, req);
    const [[settings], spots, staff, buttons] = await Promise.all([
      db.select().from(diningSettings).where(eq(diningSettings.storeId, store.id)),
      db.select().from(diningSpots).where(eq(diningSpots.storeId, store.id)).orderBy(asc(diningSpots.createdAt)),
      db.select().from(diningStaff).where(eq(diningStaff.storeId, store.id)).orderBy(asc(diningStaff.createdAt)),
      db.select().from(diningButtons).where(eq(diningButtons.storeId, store.id)).orderBy(desc(diningButtons.seenAt)),
    ]);
    return {
      settings: {
        enabled: settings?.enabled ?? false,
        waiterMethods: settings?.waiterMethods ?? [],
        serviceBps: settings?.serviceBps ?? 0,
        hasButtonKey: !!settings?.buttonKeyHash,
        buttonsSeenAt: settings?.buttonsSeenAt ?? null,
      },
      spots: sortSpots(spots).map(({ id, kind, name, token }) => ({ id, kind, name, token })),
      staff: staff.map((s) => ({ id: s.id, name: s.name, role: s.role, joined: !!s.userId, inviteExpiresAt: s.inviteExpiresAt })),
      buttons: buttons.map(({ buttonId, spotId, battery, seenAt }) => ({ buttonId, spotId, battery, seenAt })),
      now: new Date(),
    };
  });

  app.put("/merchant/dining/settings", merchant, async (req) => {
    const input = parse(diningSettingsSchema, req.body);
    const store = await ownStoreOf(db, req);
    await db.transaction(async (tx) => {
      // Desligar com conta aberta esconderia dinheiro a receber.
      if (!input.enabled && (await tx.$count(tabs, and(eq(tabs.storeId, store.id), eq(tabs.status, "open")))))
        throw new HttpError(409, "TABS_OPEN");
      await tx
        .insert(diningSettings)
        .values({ storeId: store.id, ...input })
        .onConflictDoUpdate({ target: diningSettings.storeId, set: { ...input, updatedAt: new Date() } });
      await recordDining(tx, store.id);
    });
    return { settings: input };
  });

  app.post("/merchant/dining/spots", merchant, async (req, reply) => {
    const input = parse(spotsInputSchema, req.body);
    const store = await ownStoreOf(db, req);
    const names = "name" in input ? [input.name] : Array.from({ length: input.to - input.from + 1 }, (_, i) => String(input.from + i));
    const created = await db.transaction(async (tx) => {
      await tx.select({ id: stores.id }).from(stores).where(eq(stores.id, store.id)).for("update");
      if ((await tx.$count(diningSpots, eq(diningSpots.storeId, store.id))) + names.length > MAX_SPOTS) throw new HttpError(409, "SPOT_LIMIT");
      const rows = await tx
        .insert(diningSpots)
        .values(names.map((name) => ({ storeId: store.id, kind: input.kind, name, token: secret(16) })))
        // Repetir a faixa só completa o que falta.
        .onConflictDoNothing()
        .returning({ id: diningSpots.id });
      if (!rows.length) throw new HttpError(409, "SPOT_EXISTS");
      await recordDining(tx, store.id);
      return rows.length;
    });
    return reply.code(201).send({ created });
  });

  app.delete<{ Params: { id: string } }>("/merchant/dining/spots/:id", merchant, async (req, reply) => {
    const store = await ownStoreOf(db, req);
    const id = parseId(req.params.id);
    await db.transaction(async (tx) => {
      // A mesma trava usada ao abrir a comanda: a mesa não some com uma conta nascendo.
      const [spot] = await tx
        .select({ id: diningSpots.id })
        .from(diningSpots)
        .where(and(eq(diningSpots.id, id), eq(diningSpots.storeId, store.id)))
        .for("update");
      if (!spot) throw new HttpError(404, "NOT_FOUND");
      if (await tx.$count(tabs, and(eq(tabs.spotId, id), eq(tabs.status, "open")))) throw new HttpError(409, "SPOT_BUSY");
      await tx.delete(diningSpots).where(eq(diningSpots.id, id));
      await recordDining(tx, store.id);
    });
    return reply.code(204).send();
  });

  /** O convite aparece uma vez; no banco fica só o hash. */
  app.post("/merchant/dining/staff", merchant, async (req, reply) => {
    const input = parse(staffInputSchema, req.body);
    const store = await ownStoreOf(db, req);
    if ((await db.$count(diningStaff, eq(diningStaff.storeId, store.id))) >= MAX_STAFF) throw new HttpError(409, "STAFF_LIMIT");
    const invite = secret(24);
    const [row] = await db
      .insert(diningStaff)
      .values({ ...input, storeId: store.id, inviteHash: hashToken(invite), inviteExpiresAt: new Date(Date.now() + INVITE_HOURS * 3_600_000) })
      .returning({ id: diningStaff.id });
    return reply.code(201).send({ id: row!.id, invite });
  });

  app.delete<{ Params: { id: string } }>("/merchant/dining/staff/:id", merchant, async (req, reply) => {
    const store = await ownStoreOf(db, req);
    const [gone] = await db
      .delete(diningStaff)
      .where(and(eq(diningStaff.id, parseId(req.params.id)), eq(diningStaff.storeId, store.id)))
      .returning({ userId: diningStaff.userId });
    if (!gone) throw new HttpError(404, "NOT_FOUND");
    if (gone.userId) app.disconnectUser(gone.userId);
    return reply.code(204).send();
  });

  const inviteLimit = { config: { rateLimit: { max: 20, timeWindow: "1 minute" } }, preHandler: app.requireUser };
  const pending = (token: string) =>
    and(eq(diningStaff.inviteHash, hashToken(token)), gt(diningStaff.inviteExpiresAt, new Date()));

  app.get<{ Params: { token: string } }>("/dining/invites/:token", inviteLimit, async (req) => {
    const [row] = await db
      .select({ name: diningStaff.name, role: diningStaff.role, storeName: stores.name })
      .from(diningStaff)
      .innerJoin(stores, eq(stores.id, diningStaff.storeId))
      .where(pending(req.params.token));
    if (!row) throw new HttpError(404, "INVITE_INVALID");
    return row;
  });

  app.post<{ Params: { token: string } }>("/dining/invites/:token", inviteLimit, async (req) => {
    const userId = req.user!.id;
    const storeId = await db.transaction(async (tx) => {
      const [row] = await tx
        .select({ id: diningStaff.id, storeId: diningStaff.storeId, ownerId: stores.ownerId })
        .from(diningStaff)
        .innerJoin(stores, eq(stores.id, diningStaff.storeId))
        .where(pending(req.params.token))
        .for("update", { of: diningStaff });
      if (!row) throw new HttpError(404, "INVITE_INVALID");
      if (row.ownerId === userId) throw new HttpError(409, "INVITE_OWN_STORE");
      // Convite novo para quem já é da equipe troca a função antiga.
      await tx.delete(diningStaff).where(and(eq(diningStaff.storeId, row.storeId), eq(diningStaff.userId, userId)));
      await tx.update(diningStaff).set({ userId, inviteHash: null, inviteExpiresAt: null }).where(eq(diningStaff.id, row.id));
      return row.storeId;
    });
    return { storeId };
  });

  /** Chave da central dos botões. Gerar outra invalida a anterior. */
  app.post("/merchant/dining/button-key", merchant, async (req) => {
    const store = await ownStoreOf(db, req);
    const key = secret(32);
    const [row] = await db
      .update(diningSettings)
      .set({ buttonKeyHash: hashToken(key), buttonsSeenAt: null, updatedAt: new Date() })
      .where(eq(diningSettings.storeId, store.id))
      .returning({ storeId: diningSettings.storeId });
    if (!row) throw new HttpError(409, "DINING_OFF");
    return { key };
  });

  /** Diz em que mesa o botão fica; sem mesa, ele é esquecido. */
  app.put<{ Params: { id: string } }>("/merchant/dining/buttons/:id", merchant, async (req) => {
    const { spotId } = parse(z.object({ spotId: z.uuid().nullable() }), req.body);
    const store = await ownStoreOf(db, req);
    const own = and(eq(diningButtons.storeId, store.id), eq(diningButtons.buttonId, req.params.id));
    if (!spotId) {
      await db.delete(diningButtons).where(own);
      return { spotId };
    }
    const [spot] = await db
      .select({ id: diningSpots.id })
      .from(diningSpots)
      .where(and(eq(diningSpots.id, spotId), eq(diningSpots.storeId, store.id)));
    if (!spot) throw new HttpError(404, "NOT_FOUND");
    const [row] = await db.update(diningButtons).set({ spotId }).where(own).returning({ spotId: diningButtons.spotId });
    if (!row) throw new HttpError(404, "NOT_FOUND");
    return row;
  });

  /** Tempo de resposta dos últimos chamados, para o dono acompanhar o atendimento. */
  app.get("/merchant/dining/calls", merchant, async (req) => {
    const store = await ownStoreOf(db, req);
    const rows = await db
      .select({ call: diningCalls, spotName: diningSpots.name, spotKind: diningSpots.kind })
      .from(diningCalls)
      .innerJoin(diningSpots, eq(diningSpots.id, diningCalls.spotId))
      .where(eq(diningCalls.storeId, store.id))
      .orderBy(desc(diningCalls.createdAt))
      .limit(30);
    return {
      calls: rows.map(({ call: c, ...spot }) => ({
        id: c.id,
        ...spot,
        kind: c.kind,
        source: c.source,
        presses: c.presses,
        createdAt: c.createdAt,
        answeredAt: c.answeredAt,
        answeredByName: c.answeredByName,
      })),
    };
  });
}

/** Mesa 2 antes da mesa 10; nomes por último, em ordem alfabética. */
export const sortSpots = <T extends { name: string }>(spots: T[]): T[] =>
  [...spots].sort((a, b) => a.name.localeCompare(b.name, "pt-BR", { numeric: true }));
