import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { databaseTarget, externalConfig } from "@workspace/db/connection";
import { HOME_KEY, chooseDatabase, oldDatabaseLeft, readHome } from "../db-move";
import { publicTables, readSnapshot, tablePrint, writeSnapshot } from "../db-snapshot";
import { readBackup, saveBackup } from "../db-backup";

const REMOTE = "postgresql://postgres.abc:[YOUR-PASSWORD]@aws-0-eu-west-3.pooler.supabase.com:6543/postgres?sslmode=require";

describe("care bază se folosește", () => {
  it("cea din afară doar pe botul publicat", () => {
    const env = { DATABASE_URL: "postgres://vechi", BOT_DATABASE_URL: REMOTE, BOT_DATABASE_PASSWORD: "p" };
    expect(databaseTarget(env).external).toBe(false);
    expect(databaseTarget({ ...env, REPLIT_DEPLOYMENT: "1" }).external).toBe(true);
    expect(databaseTarget({ ...env, REPLIT_DEPLOYMENT: "1", BOT_DATABASE_OFF: "1" }).config.connectionString).toBe("postgres://vechi");
  });
  it("pune parola, portul bun și verifică certificatul", () => {
    const config = externalConfig({ BOT_DATABASE_URL: REMOTE, BOT_DATABASE_PASSWORD: "a/b@c#:%?" });
    const url = new URL(config.connectionString);
    expect(decodeURIComponent(url.password)).toBe("a/b@c#:%?");
    expect([url.port, url.search, config.ssl?.rejectUnauthorized]).toEqual(["5432", "", true]);
    expect(new pg.Client(config).password).toBe("a/b@c#:%?");
  });
  it("nu arată parola în erori", () => {
    expect(() => externalConfig({ BOT_DATABASE_URL: "secret parola", BOT_DATABASE_PASSWORD: "x" })).toThrow(/nu e o adresă bună/);
    expect(() => externalConfig({ BOT_DATABASE_URL: REMOTE.replace(":[YOUR-PASSWORD]", "") })).toThrow(/BOT_DATABASE_PASSWORD/);
  });
});

