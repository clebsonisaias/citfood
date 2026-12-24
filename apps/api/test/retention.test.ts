import { createHmac, randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Redis } from "ioredis";
import { createDb, rejectUnansweredOrders, runMigrations, sendMenuAlerts, type MenuAlertMessage, type SendResult } from "@citfood/db";
import { localWeekMinute } from "@citfood/shared";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import type { Geocoder } from "../src/services/geocoder.js";

const DATABASE_URL = process.env.DATABASE_URL;
const REDIS_URL = process.env.REDIS_URL;
const ORIGIN = "http://localhost:3000";
const POINT = { lat: -2.53, lng: -44.3 };
const geocoder: Geocoder = { lookupCep: async () => null, locate: async () => POINT };
const address = { street: "Rua A", number: "1", neighborhood: "Centro", city: "São Luís", state: "MA", zip: "65000000" };

describe.skipIf(!DATABASE_URL || !REDIS_URL)("pedir de novo, fidelidade e cardápio no WhatsApp", () => {
  const conn = createDb(DATABASE_URL ?? "postgres://invalid", { max: 10 });
  const redis = new Redis(REDIS_URL ?? "redis://invalid", { lazyConnect: true });
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    await runMigrations(DATABASE_URL!);
    await redis.connect();
    const config = loadConfig({ NODE_ENV: "test", DATABASE_URL, REDIS_URL, WEB_ORIGIN: ORIGIN, WHATSAPP_APP_SECRET: "segredo", WHATSAPP_VERIFY_TOKEN: "confere" });
    app = await buildApp({ config, db: conn.db, sql: conn.sql, redis, geocoder });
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

  type Method = "GET" | "POST" | "PUT" | "PATCH";
  async function signUp(name: string, role?: string) {
    const res = await app.inject({
      method: "POST",
      url: "/auth/register",
      headers: { origin: ORIGIN },
      payload: { name, email: `${name.toLowerCase()}@exemplo.com`, password: "senha-muito-segura" },
    });
    const id = res.json().user.id as string;
    if (role) await conn.sql`insert into user_roles (user_id, role) values (${id}, ${role})`;
    const cookie = `cf_session=${res.cookies[0]!.value}`;
    const call = async (method: Method, url: string, payload?: object) => {
      const r = await app.inject({ method, url, headers: { origin: ORIGIN, cookie }, payload });
      return { status: r.statusCode, body: r.body ? r.json() : null };
    };
    return { id, call };
  }

  /** Loja só de marmita (R$ 20,00, entrega R$ 5,00) com feijão e proteína publicados hoje. */
  async function mealStore() {
    const admin = await signUp("Admin", "admin");
    const owner = await signUp("Dono");
    const { store } = (
      await owner.call("POST", "/merchant/store", {
        name: "Marmitaria", category: "Marmita", phone: "98991234567", document: "11222333000181",
        address: { ...address, coords: POINT }, minOrder: 1000, etaMinutes: 40, feeBaseKm: 3, feeBase: 500, feePerKm: 0, maxKm: 8,
      })
    ).body;
    const { category } = (await owner.call("POST", "/merchant/categories", { name: "Marmitas" })).body;
    const group = async (name: string, options: string[]) =>
      (await owner.call("POST", "/merchant/meal-groups", { name, options: options.map((o) => ({ name: o, price: 0 })) })).body.group;
    const beans = await group("Feijão", ["Preto", "Carioca"]);
    const meat = await group("Proteína", ["Frango", "Carne"]);
    const rule = (g: { id: string }) => ({ groupId: g.id, min: 1, max: 1 });
    const productId = (await owner.call("POST", "/merchant/products", { categoryId: category.id, name: "Marmita M", price: 2000, mealRules: [rule(beans), rule(meat)] })).body.product.id as string;
    const day = (await owner.call("GET", "/merchant/store")).body.daily.days[0].day as string;
    const publish = async (...ids: string[]) =>
      expect((await owner.call("PUT", `/merchant/daily-menu/${day}`, { itemIds: ids })).status).toBe(200);
    const [preto, carioca] = beans.options.map((o: { id: string }) => o.id) as [string, string];
    const [frango, carne] = meat.options.map((o: { id: string }) => o.id) as [string, string];
    await publish(preto, carioca, frango, carne);
    await admin.call("PATCH", `/admin/stores/${store.id}`, { status: "active" });
    expect((await owner.call("POST", "/merchant/store/open", { open: true })).status).toBe(200);
    return { admin, owner, store: store as { id: string; slug: string }, productId, publish, preto, carioca, frango, carne };
  }
  type Shop = Awaited<ReturnType<typeof mealStore>>;

  async function customer(name = "Ana", phone = "98988887777") {
    const who = await signUp(name);
    const addressId = (await who.call("POST", "/me/addresses", address)).body.address.id as string;
    const input = (shop: Shop, over: object = {}) => ({
      storeId: shop.store.id, addressId, phone,
      items: [{ productId: shop.productId, quantity: 1, optionIds: [shop.preto, shop.frango] }],
      expectedTotal: 2500, idempotencyKey: randomUUID(), ...over,
    });
    const place = async (shop: Shop, over: object = {}) => {
      await redis.del(...(await redis.keys("cf-rl:*")), "x");
      const r = await who.call("POST", "/orders", input(shop, over));
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      return r.body.order.id as string;
    };
    const receive = async (shop: Shop, over: object = {}) => {
      const id = await place(shop, over);
      for (const to of ["ACCEPTED", "PREPARING", "READY", "PICKED_UP", "DELIVERED"])
        expect((await shop.owner.call("POST", `/merchant/orders/${id}/status`, { to })).status).toBe(200);
      return id;
    };
    return { ...who, input, place, receive };
  }

  it("pedir de novo: monta a sacola com o cardápio de hoje e aponta o que falta", async () => {
    const shop = await mealStore();
    const ana = await customer();
    const id = await ana.receive(shop);
    await conn.sql`update products set price = 2200`;
    const again = (await ana.call("GET", `/orders/${id}/reorder`)).body;
    expect(again).toMatchObject({
      store: { id: shop.store.id, slug: shop.store.slug },
      items: [{ productId: shop.productId, quantity: 1, optionIds: [shop.preto, shop.frango], unitPrice: 2200 }],
      problems: [],
    });
    // O que a rota devolve vale como pedido.
    const { productId, quantity, optionIds, notes } = again.items[0];
    await ana.place(shop, { items: [{ productId, quantity, optionIds, notes }], expectedTotal: 2700 });

    await shop.publish(shop.carioca, shop.frango);
    expect((await ana.call("GET", `/orders/${id}/reorder`)).body).toMatchObject({ items: [], problems: [{ name: "Marmita M", missing: ["Preto"] }] });

    const bia = await customer("Bia");
    expect((await bia.call("GET", `/orders/${id}/reorder`)).status).toBe(404);
    await shop.admin.call("PATCH", `/admin/stores/${shop.store.id}`, { status: "blocked" });
    expect((await ana.call("GET", `/orders/${id}/reorder`)).body.error).toBe("STORE_NOT_FOUND");
  });

  it("fidelidade: conta entregas, dá o prêmio, desconta só os itens e devolve se o pedido cair", async () => {
    const shop = await mealStore();
    const ana = await customer();
    await ana.receive(shop); // antes de ligar o cartão: não conta
    expect((await ana.call("GET", "/me/loyalty")).body.cards).toEqual([]);
    await shop.owner.call("PUT", "/merchant/loyalty", { loyalty: { ordersNeeded: 2, reward: 3000 } });
    expect((await ana.call("GET", `/stores/${shop.store.slug}`)).body.store.loyalty).toEqual({ ordersNeeded: 2, reward: 3000 });

    // Marcar o prêmio sem ter um não dá desconto.
    await ana.receive(shop, { useReward: true });
    expect((await ana.call("GET", "/me/loyalty")).body.cards).toMatchObject([{ stamps: 1, rewards: [] }]);
    const cancelled = await ana.place(shop);
    await ana.call("POST", `/orders/${cancelled}/cancel`);
    expect((await ana.call("GET", "/me/loyalty")).body.cards).toMatchObject([{ stamps: 1 }]);
    await ana.receive(shop);
    expect((await ana.call("GET", "/me/loyalty")).body.cards).toMatchObject([{ stamps: 0, rewards: [3000] }]);
    expect((await shop.owner.call("GET", "/merchant/loyalty")).body).toMatchObject({ customers: 1, openRewards: 1, openValue: 3000 });

    // O prêmio de R$ 30,00 cobre os R$ 20,00 dos itens; a entrega continua.
    expect((await ana.call("POST", "/orders/quote", ana.input(shop))).body).toMatchObject({ discount: 0, total: 2500, reward: { value: 3000 } });
    expect((await ana.call("POST", "/orders/quote", ana.input(shop, { useReward: true }))).body).toMatchObject({ discount: 2000, total: 500 });
    expect((await ana.call("POST", "/orders", ana.input(shop, { useReward: true }))).body.error).toBe("PRICE_CHANGED");

    // Dois envios ao mesmo tempo: só um leva o prêmio.
    const both = await Promise.all([1, 2].map(() => ana.call("POST", "/orders", ana.input(shop, { useReward: true, expectedTotal: 500 }))));
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    const used = both.find((r) => r.status === 201)!.body.order.id;
    expect((await ana.call("GET", `/orders/${used}`)).body.order).toMatchObject({ discount: 2000, total: 500 });
    expect((await ana.call("GET", "/me/loyalty")).body.cards).toMatchObject([{ rewards: [] }]);

    // Recusa por falta de resposta devolve o prêmio, que vale mesmo com o cartão desligado.
    expect(await rejectUnansweredOrders(conn.db, new Date(Date.now() + 9 * 60_000))).toBe(1);
    await conn.sql`update stores set is_open = true, manual_until = null`;
    await shop.owner.call("PUT", "/merchant/loyalty", { loyalty: null });
    expect((await ana.call("GET", "/me/loyalty")).body.cards).toMatchObject([{ program: null, rewards: [3000] }]);
    await shop.owner.call("PUT", "/merchant/loyalty", { loyalty: { ordersNeeded: 2, reward: 1000 } });
    // Pedido pago com prêmio não conta para o próximo.
    await ana.receive(shop, { useReward: true, expectedTotal: 500 });
    expect((await ana.call("GET", "/me/loyalty")).body.cards).toMatchObject([{ stamps: 0, rewards: [] }]);
  });

  it("fidelidade: entregas simultâneas contam todas, e o cartão é de cada cliente e loja", async () => {
    const shop = await mealStore();
    await shop.owner.call("PUT", "/merchant/loyalty", { loyalty: { ordersNeeded: 10, reward: 2000 } });
    const ana = await customer();
    await ana.receive(shop);
    const ids = [await ana.place(shop), await ana.place(shop), await ana.place(shop)];
    await conn.sql`update orders set status = 'PICKED_UP' where status = 'PLACED'`;
    const done = await Promise.all(ids.map((id) => shop.owner.call("POST", `/merchant/orders/${id}/status`, { to: "DELIVERED" })));
    expect(done.map((r) => r.status)).toEqual([200, 200, 200]);
    expect((await ana.call("GET", "/me/loyalty")).body.cards).toMatchObject([{ stamps: 4 }]);
    const bia = await customer("Bia", "98977776666");
    expect((await bia.call("GET", "/me/loyalty")).body.cards).toEqual([]);
    expect((await bia.call("PUT", "/merchant/loyalty", { loyalty: null })).body.error).toBe("NO_STORE");
  });

  /** Agora, no fuso da loja, como horário do aviso, sem depender da hora em que o teste roda. */
  async function alertDueNow(shop: Shop) {
    const minute = localWeekMinute(new Date(), "America/Sao_Paulo") % 1440;
    await conn.sql`update stores set menu_alert_at = ${minute} where id = ${shop.store.id}`;
  }
  const collect = (answer: (m: MenuAlertMessage) => SendResult = () => ({ status: "sent" })) => {
    const sent: MenuAlertMessage[] = [];
    return { sent, send: async (m: MenuAlertMessage) => (sent.push(m), answer(m)) };
  };

  it("WhatsApp: só recebe quem aceitou e já teve pedido entregue, uma vez por dia", async () => {
    const shop = await mealStore();
    const ana = await customer();
    const join = () => ana.call("PUT", `/me/menu-alerts/${shop.store.id}`, { on: true });
    expect((await shop.owner.call("PUT", "/merchant/menu-alert", { at: 120 })).status).toBe(400);
    expect((await join()).body.error).toBe("WHATSAPP_UNAVAILABLE");
    expect((await shop.owner.call("PUT", "/merchant/menu-alert", { at: 600 })).body).toEqual({ at: 600 });
    expect((await join()).body.error).toBe("NO_DELIVERED_ORDER");
    await ana.receive(shop);
    expect((await ana.call("GET", "/me/menu-alerts")).body.alerts).toMatchObject([{ on: false, phone: "98988887777", at: 600 }]);
    await alertDueNow(shop);

    const box = collect();
    expect(await sendMenuAlerts(conn.db, box.send, { maxPerDay: 100 })).toBe(0); // ainda não aceitou
    expect((await join()).body).toEqual({ on: true });
    expect((await shop.owner.call("GET", "/merchant/menu-alert")).body).toMatchObject({ available: true, subscribers: 1 });
    expect(await sendMenuAlerts(conn.db, box.send, { maxPerDay: 0 })).toBe(0); // teto de gasto
    const [a, b] = await Promise.all([1, 2].map(() => sendMenuAlerts(conn.db, box.send, { maxPerDay: 100 })));
    expect(a! + b!).toBe(1);
    expect(await sendMenuAlerts(conn.db, box.send, { maxPerDay: 100 })).toBe(0);
    expect(box.sent).toEqual([
      { to: "5598988887777", customerName: "Ana", storeName: "Marmitaria", storeSlug: shop.store.slug, menu: "Feijão: Preto, Carioca · Proteína: Frango, Carne" },
    ]);
  });

  it("WhatsApp: não envia fora da hora nem sem cardápio; falha da conta tenta de novo e bloqueio tira da lista", async () => {
    const shop = await mealStore();
    const ana = await customer();
    await ana.receive(shop);
    await alertDueNow(shop);
    await ana.call("PUT", `/me/menu-alerts/${shop.store.id}`, { on: true });
    const run = (box: ReturnType<typeof collect>) => sendMenuAlerts(conn.db, box.send, { maxPerDay: 100 });

    const quiet = collect();
    const minute = localWeekMinute(new Date(), "America/Sao_Paulo") % 1440;
    await conn.sql`update stores set menu_alert_at = ${minute + 5}`;
    expect(await run(quiet)).toBe(0);
    await conn.sql`update stores set menu_alert_at = ${minute - 181}`;
    expect(await run(quiet)).toBe(0);
    await alertDueNow(shop);
    await shop.publish();
    expect(await run(quiet)).toBe(0);
    expect(quiet.sent).toEqual([]);

    await shop.publish(shop.preto, shop.frango);
    await expect(run(collect(() => ({ status: "retry", error: "credencial" })))).rejects.toThrow("credencial");
    expect(await conn.sql`select 1 from menu_alert_sends`).toHaveLength(0);
    expect(await run(collect(() => ({ status: "stopped", error: "131050" })))).toBe(1);
    expect((await ana.call("GET", "/me/menu-alerts")).body.alerts).toMatchObject([{ on: false }]);
  });

  it("WhatsApp: SAIR tira da lista, com assinatura conferida", async () => {
    const shop = await mealStore();
    const ana = await customer();
    await ana.receive(shop);
    await alertDueNow(shop);
    const isOn = async () => (await ana.call("GET", "/me/menu-alerts")).body.alerts[0].on as boolean;
    const join = () => ana.call("PUT", `/me/menu-alerts/${shop.store.id}`, { on: true });
    await join();
    const hook = async (value: object, signature?: string) => {
      const payload = JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "1", changes: [{ field: "messages", value }] }] });
      const good = `sha256=${createHmac("sha256", "segredo").update(payload).digest("hex")}`;
      const headers = { "content-type": "application/json", "x-hub-signature-256": signature ?? good };
      return (await app.inject({ method: "POST", url: "/webhooks/whatsapp", headers, payload })).statusCode;
    };
    const says = (body: string) => ({ messages: [{ from: "559888887777", type: "text", text: { body } }] }); // sem o nono dígito

    expect(await hook(says("SAIR"), "sha256=errada")).toBe(401);
    expect(await hook(says("vai sair que horas?"))).toBe(200);
    expect(await hook({ statuses: [{ id: "x", status: "delivered" }] })).toBe(200);
    expect(await isOn()).toBe(true);
    expect(await hook(says("Sair"))).toBe(200);
    expect(await isOn()).toBe(false);
    await join();
    expect(await hook({ user_preferences: [{ wa_id: "5598988887777", category: "marketing_messages", value: "stop" }] })).toBe(200);
    expect(await isOn()).toBe(false);
    await join();
    await ana.call("PUT", `/me/menu-alerts/${shop.store.id}`, { on: false });
    expect(await isOn()).toBe(false);

    const check = (token: string) => app.inject({ method: "GET", url: `/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=42` });
    expect((await check("confere")).body).toBe("42");
    expect((await check("errado")).statusCode).toBe(403);
  });
});
