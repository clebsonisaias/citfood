import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Redis } from "ioredis";
import { createDb, purgeGigApplications, runMigrations } from "@citfood/db";
import { localDay } from "@citfood/shared";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import type { Geocoder } from "../src/services/geocoder.js";

const { DATABASE_URL, REDIS_URL } = process.env;
const ORIGIN = "http://localhost:3000";
const geocoder: Geocoder = { lookupCep: async () => null, locate: async () => ({ lat: -2.53, lng: -44.3 }) };
const dayIn = (n: number) => localDay(new Date(Date.now() + n * 86_400_000), "MA");

describe.skipIf(!DATABASE_URL || !REDIS_URL)("vagas de diária", () => {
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

  type Method = "GET" | "POST" | "PUT" | "DELETE";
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

  async function openStore(name = "Dono", status = "active") {
    const owner = await signUp(name);
    const { store } = (
      await owner.call("POST", "/merchant/store", {
        name: `Bar ${name}`,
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
    ).body;
    await conn.sql`update stores set status = ${status} where id = ${store.id}`;
    return { owner, storeId: store.id as string };
  }
  const gig = (over: object = {}) => ({
    role: "waiter",
    contract: "autonomous",
    day: dayIn(5),
    from: 1080,
    to: 120,
    pay: 15000,
    slots: 1,
    meal: true,
    transport: false,
    needsInvoice: false,
    ...over,
  });
  const post = async (owner: Person, over: object = {}) => (await owner.call("POST", "/merchant/gigs", gig(over))).body.gig.id as string;
  const person = (over: object = {}) => ({ name: "Bia Souza", phone: "98988887777", issuesInvoice: false, adult: true, ...over });
  const apply = (who: Person, id: string, over: object = {}) => who.call("POST", `/gigs/${id}/apply`, person(over));
  const inbox = async (owner: Person) => (await owner.call("GET", "/merchant/gigs")).body.gigs;

  it("anuncia, recebe candidatura, escolhe, e só então a pessoa vê o contato da loja", async () => {
    const { owner } = await openStore();
    const id = await post(owner);
    const open = (await send("GET", "/gigs")).body.gigs;
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ id, pay: 15000, left: 1, store: { name: "Bar Dono", city: "São Luís" } });
    expect(JSON.stringify(open)).not.toContain("98991234567");

    const bia = await signUp("Bia");
    const caio = await signUp("Caio");
    expect((await apply(bia, id)).status).toBe(201);
    expect((await apply(bia, id)).body.error).toBe("GIG_APPLIED");
    await apply(caio, id, { name: "Caio" });
    expect((await bia.call("GET", "/me/gig-applications")).body.applications[0]).toMatchObject({ status: "applied", contact: null });

    const [a, b] = (await inbox(owner))[0].applications;
    expect(a).toMatchObject({ name: "Bia Souza", phone: "98988887777", otherDays: 0 });
    // Duas escolhas ao mesmo tempo para uma vaga: só uma passa.
    const results = await Promise.all([a, b].map((x) => owner.call("PUT", `/merchant/gig-applications/${x.id}`, { status: "chosen" })));
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await send("GET", "/gigs")).body.gigs).toHaveLength(0);

    const winner = results[0]!.status === 200 ? bia : caio;
    const [mine] = (await winner.call("GET", "/me/gig-applications")).body.applications;
    expect(mine).toMatchObject({ status: "chosen", contact: { phone: "98991234567", street: "Rua A" } });
    // Desistir devolve a vaga.
    expect((await winner.call("DELETE", `/me/gig-applications/${mine.id}`)).status).toBe(204);
    expect((await send("GET", "/gigs")).body.gigs).toHaveLength(1);
    expect((await owner.call("PUT", `/merchant/gig-applications/${mine.id}`, { status: "chosen" })).body.error).toBe("GIG_WITHDRAWN");
    expect((await apply(winner, id)).status).toBe(201);
  });

  it("separa as lojas e exige conta, loja aprovada e dono", async () => {
    const { owner } = await openStore();
    const { owner: other } = await openStore("Rival");
    const { owner: waiting } = await openStore("Nova", "pending");
    const id = await post(owner);
    const bia = await signUp("Bia");
    await apply(bia, id);
    const application = (await inbox(owner))[0].applications[0].id as string;

    expect((await send("POST", `/gigs/${id}/apply`, person())).status).toBe(401);
    expect((await send("GET", "/merchant/gigs")).status).toBe(401);
    expect((await bia.call("GET", "/merchant/gigs")).status).toBe(404);
    expect((await waiting.call("POST", "/merchant/gigs", gig())).body.error).toBe("STORE_NOT_ACTIVE");
    expect(await inbox(other)).toEqual([]);
    expect((await other.call("PUT", `/merchant/gig-applications/${application}`, { status: "chosen" })).status).toBe(404);
    expect((await other.call("POST", `/merchant/gigs/${id}/cancel`)).status).toBe(409);
    expect((await other.call("DELETE", `/me/gig-applications/${application}`)).status).toBe(404);
    expect((await apply(owner, id)).body.error).toBe("GIG_OWN_STORE");
    expect((await apply(bia, "x")).status).toBe(404);
  });

  it("recusa dia inválido, vaga cancelada, falta de nota e recusado que tenta voltar", async () => {
    const { owner } = await openStore();
    const bia = await signUp("Bia");
    expect((await owner.call("POST", "/merchant/gigs", gig({ day: dayIn(-1) }))).body.error).toBe("GIG_DAY_INVALID");
    expect((await owner.call("POST", "/merchant/gigs", gig({ day: dayIn(90) }))).body.error).toBe("GIG_DAY_INVALID");

    const invoice = await post(owner, { needsInvoice: true });
    expect((await apply(bia, invoice)).body.error).toBe("GIG_NEEDS_INVOICE");
    expect((await apply(bia, invoice, { adult: false })).status).toBe(400);
    expect((await apply(bia, invoice, { issuesInvoice: true })).status).toBe(201);

    const [{ applications }] = await inbox(owner);
    await owner.call("PUT", `/merchant/gig-applications/${applications[0].id}`, { status: "declined" });
    await bia.call("DELETE", `/me/gig-applications/${applications[0].id}`);
    expect((await apply(bia, invoice, { issuesInvoice: true })).body.error).toBe("GIG_APPLIED");

    const cancelled = await post(owner);
    expect((await owner.call("POST", `/merchant/gigs/${cancelled}/cancel`)).status).toBe(200);
    expect((await apply(bia, cancelled)).body.error).toBe("GIG_CLOSED");
  });

  it("conta outras diárias da mesma pessoa na mesma loja e apaga dados antigos", async () => {
    const { owner, storeId } = await openStore();
    const { owner: rival } = await openStore("Rival");
    const bia = await signUp("Bia");
    for (const [who, day] of [
      [owner, 5],
      [owner, 6],
      [rival, 7],
    ] as const) {
      await apply(bia, await post(who, { day: dayIn(day) }));
      const list = await inbox(who);
      await who.call("PUT", `/merchant/gig-applications/${list.at(-1).applications[0].id}`, { status: "chosen" });
    }
    expect((await inbox(owner)).map((g: { applications: { otherDays: number }[] }) => g.applications[0]!.otherDays)).toEqual([1, 1]);
    expect((await inbox(rival))[0].applications[0].otherDays).toBe(0);

    await conn.sql`update gigs set starts_at = now() - interval '92 days', ends_at = now() - interval '91 days' where store_id = ${storeId}`;
    expect(await purgeGigApplications(conn.db)).toBe(2);
    expect(await purgeGigApplications(conn.db)).toBe(0);
  });
});
