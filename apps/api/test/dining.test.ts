import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Redis } from "ioredis";
import { createDb, relayOutbox, runMigrations } from "@citfood/db";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import type { Geocoder } from "../src/services/geocoder.js";

const { DATABASE_URL, REDIS_URL } = process.env;
const ORIGIN = "http://localhost:3000";
const geocoder: Geocoder = { lookupCep: async () => null, locate: async () => ({ lat: -2.53, lng: -44.3 }) };

describe.skipIf(!DATABASE_URL || !REDIS_URL)("salão: comanda, caixa e chamado do garçom", () => {
  const conn = createDb(DATABASE_URL ?? "postgres://invalid", { max: 10 });
  const redis = new Redis(REDIS_URL ?? "redis://invalid", { lazyConnect: true });
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    await runMigrations(DATABASE_URL!);
    await redis.connect();
    const config = loadConfig({ NODE_ENV: "test", DATABASE_URL, REDIS_URL, WEB_ORIGIN: ORIGIN });
    app = await buildApp({ config, db: conn.db, sql: conn.sql, redis, geocoder });
    await app.ready();
  });
  beforeEach(async () => {
    await conn.sql`truncate users, stores, orders, outbox cascade`;
    const keys = await redis.keys("cf-*");
    if (keys.length) await redis.del(...keys);
  });
  afterAll(async () => {
    await app?.close();
    await conn.close();
    redis.disconnect();
  });

  type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  const send = async (method: Method, url: string, payload?: object, headers: Record<string, string> = {}) => {
    const res = await app.inject({ method, url, headers, payload });
    return { status: res.statusCode, body: res.body ? res.json() : null };
  };
  async function signUp(name: string) {
    const res = await app.inject({
      method: "POST",
      url: "/auth/register",
      headers: { origin: ORIGIN },
      payload: { name, email: `${name.toLowerCase()}@exemplo.com`, password: "senha-muito-segura" },
    });
    const cookie = `cf_session=${res.cookies[0]!.value}`;
    return { id: res.json().user.id as string, call: (m: Method, url: string, body?: object) => send(m, url, body, { origin: ORIGIN, cookie }) };
  }
  type Person = Awaited<ReturnType<typeof signUp>>;

  async function openStore(ownerName = "Dono") {
    const owner = await signUp(ownerName);
    const store = (
      await owner.call("POST", "/merchant/store", {
        name: `Bar ${ownerName}`,
        category: "Lanches",
        phone: "98991234567",
        document: "11.222.333/0001-81",
        address: { street: "Rua A", number: "1", neighborhood: "Centro", city: "São Luís", state: "MA", zip: "65000000" },
        minOrder: 0,
        etaMinutes: 40,
        feeBaseKm: 1,
        feeBase: 500,
        feePerKm: 200,
        maxKm: 8,
      })
    ).body.store;
    await conn.sql`update stores set status = 'active' where id = ${store.id}`;
    await conn.sql`insert into user_roles (user_id, role) values (${owner.id}, 'merchant')`;
    const { category } = (await owner.call("POST", "/merchant/categories", { name: "Bebidas" })).body;
    const soda = (await owner.call("POST", "/merchant/products", { categoryId: category.id, name: "Refrigerante", price: 700 })).body.product.id as string;
    return { owner, storeId: store.id as string, categoryId: category.id as string, soda };
  }
  const settings = (over: object = {}) => ({ enabled: true, waiterMethods: [], serviceBps: 1000, ...over });

  /** Loja com mesas 1 a 3, garçom (Gil) e caixa (Caio). */
  async function openRoom(over: object = {}) {
    const shop = await openStore();
    const { owner, storeId } = shop;
    expect((await owner.call("PUT", "/merchant/dining/settings", settings(over))).status).toBe(200);
    expect((await owner.call("POST", "/merchant/dining/spots", { kind: "table", from: 1, to: 3 })).body).toEqual({ created: 3 });
    const hire = async (person: Person, role: string) => {
      const { invite, id } = (await owner.call("POST", "/merchant/dining/staff", { name: `${role} da casa`, role })).body;
      expect((await person.call("POST", `/dining/invites/${invite}`)).body).toEqual({ storeId });
      return { invite: invite as string, staffId: id as string };
    };
    const waiter = await signUp("Gil");
    const cashier = await signUp("Caio");
    const hired = await hire(waiter, "waiter");
    await hire(cashier, "cashier");
    const spots = (await owner.call("GET", "/merchant/dining")).body.spots as { id: string; name: string; token: string }[];
    const base = `/dining/${storeId}`;
    const open = async (who: Person, spot = 0) => (await who.call("POST", `${base}/tabs`, { spotId: spots[spot]!.id })).body.tab;
    const order = (who: Person, tabId: string, quantity = 2, over: object = {}) =>
      who.call("POST", `${base}/tabs/${tabId}/rounds`, {
        items: [{ productId: shop.soda, quantity }],
        expectedTotal: 700 * quantity,
        idempotencyKey: randomUUID(),
        ...over,
      });
    const pay = (who: Person, tabId: string, method: string, amount: number, over: object = {}) =>
      who.call("POST", `${base}/tabs/${tabId}/payments`, { method, amount, idempotencyKey: randomUUID(), ...over });
    return { ...shop, waiter, cashier, hired, spots, base, open, order, pay };
  }

  it("garçom abre a comanda, lança, manda para o caixa, e o caixa recebe em partes", async () => {
    const r = await openRoom();
    const tab = await r.open(r.waiter);
    // Outro garçom na mesma mesa cai na mesma conta.
    expect((await r.open(r.owner)).id).toBe(tab.id);

    const key = randomUUID();
    expect((await r.order(r.waiter, tab.id, 2, { idempotencyKey: key })).body.tab.totals).toEqual({ subtotal: 1400, service: 140, total: 1540, paid: 0, balance: 1540 });
    // Reenvio com sinal ruim não repete o pedido.
    expect((await r.order(r.waiter, tab.id, 2, { idempotencyKey: key })).body.tab.rounds).toHaveLength(1);
    expect((await r.order(r.waiter, tab.id, 1, { expectedTotal: 1 })).body).toMatchObject({ error: "PRICE_CHANGED", total: 700 });

    const kitchen = (await r.owner.call("GET", `${r.base}/kitchen`)).body.rounds;
    expect(kitchen).toMatchObject([{ spotName: "1", status: "sent", sentByName: "waiter da casa", items: [{ name: "Refrigerante", quantity: 2 }] }]);
    expect((await r.owner.call("POST", `${r.base}/rounds/${kitchen[0].id}/status`, { to: "ready" })).status).toBe(200);
    expect((await r.waiter.call("GET", r.base)).body.tabs).toMatchObject([{ id: tab.id, total: 1540, ready: 1, inKitchen: 0 }]);
    expect((await r.waiter.call("POST", `${r.base}/rounds/${kitchen[0].id}/status`, { to: "served" })).status).toBe(200);
    expect((await r.waiter.call("POST", `${r.base}/rounds/${kitchen[0].id}/status`, { to: "sent" })).status).toBe(409);

    // Regra padrão: o garçom não recebe nada.
    expect((await r.waiter.call("GET", r.base)).body.me).toMatchObject({ role: "waiter", methods: [] });
    expect((await r.pay(r.waiter, tab.id, "cash", 1540)).body.error).toBe("METHOD_NOT_ALLOWED");
    expect((await r.waiter.call("PATCH", `${r.base}/tabs/${tab.id}`, { billRequested: true })).body.tab.billRequestedAt).toBeTruthy();

    expect((await r.pay(r.cashier, tab.id, "pix", 9999)).body).toMatchObject({ error: "PAYMENT_OVER", balance: 1540 });
    expect((await r.pay(r.cashier, tab.id, "pix", 1000)).body.tab).toMatchObject({ status: "open", totals: { balance: 540 } });
    const done = (await r.pay(r.cashier, tab.id, "cash", 540, { received: 1000 })).body.tab;
    expect(done).toMatchObject({ status: "closed", totals: { balance: 0 } });
    expect((await r.order(r.waiter, tab.id)).body.error).toBe("TAB_CLOSED");
    // Mesa livre: a próxima conta é nova.
    expect((await r.open(r.waiter)).id).not.toBe(tab.id);

    expect((await r.owner.call("GET", "/merchant/summary")).body).toMatchObject({
      orders: 0,
      dining: { tabs: 1, total: 1540, service: 140, methods: { cash: 540, pix: 1000, card: 0 }, open: { tabs: 1, total: 0 } },
    });
  });

  it("com a regra liberada, o garçom recebe só nas formas escolhidas, e o cliente pode tirar o serviço", async () => {
    const r = await openRoom({ waiterMethods: ["card"] });
    const tab = await r.open(r.waiter);
    await r.order(r.waiter, tab.id);
    expect((await r.waiter.call("PATCH", `${r.base}/tabs/${tab.id}`, { service: false })).body.tab.totals.total).toBe(1400);
    expect((await r.pay(r.waiter, tab.id, "pix", 1400)).status).toBe(403);
    expect((await r.pay(r.waiter, tab.id, "card", 1400)).body.tab.status).toBe("closed");
  });

  it("dois pagamentos ao mesmo tempo não passam do valor da conta", async () => {
    const r = await openRoom();
    const tab = await r.open(r.waiter);
    await r.order(r.waiter, tab.id);
    const both = await Promise.all([r.pay(r.cashier, tab.id, "pix", 1540), r.pay(r.owner, tab.id, "card", 1540)]);
    expect(both.map((b) => b.status).sort()).toEqual([200, 409]);
    const [sum] = await conn.sql`select sum(amount)::int as n from tab_payments`;
    expect(sum!.n).toBe(1540);
  });

  it("cancela item com motivo, corrige pagamento e reabre a comanda", async () => {
    const r = await openRoom({ serviceBps: 0 });
    const tab = await r.open(r.waiter);
    await r.order(r.waiter, tab.id, 1);
    const second = (await r.order(r.waiter, tab.id, 2)).body.tab.rounds[1];
    const cancel = (who: Person, itemId: string, reason = "Cliente desistiu") =>
      who.call("POST", `${r.base}/tabs/${tab.id}/items/${itemId}/cancel`, { reason });
    expect((await cancel(r.waiter, second.items[0].id, "")).status).toBe(400);
    await r.owner.call("POST", `${r.base}/rounds/${second.id}/status`, { to: "ready" });
    expect((await cancel(r.waiter, second.items[0].id)).body.error).toBe("CASHIER_ONLY");
    const after = (await cancel(r.cashier, second.items[0].id)).body.tab;
    expect(after.totals.total).toBe(700);
    expect(after.rounds[1].items[0].cancelled).toEqual({ by: "cashier da casa", reason: "Cliente desistiu" });

    expect((await r.waiter.call("POST", `${r.base}/tabs/${tab.id}/close`)).body).toMatchObject({ error: "TAB_UNPAID", balance: 700 });
    const paid = (await r.pay(r.cashier, tab.id, "card", 700)).body.tab;
    const undo = (who: Person) => who.call("POST", `${r.base}/tabs/${tab.id}/payments/${paid.payments[0].id}/void`, { reason: "Era dinheiro" });
    expect((await undo(r.waiter)).status).toBe(403);
    expect((await r.waiter.call("GET", `${r.base}/closed`)).status).toBe(403);
    expect((await r.cashier.call("GET", `${r.base}/closed`)).body.tabs).toMatchObject([{ id: tab.id, total: 700 }]);
    expect((await undo(r.cashier)).body.tab).toMatchObject({ status: "open", totals: { balance: 700 } });
    expect((await r.pay(r.cashier, tab.id, "cash", 700)).body.tab.status).toBe("closed");
    // Com outra conta já aberta na mesa, a antiga não reabre por cima.
    await r.open(r.waiter);
    const last = (await r.cashier.call("GET", `${r.base}/tabs/${tab.id}`)).body.tab.payments[1];
    expect((await r.cashier.call("POST", `${r.base}/tabs/${tab.id}/payments/${last.id}/void`, { reason: "Teste" })).body.error).toBe("SPOT_BUSY");
  });

  it("muda de mesa, só para uma livre, e não apaga mesa com conta aberta", async () => {
    const r = await openRoom();
    const a = await r.open(r.waiter, 0);
    await r.open(r.waiter, 1);
    const move = (spot: number) => r.waiter.call("PATCH", `${r.base}/tabs/${a.id}`, { spotId: r.spots[spot]!.id });
    expect((await move(1)).body.error).toBe("SPOT_BUSY");
    expect((await move(2)).body.tab.spot.name).toBe("3");
    expect((await r.owner.call("DELETE", `/merchant/dining/spots/${r.spots[2]!.id}`)).body.error).toBe("SPOT_BUSY");
    expect((await r.owner.call("DELETE", `/merchant/dining/spots/${r.spots[0]!.id}`)).status).toBe(204);
    expect((await r.owner.call("PUT", "/merchant/dining/settings", settings({ enabled: false }))).body.error).toBe("TABS_OPEN");
  });

  it("isola as lojas, e o convite vale uma vez", async () => {
    const r = await openRoom();
    const other = await openStore("Rival");
    await other.owner.call("PUT", "/merchant/dining/settings", settings());
    const tab = await r.open(r.waiter);
    const stranger = await signUp("Curioso");
    for (const who of [stranger, other.owner]) {
      expect((await who.call("GET", r.base)).status).toBe(404);
      expect((await r.order(who, tab.id)).status).toBe(404);
      expect((await r.pay(who, tab.id, "cash", 1)).status).toBe(404);
    }
    // Pela própria loja, o rival não alcança a comanda nem a mesa da outra.
    const theirs = `/dining/${other.storeId}`;
    expect((await other.owner.call("GET", `${theirs}/tabs/${tab.id}`)).status).toBe(404);
    expect((await other.owner.call("POST", `${theirs}/tabs`, { spotId: r.spots[0]!.id })).status).toBe(404);
    expect((await other.owner.call("DELETE", `/merchant/dining/staff/${r.hired.staffId}`)).status).toBe(404);
    // Item de outra loja não entra na comanda.
    expect((await r.order(r.waiter, tab.id, 1, { items: [{ productId: other.soda, quantity: 1 }] })).body.error).toBe("PRODUCT_UNAVAILABLE");

    expect((await stranger.call("POST", `/dining/invites/${r.hired.invite}`)).body.error).toBe("INVITE_INVALID");
    expect((await r.waiter.call("PUT", "/merchant/dining/settings", settings())).status).toBe(403);
    expect((await send("GET", r.base)).status).toBe(401);
    // Quem sai da equipe perde o acesso na hora.
    expect((await r.owner.call("DELETE", `/merchant/dining/staff/${r.hired.staffId}`)).status).toBe(204);
    expect((await r.waiter.call("GET", r.base)).status).toBe(404);
  });

  it("as porções da marmita são as mesmas para o salão e a entrega", async () => {
    const r = await openRoom({ serviceBps: 0 });
    const { group } = (await r.owner.call("POST", "/merchant/meal-groups", { name: "Proteína", options: [{ name: "Frango", price: 0 }] })).body;
    const food = group.options[0].id as string;
    const meal = (
      await r.owner.call("POST", "/merchant/products", {
        categoryId: r.categoryId, name: "Prato", price: 2000, mealRules: [{ groupId: group.id, min: 1, max: 1 }],
      })
    ).body.product.id;
    const { days } = (await r.owner.call("GET", "/merchant/store")).body.daily;
    await r.owner.call("PUT", `/merchant/daily-menu/${days[0].day}`, { itemIds: [food], portions: { [food]: 3 } });
    const tab = await r.open(r.waiter);
    const plates = (quantity: number) =>
      r.order(r.waiter, tab.id, quantity, { items: [{ productId: meal, quantity, optionIds: [food] }], expectedTotal: 2000 * quantity });
    expect((await plates(2)).status).toBe(201);
    expect((await plates(2)).body).toMatchObject({ error: "PORTIONS_LEFT", left: 1 });
    expect((await r.waiter.call("GET", `${r.base}/menu`)).body.left).toEqual({ [food]: 1 });
    // Cancelar devolve a porção.
    const item = (await r.waiter.call("GET", `${r.base}/tabs/${tab.id}`)).body.tab.rounds[0].items[0].id;
    await r.waiter.call("POST", `${r.base}/tabs/${tab.id}/items/${item}/cancel`, { reason: "Mesa errada" });
    expect((await plates(3)).status).toBe(201);
  });

  it("chama o garçom pelo QR e pelo botão, com um chamado aberto por mesa", async () => {
    const r = await openRoom();
    const table = `/calls/${r.spots[0]!.token}`;
    expect((await send("GET", table)).body).toMatchObject({ spot: { name: "1" }, call: null });
    expect((await send("POST", table, {})).status).toBe(202);
    expect((await send("POST", table, { kind: "bill" })).status).toBe(202);
    expect((await send("POST", `/calls/${"x".repeat(22)}`, {})).status).toBe(404);
    const [call] = (await r.waiter.call("GET", r.base)).body.calls;
    expect(call).toMatchObject({ spotId: r.spots[0]!.id, kind: "bill", presses: 2 });
    expect((await r.waiter.call("POST", `${r.base}/calls/${call.id}/answer`)).status).toBe(200);
    expect((await r.waiter.call("GET", r.base)).body.calls).toEqual([]);
    expect((await send("GET", table)).body.call).toBeNull();

    const { key } = (await r.owner.call("POST", "/merchant/dining/button-key")).body;
    const signal = (body: object, k = key) => send("POST", "/buttons/signal", body, { authorization: `Bearer ${k}` });
    expect((await signal({}, "y".repeat(43))).status).toBe(401);
    expect((await signal({})).body).toEqual({ status: "alive" });
    expect((await signal({ button: "0x00124b01" })).body).toEqual({ status: "unassigned" });
    expect((await r.owner.call("PUT", "/merchant/dining/buttons/0x00124b01", { spotId: r.spots[1]!.id })).status).toBe(200);
    expect((await signal({ button: "0x00124b01", battery: 12, pressed: false })).body).toEqual({ status: "seen" });
    expect((await signal({ button: "0x00124b01" })).body).toEqual({ status: "called" });
    expect((await r.waiter.call("GET", r.base)).body).toMatchObject({ calls: [{ spotId: r.spots[1]!.id, kind: "waiter" }], buttons: { low: ["2"], offline: false } });
    await conn.sql`update dining_settings set buttons_seen_at = now() - interval '10 minutes'`;
    expect((await r.waiter.call("GET", r.base)).body.buttons.offline).toBe(true);
    // Chave nova derruba a antiga.
    await r.owner.call("POST", "/merchant/dining/button-key");
    expect((await signal({})).status).toBe(401);
    expect((await r.owner.call("GET", "/merchant/dining/calls")).body.calls).toHaveLength(2);

    const topics: string[] = [];
    await relayOutbox(conn.db, (topic) => void topics.push(topic));
    expect(new Set(topics)).toEqual(new Set(["dining.changed"]));
  });
});
