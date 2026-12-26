import type { FastifyInstance } from "fastify";
import { and, eq, isNull, sql } from "drizzle-orm";
import { diningButtons, diningCalls, diningSettings, diningSpots, stores, type Database, type Tx } from "@citfood/db";
import { buttonSignalSchema, callInputSchema, type CallKind } from "@citfood/shared";
import { hashToken } from "../auth/sessions.js";
import { recordDining } from "../services/dining.js";
import { HttpError, parse } from "../services/http.js";

const MAX_BUTTONS = 400;
const TOKEN = /^[\w-]{22}$/;

/** Um chamado aberto por mesa: apertar de novo só soma, então ninguém enche a tela do garçom. */
async function call(tx: Tx, storeId: string, spotId: string, kind: CallKind, source: "qr" | "button") {
  await tx
    .insert(diningCalls)
    .values({ storeId, spotId, kind, source })
    .onConflictDoUpdate({
      target: diningCalls.spotId,
      targetWhere: sql`${diningCalls.answeredAt} is null`,
      set: { presses: sql`${diningCalls.presses} + 1`, ...(kind === "bill" ? { kind } : {}) },
    });
  await recordDining(tx, storeId);
}

/** Entradas do chamado de garçom, sem conta: o QR code da mesa e a central dos botões. */
export async function callRoutes(app: FastifyInstance, opts: { db: Database }) {
  const { db } = opts;

  /** As mesas dividem o Wi-Fi do restaurante, então o limite é por mesa, e não por IP. */
  const perSpot = (max: number) => ({
    config: { rateLimit: { max, timeWindow: "1 minute", keyGenerator: (r: { params: unknown }) => `mesa:${(r.params as { token: string }).token.slice(0, 40)}` } },
  });

  const spotOf = async (token: string) => {
    if (!TOKEN.test(token)) throw new HttpError(404, "SPOT_NOT_FOUND");
    const [row] = await db
      .select({ id: diningSpots.id, kind: diningSpots.kind, name: diningSpots.name, storeId: stores.id, storeName: stores.name })
      .from(diningSpots)
      .innerJoin(stores, eq(stores.id, diningSpots.storeId))
      .innerJoin(diningSettings, and(eq(diningSettings.storeId, stores.id), eq(diningSettings.enabled, true)))
      .where(eq(diningSpots.token, token));
    if (!row) throw new HttpError(404, "SPOT_NOT_FOUND");
    return row;
  };

  app.get<{ Params: { token: string } }>("/calls/:token", perSpot(60), async (req) => {
    const spot = await spotOf(req.params.token);
    const [open] = await db
      .select({ kind: diningCalls.kind, createdAt: diningCalls.createdAt })
      .from(diningCalls)
      .where(and(eq(diningCalls.spotId, spot.id), isNull(diningCalls.answeredAt)));
    return { storeName: spot.storeName, spot: { kind: spot.kind, name: spot.name }, call: open ?? null };
  });

  app.post<{ Params: { token: string } }>("/calls/:token", perSpot(10), async (req, reply) => {
    const { kind } = parse(callInputSchema, req.body ?? {});
    const spot = await spotOf(req.params.token);
    await db.transaction((tx) => call(tx, spot.storeId, spot.id, kind, "qr"));
    return reply.code(202).send({ ok: true });
  });

  /**
   * Sinal da central dos botões (docs/BOTOES.md). Qualquer marca serve, desde que a central mande este formato.
   * Botão novo fica guardado sem mesa até a loja dizer onde ele está.
   */
  app.post("/buttons/signal", { config: { rateLimit: { max: 600, timeWindow: "1 minute" } } }, async (req) => {
    const key = /^Bearer ([\w-]{43})$/.exec(req.headers.authorization ?? "")?.[1];
    if (!key) throw new HttpError(401, "BUTTON_KEY_INVALID");
    const signal = parse(buttonSignalSchema, req.body ?? {});
    return db.transaction(async (tx) => {
      const now = new Date();
      const [hub] = await tx
        .update(diningSettings)
        .set({ buttonsSeenAt: now })
        .where(eq(diningSettings.buttonKeyHash, hashToken(key)))
        .returning({ storeId: diningSettings.storeId, enabled: diningSettings.enabled });
      if (!hub) throw new HttpError(401, "BUTTON_KEY_INVALID");
      if (!signal.button) return { status: "alive" };
      const seen = { seenAt: now, ...(signal.battery == null ? {} : { battery: signal.battery }) };
      const mine = and(eq(diningButtons.storeId, hub.storeId), eq(diningButtons.buttonId, signal.button));
      let [button] = await tx.update(diningButtons).set(seen).where(mine).returning();
      if (!button) {
        if ((await tx.$count(diningButtons, eq(diningButtons.storeId, hub.storeId))) >= MAX_BUTTONS) throw new HttpError(409, "BUTTON_LIMIT");
        [button] = await tx.insert(diningButtons).values({ storeId: hub.storeId, buttonId: signal.button, ...seen }).returning();
      }
      if (!button!.spotId) return { status: "unassigned" };
      if (!signal.pressed || !hub.enabled) return { status: "seen" };
      await call(tx, hub.storeId, button!.spotId, "waiter", "button");
      return { status: "called" };
    });
  });
}