const main = process.env.DATABASE_URL ?? "";
describe.skipIf(!main.includes("5433"))("mutarea bazei", () => {
  const at = (name: string) => main.replace("5433/postgres", `5433/${name}`);
  const admin = new pg.Client({ connectionString: main });
  let from: pg.Client, to: pg.Client;
  const fresh = async (name: string) => { await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`); await admin.query(`CREATE DATABASE ${name}`); const c = new pg.Client({ connectionString: at(name) }); c.on("error", () => undefined); await c.connect(); return c; };
  beforeAll(async () => { await admin.connect(); });
  beforeEach(async () => {
    from = await fresh("move_src"); to = await fresh("move_dst");
    await from.query(`
      CREATE TYPE stare AS ENUM ('bun', 'rău');
      CREATE TABLE bot_state (key text PRIMARY KEY, value text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
      CREATE TABLE "Ciudat" (id bigserial PRIMARY KEY, nr integer GENERATED ALWAYS AS IDENTITY, s stare DEFAULT 'bun', j jsonb, js json, b bytea, r real, d double precision, n numeric(20,6), t timestamptz, a text[], u uuid DEFAULT gen_random_uuid(), "două cuvinte" text NOT NULL DEFAULT 'x''y', l integer GENERATED ALWAYS AS (length("două cuvinte")) STORED, sters int);
      ALTER TABLE "Ciudat" DROP COLUMN sters;
      CREATE TABLE copil (id int, parinte bigint REFERENCES "Ciudat"(id) ON DELETE CASCADE, CONSTRAINT poz CHECK (id > 0), UNIQUE (id, parinte));
      CREATE INDEX ciudat_partial ON "Ciudat" (lower("două cuvinte")) WHERE s = 'bun';
      INSERT INTO bot_state VALUES ('nivel', 'ok', '2026-12-29 08:00:00.123456+02');
      INSERT INTO "Ciudat" (s, j, js, b, r, d, n, t, a, "două cuvinte") SELECT 'rău', '{"a": [1, null]}', '{"b":  2, "b": 3}', '\\x00ff10', 0.1, 1e-300, 1234.5, now() + g * interval '1.000001 s', ARRAY['a,b', NULL, '"q"', '\\'], 'ăîșț 🏰 ' || g FROM generate_series(1, 1203) g;
      INSERT INTO "Ciudat" (id, "două cuvinte") VALUES (5000, ''); SELECT setval('"Ciudat_id_seq"', 7000);
      INSERT INTO copil SELECT g, g FROM generate_series(1, 100) g;`);
  });
  afterAll(async () => {
    await from?.end().catch(() => undefined); await to?.end().catch(() => undefined);
    for (const name of ["move_src", "move_dst"]) await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.end();
  });
  const choose = (target = at("move_dst")) => chooseDatabase({ connectionString: target }, at("move_src"), 0);

  it("mută tot, identic, și numerotarea merge mai departe", async () => {
    const before = await readSnapshot(from);
    expect(await choose()).toBe("new");
    expect(await publicTables(to)).toEqual(await publicTables(from));
    expect(await tablePrint(to, "Ciudat")).toBe(await tablePrint(from, "Ciudat"));
    const after = await readSnapshot(to);
    expect([after.before, after.after]).toEqual([before.before, before.after]);
    const row = (await to.query(`INSERT INTO "Ciudat" DEFAULT VALUES RETURNING id, nr`)).rows[0];
    expect(row).toEqual({ id: "7001", nr: 1205 });
    await expect(to.query("INSERT INTO copil VALUES (1, 99999)")).rejects.toThrow(/foreign key/);
    expect(await readHome(from)).toBe("moved");
  });
  it("a doua pornire nu mai copiază, iar baza veche nu mai e folosită nici dacă pică cea nouă", async () => {
    expect(await oldDatabaseLeft(at("move_src"))).toBe(false);
    await choose();
    expect(await oldDatabaseLeft(at("move_src"))).toBe(true);
    await to.query("UPDATE bot_state SET value = 'nou' WHERE key = 'nivel'");
    expect(await choose()).toBe("new");
    expect((await to.query("SELECT value FROM bot_state WHERE key = 'nivel'")).rows[0].value).toBe("nou");
    expect(await choose(at("nu_exista"))).toBe("retry");
  });
  it("dacă nu poate muta, rămâne pe baza veche și lasă baza nouă goală", async () => {
    expect(await choose(at("nu_exista"))).toBe("old");
    await from.query("CREATE VIEW v AS SELECT 1 AS x");
    expect(await choose()).toBe("old");
    expect(await publicTables(to)).toEqual([]);
    expect(await readHome(from)).toBeNull();
  });
  it("nu scrie peste o bază care are deja ceva", async () => {
    await to.query("CREATE TABLE altceva (id int)");
    expect(await choose()).toBe("old");
    expect(await publicTables(to)).toEqual(["altceva"]);
  });
  it("o mutare întreruptă la ultimul pas se reia", async () => {
    await from.query("INSERT INTO bot_state VALUES ($1, 'pending', now())", [HOME_KEY]);
    expect(await choose(at("nu_exista"))).toBe("retry");
    expect(await choose()).toBe("new");
    expect(await readHome(to)).toMatch(/^aici/);
  });
  it("copia zilnică se poate pune la loc, iar cele vechi se șterg", async () => {
    for (let day = 1; day <= 9; day += 1) await saveBackup(from, from, new Date(Date.UTC(2027, 0, day)));
    expect((await from.query("SELECT key FROM bot_state WHERE key LIKE 'db_backup:%' ORDER BY 1")).rows.map((row) => row.key)[0]).toBe("db_backup:2027-01-03");
    const snapshot = await readBackup(from, "2027-01-09");
    await to.query("BEGIN"); await writeSnapshot(to, snapshot); await to.query("COMMIT");
    expect(await tablePrint(to, "Ciudat")).toBe(await tablePrint(from, "Ciudat"));
  });
  it("structura adevărată a botului se mută întreagă", async () => {
    const real = new pg.Client({ connectionString: main });
    await real.connect();
    const snapshot = await vi.waitFor(() => readSnapshot(real), 10_000);
    await real.end();
    await to.query("BEGIN"); await writeSnapshot(to, snapshot); await to.query("COMMIT");
    const copy = await readSnapshot(to);
    expect([copy.before, copy.after, copy.tables.map((table) => table.print)]).toEqual([snapshot.before, snapshot.after, snapshot.tables.map((table) => table.print)]);
    expect(copy.tables.length).toBeGreaterThan(20);
  }, 60_000);
});
