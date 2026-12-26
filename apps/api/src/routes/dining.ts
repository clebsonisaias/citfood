import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, asc, desc, eq, gt, inArray, isNull, ne } from "drizzle-orm";
import {
  diningButtons,
  diningCalls,
  diningSettings,
  diningSpots,
  diningStaff,
  stores,
  tabItems,
  tabPayments,
  tabRounds,
  tabs,
  type Database,
  type Tx,
} from "@citfood/db";
import {
  BUTTON_HUB_SILENT_MINUTES,
  LOW_BATTERY,
  canCancelItem,
  canMoveRound,
  methodsFor,
  openTabSchema,
  paymentInputSchema,
  reasonSchema,
  roundInputSchema,
  roundStatusSchema,
  storeTimeZone,
  updateTabSchema,
} from "@citfood/shared";
import { today } from "../services/daily-menu.js";
import { assertOpen, closeTab, diningAccess, itemView, lockTab, recordDining, tabDetails, tabView, type DiningAccess } from "../services/dining.js";
import { HttpError, parse, parseId } from "../services/http.js";
import { menuFor, priceItems } from "../services/quote.js";
import { dayMenu } from "./catalog.js";
import { sortSpots } from "./dining-setup.js";

type InStore = { storeId: string };
type InTab = InStore & { id: string };

