import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Redis } from "ioredis";
import { io as connect } from "socket.io-client";
import { createDb, rejectUnansweredOrders, relayOutbox, runMigrations } from "@citfood/db";
import { localWeekMinute } from "@citfood/shared";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { createGeocoder, type Geocoder } from "../src/services/geocoder.js";

const DATABASE_URL = process.env.DATABASE_URL;
const REDIS_URL = process.env.REDIS_URL;
const ORIGIN = "http://localhost:3000";

const STORE_POINT = { lat: -2.53, lng: -44.3 };
const NEAR = { lat: -2.54, lng: -44.3 }; // ~1,1 km em linha reta, ~1,45 km com o fator de rota
const FAR = { lat: -2.7, lng: -44.3 };

const geocoder: Geocoder = {
  lookupCep: async (cep) =>
    cep === "65000000" ? { street: "Rua A", neighborhood: "Centro", city: "São Luís", state: "MA" } : null,
  locate: async (a) => (a.street === "Rua Inexistente" ? null : a.street === "Rua Distante" ? FAR : NEAR),
};

const address = (over: object = {}) => ({
  street: "Rua das Flores",
  number: "10",
  neighborhood: "Centro",
  city: "São Luís",
  state: "ma",
  zip: "65000-000",
  ...over,
});
const storeInput = (over: object = {}) => ({
  name: "Açaí do Zé",
  category: "Açaí",
  phone: "(98) 99123-4567",
  document: "11.222.333/0001-81",
  address: address({ coords: STORE_POINT }),
  minOrder: 1000,
  etaMinutes: 45,
  feeBaseKm: 1,
  feeBase: 500,
  feePerKm: 200,
  maxKm: 8,
  ...over,
});

