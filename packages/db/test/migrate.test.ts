import { describe, expect, it } from "vitest";
import { createDb, runMigrations } from "../src/index.js";

const url = process.env.DATABASE_URL;

describe.skipIf(!url)("migrações", () => {
  it("aplica as migrações e habilita PostGIS (idempotente)", async () => {
    await runMigrations(url!);
    await runMigrations(url!);
    const { sql, close } = createDb(url!, { max: 1 });
    try {
      const [ext] = await sql`select extname from pg_extension where extname = 'postgis'`;
      expect(ext?.extname).toBe("postgis");
      const [d] = await sql`select round(ST_Distance(
        ST_GeogFromText('POINT(-46.6339 -23.5503)'), ST_GeogFromText('POINT(-46.6559 -23.5614)'))) as m`;
      expect(Number(d?.m)).toBeGreaterThan(2400);
      const tables = await sql`select tablename from pg_tables where schemaname='public' order by 1`;
      expect(tables.map((t) => t.tablename)).toEqual(expect.arrayContaining(["users", "user_roles", "sessions", "outbox", "stores", "products", "orders"]));
    } finally {
      await close();
    }
  });
});