/** Salão: garçom, caixa e dono. Toda rota confere se a pessoa trabalha na loja do endereço. */
export async function diningRoutes(app: FastifyInstance, opts: { db: Database }) {
  const { db } = opts;
  const signedIn = { preHandler: app.requireUser };
  const access = (req: FastifyRequest) => diningAccess(db, req as FastifyRequest<{ Params: InStore }>);

  const viewOf = async (storeId: string, rawId: string) => {
    const [tab] = await db.select().from(tabs).where(and(eq(tabs.id, parseId(rawId)), eq(tabs.storeId, storeId)));
    if (!tab) throw new HttpError(404, "NOT_FOUND");
    return tabView((await tabDetails(db, [tab]))[0]!);
  };
  /** Mudança numa comanda: trava, aplica, avisa as telas e devolve como ela ficou. */
  const change = async (a: DiningAccess, id: string, apply: (tx: Tx, tab: typeof tabs.$inferSelect) => Promise<void>) => {
    await db.transaction(async (tx) => {
      await apply(tx, await lockTab(tx, a.store.id, id));
      await recordDining(tx, a.store.id);
    });
    return { tab: await viewOf(a.store.id, id) };
  };

  /** Restaurantes em que a pessoa trabalha. */
  app.get("/dining/stores", signedIn, async (req) => {
    const user = req.user!;
    const on = and(eq(diningSettings.storeId, stores.id), eq(diningSettings.enabled, true));
    const [own, jobs] = await Promise.all([
      user.roles.includes("merchant")
        ? db.select({ id: stores.id, name: stores.name }).from(stores).innerJoin(diningSettings, on).where(eq(stores.ownerId, user.id))
        : Promise.resolve([]),
      db
        .select({ id: stores.id, name: stores.name, role: diningStaff.role })
        .from(diningStaff)
        .innerJoin(stores, eq(stores.id, diningStaff.storeId))
        .innerJoin(diningSettings, on)
        .where(eq(diningStaff.userId, user.id)),
    ]);
    return { stores: [...own.map((s) => ({ ...s, role: "owner" as const })), ...jobs] };
  });

  /** Tela principal: mesas com a conta de cada uma, chamados abertos e o que está pronto para servir. */
  app.get<{ Params: InStore }>("/dining/:storeId", signedIn, async (req) => {
    const a = await access(req);
    const storeId = a.store.id;
    const [spots, open, calls, buttons] = await Promise.all([
      db.select({ id: diningSpots.id, kind: diningSpots.kind, name: diningSpots.name }).from(diningSpots).where(eq(diningSpots.storeId, storeId)),
      db.select().from(tabs).where(and(eq(tabs.storeId, storeId), eq(tabs.status, "open"))),
      db
        .select({ id: diningCalls.id, spotId: diningCalls.spotId, kind: diningCalls.kind, presses: diningCalls.presses, createdAt: diningCalls.createdAt })
        .from(diningCalls)
        .where(and(eq(diningCalls.storeId, storeId), isNull(diningCalls.answeredAt)))
        .orderBy(asc(diningCalls.createdAt)),
      db.select().from(diningButtons).where(eq(diningButtons.storeId, storeId)),
    ]);
    const details = await tabDetails(db, open);
    const spotName = new Map(spots.map((s) => [s.id, s.name]));
    const silent = Date.now() - BUTTON_HUB_SILENT_MINUTES * 60_000;
    return {
      store: { id: storeId, name: a.store.name, state: a.store.state },
      me: { name: a.name, role: a.role, methods: methodsFor(a.role, a.settings.waiterMethods) },
      serviceBps: a.settings.serviceBps,
      spots: sortSpots(spots),
      tabs: details.map(({ tab, rounds, totals }) => ({
        id: tab.id,
        spotId: tab.spotId,
        note: tab.note,
        createdAt: tab.createdAt,
        billRequestedAt: tab.billRequestedAt,
        total: totals.total,
        balance: totals.balance,
        inKitchen: rounds.filter((r) => r.status === "sent").length,
        ready: rounds.filter((r) => r.status === "ready").length,
      })),
      calls,
      buttons: {
        low: buttons.filter((b) => b.spotId && b.battery !== null && b.battery <= LOW_BATTERY).map((b) => spotName.get(b.spotId!) ?? ""),
        /** A loja usa botões e a central parou de dar sinal. */
        offline: buttons.some((b) => b.spotId) && (a.settings.buttonsSeenAt?.getTime() ?? 0) < silent,
      },
      now: new Date(),
    };
  });

  app.get<{ Params: InStore }>("/dining/:storeId/menu", signedIn, async (req) => {
    const { store } = await access(req);
    const { menu, left } = await dayMenu(db, store);
    return { menu, left };
  });

  /** Envios ainda não servidos, para o quadro e a impressora da cozinha. */
  app.get<{ Params: InStore }>("/dining/:storeId/kitchen", signedIn, async (req) => {
    const { store } = await access(req);
    const rows = await db
      .select({ round: tabRounds, spotKind: tabs.spotKind, spotName: tabs.spotName, note: tabs.note })
      .from(tabRounds)
      .innerJoin(tabs, eq(tabs.id, tabRounds.tabId))
      .where(and(eq(tabRounds.storeId, store.id), ne(tabRounds.status, "served"), gt(tabRounds.createdAt, new Date(Date.now() - 86_400_000))))
      .orderBy(asc(tabRounds.createdAt));
    const items = rows.length
      ? await db.select().from(tabItems).where(inArray(tabItems.roundId, rows.map((r) => r.round.id))).orderBy(asc(tabItems.position))
      : [];
    return {
      timeZone: storeTimeZone(store.state),
      rounds: rows
        .map(({ round: r, ...tab }) => ({
          id: r.id,
          tabId: r.tabId,
          status: r.status,
          sentByName: r.sentByName,
          createdAt: r.createdAt,
          ...tab,
          items: items.filter((i) => i.roundId === r.id && !i.cancelledAt).map(itemView),
        }))
        .filter((r) => r.items.length > 0),
    };
  });

  /** Abre a comanda da mesa ou devolve a que já está aberta: dois garçons na mesma mesa caem na mesma conta. */
  app.post<{ Params: InStore }>("/dining/:storeId/tabs", signedIn, async (req, reply) => {
    const input = parse(openTabSchema, req.body);
    const a = await access(req);
    const tab = await db.transaction(async (tx) => {
      const [spot] = await tx
        .select()
        .from(diningSpots)
        .where(and(eq(diningSpots.id, input.spotId), eq(diningSpots.storeId, a.store.id)))
        .for("update");
      if (!spot) throw new HttpError(404, "NOT_FOUND");
      const [current] = await tx.select().from(tabs).where(and(eq(tabs.spotId, spot.id), eq(tabs.status, "open")));
      if (current) return current;
      if (a.store.status !== "active") throw new HttpError(409, "STORE_NOT_ACTIVE");
      const [row] = await tx
        .insert(tabs)
        .values({
          storeId: a.store.id,
          spotId: spot.id,
          spotKind: spot.kind,
          spotName: spot.name,
          note: input.note,
          serviceBps: a.settings.serviceBps,
          openedBy: a.userId,
          openedByName: a.name,
        })
        .returning();
      await recordDining(tx, a.store.id);
      return row!;
    });
    return reply.code(201).send({ tab: await viewOf(a.store.id, tab.id) });
  });

  /** Comandas encerradas nas últimas 24 horas, para conferir ou corrigir um pagamento. */
  app.get<{ Params: InStore }>("/dining/:storeId/closed", signedIn, async (req) => {
    const a = await access(req);
    if (a.role === "waiter") throw new HttpError(403, "FORBIDDEN");
    const rows = await db
      .select()
      .from(tabs)
      .where(and(eq(tabs.storeId, a.store.id), eq(tabs.status, "closed"), gt(tabs.subtotal, 0), gt(tabs.closedAt, new Date(Date.now() - 86_400_000))))
      .orderBy(desc(tabs.closedAt))
      .limit(200);
    return {
      tabs: rows.map((t) => ({ id: t.id, spot: { kind: t.spotKind, name: t.spotName }, note: t.note, closedAt: t.closedAt, total: t.subtotal + t.service })),
    };
  });

  app.get<{ Params: InTab }>("/dining/:storeId/tabs/:id", signedIn, async (req) => {
    const a = await access(req);
    return { tab: await viewOf(a.store.id, req.params.id) };
  });

  app.patch<{ Params: InTab }>("/dining/:storeId/tabs/:id", signedIn, async (req) => {
    const input = parse(updateTabSchema, req.body);
    const a = await access(req);
    return change(a, req.params.id, async (tx, tab) => {
      assertOpen(tab);
      const set: Partial<typeof tabs.$inferInsert> = {};
      if (input.note !== undefined) set.note = input.note;
      if (input.service !== undefined) set.serviceBps = input.service ? a.settings.serviceBps : 0;
      if (input.billRequested !== undefined) set.billRequestedAt = input.billRequested ? (tab.billRequestedAt ?? new Date()) : null;
      if (input.spotId && input.spotId !== tab.spotId) {
        const [spot] = await tx
          .select()
          .from(diningSpots)
          .where(and(eq(diningSpots.id, input.spotId), eq(diningSpots.storeId, a.store.id)))
          .for("update");
        if (!spot) throw new HttpError(404, "NOT_FOUND");
        if (await tx.$count(tabs, and(eq(tabs.spotId, spot.id), eq(tabs.status, "open")))) throw new HttpError(409, "SPOT_BUSY");
        Object.assign(set, { spotId: spot.id, spotKind: spot.kind, spotName: spot.name });
      }
      if (Object.keys(set).length) await tx.update(tabs).set(set).where(eq(tabs.id, tab.id));
    });
  });

  /** Envia itens para a cozinha e soma na conta, com o preço do servidor. */
  app.post<{ Params: InTab }>("/dining/:storeId/tabs/:id/rounds", signedIn, async (req, reply) => {
    const input = parse(roundInputSchema, req.body);
    const a = await access(req);
    await db.transaction(async (tx) => {
      // A trava na loja, a mesma dos pedidos de entrega, impede vender a última porção duas vezes.
      await tx.select({ id: stores.id }).from(stores).where(eq(stores.id, a.store.id)).for("update");
      const tab = await lockTab(tx, a.store.id, req.params.id);
      const sentAlready = await tx.$count(tabRounds, and(eq(tabRounds.tabId, tab.id), eq(tabRounds.idempotencyKey, input.idempotencyKey)));
      if (sentAlready) return;
      assertOpen(tab);
      const menuDay = today(a.store);
      const cart = priceItems(input.items, await menuFor(tx, a.store, input.items.map((i) => i.productId), menuDay));
      if (cart.subtotal !== input.expectedTotal) throw new HttpError(409, "PRICE_CHANGED", { total: cart.subtotal });
      const [round] = await tx
        .insert(tabRounds)
        .values({ storeId: a.store.id, tabId: tab.id, menuDay, sentBy: a.userId, sentByName: a.name, idempotencyKey: input.idempotencyKey })
        .returning({ id: tabRounds.id });
      await tx.insert(tabItems).values(cart.lines.map(({ person: _p, ...l }, position) => ({ ...l, roundId: round!.id, position })));
      // Pediu mais: a conta que estava indo para o caixa volta a ficar em aberto.
      if (tab.billRequestedAt) await tx.update(tabs).set({ billRequestedAt: null }).where(eq(tabs.id, tab.id));
      await recordDining(tx, a.store.id);
    });
    return reply.code(201).send({ tab: await viewOf(a.store.id, req.params.id) });
  });

  app.post<{ Params: InTab }>("/dining/:storeId/rounds/:id/status", signedIn, async (req) => {
    const { to } = parse(roundStatusSchema, req.body);
    const a = await access(req);
    await db.transaction(async (tx) => {
      const [round] = await tx
        .select()
        .from(tabRounds)
        .where(and(eq(tabRounds.id, parseId(req.params.id)), eq(tabRounds.storeId, a.store.id)))
        .for("update");
      if (!round) throw new HttpError(404, "NOT_FOUND");
      if (round.status === to) return; // outro aparelho já marcou
      if (!canMoveRound(round.status, to)) throw new HttpError(409, "INVALID_TRANSITION", { status: round.status });
      await tx.update(tabRounds).set({ status: to, updatedAt: new Date() }).where(eq(tabRounds.id, round.id));
      await recordDining(tx, a.store.id);
    });
    return { status: to };
  });

  app.post<{ Params: InTab & { itemId: string } }>("/dining/:storeId/tabs/:id/items/:itemId/cancel", signedIn, async (req) => {
    const { reason } = parse(reasonSchema, req.body);
    const a = await access(req);
    return change(a, req.params.id, async (tx, tab) => {
      assertOpen(tab);
      const [row] = await tx
        .select({ id: tabItems.id, cancelledAt: tabItems.cancelledAt, status: tabRounds.status })
        .from(tabItems)
        .innerJoin(tabRounds, eq(tabRounds.id, tabItems.roundId))
        .where(and(eq(tabItems.id, parseId(req.params.itemId)), eq(tabRounds.tabId, tab.id)))
        .for("update");
      if (!row) throw new HttpError(404, "NOT_FOUND");
      if (row.cancelledAt) return;
      if (!canCancelItem(a.role, row.status)) throw new HttpError(403, "CASHIER_ONLY");
      await tx
        .update(tabItems)
        .set({ cancelledAt: new Date(), cancelledByName: a.name, cancelReason: reason })
        .where(eq(tabItems.id, row.id));
    });
  });

  /** Registra um pagamento, inteiro ou parte. Quando não falta nada, a comanda fecha sozinha. */
  app.post<{ Params: InTab }>("/dining/:storeId/tabs/:id/payments", signedIn, async (req) => {
    const input = parse(paymentInputSchema, req.body);
    const a = await access(req);
    if (!methodsFor(a.role, a.settings.waiterMethods).includes(input.method)) throw new HttpError(403, "METHOD_NOT_ALLOWED");
    return change(a, req.params.id, async (tx, tab) => {
      const repeated = await tx.$count(tabPayments, and(eq(tabPayments.tabId, tab.id), eq(tabPayments.idempotencyKey, input.idempotencyKey)));
      if (repeated) return;
      assertOpen(tab);
      const [d] = await tabDetails(tx, [tab]);
      const { balance } = d!.totals;
      if (input.amount > balance) throw new HttpError(409, "PAYMENT_OVER", { balance });
      await tx.insert(tabPayments).values({ ...input, tabId: tab.id, takenBy: a.userId, takenByName: a.name });
      if (input.amount === balance) await closeTab(tx, tab, a.userId);
    });
  });

  /** Corrige um pagamento lançado errado. Se a comanda já tinha fechado, ela reabre. */
  app.post<{ Params: InTab & { paymentId: string } }>("/dining/:storeId/tabs/:id/payments/:paymentId/void", signedIn, async (req) => {
    const { reason } = parse(reasonSchema, req.body);
    const a = await access(req);
    if (a.role === "waiter") throw new HttpError(403, "CASHIER_ONLY");
    return change(a, req.params.id, async (tx, tab) => {
      const [p] = await tx
        .select()
        .from(tabPayments)
        .where(and(eq(tabPayments.id, parseId(req.params.paymentId)), eq(tabPayments.tabId, tab.id)));
      if (!p) throw new HttpError(404, "NOT_FOUND");
      if (p.voidedAt) return;
      if (tab.status === "closed") {
        if (!tab.spotId) throw new HttpError(409, "SPOT_GONE");
        await tx.select({ id: diningSpots.id }).from(diningSpots).where(eq(diningSpots.id, tab.spotId)).for("update");
        if (await tx.$count(tabs, and(eq(tabs.spotId, tab.spotId), eq(tabs.status, "open")))) throw new HttpError(409, "SPOT_BUSY");
        await tx.update(tabs).set({ status: "open", closedAt: null, closedBy: null, subtotal: 0, service: 0 }).where(eq(tabs.id, tab.id));
      }
      await tx.update(tabPayments).set({ voidedAt: new Date(), voidedByName: a.name, voidReason: reason }).where(eq(tabPayments.id, p.id));
    });
  });

  /** Encerra uma comanda sem nada a pagar: aberta por engano ou com os itens cancelados. */
  app.post<{ Params: InTab }>("/dining/:storeId/tabs/:id/close", signedIn, async (req) => {
    const a = await access(req);
    return change(a, req.params.id, async (tx, tab) => {
      if (tab.status === "open") await closeTab(tx, tab, a.userId);
    });
  });

  app.post<{ Params: InTab }>("/dining/:storeId/calls/:id/answer", signedIn, async (req) => {
    const a = await access(req);
    const id = parseId(req.params.id);
    await db.transaction(async (tx) => {
      const [done] = await tx
        .update(diningCalls)
        .set({ answeredAt: new Date(), answeredByName: a.name })
        .where(and(eq(diningCalls.id, id), eq(diningCalls.storeId, a.store.id), isNull(diningCalls.answeredAt)))
        .returning({ id: diningCalls.id });
      // Outro garçom pode ter atendido antes: o resultado é o mesmo.
      if (done) await recordDining(tx, a.store.id);
    });
    return { ok: true };
  });
}
