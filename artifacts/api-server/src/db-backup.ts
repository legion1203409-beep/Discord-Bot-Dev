import { promisify } from "node:util";
import { gunzip, gzip } from "node:zlib";
import pg from "pg";
import { pool } from "@workspace/db";
import { externalDatabaseWanted } from "@workspace/db/connection";
import { readSnapshot, type Snapshot } from "./db-snapshot";
import { logger } from "./lib/logger";

/** Baza nouă nu are copii de siguranță, așa că botul pune una pe zi în baza veche, de la Replit. */
const PREFIX = "db_backup:";
const LAST_KEY = "database_last_backup";
const KEEP = 7;
const DAY_MS = 24 * 60 * 60_000;
export type LastBackup = { at: string; bytes: number; tables: number; rows: number };

const pack = promisify(gzip), unpack = promisify(gunzip);

export async function saveBackup(source: Pick<pg.ClientBase, "query">, store: Pick<pg.ClientBase, "query">, now = new Date()): Promise<LastBackup> {
  const snapshot = await readSnapshot(source);
  const packed = await pack(JSON.stringify(snapshot));
  await store.query(`INSERT INTO public.bot_state (key, value, updated_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [`${PREFIX}${now.toISOString().slice(0, 10)}`, packed.toString("base64")]);
  await store.query(`DELETE FROM public.bot_state WHERE key LIKE 'db_backup:%' AND key NOT IN (SELECT key FROM public.bot_state WHERE key LIKE 'db_backup:%' ORDER BY key DESC LIMIT ${KEEP})`);
  return { at: now.toISOString(), bytes: packed.length, tables: snapshot.tables.length, rows: snapshot.tables.reduce((sum, table) => sum + table.rows.length, 0) };
}

/** Se pune la loc cu writeSnapshot, într-o bază goală. */
export async function readBackup(store: Pick<pg.ClientBase, "query">, day: string): Promise<Snapshot> {
  const row = (await store.query("SELECT value FROM public.bot_state WHERE key = $1", [`${PREFIX}${day}`])).rows[0] as { value: string } | undefined;
  if (!row) throw new Error(`Nu există copie din ${day}.`);
  return JSON.parse((await unpack(Buffer.from(row.value, "base64"))).toString()) as Snapshot;
}

/** null: baza e la Replit, care își face singur copii. */
export async function databaseStatus(): Promise<{ lastBackup: LastBackup | null } | null> {
  if (!externalDatabaseWanted()) return null;
  const row = (await pool.query<{ value: string }>("SELECT value FROM bot_state WHERE key = $1", [LAST_KEY])).rows[0];
  return { lastBackup: row ? JSON.parse(row.value) as LastBackup : null };
}

async function backupIfDue(): Promise<void> {
  const last = (await databaseStatus())?.lastBackup;
  if (last && Date.now() - Date.parse(last.at) < DAY_MS) return;
  const store = new pg.Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 10_000 });
  store.on("error", () => undefined);
  const source = await pool.connect();
  try {
    await store.connect();
    const saved = await saveBackup(source, store);
    await pool.query("INSERT INTO bot_state (key, value, updated_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()", [LAST_KEY, JSON.stringify(saved)]);
    logger.info(saved, "Daily database backup saved");
  } finally {
    source.release();
    await store.end().catch(() => undefined);
  }
}

export function startDatabaseBackups(): void {
  if (!externalDatabaseWanted() || !process.env.DATABASE_URL) return;
  const run = () => void backupIfDue().catch((err: unknown) => logger.error({ err }, "Daily database backup failed — trying again in an hour"));
  setTimeout(run, 5 * 60_000).unref?.();
  setInterval(run, 60 * 60_000).unref?.();
}
