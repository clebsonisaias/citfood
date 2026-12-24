import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Redis } from "ioredis";
import sharp from "sharp";
import { createDb, runMigrations } from "@citfood/db";
import { addDays, menuDay } from "@citfood/shared";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";

const DATABASE_URL = process.env.DATABASE_URL;
const REDIS_URL = process.env.REDIS_URL;
const ORIGIN = "http://localhost:3000";
const geocoder = { lookupCep: async () => null, locate: async () => ({ lat: -2.53, lng: -44.3 }) };

describe.skipIf(!DATABASE_URL || !REDIS_URL)("fotos e resumo do dia", () => {
  const conn = createDb(DATABASE_URL ?? "postgres://invalid", { max: 10 });
  const redis = new Redis(REDIS_URL ?? "redis://invalid", { lazyConnect: true });
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    await runMigrations(DATABASE_URL!);
    await redis.connect();
    const config = loadConfig({ NODE_ENV: "test", DATABASE_URL, REDIS_URL, WEB_ORIGIN: ORIGIN });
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

  type Method = "GET" | "POST" | "PUT" | "DELETE";
  async function signUp(name: string) {
    const payload = { name, email: `${name.toLowerCase()}@exemplo.com`, password: "senha-muito-segura" };
    const res = await app.inject({ method: "POST", url: "/auth/register", headers: { origin: ORIGIN }, payload });
    const cookie = `cf_session=${res.cookies[0]!.value}`;
    const send = (method: Method, url: string, payload?: object | Buffer, type?: string) =>
      app.inject({ method, url, payload, headers: { origin: ORIGIN, cookie, ...(type ? { "content-type": type } : {}) } });
    return { id: res.json().user.id as string, send };
  }
  /** Loja ativa com um item, criada pela API e liberada direto no banco. */
  async function shopOf(name: string) {
    const owner = await signUp(name);
    const created = await owner.send("POST", "/merchant/store", {
      name: `Loja ${name}`, category: "Açaí", phone: "98991234567", document: "11.222.333/0001-81",
      address: { street: "Rua A", number: "1", neighborhood: "Centro", city: "São Luís", state: "MA", zip: "65000000" },
      minOrder: 0, etaMinutes: 40, feeBaseKm: 1, feeBase: 500, feePerKm: 200, maxKm: 8,
    });
    const store = created.json().store as { id: string; slug: string };
    await conn.sql`update stores set status = 'active' where id = ${store.id}`;
    await conn.sql`insert into user_roles (user_id, role) values (${owner.id}, 'merchant')`;
    const categoryId = (await owner.send("POST", "/merchant/categories", { name: "Açaís" })).json().category.id;
    const product = await owner.send("POST", "/merchant/products", { categoryId, name: "Açaí", price: 1500 });
    return { ...owner, store, productId: product.json().product.id as string };
  }
  const picture = (width = 2000, height = 1000) =>
    sharp({ create: { width, height, channels: 3, background: "#803090" } });

  it("guarda a foto reduzida e sem metadados, mostra no cardápio e apaga a anterior ao trocar", async () => {
    const shop = await shopOf("Dono");
    const withGps = await picture().withExif({ IFD0: { Copyright: "segredo" }, IFD3: { GPSLatitudeRef: "S" } }).jpeg().toBuffer();
    const path = `/merchant/products/${shop.productId}/photo`;
    const first = await shop.send("PUT", path, withGps, "image/jpeg");
    expect(first.statusCode).toBe(200);
    const { photoId } = first.json();
    const cover = (await shop.send("PUT", "/merchant/store/photo", await picture().png().toBuffer(), "image/png")).json().photoId;

    const page = (await app.inject(`/stores/${shop.store.slug}`)).json();
    expect(page.store.photoId).toBe(cover);
    expect(page.menu[0].products[0].photoId).toBe(photoId);
    expect((await app.inject("/stores")).json().stores[0].photoId).toBe(cover);
    const own = (await shop.send("GET", "/merchant/store")).json();
    expect([own.store.photoId, own.menu[0].products[0].photoId]).toEqual([cover, photoId]);

    const large = await app.inject(`/photos/${photoId}/large`);
    expect(large.headers).toMatchObject({
      "content-type": "image/jpeg",
      "cache-control": "public, max-age=31536000, immutable",
      "cross-origin-resource-policy": "cross-origin",
      "x-content-type-options": "nosniff",
    });
    const meta = await sharp(large.rawPayload).metadata();
    expect(meta).toMatchObject({ format: "jpeg", width: 1200, height: 600 });
    expect(meta.exif).toBeUndefined();
    const thumb = await sharp((await app.inject(`/photos/${photoId}/thumb`)).rawPayload).metadata();
    expect(thumb).toMatchObject({ format: "webp", width: 320, height: 320 });

    const next = (await shop.send("PUT", path, withGps, "image/jpeg")).json().photoId;
    expect(next).not.toBe(photoId);
    expect((await app.inject(`/photos/${photoId}/large`)).statusCode).toBe(404);
    // Uma foto por item e uma da loja; apagar o item leva a foto junto.
    expect(await conn.sql`select 1 from photos`).toHaveLength(2);
    expect((await shop.send("DELETE", `/merchant/products/${shop.productId}`)).statusCode).toBe(204);
    expect((await shop.send("DELETE", "/merchant/store/photo")).statusCode).toBe(204);
    expect(await conn.sql`select 1 from photos`).toHaveLength(0);
  });

  it("recusa quem não é dono e arquivos que não são foto", async () => {
    const shop = await shopOf("Dono");
    const other = await shopOf("Outra");
    const visitor = await signUp("Visita");
    const jpeg = await picture(50, 50).jpeg().toBuffer();
    const path = `/merchant/products/${shop.productId}/photo`;

    const anonymous = await app.inject({ method: "PUT", url: path, headers: { origin: ORIGIN, "content-type": "image/jpeg" }, payload: jpeg });
    expect(anonymous.statusCode).toBe(401);
    expect((await visitor.send("PUT", path, jpeg, "image/jpeg")).statusCode).toBe(404);
    expect((await other.send("PUT", path, jpeg, "image/jpeg")).statusCode).toBe(404);
    expect((await shop.send("PUT", path, jpeg, "image/jpeg")).statusCode).toBe(200);
    expect((await other.send("DELETE", path)).statusCode).toBe(404);
    expect(await conn.sql`select 1 from photos`).toHaveLength(1);

    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><script>alert(1)</script></svg>');
    for (const bad of [svg, Buffer.from("isto não é uma foto"), jpeg.subarray(0, 40)]) {
      const res = await shop.send("PUT", path, bad, "image/jpeg");
      expect([res.statusCode, res.json().error]).toEqual([422, "PHOTO_INVALID"]);
    }
    const huge = await shop.send("PUT", path, Buffer.alloc(8 * 1024 * 1024 + 1), "image/jpeg");
    expect(huge.statusCode).toBe(413);
    // Fora destas rotas, a API continua sem aceitar imagem.
    expect((await shop.send("PUT", "/merchant/store", jpeg, "image/jpeg")).statusCode).toBe(415);
    expect((await app.inject(`/photos/${randomUUID()}/large`)).statusCode).toBe(404);
  });

  it("soma o dia da loja das 4h às 4h, separa o que não virou venda e acha o pico", async () => {
    const shop = await shopOf("Dono");
    const other = await shopOf("Outra");
    const today = menuDay(new Date(), "America/Sao_Paulo");
    const day = addDays(today, -1);
    let number = 0;
    const order = async (at: string, status: string, subtotal: number, items: [string, number][], storeId = shop.store.id) => {
      const id = randomUUID();
      await conn.sql`insert into orders (id, store_id, customer_id, number, status, customer_name, customer_phone, address, lat, lng,
        distance_m, subtotal, delivery_fee, total, commission_bps, payment_method, eta_minutes, respond_by, idempotency_key, created_at)
        values (${id}, ${storeId}, ${shop.id}, ${++number}, ${status}, 'Ana', '0', '{}', 0, 0, 0, ${subtotal}, 500, ${subtotal + 500}, 0,
        'cash', 40, now(), ${randomUUID()}, ${`${at}-03:00`})`;
      for (const [name, quantity] of items)
        await conn.sql`insert into order_items (order_id, position, name, quantity, unit_price, total, options)
          values (${id}, 0, ${name}, ${quantity}, 1000, ${quantity * 1000}, '[]')`;
    };
    await order(`${day}T03:59:00`, "DELIVERED", 9000, [["Açaí", 9]]); // ainda é o dia anterior
    await order(`${day}T12:10:00`, "DELIVERED", 3000, [["Açaí", 2], ["Suco", 1]]);
    await order(`${day}T12:50:00`, "DELIVERED", 2000, [["Suco", 2]]);
    await order(`${today}T01:30:00`, "READY", 1000, [["Açaí", 1]]); // madrugada: conta na véspera
    await order(`${day}T12:20:00`, "CANCELLED", 7000, [["Açaí", 7]]);
    await order(`${day}T13:00:00`, "REJECTED", 1000, [["Açaí", 1]]);
    await order(`${day}T12:00:00`, "DELIVERED", 8000, [["Pizza", 8]], other.store.id);

    const summary = (await shop.send("GET", `/merchant/summary?day=${day}`)).json();
    expect(summary).toMatchObject({
      day, today,
      orders: 3, total: 7500, deliveryFees: 1500,
      open: { orders: 1, total: 1500 },
      lost: { orders: 2, total: 9000 },
      items: [{ name: "Açaí", quantity: 3, total: 3000 }, { name: "Suco", quantity: 3, total: 3000 }],
    });
    expect(summary.hours[0]).toEqual({ hour: 12, orders: 2 });
    expect(summary.hours.at(-1)).toEqual({ hour: 1, orders: 1 });
    expect(summary.hours).toHaveLength(14);

    // O agendado conta no dia e na hora da entrega, não na do pedido.
    await conn.sql`update orders set scheduled_for = ${`${addDays(day, -1)}T11:00:00-03:00`} where status = 'READY'`;
    const eve = (await shop.send("GET", `/merchant/summary?day=${addDays(day, -1)}`)).json();
    expect([eve.orders, eve.total, eve.hours[0].hour]).toEqual([2, 11000, 11]);

    expect((await shop.send("GET", "/merchant/summary")).json()).toMatchObject({ day: today, orders: 0, total: 0, items: [], hours: [] });
    expect((await shop.send("GET", `/merchant/summary?day=${addDays(today, 1)}`)).statusCode).toBe(400);
    expect((await shop.send("GET", "/merchant/summary?day=ontem")).statusCode).toBe(400);
    expect((await (await signUp("Cliente")).send("GET", "/merchant/summary")).statusCode).toBe(403);
  });
});