describe.skipIf(!DATABASE_URL || !REDIS_URL)("catálogo e pedidos", () => {
  const conn = createDb(DATABASE_URL ?? "postgres://invalid", { max: 10 });
  const redis = new Redis(REDIS_URL ?? "redis://invalid", { lazyConnect: true });
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    await runMigrations(DATABASE_URL!);
    await redis.connect();
    const config = loadConfig({ NODE_ENV: "test", DATABASE_URL, REDIS_URL, WEB_ORIGIN: ORIGIN });
    app = await buildApp({ config, db: conn.db, sql: conn.sql, redis, geocoder });
    await app.listen({ port: 0, host: "127.0.0.1" });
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
  const as = (cookie: string) => async (method: Method, url: string, payload?: object) => {
    const res = await app.inject({ method, url, headers: { origin: ORIGIN, cookie }, payload });
    return { status: res.statusCode, body: res.body ? res.json() : null };
  };
  async function signUp(name: string, role?: string) {
    const email = `${name.toLowerCase()}@exemplo.com`;
    const res = await app.inject({
      method: "POST",
      url: "/auth/register",
      headers: { origin: ORIGIN },
      payload: { name, email, password: "senha-muito-segura" },
    });
    const id = res.json().user.id as string;
    if (role) await conn.sql`insert into user_roles (user_id, role) values (${id}, ${role})`;
    const cookie = `cf_session=${res.cookies[0]!.value}`;
    return { id, cookie, call: as(cookie) };
  }

  /** Loja aprovada e aberta com um açaí de R$ 15,00 (500 ml custa mais R$ 6,00). */
  async function openStore() {
    const admin = await signUp("Admin", "admin");
    const owner = await signUp("Dono");
    const store = (await owner.call("POST", "/merchant/store", storeInput())).body.store;
    const { category } = (await owner.call("POST", "/merchant/categories", { name: "Açaís" })).body;
    const productInput = {
      categoryId: category.id,
      name: "Açaí",
      price: 1500,
      optionGroups: [
        { name: "Tamanho", min: 1, max: 1, options: [{ name: "300 ml", price: 0 }, { name: "500 ml", price: 600 }] },
      ],
    };
    const productId = (await owner.call("POST", "/merchant/products", productInput)).body.product.id as string;
    expect((await admin.call("PATCH", `/admin/stores/${store.id}`, { status: "active", commissionBps: 1000 })).status).toBe(200);
    expect((await owner.call("POST", "/merchant/store/open", { open: true })).body).toEqual({ isOpen: true });
    const menu = (await owner.call("GET", `/stores/${store.slug}`)).body.menu;
    const group = menu[0].products[0].optionGroups[0];
    return { admin, owner, store, productId, productInput, group, big: group.options[1].id as string };
  }
  async function customerWithAddress(name = "Ana", over: object = {}) {
    const customer = await signUp(name);
    const res = await customer.call("POST", "/me/addresses", address(over));
    expect(res.status).toBe(201);
    return { ...customer, addressId: res.body.address.id as string };
  }
  /** Dá ao cliente um pedido já entregue: contas sem histórico têm limites menores. */
  const withHistory = (shop: Shop, customerId: string) =>
    conn.sql`insert into orders (store_id, customer_id, number, status, customer_name, customer_phone, address, lat, lng, distance_m,
      subtotal, delivery_fee, total, commission_bps, payment_method, eta_minutes, respond_by, idempotency_key, updated_at)
      values (${shop.store.id}, ${customerId}, ${-Math.floor(Math.random() * 1e9)}, 'DELIVERED', 'X', '0', '{}', 0, 0, 0, 0, 0, 0, 0, 'cash', 1, now(),
      ${randomUUID()}, now() - interval '3 days')`;
  type Shop = Awaited<ReturnType<typeof openStore>>;
  // 2 × (15,00 + 6,00) = 42,00 + taxa (5,00 + 1 km extra × 2,00) = 49,00
  const orderInput = (shop: Shop, addressId: string, over: object = {}) => ({
    storeId: shop.store.id,
    addressId,
    items: [{ productId: shop.productId, quantity: 2, optionIds: [shop.big] }],
    phone: "98988887777",
    changeFor: 5000,
    expectedTotal: 4900,
    idempotencyKey: randomUUID(),
    ...over,
  });

  it("fluxo completo: pedido em dinheiro da sacola até a entrega", async () => {
    const shop = await openStore();
    const ana = await customerWithAddress();
    const input = orderInput(shop, ana.addressId);

    const quote = await ana.call("POST", "/orders/quote", input);
    expect(quote.body).toMatchObject({ subtotal: 4200, deliveryFee: 700, total: 4900 });

    const created = await ana.call("POST", "/orders", input);
    expect(created.status).toBe(201);
    expect(created.body.order).toMatchObject({ number: 1, status: "PLACED" });
    const id = created.body.order.id as string;

    const board = (await shop.owner.call("GET", "/merchant/orders")).body.orders;
    expect(board).toHaveLength(1);
    expect(board[0]).toMatchObject({ customerPhone: "98988887777", changeFor: 5000, total: 4900 });
    expect(board[0].items[0]).toMatchObject({ name: "Açaí", quantity: 2, options: [{ name: "500 ml", price: 600 }] });

    for (const to of ["ACCEPTED", "PREPARING", "READY", "PICKED_UP", "DELIVERED"]) {
      expect((await shop.owner.call("POST", `/merchant/orders/${id}/status`, { to })).body).toEqual({ status: to });
    }
    const seen = (await ana.call("GET", `/orders/${id}`)).body.order;
    expect(seen.status).toBe("DELIVERED");
    expect(seen.events.map((e: { to: string }) => e.to)).toEqual([
      "PLACED", "ACCEPTED", "PREPARING", "READY", "PICKED_UP", "DELIVERED",
    ]);
    expect(seen).not.toHaveProperty("commissionBps");
    const [row] = await conn.sql`select commission_bps, payment_method from orders`;
    expect(row).toMatchObject({ commission_bps: 1000, payment_method: "cash" });
  });

  it("não cria o pedido se o total mudou, o troco é menor ou o mínimo não foi atingido", async () => {
    const shop = await openStore();
    const ana = await customerWithAddress();
    const changed = await ana.call("POST", "/orders", orderInput(shop, ana.addressId, { expectedTotal: 1 }));
    expect(changed).toMatchObject({ status: 409, body: { error: "PRICE_CHANGED", quote: { total: 4900 } } });
    const change = await ana.call("POST", "/orders", orderInput(shop, ana.addressId, { changeFor: 4899 }));
    expect(change).toMatchObject({ status: 400, body: { error: "CHANGE_TOO_LOW" } });
    await conn.sql`update stores set min_order = 5000`;
    const min = await ana.call("POST", "/orders", orderInput(shop, ana.addressId));
    expect(min).toMatchObject({ status: 409, body: { error: "BELOW_MINIMUM" } });
    expect(await conn.sql`select 1 from orders`).toHaveLength(0);
  });

  it("recusa loja fechada, fora da área, item esgotado e opção obrigatória faltando", async () => {
    const shop = await openStore();
    const ana = await customerWithAddress();
    const longe = await customerWithAddress("Longe", { street: "Rua Distante" });
    const error = async (who: typeof ana, over: object = {}) =>
      (await who.call("POST", "/orders", orderInput(shop, who.addressId, over))).body.error;

    expect(await error(longe)).toBe("OUT_OF_RANGE");
    expect(await error(ana, { items: [{ productId: shop.productId, quantity: 1, optionIds: [] }] })).toBe("OPTIONS_INVALID");
    await shop.owner.call("POST", `/merchant/products/${shop.productId}/available`, { available: false });
    expect(await error(ana)).toBe("PRODUCT_UNAVAILABLE");
    await shop.owner.call("POST", "/merchant/store/open", { open: false });
    expect(await error(ana)).toBe("STORE_CLOSED");
  });

  it("reenviar o mesmo pedido, mesmo ao mesmo tempo, cria só um", async () => {
    const shop = await openStore();
    const ana = await customerWithAddress();
    const input = orderInput(shop, ana.addressId);
    const all = await Promise.all(Array.from({ length: 5 }, () => ana.call("POST", "/orders", input)));
    expect(all.map((r) => r.status).sort()).toEqual([200, 200, 200, 200, 201]);
    expect(new Set(all.map((r) => r.body.order.id)).size).toBe(1);
    expect(await conn.sql`select 1 from outbox`).toHaveLength(1);
  });

  it("numera em sequência com pedidos simultâneos e limita pedidos abertos por cliente", async () => {
    const shop = await openStore();
    const ana = await customerWithAddress();
    await withHistory(shop, ana.id);
    const res = await Promise.all(
      Array.from({ length: 5 }, () => ana.call("POST", "/orders", orderInput(shop, ana.addressId))),
    );
    const ok = res.filter((r) => r.status === 201);
    expect(ok.map((r) => r.body.order.number).sort()).toEqual([1, 2, 3]);
    expect(res.filter((r) => r.body.error === "TOO_MANY_OPEN_ORDERS")).toHaveLength(2);
  });

  it("isola pedidos, endereços e cardápios de outras pessoas", async () => {
    const shop = await openStore();
    const ana = await customerWithAddress();
    const bia = await customerWithAddress("Bia");
    const id = (await ana.call("POST", "/orders", orderInput(shop, ana.addressId))).body.order.id;

    expect((await bia.call("GET", `/orders/${id}`)).status).toBe(404);
    expect((await bia.call("POST", `/orders/${id}/cancel`)).status).toBe(404);
    expect((await bia.call("POST", "/orders", orderInput(shop, ana.addressId))).body.error).toBe("ADDRESS_NOT_FOUND");
    expect((await bia.call("GET", "/merchant/orders")).status).toBe(403);
    expect((await bia.call("GET", "/admin/orders")).status).toBe(403);
    expect((await as("")("GET", "/orders")).status).toBe(401);
    await bia.call("DELETE", `/me/addresses/${ana.addressId}`);
    expect((await ana.call("GET", "/me/addresses")).body.addresses).toHaveLength(1);

    // Outro parceiro aprovado não alcança o pedido nem o cardápio desta loja.
    const rival = await signUp("Rival", "merchant");
    await rival.call("POST", "/merchant/store", storeInput());
    expect((await rival.call("POST", `/merchant/orders/${id}/status`, { to: "ACCEPTED" })).status).toBe(404);
    expect((await rival.call("PUT", `/merchant/products/${shop.productId}`, shop.productInput)).status).toBe(404);
    expect((await rival.call("DELETE", `/merchant/categories/${shop.productInput.categoryId}`)).status).toBe(404);
  });

  it("cliente cancela só antes do aceite; loja precisa de motivo para recusar; admin cancela depois", async () => {
    const shop = await openStore();
    const ana = await customerWithAddress();
    await withHistory(shop, ana.id);
    const place = async () => (await ana.call("POST", "/orders", orderInput(shop, ana.addressId))).body.order.id as string;

    const a = await place();
    expect((await ana.call("POST", `/orders/${a}/cancel`)).body).toEqual({ status: "CANCELLED" });
    const b = await place();
    expect((await shop.owner.call("POST", `/merchant/orders/${b}/status`, { to: "REJECTED" })).body.error).toBe("REASON_REQUIRED");
    expect((await shop.owner.call("POST", `/merchant/orders/${b}/status`, { to: "DELIVERED" })).status).toBe(409);
    await shop.owner.call("POST", `/merchant/orders/${b}/status`, { to: "REJECTED", reason: "Sem entregador" });
    expect((await ana.call("GET", `/orders/${b}`)).body.order.cancelReason).toBe("Sem entregador");
    const c = await place();
    await shop.owner.call("POST", `/merchant/orders/${c}/status`, { to: "ACCEPTED" });
    expect((await ana.call("POST", `/orders/${c}/cancel`)).body).toEqual({ error: "INVALID_TRANSITION", status: "ACCEPTED" });
    expect((await shop.admin.call("POST", `/admin/orders/${c}/cancel`, { reason: "Loja desistiu" })).body).toEqual({ status: "CANCELLED" });
  });

  it("pedido sem resposta em 8 minutos é recusado e fecha a loja", async () => {
    const shop = await openStore();
    const ana = await customerWithAddress();
    await withHistory(shop, ana.id);
    const id = (await ana.call("POST", "/orders", orderInput(shop, ana.addressId))).body.order.id;
    expect(await rejectUnansweredOrders(conn.db, new Date(Date.now() + 7 * 60_000))).toBe(0);
    expect(await rejectUnansweredOrders(conn.db, new Date(Date.now() + 9 * 60_000))).toBe(1);
    expect((await ana.call("GET", `/orders/${id}`)).body.order.status).toBe("REJECTED");
    expect((await shop.owner.call("GET", "/merchant/orders")).body.isOpen).toBe(false);
  });

  it("pedido falso sem resposta não fecha a loja; dois clientes sem resposta fecham", async () => {
    const shop = await openStore();
    const isOpen = async () => (await shop.owner.call("GET", "/merchant/orders")).body.isOpen;
    const late = () => rejectUnansweredOrders(conn.db, new Date(Date.now() + 9 * 60_000));
    const order = async (name: string, phone: string) => {
      const c = await customerWithAddress(name);
      return (await c.call("POST", "/orders", orderInput(shop, c.addressId, { phone }))).body.order.id as string;
    };
    await order("Falsa", "11900000001");
    expect(await late()).toBe(1);
    expect(await isOpen()).toBe(true);

    // A loja respondeu outro pedido depois: está atendendo, mesmo com o segundo sem resposta.
    await order("Bia", "11900000002");
    const cid = await order("Cid", "11900000003");
    await shop.owner.call("POST", `/merchant/orders/${cid}/status`, { to: "ACCEPTED" });
    expect(await late()).toBe(1);
    expect(await isOpen()).toBe(true);

    await order("Davi", "11900000004");
    expect(await late()).toBe(1);
    expect(await isOpen()).toBe(false);
  });

  it("limita contas novas, o mesmo telefone em várias contas e a enxurrada numa loja", async () => {
    const shop = await openStore();
    const place = async (c: Awaited<ReturnType<typeof customerWithAddress>>, phone: string) => {
      const r = await c.call("POST", "/orders", orderInput(shop, c.addressId, { phone }));
      return r.body.error ?? r.status;
    };
    const people: Awaited<ReturnType<typeof customerWithAddress>>[] = [];
    for (let i = 0; i < 12; i++) {
      const c = await signUp(`Novo${i}`);
      const [a] = await conn.sql`insert into addresses (user_id, street, number, neighborhood, city, state, zip, lat, lng)
        values (${c.id}, 'Rua', '1', 'Centro', 'São Luís', 'MA', '65000000', ${NEAR.lat}, ${NEAR.lng}) returning id`;
      people.push({ ...c, addressId: String(a!.id) });
      await redis.del(...(await redis.keys("cf-rl:*")));
    }
    expect(await place(people[0]!, "98988887777")).toBe(201);
    expect(await place(people[0]!, "98988887777")).toBe("FIRST_ORDER_OPEN");
    expect(await place(people[1]!, "+5598988887777")).toBe(201);
    expect(await place(people[2]!, "5598988887777")).toBe(201);
    expect(await place(people[3]!, "98988887777")).toBe("TOO_MANY_OPEN_ORDERS");
    for (let i = 3; i < 10; i++) {
      await redis.del(...(await redis.keys("cf-rl:*")));
      expect(await place(people[i]!, `1190000000${i}`)).toBe(201);
    }
    await redis.del(...(await redis.keys("cf-rl:*")));
    expect(await place(people[10]!, "11911111111")).toBe("STORE_BUSY");
    // Cliente com histórico continua pedindo.
    await withHistory(shop, people[11]!.id);
    expect(await place(people[11]!, "11922222222")).toBe(201);
  });

  it("GPS: recusa posição longe do endereço escrito e avisa a loja quando o mapa não confirma", async () => {
    const shop = await openStore();
    const ana = await signUp("Ana");
    const save = (over: object) => ana.call("POST", "/me/addresses", address(over));
    expect((await save({ street: "Rua Distante", coords: STORE_POINT })).body.error).toBe("LOCATION_MISMATCH");
    expect((await save({ coords: STORE_POINT })).body.address.locationVerified).toBe(true);
    const unknown = (await save({ street: "Rua Inexistente", coords: NEAR })).body.address;
    expect(unknown.locationVerified).toBe(false);
    expect((await ana.call("POST", "/orders", orderInput(shop, unknown.id))).status).toBe(201);
    expect((await shop.owner.call("GET", "/merchant/orders")).body.orders[0].locationVerified).toBe(false);
  });

  it("loja aprovada que muda nome ou lugar volta para análise, sem perder os pedidos em andamento", async () => {
    const shop = await openStore();
    const ana = await customerWithAddress();
    const { id } = (await ana.call("POST", "/orders", orderInput(shop, ana.addressId))).body.order;
    const put = async (over: object) => (await shop.owner.call("PUT", "/merchant/store", storeInput(over))).body.store;
    expect(await put({ phone: "98900000000", minOrder: 500 })).toMatchObject({ status: "active", isOpen: true });
    const seen = (await shop.admin.call("GET", "/admin/stores")).body.stores[0].updatedAt;
    expect(await put({ name: "Burger King Oficial" })).toMatchObject({ status: "pending", isOpen: false });
    expect((await as("")("GET", "/stores")).body.stores).toEqual([]);
    expect((await shop.owner.call("POST", "/merchant/store/open", { open: true })).body.error).toBe("STORE_NOT_ACTIVE");
    expect((await shop.owner.call("POST", `/merchant/orders/${id}/status`, { to: "ACCEPTED" })).status).toBe(200);

    const approve = (seenAt: string) => shop.admin.call("PATCH", `/admin/stores/${shop.store.id}`, { status: "active", seenAt });
    expect((await approve(seen)).body.error).toBe("STORE_CHANGED");
    expect((await approve((await shop.admin.call("GET", "/admin/stores")).body.stores[0].updatedAt)).status).toBe(200);
    expect(await put({ name: "Burger King Oficial", address: address({ coords: FAR }) })).toMatchObject({ status: "pending" });
    await shop.admin.call("PATCH", `/admin/stores/${shop.store.id}`, { status: "blocked" });
    expect(await put({ name: "Outro nome" })).toMatchObject({ status: "blocked" });
  });

  it("admin bloqueia conta e tira acesso: sessões caem e a loja sai do ar", async () => {
    const shop = await openStore();
    const { admin, owner } = shop;
    const status = async () => (await conn.sql`select status from stores`)[0]!.status;
    const find = (email: string) => admin.call("POST", "/admin/users/find", { email });
    const found = (await find("DONO@exemplo.com")).body.user;
    expect(found).toMatchObject({ id: owner.id, status: "active", roles: ["customer", "merchant"] });
    expect(found).not.toHaveProperty("passwordHash");
    expect((await find("ninguem@exemplo.com")).status).toBe(404);
    for (const [m, url, body] of [
      ["POST", "/admin/users/find", { email: "dono@exemplo.com" }],
      ["PATCH", `/admin/users/${admin.id}`, { status: "blocked" }],
      ["DELETE", `/admin/users/${admin.id}/roles/admin`],
    ] as const)
      expect((await owner.call(m, url, body)).status).toBe(403);
    expect((await admin.call("PATCH", `/admin/users/${admin.id}`, { status: "blocked" })).body.error).toBe("OWN_ACCOUNT");
    expect((await admin.call("DELETE", `/admin/users/${admin.id}/roles/admin`)).body.error).toBe("OWN_ACCOUNT");

    expect((await admin.call("DELETE", `/admin/users/${owner.id}/roles/merchant`)).body.roles).toEqual(["customer"]);
    expect(await status()).toBe("blocked");
    expect((await owner.call("GET", "/merchant/orders")).status).toBe(403);
    await admin.call("PATCH", `/admin/stores/${shop.store.id}`, { status: "active" });
    expect((await owner.call("GET", "/merchant/orders")).status).toBe(200);

    const { port } = app.server.address() as { port: number };
    const s = connect(`http://127.0.0.1:${port}`, { transports: ["websocket"], reconnection: false, extraHeaders: { cookie: owner.cookie, origin: ORIGIN } });
    await new Promise<void>((r) => s.on("connect", () => r()));
    expect((await admin.call("PATCH", `/admin/users/${owner.id}`, { status: "blocked" })).body).toEqual({ status: "blocked" });
    await expect.poll(() => s.connected).toBe(false);
    expect((await owner.call("GET", "/auth/me")).status).toBe(401);
    expect(await status()).toBe("blocked");
    const login = () => app.inject({ method: "POST", url: "/auth/login", headers: { origin: ORIGIN }, payload: { email: "dono@exemplo.com", password: "senha-muito-segura" } });
    expect((await login()).statusCode).toBe(401);
    await admin.call("PATCH", `/admin/users/${owner.id}`, { status: "active" });
    expect((await login()).statusCode).toBe(200);
  });

  /** Turno em torno de agora (deslocado em minutos), no fuso da loja de teste. */
  const shiftAround = (from: number, to: number) => {
    const at = (d: number) => (localWeekMinute(new Date(), "America/Sao_Paulo") + d + 10_080) % 10_080;
    return [{ day: Math.floor(at(from) / 1440), open: at(from) % 1440, close: at(to) % 1440 }];
  };

  it("horários: abre e fecha sozinha, e o botão vale até a próxima mudança", async () => {
    const shop = await openStore();
    const ana = await customerWithAddress();
    await withHistory(shop, ana.id);
    const hours = (h: unknown) => shop.owner.call("PUT", "/merchant/store/hours", { hours: h });
    const board = async () => (await shop.owner.call("GET", "/merchant/orders")).body;
    const seen = async () => (await ana.call("GET", "/stores")).body.stores[0];
    const order = async () => (await ana.call("POST", "/orders", orderInput(shop, ana.addressId))).body;

    await hours(shiftAround(120, 180));
    expect(await seen()).toMatchObject({ isOpen: false });
    expect(new Date((await seen()).opensAt).getTime()).toBeGreaterThan(Date.now() + 118 * 60_000);
    expect((await order()).error).toBe("STORE_CLOSED");
    // Abrir fora do horário vale até a próxima abertura.
    await shop.owner.call("POST", "/merchant/store/open", { open: true });
    expect(await board()).toMatchObject({ isOpen: true, manual: true, autoHours: true });
    expect((await order()).order.status).toBe("PLACED");

    await hours(shiftAround(-60, 60));
    expect(await board()).toMatchObject({ isOpen: true, manual: false });
    await shop.owner.call("POST", "/merchant/store/open", { open: false });
    expect(await board()).toMatchObject({ isOpen: false, manual: true });
    await conn.sql`update stores set manual_until = now() - interval '1 second'`;
    expect(await board()).toMatchObject({ isOpen: true, manual: false });

    // Sem resposta: fecha até a próxima abertura, não para sempre.
    expect(await rejectUnansweredOrders(conn.db, new Date(Date.now() + 9 * 60_000))).toBe(1);
    expect(await board()).toMatchObject({ isOpen: false, manual: true });

    // Desligar os horários mantém a situação do momento e devolve o controle ao botão.
    expect((await hours(null)).body.store).toMatchObject({ isOpen: false, hours: null, manualUntil: null });
    await shop.owner.call("POST", "/merchant/store/open", { open: true });
    expect(await board()).toMatchObject({ isOpen: true, autoHours: false, changesAt: null });
  });

  it("horários: valida, exige loja aprovada com cardápio e loja bloqueada não abre sozinha", async () => {
    const shop = await openStore();
    const hours = (h: unknown) => shop.owner.call("PUT", "/merchant/store/hours", { hours: h });
    expect((await hours([{ day: 1, open: 600, close: 900 }, { day: 1, open: 800, close: 1000 }])).status).toBe(400);
    expect((await hours([{ day: 7, open: 600, close: 900 }])).status).toBe(400);
    await shop.owner.call("POST", `/merchant/products/${shop.productId}/available`, { available: false });
    expect((await hours(shiftAround(-60, 60))).body.error).toBe("EMPTY_MENU");
    await shop.owner.call("POST", `/merchant/products/${shop.productId}/available`, { available: true });
    expect((await hours(shiftAround(-60, 60))).status).toBe(200);
    await shop.admin.call("PATCH", `/admin/stores/${shop.store.id}`, { status: "blocked" });
    expect((await shop.owner.call("GET", "/merchant/orders")).body.isOpen).toBe(false);
    expect((await hours(shiftAround(-60, 60))).body.error).toBe("STORE_NOT_ACTIVE");
    const bia = await signUp("Bia");
    expect((await bia.call("PUT", "/merchant/store/hours", { hours: null })).status).toBe(403);
    expect((await bia.call("PUT", "/merchant/store/neighborhoods", { fees: [] })).status).toBe(404);
    expect((await bia.call("PUT", "/merchant/store/late-limits", { kitchen: 1, ready: 1, route: 1 })).status).toBe(404);
  });

  it("taxa por bairro: substitui a taxa por km só no bairro e na cidade da loja, sem passar da distância", async () => {
    const shop = await openStore();
    const save = (fees: object[]) => shop.owner.call("PUT", "/merchant/store/neighborhoods", { fees });
    expect((await save([{ name: "Centro", fee: 1 }, { name: " centro ", fee: 2 }])).status).toBe(400);
    expect((await save([{ name: "São Francisco", fee: 300 }])).status).toBe(200);
    const fee = async (who: Awaited<ReturnType<typeof customerWithAddress>>) =>
      (await who.call("GET", `/stores?addressId=${who.addressId}`)).body.stores[0].delivery;

    const ana = await customerWithAddress("Ana", { neighborhood: "sao francisco" });
    const bia = await customerWithAddress("Bia");
    const cid = await customerWithAddress("Cid", { neighborhood: "São Francisco", city: "Raposa" });
    const davi = await customerWithAddress("Davi", { neighborhood: "São Francisco", street: "Rua Distante" });
    expect(await fee(ana)).toMatchObject({ available: true, fee: 300 });
    expect(await fee(bia)).toMatchObject({ available: true, fee: 700 });
    expect(await fee(cid)).toMatchObject({ available: true, fee: 700 });
    expect(await fee(davi)).toMatchObject({ available: false });

    // Quem estava com a taxa antiga na tela recebe o novo total antes de confirmar.
    const old = await ana.call("POST", "/orders", orderInput(shop, ana.addressId));
    expect(old.body).toMatchObject({ error: "PRICE_CHANGED", quote: { deliveryFee: 300, total: 4500 } });
    expect((await ana.call("POST", "/orders", orderInput(shop, ana.addressId, { expectedTotal: 4500 }))).status).toBe(201);
    // Editar o cadastro não apaga as taxas.
    await shop.owner.call("PUT", "/merchant/store", storeInput());
    expect((await shop.owner.call("GET", "/merchant/store")).body.store.neighborhoodFees).toEqual([{ name: "São Francisco", fee: 300 }]);
  });

  it("quadro informa os tempos do alerta de atraso e guarda os limites da loja", async () => {
    const shop = await openStore();
    const ana = await customerWithAddress();
    const { id } = (await ana.call("POST", "/orders", orderInput(shop, ana.addressId))).body.order;
    const board = async () => (await shop.owner.call("GET", "/merchant/orders")).body;
    expect(await board()).toMatchObject({ lateLimits: { kitchen: 25, ready: 10, route: 30 }, orders: [{ acceptedAt: null }] });
    for (const to of ["ACCEPTED", "PREPARING"]) await shop.owner.call("POST", `/merchant/orders/${id}/status`, { to });
    const [o] = (await board()).orders;
    expect(Date.parse(o.stageSince)).toBeGreaterThan(Date.parse(o.acceptedAt));
    const limits = { kitchen: 15, ready: 5, route: 20 };
    expect((await shop.owner.call("PUT", "/merchant/store/late-limits", { ...limits, ready: 0 })).status).toBe(400);
    await shop.owner.call("PUT", "/merchant/store/late-limits", limits);
    expect((await board()).lateLimits).toEqual(limits);
  });

  it("loja só aparece e abre depois da aprovação; bloquear fecha e esconde", async () => {
    const owner = await signUp("Dono");
    const { store } = (await owner.call("POST", "/merchant/store", storeInput())).body;
    expect(store).toMatchObject({ slug: "acai-do-ze", status: "pending", isOpen: false });
    expect((await owner.call("POST", "/merchant/store", storeInput())).body.error).toBe("STORE_EXISTS");
    expect((await owner.call("GET", "/stores")).body.stores).toEqual([]);
    expect((await owner.call("GET", "/stores/acai-do-ze")).status).toBe(404);
    expect((await owner.call("POST", "/merchant/store/open", { open: true })).status).toBe(403);
    expect((await owner.call("PATCH", `/admin/stores/${store.id}`, { status: "active" })).status).toBe(403);

    const admin = await signUp("Admin", "admin");
    await admin.call("PATCH", `/admin/stores/${store.id}`, { status: "active" });
    expect((await owner.call("POST", "/merchant/store/open", { open: true })).body.error).toBe("EMPTY_MENU");
    expect((await owner.call("PUT", "/merchant/store", storeInput({ document: "529.982.247-25" }))).body.error).toBe("DOCUMENT_LOCKED");

    const pub = (await as("")("GET", "/stores")).body.stores[0];
    for (const secret of ["document", "ownerId", "commissionBps", "lat"]) expect(pub).not.toHaveProperty(secret);
    await conn.sql`update stores set is_open = true`;
    await admin.call("PATCH", `/admin/stores/${store.id}`, { status: "blocked" });
    expect((await as("")("GET", "/stores")).body.stores).toEqual([]);
    expect((await conn.sql`select is_open from stores`)[0]?.is_open).toBe(false);
  });

  it("editar o item mantém os ids das opções e apagar não altera pedidos antigos", async () => {
    const shop = await openStore();
    const ana = await customerWithAddress();
    const id = (await ana.call("POST", "/orders", orderInput(shop, ana.addressId))).body.order.id;
    const g = shop.group;
    await shop.owner.call("PUT", `/merchant/products/${shop.productId}`, {
      ...shop.productInput,
      price: 1800,
      optionGroups: [{ ...g, options: [...g.options, { id: randomUUID(), name: "700 ml", price: 1000 }] }],
    });
    const now = (await as("")("GET", "/stores/acai-do-ze")).body.menu[0].products[0];
    expect(now.price).toBe(1800);
    expect(now.optionGroups[0].options.slice(0, 2)).toEqual(g.options);
    expect((await shop.owner.call("DELETE", `/merchant/products/${shop.productId}`)).status).toBe(204);
    expect((await ana.call("GET", `/orders/${id}`)).body.order.items[0]).toMatchObject({ name: "Açaí", unitPrice: 2100 });
  });

  it("endereço: usa o localizador, avisa quando não acha e calcula a taxa na lista", async () => {
    const shop = await openStore();
    const ana = await customerWithAddress();
    const miss = await ana.call("POST", "/me/addresses", address({ street: "Rua Inexistente" }));
    expect(miss).toMatchObject({ status: 422, body: { error: "ADDRESS_NOT_FOUND" } });
    const [s] = (await ana.call("GET", `/stores?addressId=${ana.addressId}`)).body.stores;
    expect(s.delivery).toMatchObject({ available: true, fee: 700 });
    expect((await ana.call("GET", "/geo/cep/65000000")).body.city).toBe("São Luís");
    expect((await ana.call("GET", "/geo/cep/99999999")).status).toBe(404);
    expect(shop.store).not.toHaveProperty("lat");
  });

  it("marmita: o cliente monta com o que sai no dia, dentro do limite de cada tamanho", async () => {
    const shop = await openStore();
    const ana = await customerWithAddress();
    const group = async (name: string, ...names: string[]) =>
      (await shop.owner.call("POST", "/merchant/meal-groups", { name, options: names.map((n) => ({ name: n, price: n === "Bife" ? 300 : 0 })) })).body.group;
    const beans = await group("Feijão", "Feijão preto", "Feijão carioca", "Feijão branco");
    const protein = await group("Proteína", "Frango", "Bife", "Peixe");
    const [preto, carioca, branco] = beans.options.map((o: { id: string }) => o.id);
    const [frango, bife, peixe] = protein.options.map((o: { id: string }) => o.id);
    const meal = async (name: string, proteins: number, excluded: string[] = []) =>
      (await shop.owner.call("POST", "/merchant/products", {
        categoryId: shop.productInput.categoryId,
        name,
        price: 1800,
        mealRules: [
          { groupId: beans.id, min: 1, max: 1 },
          { groupId: protein.id, min: proteins, max: proteins, excluded },
        ],
      })).body.product.id as string;
    const small = await meal("Marmita P", 1, [peixe]);
    const big = await meal("Marmita G", 2);

    const publish = (itemIds: string[], day: string) => shop.owner.call("PUT", `/merchant/daily-menu/${day}`, { itemIds });
    const { days } = (await shop.owner.call("GET", "/merchant/store")).body.daily;
    expect(days).toHaveLength(7);
    const [today, tomorrow] = days.map((d: { day: string }) => d.day);
    const seen = async () => {
      const { menu, today: board } = (await ana.call("GET", `/stores/${shop.store.slug}`)).body;
      const of = (id: string) => menu[0].products.find((p: { id: string }) => p.id === id);
      return { board, small: of(small), big: of(big) };
    };
    const quote = async (productId: string, ...optionIds: string[]) =>
      (await ana.call("POST", "/orders/quote", { storeId: shop.store.id, addressId: ana.addressId, items: [{ productId, quantity: 1, optionIds }] })).body;

    // Sem cardápio publicado (ou só o de amanhã), a marmita não é vendida.
    await publish([preto, frango], tomorrow);
    expect(await seen()).toMatchObject({ board: [], small: { available: false, isMeal: true } });
    expect((await quote(small, preto, frango)).error).toBe("PRODUCT_UNAVAILABLE");

    await publish([preto, carioca, branco, frango, bife, peixe], today);
    const full = await seen();
    expect(full.board[0]).toEqual({ name: "Feijão", items: ["Feijão preto", "Feijão carioca", "Feijão branco"] });
    expect(full.small.optionGroups[1].options.map((o: { name: string }) => o.name)).toEqual(["Frango", "Bife"]);
    expect(full.small).not.toHaveProperty("mealRules");
    expect(await quote(small, preto, bife)).toMatchObject({ subtotal: 2100 });
    expect((await quote(small, preto, frango, bife)).error).toBe("OPTIONS_INVALID");
    expect((await quote(small, preto, peixe)).error).toBe("OPTIONS_INVALID");
    expect(await quote(big, preto, frango, bife)).toMatchObject({ subtotal: 2100 });

    const items = [{ productId: big, quantity: 1, optionIds: [preto, frango, bife] }];
    const placed = await ana.call("POST", "/orders", orderInput(shop, ana.addressId, { items, expectedTotal: 2800 }));
    expect(placed.status).toBe(201);

    // O feijão preto acabou e só resta uma proteína: a G, que leva duas, sai de venda; a P continua.
    await publish([carioca, branco, frango], today);
    expect((await quote(small, preto, frango)).error).toBe("OPTIONS_INVALID");
    expect(await quote(small, carioca, frango)).toMatchObject({ subtotal: 1800 });
    expect(await seen()).toMatchObject({ small: { available: true }, big: { available: false } });
    const old = (await ana.call("GET", `/orders/${placed.body.order.id}`)).body.order.items[0];
    expect(old.options.map((o: { name: string }) => o.name)).toEqual(["Feijão preto", "Frango", "Bife"]);
  });

  it("cardápio do dia: posse, datas, grupo em uso e abertura da loja", async () => {
    const shop = await openStore();
    const { group } = (await shop.owner.call("POST", "/merchant/meal-groups", { name: "Feijão", options: [{ name: "Preto", price: 0 }] })).body;
    const item = group.options[0].id as string;
    const { days } = (await shop.owner.call("GET", "/merchant/store")).body.daily;
    const today = days[0].day as string;
    const meal = { categoryId: shop.productInput.categoryId, name: "Marmita", price: 1800, mealRules: [{ groupId: group.id, min: 1, max: 1 }] };
    const mealId = (await shop.owner.call("POST", "/merchant/products", meal)).body.product.id;

    const rival = await signUp("Rival", "merchant");
    await rival.call("POST", "/merchant/store", storeInput());
    expect((await rival.call("PUT", `/merchant/meal-groups/${group.id}`, { name: "X", options: [{ name: "Y", price: 0 }] })).status).toBe(404);
    expect((await rival.call("DELETE", `/merchant/meal-groups/${group.id}`)).status).toBe(404);
    expect((await rival.call("PUT", `/merchant/daily-menu/${today}`, { itemIds: [item] })).body.itemIds).toEqual([]);
    const { category } = (await rival.call("POST", "/merchant/categories", { name: "Marmitas" })).body;
    expect((await rival.call("POST", "/merchant/products", { ...meal, categoryId: category.id })).body.error).toBe("MEAL_GROUP_NOT_FOUND");
    expect((await as("")("PUT", `/merchant/daily-menu/${today}`, { itemIds: [] })).status).toBe(401);

    for (const day of ["2020-01-01", "2999-01-01", "hoje"])
      expect((await shop.owner.call("PUT", `/merchant/daily-menu/${day}`, { itemIds: [item] })).body.error).toBe("DAY_NOT_EDITABLE");
    expect((await shop.owner.call("DELETE", `/merchant/meal-groups/${group.id}`)).body.error).toBe("MEAL_GROUP_IN_USE");

    // Renomear mantém o id, então o cardápio já publicado continua valendo.
    await shop.owner.call("PUT", `/merchant/daily-menu/${today}`, { itemIds: [item] });
    const renamed = await shop.owner.call("PUT", `/merchant/meal-groups/${group.id}`, { name: "Feijões", options: [{ id: item, name: "Feijão preto", price: 0 }] });
    expect(renamed.body.group.options[0].id).toBe(item);
    await conn.sql`insert into daily_menus (store_id, day, item_ids) values (${shop.store.id}, '2020-01-01', ${JSON.stringify([item])}::text::jsonb)`;
    expect((await shop.owner.call("GET", "/merchant/store")).body.daily.previous).toEqual({ day: "2020-01-01", itemIds: [item], portions: {} });

    // Loja só de marmita não abre sem o cardápio de hoje.
    await shop.owner.call("DELETE", `/merchant/products/${shop.productId}`);
    await shop.owner.call("PUT", `/merchant/daily-menu/${today}`, { itemIds: [] });
    expect((await shop.owner.call("POST", "/merchant/store/open", { open: true })).body.error).toBe("NO_DAILY_MENU");
    await shop.owner.call("PUT", `/merchant/daily-menu/${today}`, { itemIds: [item] });
    expect((await shop.owner.call("POST", "/merchant/store/open", { open: true })).status).toBe(200);
    await shop.owner.call("DELETE", `/merchant/products/${mealId}`);
    expect((await shop.owner.call("DELETE", `/merchant/meal-groups/${group.id}`)).status).toBe(204);
  });

  /**
   * Loja com a Marmita P (R$ 18,00: um feijão e uma proteína) que entrega agendado todos os dias, das 4:00 às 23:59,
   * com o cardápio de amanhã publicado.
   */
  async function lunchStore(over: object = {}) {
    const shop = await openStore();
    const group = async (name: string, ...names: string[]) =>
      (await shop.owner.call("POST", "/merchant/meal-groups", { name, options: names.map((n) => ({ name: n, price: 0 })) })).body.group;
    const beans = await group("Feijão", "Feijão preto", "Feijão carioca");
    const protein = await group("Proteína", "Frango", "Bife");
    const [preto, carioca] = beans.options.map((o: { id: string }) => o.id) as [string, string];
    const [frango, bife] = protein.options.map((o: { id: string }) => o.id) as [string, string];
    const meal = (await shop.owner.call("POST", "/merchant/products", {
      categoryId: shop.productInput.categoryId,
      name: "Marmita P",
      price: 1800,
      mealRules: [{ groupId: beans.id, min: 1, max: 1 }, { groupId: protein.id, min: 1, max: 1 }],
    })).body.product.id as string;
    const scheduling = { days: [0, 1, 2, 3, 4, 5, 6], from: 240, to: 1439, leadMinutes: 60, planDiscount: 10, groups: true, ...over };
    expect((await shop.owner.call("PUT", "/merchant/store/scheduling", { scheduling })).status).toBe(200);
    const days = (await shop.owner.call("GET", "/merchant/store")).body.daily.days.map((d: { day: string }) => d.day) as string[];
    const publish = (day: string, itemIds: string[], portions?: object) =>
      shop.owner.call("PUT", `/merchant/daily-menu/${day}`, { itemIds, portions });
    const tomorrow = days[1]!;
    await publish(tomorrow, [preto, carioca, frango, bife]);
    const slot = async (day = tomorrow) => {
      const { schedule } = (await as("")("GET", `/stores/${shop.store.slug}`)).body;
      return schedule.days.find((d: { day: string }) => d.day === day).slots[16] as string;
    };
    return { ...shop, meal, preto, carioca, frango, bife, days, tomorrow, publish, slot };
  }
  const one = (productId: string, ...optionIds: string[]) => [{ productId, quantity: 1, optionIds }];

  it("agendada: pede com a loja fechada para um dia com cardápio, e cancela até o prazo mesmo aceita", async () => {
    const shop = await lunchStore();
    const ana = await customerWithAddress();
    await shop.owner.call("POST", "/merchant/store/open", { open: false });
    const scheduledFor = await shop.slot();
    const place = async (over: object = {}) =>
      (await ana.call("POST", "/orders", orderInput(shop, ana.addressId, { items: one(shop.meal, shop.preto, shop.frango), expectedTotal: 2500, scheduledFor, ...over }))).body;

    const seen = (await ana.call("GET", `/stores/${shop.store.slug}`)).body;
    expect(seen.schedule.days.map((d: { day: string }) => d.day)).toEqual([shop.tomorrow]);
    expect((await ana.call("GET", `/stores/${shop.store.slug}?day=${shop.tomorrow}`)).body.menu[0].products[1]).toMatchObject({ available: true, isMeal: true });
    expect((await ana.call("GET", `/stores/${shop.store.slug}?day=${shop.days[2]}`)).body.error).toBe("DAY_UNAVAILABLE");

    expect((await place({ scheduledFor: null })).error).toBe("STORE_CLOSED");
    expect((await place({ scheduledFor: new Date(Date.parse(scheduledFor) + 60_000).toISOString() })).error).toBe("SLOT_UNAVAILABLE");
    expect((await place({ scheduledFor: new Date(Date.parse(scheduledFor) - 7 * 86_400_000).toISOString() })).error).toBe("SLOT_UNAVAILABLE");
    // Dia sem cardápio publicado e pedido sem marmita não são agendados.
    expect((await place({ scheduledFor: new Date(Date.parse(scheduledFor) + 86_400_000).toISOString() })).error).toBe("PRODUCT_UNAVAILABLE");
    expect((await place({ items: one(shop.productId, shop.big), expectedTotal: 2800 })).error).toBe("SCHEDULE_NEEDS_MEAL");

    const { id } = (await place()).order;
    const board = (await shop.owner.call("GET", "/merchant/orders")).body.orders[0];
    expect(board).toMatchObject({ status: "PLACED", scheduledFor });
    expect(Date.parse(board.respondBy)).toBe(Date.parse(scheduledFor) - 60 * 60_000);
    expect(await rejectUnansweredOrders(conn.db, new Date(Date.now() + 9 * 60_000))).toBe(0);

    await shop.owner.call("POST", `/merchant/orders/${id}/status`, { to: "ACCEPTED" });
    expect((await ana.call("GET", `/orders/${id}`)).body.order.canCancel).toBe(true);
    await conn.sql`update orders set respond_by = now() - interval '1 second'`;
    expect((await ana.call("GET", `/orders/${id}`)).body.order.canCancel).toBe(false);
    expect((await ana.call("POST", `/orders/${id}/cancel`)).body.error).toBe("INVALID_TRANSITION");
    await conn.sql`update orders set respond_by = now() + interval '1 hour'`;
    expect((await ana.call("POST", `/orders/${id}/cancel`)).body).toEqual({ status: "CANCELLED" });
  });

  it("agendada sem resposta até o prazo é recusada; loja sem agendamento não aceita", async () => {
    const shop = await lunchStore();
    const ana = await customerWithAddress();
    const scheduledFor = await shop.slot();
    const input = () => orderInput(shop, ana.addressId, { items: one(shop.meal, shop.preto, shop.frango), expectedTotal: 2500, scheduledFor });
    const { id } = (await ana.call("POST", "/orders", input())).body.order;
    expect(await rejectUnansweredOrders(conn.db, new Date(Date.parse(scheduledFor) - 59 * 60_000))).toBe(1);
    expect((await ana.call("GET", `/orders/${id}`)).body.order.status).toBe("REJECTED");
    await shop.owner.call("PUT", "/merchant/store/scheduling", { scheduling: null });
    expect((await ana.call("POST", "/orders", input())).body.error).toBe("SLOT_UNAVAILABLE");
    expect((await ana.call("GET", `/stores/${shop.store.slug}`)).body.schedule).toBeNull();
    expect((await ana.call("PUT", "/merchant/store/scheduling", { scheduling: null })).status).toBe(404);
    expect((await ana.call("GET", "/merchant/agenda")).status).toBe(403);
  });

  it("porções: não vende além do total, nem com pedidos simultâneos, e o cancelamento devolve", async () => {
    const shop = await lunchStore();
    const all = [shop.preto, shop.carioca, shop.frango, shop.bife];
    const saved = await shop.publish(shop.tomorrow, all, { [shop.preto]: 3, [randomUUID()]: 9 });
    expect(saved.status).toBe(200);
    const scheduledFor = await shop.slot();
    const people: Awaited<ReturnType<typeof customerWithAddress>>[] = [];
    for (const n of ["Ana", "Bia", "Cid", "Davi", "Eva"]) people.push(await customerWithAddress(n));
    const place = async (i: number, quantity = 1, food = shop.preto) =>
      (await people[i]!.call("POST", "/orders", orderInput(shop, people[i]!.addressId, {
        items: [{ productId: shop.meal, quantity, optionIds: [food, shop.frango] }],
        expectedTotal: 1800 * quantity + 700, changeFor: null, phone: `1190000000${i}`, scheduledFor,
      }))).body;
    expect(await place(0, 4)).toMatchObject({ error: "PORTIONS_LEFT", name: "Feijão preto", left: 3 });
    const res = await Promise.all([0, 1, 2, 3, 4].map((i) => place(i)));
    expect(res.filter((r) => r.order)).toHaveLength(3);
    expect(res.filter((r) => r.error).map((r) => r.error)).toEqual(["OPTIONS_INVALID", "OPTIONS_INVALID"]);

    const options = async () =>
      (await as("")("GET", `/stores/${shop.store.slug}?day=${shop.tomorrow}`)).body.menu[0].products[1].optionGroups[0].options.map((o: { name: string }) => o.name);
    expect(await options()).toEqual(["Feijão carioca"]);
    const day = async () => (await shop.owner.call("GET", "/merchant/store")).body.daily.days[1];
    expect(await day()).toMatchObject({ portions: { [shop.preto]: 3 }, sold: { [shop.preto]: 3, [shop.frango]: 3 } });

    const winner = res.findIndex((r) => r.order);
    await people[winner]!.call("POST", `/orders/${res[winner].order.id}/cancel`);
    expect(await options()).toEqual(["Feijão preto", "Feijão carioca"]);
    expect((await as("")("GET", `/stores/${shop.store.slug}?day=${shop.tomorrow}`)).body.left).toEqual({ [shop.preto]: 1 });
    // Publicar sem o campo mantém os limites; mandar vazio tira.
    await shop.publish(shop.tomorrow, all);
    expect((await day()).portions).toEqual({ [shop.preto]: 3 });
    await shop.publish(shop.tomorrow, all, {});
    expect((await day()).portions).toEqual({});

    const agenda = (await shop.owner.call("GET", `/merchant/agenda?day=${shop.tomorrow}`)).body;
    expect(agenda).toMatchObject({
      items: [{ name: "Marmita P", quantity: 2 }],
      foods: [{ group: "Feijão", items: [{ name: "Feijão preto", quantity: 2 }] }, { group: "Proteína", items: [{ name: "Frango", quantity: 2 }] }],
      slots: [{ scheduledFor, orders: 2, items: 2 }],
    });
    expect(agenda.days[1]).toEqual({ day: shop.tomorrow, orders: 2 });
  });

  it("plano semanal: trava o preço, um pedido por dia e só para o dono do plano", async () => {
    const shop = await lunchStore();
    const ana = await customerWithAddress();
    const bia = await customerWithAddress("Bia");
    await withHistory(shop, ana.id);
    const days = shop.days.slice(1, 6);
    const create = (over: object = {}, who = ana) =>
      who.call("POST", "/plans", { storeId: shop.store.id, productId: shop.meal, days, minute: 720, expectedPrice: 1620, ...over });
    expect((await create({ expectedPrice: 1800 })).body).toMatchObject({ error: "PRICE_CHANGED", unitPrice: 1620 });
    expect((await create({ productId: shop.productId })).body.error).toBe("PRODUCT_UNAVAILABLE");
    expect((await create({ minute: 721 })).body.error).toBe("SLOT_UNAVAILABLE");
    expect((await create({ days: [...days.slice(1), "2020-01-01"] })).body.error).toBe("SLOT_UNAVAILABLE");
    const { id: planId } = (await create()).body.plan;
    expect((await create()).body.error).toBe("PLAN_ACTIVE");
    // O preço do cardápio sobe depois: o plano continua no valor combinado.
    await conn.sql`update products set price = 2500 where id = ${shop.meal}`;

    const plan = async () => (await ana.call("GET", `/plans/${planId}`)).body.plan;
    expect((await plan()).days.map((d: { state: string }) => d.state)).toEqual(["open", "waiting", "waiting", "waiting", "waiting"]);
    for (const d of days.slice(1)) await shop.publish(d, [shop.preto, shop.frango]);
    const slots = Object.fromEntries((await plan()).days.map((d: { day: string; slots: string[] }) => [d.day, d.slots[16]]));
    const order = async (day: string, over: object = {}, who = ana) =>
      (await who.call("POST", "/orders", orderInput(shop, who.addressId, {
        items: one(shop.meal, shop.preto, shop.frango), expectedTotal: 2320, changeFor: null, planId, scheduledFor: slots[day], ...over,
      }))).body;
    expect((await order(days[0]!, {}, bia)).error).toBe("PLAN_NOT_FOUND");
    expect((await bia.call("GET", `/plans/${planId}`)).status).toBe(404);
    expect((await order(days[0]!, { items: [{ productId: shop.meal, quantity: 2, optionIds: [shop.preto, shop.frango] }] })).error).toBe("PLAN_ONE_PER_DAY");
    expect((await order(days[0]!, { scheduledFor: null })).error).toBe("PLAN_DAY_INVALID");
    // Os cinco dias cabem, mesmo com o limite de três pedidos avulsos em andamento.
    const ids = [];
    for (const d of days) {
      const r = await order(d);
      expect(r.order.status).toBe("PLACED");
      ids.push(r.order.id);
    }
    expect((await order(days[0]!)).error).toBe("PLAN_DAY_USED");
    expect((await plan()).days.every((d: { state: string }) => d.state === "ordered")).toBe(true);
    await ana.call("POST", `/orders/${ids[0]}/cancel`);
    expect((await plan()).days[0].state).toBe("open");

    const agenda = (await shop.owner.call("GET", `/merchant/agenda?day=${days[0]}`)).body;
    expect(agenda).toMatchObject({ plansWaiting: 1, plans: [{ customerName: "Ana", made: days.slice(1) }] });
    expect((await bia.call("POST", `/plans/${planId}/end`)).status).toBe(404);
    expect((await shop.owner.call("POST", `/plans/${planId}/end`)).status).toBe(200);
    expect((await order(days[0]!)).error).toBe("PLAN_DAY_INVALID");
    expect((await ana.call("GET", "/plans")).body.plans).toEqual([]);
    expect((await create({ expectedPrice: 2250 })).status).toBe(201);
  });

  it("pedido de empresa: cada pessoa inclui a sua sem conta e só o organizador vê tudo e envia", async () => {
    const shop = await lunchStore();
    const ana = await customerWithAddress();
    const bia = await customerWithAddress("Bia");
    const scheduledFor = await shop.slot();
    const { token } = (await ana.call("POST", "/groups", { storeId: shop.store.id, title: "CITmax", scheduledFor })).body.group;
    const url = `/groups/${token}`;
    const guest = as("");
    const add = (name: string, ...optionIds: string[]) => guest("POST", `${url}/entries`, { name, productId: shop.meal, quantity: 1, optionIds });

    expect((await ana.call("POST", `${url}/quote`, { addressId: ana.addressId })).body.error).toBe("GROUP_EMPTY");
    expect((await add("Léo", shop.preto)).body.error).toBe("OPTIONS_INVALID");
    const leo = (await add("Léo", shop.preto, shop.frango)).body.entry.id as string;
    const mel = (await add("Mel", shop.carioca, shop.bife)).body.entry.id as string;
    const seen = (await guest("GET", `${url}?mine=${leo}`)).body.group;
    expect(seen).toMatchObject({ title: "CITmax", isOrganizer: false, count: 2, acceptsEntries: true, orderId: null });
    expect(seen.entries.map((e: { name: string }) => e.name)).toEqual(["Léo"]);
    expect((await guest("GET", "/groups/outro-token")).status).toBe(404);
    for (const [path, body] of [["quote", { addressId: bia.addressId }], ["send", { addressId: bia.addressId, phone: "98988887777", expectedTotal: 1 }], ["cancel", {}]] as const) {
      expect((await guest("POST", `${url}/${path}`, body)).status).toBe(401);
      expect((await bia.call("POST", `${url}/${path}`, body)).body.error).toBe("GROUP_NOT_FOUND");
    }

    // O bife acabou: o organizador vê qual marmita precisa ser trocada.
    await shop.publish(shop.tomorrow, [shop.preto, shop.carioca, shop.frango]);
    const own = async () => (await ana.call("GET", url)).body.group;
    expect((await own()).entries.map((e: { problem: string | null }) => e.problem)).toEqual([null, "OPTIONS_INVALID"]);
    expect((await ana.call("POST", `${url}/quote`, { addressId: ana.addressId })).body.error).toBe("OPTIONS_INVALID");
    expect((await guest("DELETE", `${url}/entries/${mel}`)).status).toBe(204);
    await add("Mel", shop.carioca, shop.frango);
    expect((await ana.call("POST", `${url}/quote`, { addressId: ana.addressId })).body).toMatchObject({ subtotal: 3600, total: 4300 });

    const body = { addressId: ana.addressId, phone: "98988887777", changeFor: 5000, expectedTotal: 4300 };
    const sent = await Promise.all([1, 2, 3].map(() => ana.call("POST", `${url}/send`, body)));
    expect(new Set(sent.map((r) => r.body.order.id)).size).toBe(1);
    const board = (await shop.owner.call("GET", "/merchant/orders")).body.orders;
    expect(board).toHaveLength(1);
    expect(board[0]).toMatchObject({ groupName: "CITmax", scheduledFor, items: [{ person: "Léo" }, { person: "Mel" }] });
    expect((await add("Tarde", shop.preto, shop.frango)).body.error).toBe("GROUP_CLOSED");
    expect((await guest("DELETE", `${url}/entries/${leo}`)).body.error).toBe("GROUP_CLOSED");
    expect((await own()).status).toBe("sent");
  });

  it("prêmio de fidelidade vale na marmita agendada, uma vez só, e não entra no pedido de empresa", async () => {
    const shop = await lunchStore();
    const ana = await customerWithAddress();
    await withHistory(shop, ana.id);
    await conn.sql`insert into loyalty_rewards (store_id, customer_id, value, earned_order_id)
      select store_id, customer_id, 500, id from orders where customer_id = ${ana.id}`;
    const scheduledFor = await shop.slot();
    const items = one(shop.meal, shop.preto, shop.frango);
    const pay = { addressId: ana.addressId, phone: "98988887777", changeFor: null, useReward: true };

    const { token } = (await ana.call("POST", "/groups", { storeId: shop.store.id, title: "CITmax", scheduledFor })).body.group;
    await as("")("POST", `/groups/${token}/entries`, { name: "Léo", ...items[0] });
    const sent = (await ana.call("POST", `/groups/${token}/send`, { ...pay, expectedTotal: 2500 })).body.order.id;
    expect((await ana.call("GET", `/orders/${sent}`)).body.order).toMatchObject({ discount: 0, total: 2500 });

    const quote = { storeId: shop.store.id, items, scheduledFor, ...pay };
    expect((await ana.call("POST", "/orders/quote", quote)).body).toMatchObject({ subtotal: 1800, discount: 500, total: 2000, scheduledFor });
    const place = () => ana.call("POST", "/orders", { ...quote, expectedTotal: 2000, idempotencyKey: randomUUID() });
    const both = await Promise.all([place(), place()]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    const { id } = both.find((r) => r.status === 201)!.body.order;
    expect((await ana.call("GET", `/orders/${id}`)).body.order).toMatchObject({ discount: 500, total: 2000, scheduledFor });
    expect((await ana.call("POST", "/orders/quote", quote)).body).toMatchObject({ discount: 0, total: 2500, reward: null });
    // Cancelar devolve o prêmio e a porção.
    await ana.call("POST", `/orders/${id}/cancel`);
    expect((await ana.call("POST", "/orders/quote", quote)).body).toMatchObject({ discount: 500, total: 2000 });
  });

  it("avisa a loja e o cliente em tempo real, e só eles", async () => {
    const { Emitter } = await import("@socket.io/redis-emitter");
    const shop = await openStore();
    const ana = await customerWithAddress();
    const bia = await customerWithAddress("Bia");
    const { port } = app.server.address() as { port: number };
    const open = (cookie: string, origin = ORIGIN) =>
      connect(`http://127.0.0.1:${port}`, { transports: ["websocket"], reconnection: false, extraHeaders: { cookie, origin } });
    const ready = (s: ReturnType<typeof open>) =>
      new Promise<string>((r) => s.on("connect", () => r("ok")).on("connect_error", (e) => r(e.message)));

    const sockets = [shop.owner, ana, bia].map((u) => open(u.cookie));
    const got: string[][] = [[], [], []];
    sockets.forEach((s, i) => s.on("order", (e: { status: string }) => got[i]!.push(e.status)));
    const anon = open("");
    const foreign = open(ana.cookie, "https://malicioso.example");
    try {
      const [a, b, c, noCookie, otherSite] = await Promise.all([...sockets, anon, foreign].map(ready));
      expect([a, b, c]).toEqual(["ok", "ok", "ok"]);
      expect(noCookie).toBe("UNAUTHENTICATED");
      expect(otherSite).not.toBe("ok");

      await ana.call("POST", "/orders", orderInput(shop, ana.addressId));
      const emitter = new Emitter(redis);
      const sent = await relayOutbox(conn.db, (_t, payload) => {
        const e = JSON.parse(payload);
        emitter.to([`store:${e.storeId}`, `user:${e.customerId}`]).emit("order", { status: e.status });
      });
      expect(sent).toBe(1);
      await expect.poll(() => got).toEqual([["PLACED"], ["PLACED"], []]);
      expect(await relayOutbox(conn.db, () => {})).toBe(0);
    } finally {
      [...sockets, anon, foreign].forEach((s) => s.close());
    }
  });

  it("outbox: se a publicação falhar, o evento continua pendente", async () => {
    const shop = await openStore();
    const ana = await customerWithAddress();
    await ana.call("POST", "/orders", orderInput(shop, ana.addressId));
    await expect(relayOutbox(conn.db, () => { throw new Error("redis fora"); })).rejects.toThrow("redis fora");
    expect(await relayOutbox(conn.db, () => {})).toBe(1);
  });

  it("localizador real: monta a consulta, guarda em cache e ignora resultado só de cidade", async () => {
    const { createServer } = await import("node:http");
    const seen: { url: string; ua: string | undefined }[] = [];
    let rank = 30;
    const fake = createServer((req, res) => {
      seen.push({ url: req.url!, ua: req.headers["user-agent"] });
      res.setHeader("content-type", "application/json");
      if (req.url!.startsWith("/ws/")) return res.end(JSON.stringify({ erro: "true" }));
      res.end(JSON.stringify([{ lat: "-2.5", lon: "-44.2", place_rank: rank }]));
    });
    await new Promise<void>((r) => fake.listen(0, "127.0.0.1", r));
    try {
      const base = `http://127.0.0.1:${(fake.address() as { port: number }).port}`;
      const geo = createGeocoder({ redis, nominatimUrl: base, viaCepUrl: base, userAgent: "CITfood/teste" });
      const place = { street: "Rua B", number: "5", city: "São Luís", state: "MA" };
      expect(await geo.locate(place)).toEqual({ lat: -2.5, lng: -44.2 });
      expect(await geo.locate(place)).toEqual({ lat: -2.5, lng: -44.2 });
      expect(seen).toHaveLength(1);
      expect(seen[0]!.ua).toBe("CITfood/teste");
      expect(new URL(seen[0]!.url, base).searchParams.get("street")).toBe("5 Rua B");
      rank = 16;
      expect(await geo.locate({ ...place, street: "Rua C" })).toBeNull();
      expect(await geo.lookupCep("00000000")).toBeNull();
    } finally {
      fake.close();
    }
  });
});
