import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import pg from "pg";
import { externalConfig, externalDatabaseWanted } from "@workspace/db/connection";
import { publicTables, readSnapshot, writeSnapshot } from "./db-snapshot";
import { logger } from "./lib/logger";

/** În bot_state: în baza nouă „aici”; în cea veche „pending” cât se mută, apoi „moved”. */
export const HOME_KEY = "database_home";
/** Botul vechi verifică la 30 de secunde dacă altul i-a luat locul. */
const YIELD_MS = 40_000;
const RETRY_MS = 15_000;

const PUT = `INSERT INTO public.bot_state (key, value, updated_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`;
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export async function readHome(db: pg.Client): Promise<string | null> {
  if (!(await publicTables(db)).includes("bot_state")) return null;
  return (await db.query<{ value: string }>("SELECT value FROM public.bot_state WHERE key = $1", [HOME_KEY])).rows[0]?.value ?? null;
}

async function open(config: pg.ClientConfig): Promise<pg.Client> {
  const client = new pg.Client({ connectionTimeoutMillis: 10_000, ...config });
  // O legătură căzută se vede oricum la următoarea cerere.
  client.on("error", () => undefined);
  await client.connect();
  return client;
}

/** Copiază tot din baza veche în cea nouă. Până la ultimul pas, baza nouă rămâne goală, iar cea veche e bună. */
export async function moveDatabase(from: pg.Client, to: pg.Client, waitMs = YIELD_MS): Promise<{ tables: number; rows: number }> {
  if (!(await publicTables(from)).includes("bot_state")) throw new Error("Baza veche nu are datele botului.");
  const there = await publicTables(to);
  if (there.length) throw new Error(`Baza nouă nu e goală (${there.length} tabele).`);
  // Botul vechi se dă singur la o parte, ca să nu mai scrie în baza din care copiez.
  await from.query(PUT, ["bot_instance", `mutare-${randomUUID()}`]);
  await pause(waitMs);
  const snapshot = await readSnapshot(from);
  await to.query("BEGIN");
  try {
    const rows = await writeSnapshot(to, snapshot);
    await to.query("SELECT 1 FROM public.bot_state LIMIT 1");
    await to.query(PUT, [HOME_KEY, `aici, din ${snapshot.takenAt}`]);
    await from.query(PUT, [HOME_KEY, "pending"]);
    await to.query("COMMIT");
    await from.query(PUT, [HOME_KEY, "moved"]).catch((err: unknown) => logger.warn({ err }, "Old database could not be marked as moved"));
    return { tables: snapshot.tables.length, rows };
  } catch (error) {
    await to.query("ROLLBACK").catch(() => undefined);
    throw error;
  }
}

/** Alege baza: cea nouă dacă datele sunt acolo; altfel le mută; dacă nu iese, rămâne pe cea veche. */
export async function chooseDatabase(target: pg.ClientConfig, oldUrl: string | undefined, waitMs = YIELD_MS): Promise<"new" | "old" | "retry"> {
  let to: pg.Client | null = null, from: pg.Client | null = null;
  try {
    let failure: unknown = null;
    try {
      to = await open(target);
      if (await readHome(to)) return "new";
    } catch (error) { failure = error; }
    if (!oldUrl) return failure ? "retry" : "new";
    try { from = await open({ connectionString: oldUrl }); } catch (error) {
      logger.error({ reason: message(error) }, "Old database could not be read");
      return "retry";
    }
    if (failure) {
      // Datele pot fi deja mutate: baza veche ar fi rămasă în urmă, deci mai bine aștept.
      if (await readHome(from)) { logger.error({ reason: message(failure) }, "New database is unreachable — waiting for it"); return "retry"; }
      throw failure;
    }
    const moved = await moveDatabase(from, to!, waitMs);
    logger.info(moved, "Database moved and verified");
    return "new";
  } catch (error) {
    logger.error({ reason: message(error) }, "Database move failed — the bot stays on the old database");
    // Dacă nu se știe cum s-a terminat ultimul pas, întreb din nou baza nouă înainte de a scrie în cea veche.
    if (from && await readHome(from).catch(() => "pending")) return "retry";
    return "old";
  } finally {
    await to?.end().catch(() => undefined);
    await from?.end().catch(() => undefined);
  }
}

/** Baza veche spune că datele s-au mutat de aici? Dacă nu răspunde, botul pornește ca înainte. */
export async function oldDatabaseLeft(url: string): Promise<boolean> {
  let db: pg.Client | null = null;
  try { db = await open({ connectionString: url }); return (await readHome(db)) === "moved"; } catch { return false; } finally { await db?.end().catch(() => undefined); }
}

export async function prepareDatabase(): Promise<void> {
  if (!externalDatabaseWanted()) {
    // Datele au fost mutate, dar secretul lipsește: pe baza veche s-ar scrie peste zile întregi pierdute.
    while (process.env.REPLIT_DEPLOYMENT === "1" && process.env.BOT_DATABASE_OFF !== "1" && process.env.DATABASE_URL && await oldDatabaseLeft(process.env.DATABASE_URL)) {
      logger.error("Data lives in the new database but BOT_DATABASE_URL is missing — add the secret back and publish again");
      await pause(RETRY_MS);
    }
    return;
  }
  let target: pg.ClientConfig;
  try { target = externalConfig(); } catch (error) {
    // Fără adresă bună nu se poate ști unde sunt datele; vezi mai jos dacă au fost deja mutate.
    logger.error({ reason: message(error) }, "New database address is not usable");
    target = { host: "127.0.0.1", port: 1 };
  }
  const port = Number(process.env.PORT);
  // Cât se mută datele, publicarea vede că pornim, iar restul cererilor sunt rugate să revină.
  const waiting = createServer((req, res) => {
    const probe = req.url === "/api" || req.url === "/api/" || req.url?.startsWith("/api/healthz");
    res.writeHead(probe ? 200 : 503, { "content-type": "application/json", "cache-control": "no-store", ...(probe ? {} : { "retry-after": "30" }) });
    res.end(JSON.stringify(probe ? { status: "ok", botOnline: false } : { error: "Botul pornește. Încearcă din nou peste un minut." }));
  });
  if (port > 0) await new Promise<void>((resolve) => { waiting.once("error", () => resolve()); waiting.listen(port, () => resolve()); });
  try {
    for (;;) {
      const chosen = await chooseDatabase(target, process.env.DATABASE_URL);
      if (chosen === "retry") { await pause(RETRY_MS); continue; }
      if (chosen === "old") process.env.BOT_DATABASE_OFF = "1";
      logger.info({ database: chosen }, "Database chosen");
      return;
    }
  } finally {
    waiting.closeAllConnections();
    await new Promise<void>((resolve) => waiting.close(() => resolve()));
  }
}
