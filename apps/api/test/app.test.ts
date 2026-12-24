import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Redis } from "ioredis";
import { createDb, runMigrations } from "@citfood/db";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";

const DATABASE_URL = process.env.DATABASE_URL;
const REDIS_URL = process.env.REDIS_URL;
const ORIGIN = "http://localhost:3000";
const PASS = "senha-muito-segura";

describe.skipIf(!DATABASE_URL || !REDIS_URL)("API", () => {
  const conn = createDb(DATABASE_URL ?? "postgres://invalid", { max: 2 });
  const redis = new Redis(REDIS_URL ?? "redis://invalid", { lazyConnect: true });
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    await runMigrations(DATABASE_URL!);
    await redis.connect();
    const config = loadConfig({ NODE_ENV: "test", DATABASE_URL, REDIS_URL, WEB_ORIGIN: ORIGIN });
    app = await buildApp({ config, db: conn.db, sql: conn.sql, redis });
  });
  beforeEach(async () => {
    await conn.sql`truncate users, sessions, outbox cascade`;
    const keys = await redis.keys("cf-rl:*");
    if (keys.length) await redis.del(...keys);
  });
  afterAll(async () => {
    await app?.close();
    await conn.close();
    redis.disconnect();
  });

  const post = (url: string, payload: unknown, headers: Record<string, string> = {}) =>
    app.inject({ method: "POST", url, headers: { origin: ORIGIN, ...headers }, payload: payload as object });
  const register = (email = "ana@exemplo.com") => post("/auth/register", { name: "Ana", email, password: PASS });
  const cookieOf = (res: { cookies: { name: string; value: string }[] }) => {
    const c = res.cookies.find((x) => x.name === "cf_session");
    return c ? `cf_session=${c.value}` : "";
  };

  it("GET /health responde ok com banco e Redis", async () => {
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok", database: "ok", redis: "ok" });
  });

  it("cadastro cria cliente, define cookie httpOnly e /auth/me funciona", async () => {
    const res = await register();
    expect(res.statusCode).toBe(201);
    const set = String(res.headers["set-cookie"]);
    expect(set).toMatch(/HttpOnly/i);
    expect(set).toMatch(/SameSite=Lax/i);
    const me = await app.inject({ method: "GET", url: "/auth/me", headers: { cookie: cookieOf(res) } });
    expect(me.json().user).toMatchObject({ email: "ana@exemplo.com", roles: ["customer"] });
    const [row] = await conn.sql`select password_hash from users`;
    expect(String(row?.password_hash)).toMatch(/^\$argon2id\$/);
    const [s] = await conn.sql`select token_hash from sessions`;
    expect(cookieOf(res)).not.toContain(String(s?.token_hash));
  });

  it("e-mail duplicado (sem diferenciar maiúsculas) retorna 409", async () => {
    await register("ana@exemplo.com");
    expect((await register("ANA@exemplo.com")).statusCode).toBe(409);
  });

  it("login com senha errada retorna 401 e com senha certa retorna sessão", async () => {
    await register();
    expect((await post("/auth/login", { email: "ana@exemplo.com", password: "errada" })).statusCode).toBe(401);
    const ok = await post("/auth/login", { email: "Ana@Exemplo.com", password: PASS });
    expect(ok.statusCode).toBe(200);
    expect(cookieOf(ok)).not.toBe("");
  });

  it("logout invalida a sessão", async () => {
    const cookie = cookieOf(await register());
    await post("/auth/logout", undefined, { cookie });
    const me = await app.inject({ method: "GET", url: "/auth/me", headers: { cookie } });
    expect(me.statusCode).toBe(401);
  });

  it("bloqueia POST de origem não permitida (CSRF)", async () => {
    const res = await post("/auth/login", { email: "a@b.com", password: "x" }, { origin: "https://malicioso.example" });
    expect(res.statusCode).toBe(403);
  });

  it("somente admin concede papéis", async () => {
    const res = await register("cliente@exemplo.com");
    const userId = res.json().user.id as string;
    const denied = await post(`/admin/users/${userId}/roles`, { role: "admin" }, { cookie: cookieOf(res) });
    expect(denied.statusCode).toBe(403);

    const adminRes = await register("admin@exemplo.com");
    await conn.sql`insert into user_roles (user_id, role) values (${adminRes.json().user.id}, 'admin')`;
    const granted = await post(`/admin/users/${userId}/roles`, { role: "merchant" }, { cookie: cookieOf(adminRes) });
    expect(granted.statusCode).toBe(200);
    expect(granted.json().roles).toEqual(["customer", "merchant"]);
  });

  it("limita senhas erradas por conta, mesmo trocando de IP, e o acerto zera a contagem", async () => {
    await register();
    const login = async (i: number, password: string, email = "ana@exemplo.com") =>
      (await post("/auth/login", { email, password }, { "x-forwarded-for": `10.0.0.${i}` })).statusCode;
    for (let i = 0; i < 5; i++) expect(await login(i, "errada")).toBe(401);
    expect(await login(5, PASS)).toBe(200);
    for (let i = 10; i < 30; i++) expect(await login(i, "errada")).toBe(401);
    expect(await login(30, "errada")).toBe(429);
    expect(await login(31, PASS)).toBe(429);
    expect(await login(32, "errada", "outra@exemplo.com")).toBe(401);
    expect(await redis.ttl((await redis.keys("cf-rl:senha:*"))[0]!)).toBeGreaterThan(0);
  });

  it("ignora o IP que o próprio cliente informa atrás do proxy", async () => {
    let last = 0;
    for (let i = 0; i < 11; i++)
      last = (await post("/auth/login", { email: `x${i}@y.com`, password: "errada" }, { "x-forwarded-for": `10.0.0.${i}, 200.1.1.1` })).statusCode;
    expect(last).toBe(429);
  });

  it("troca a senha e sai de todos os aparelhos", async () => {
    const first = cookieOf(await register());
    const second = cookieOf(await post("/auth/login", { email: "ana@exemplo.com", password: PASS }));
    const me = async (cookie: string) => (await app.inject({ method: "GET", url: "/auth/me", headers: { cookie } })).statusCode;
    const change = (cookie: string, current: string, next: string) => post("/auth/password", { current, next }, { cookie });
    expect((await change("", PASS, "outra-senha-boa")).statusCode).toBe(401);
    expect((await change(first, "errada", "outra-senha-boa")).json().error).toBe("WRONG_PASSWORD");
    expect((await change(first, PASS, "curta")).statusCode).toBe(400);
    const ok = await change(first, PASS, "outra-senha-boa");
    expect(ok.statusCode).toBe(204);
    expect([await me(first), await me(second), await me(cookieOf(ok))]).toEqual([401, 401, 200]);
    expect((await post("/auth/login", { email: "ana@exemplo.com", password: PASS })).statusCode).toBe(401);
    const other = cookieOf(await post("/auth/login", { email: "ana@exemplo.com", password: "outra-senha-boa" }));
    expect((await post("/auth/logout-all", undefined, { cookie: other })).statusCode).toBe(204);
    expect([await me(other), await me(cookieOf(ok))]).toEqual([401, 401]);
  });

  it("limita tentativas de login", async () => {
    let last = 0;
    for (let i = 0; i < 11; i++) last = (await post("/auth/login", { email: "x@y.com", password: "errada" })).statusCode;
    expect(last).toBe(429);
  });
});
