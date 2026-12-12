/**
 * Daily XP: setările per server (în `bot_state`, ca la nivelurile de activitate)
 * și revendicările (tabelul `daily_xp_claims`). O revendicare e o singură
 * tranzacție: rândul de revendicare se scrie doar dacă perioada a trecut, iar
 * XP-ul intră prin `awardActivityXp` în aceeași tranzacție. Două click-uri
 * simultane nu pot da XP de două ori: al doilea așteaptă rândul blocat de
 * primul, apoi condiția din WHERE nu mai e adevărată.
 */
import { pool } from "@workspace/db";
import { ensureBotStateTable } from "./db";
import { awardActivityXp, ensureActivityRanksTable, type ActivityQueryable, type ActivityXpAward } from "./activity-ranks";
import {
  dailyXpReward,
  dailyXpStatus,
  dailyXpWindowStart,
  normalizeDailyXpConfig,
  type DailyXpConfig,
  type DailyXpStatus,
} from "./daily-xp-core";

const CONFIG_KEY = "daily_xp_config";
const configKey = (guildId: string) => `${guildId}:${CONFIG_KEY}`;

export async function loadDailyXpConfig(guildId: string): Promise<DailyXpConfig> {
  await ensureBotStateTable();
  const result = await pool.query<{ value: string }>("SELECT value FROM bot_state WHERE key = $1", [configKey(guildId)]);
  const raw = result.rows[0]?.value;
  if (!raw) return normalizeDailyXpConfig(undefined, guildId);
  try {
    return normalizeDailyXpConfig(JSON.parse(raw), guildId);
  } catch {
    return normalizeDailyXpConfig({}, guildId);
  }
}

const configCache = new Map<string, { config: DailyXpConfig; at: number }>();

/** Pentru fiecare mesaj: setările din memorie (15 s), ca să nu citim baza de date la fiecare mesaj. */
export async function getDailyXpConfigCached(guildId: string): Promise<DailyXpConfig> {
  const hit = configCache.get(guildId);
  if (hit && Date.now() - hit.at < 15_000) return hit.config;
  const config = await loadDailyXpConfig(guildId);
  configCache.set(guildId, { config, at: Date.now() });
  return config;
}

export async function saveDailyXpConfig(guildId: string, value: unknown): Promise<DailyXpConfig> {
  const config = normalizeDailyXpConfig(value ?? {}, guildId);
  await ensureBotStateTable();
  await pool.query(
    `INSERT INTO bot_state (key, value, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [configKey(guildId), JSON.stringify(config)],
  );
  configCache.set(guildId, { config, at: Date.now() });
  return config;
}

let tableReady: Promise<void> | null = null;

export function ensureDailyXpTable(): Promise<void> {
  if (!tableReady) {
    tableReady = pool.query(`
      CREATE TABLE IF NOT EXISTS daily_xp_claims (
        guild_id text NOT NULL,
        discord_id text NOT NULL,
        last_claim_at timestamptz NOT NULL,
        streak integer NOT NULL DEFAULT 1 CHECK (streak >= 1),
        best_streak integer NOT NULL DEFAULT 1,
        total_claims integer NOT NULL DEFAULT 1,
        total_xp integer NOT NULL DEFAULT 0,
        PRIMARY KEY (guild_id, discord_id)
      )
    `).then(() => pool.query(`
      CREATE TABLE IF NOT EXISTS daily_xp_progress (
        guild_id text NOT NULL,
        discord_id text NOT NULL,
        window_start timestamptz NOT NULL,
        messages integer NOT NULL DEFAULT 0,
        last_counted_at timestamptz NOT NULL,
        notified boolean NOT NULL DEFAULT false,
        PRIMARY KEY (guild_id, discord_id)
      )
    `)).then(() => undefined).catch((error: unknown) => {
      tableReady = null;
      throw error;
    });
  }
  return tableReady;
}

interface ClaimRow {
  last_claim_at: Date;
  streak: number;
  best_streak: number;
  total_claims: number;
}

export async function getDailyXpStatus(guildId: string, discordId: string, config: DailyXpConfig, now = new Date()): Promise<DailyXpStatus> {
  await ensureDailyXpTable();
  const result = await pool.query<ClaimRow>(
    "SELECT last_claim_at, streak, best_streak, total_claims FROM daily_xp_claims WHERE guild_id = $1 AND discord_id = $2",
    [guildId, discordId],
  );
  const row = result.rows[0];
  return dailyXpStatus(config, row ? { lastClaimAt: new Date(row.last_claim_at), streak: row.streak } : null, now);
}

export type DailyXpClaimResult =
  | { ok: true; reward: number; streak: number; bestStreak: number; award: ActivityXpAward; status: DailyXpStatus }
  | { ok: false; reason: "cooldown"; status: DailyXpStatus }
  | { ok: false; reason: "messages"; messages: number; status: DailyXpStatus };

/** Revendică Daily XP o singură dată pe perioadă; sigur la click-uri simultane. */
export async function claimDailyXp(guildId: string, discordId: string, config: DailyXpConfig, now = new Date()): Promise<DailyXpClaimResult> {
  await Promise.all([ensureDailyXpTable(), ensureActivityRanksTable()]);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const db = client as unknown as ActivityQueryable;
    if (config.messagesRequired > 0) {
      // Blochează rândul (dacă există), ca două click-uri să vadă aceeași stare.
      const last = (await db.query<{ last_claim_at: Date }>(
        "SELECT last_claim_at FROM daily_xp_claims WHERE guild_id = $1 AND discord_id = $2 FOR UPDATE",
        [guildId, discordId],
      )).rows[0]?.last_claim_at ?? null;
      const windowStart = dailyXpWindowStart(last ? new Date(last) : null, config.cooldownHours, now);
      if (windowStart) {
        const have = await messagesInWindow(db, guildId, discordId, windowStart);
        if (have < config.messagesRequired) {
          await client.query("ROLLBACK");
          return {
            ok: false,
            reason: "messages",
            messages: have,
            status: await getDailyXpStatus(guildId, discordId, config, now),
          };
        }
      }
    }
    const claimed = await db.query<ClaimRow>(
      `INSERT INTO daily_xp_claims AS c (guild_id, discord_id, last_claim_at, streak, best_streak, total_claims)
       VALUES ($1, $2, $3, 1, 1, 1)
       ON CONFLICT (guild_id, discord_id) DO UPDATE
       SET streak = CASE WHEN c.last_claim_at > $3::timestamptz - make_interval(hours => $4 * 2) THEN c.streak + 1 ELSE 1 END,
           best_streak = GREATEST(c.best_streak, CASE WHEN c.last_claim_at > $3::timestamptz - make_interval(hours => $4 * 2) THEN c.streak + 1 ELSE 1 END),
           last_claim_at = $3,
           total_claims = c.total_claims + 1
       WHERE c.last_claim_at <= $3::timestamptz - make_interval(hours => $4)
       RETURNING last_claim_at, streak, best_streak, total_claims`,
      [guildId, discordId, now, config.cooldownHours],
    );
    const row = claimed.rows[0];
    if (!row) {
      await client.query("ROLLBACK");
      return { ok: false, reason: "cooldown", status: await getDailyXpStatus(guildId, discordId, config, now) };
    }
    const reward = dailyXpReward(config, row.streak);
    await db.query("UPDATE daily_xp_claims SET total_xp = total_xp + $3 WHERE guild_id = $1 AND discord_id = $2", [guildId, discordId, reward]);
    const award = await awardActivityXp(guildId, discordId, "daily", now, { amount: reward, db });
    if (!award) throw new Error("Daily XP could not be added to the activity rank");
    await client.query("COMMIT");
    return {
      ok: true,
      reward,
      streak: row.streak,
      bestStreak: row.best_streak,
      award,
      status: dailyXpStatus(config, { lastClaimAt: new Date(row.last_claim_at), streak: row.streak }, now),
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** Doar pentru administratori: șterge revendicările (și streak-ul) unui membru sau ale întregului server. */
export async function resetDailyXpClaims(guildId: string, discordId?: string): Promise<number> {
  await ensureDailyXpTable();
  const result = discordId
    ? await pool.query("DELETE FROM daily_xp_claims WHERE guild_id = $1 AND discord_id = $2", [guildId, discordId])
    : await pool.query("DELETE FROM daily_xp_claims WHERE guild_id = $1", [guildId]);
  if (discordId) await pool.query("DELETE FROM daily_xp_progress WHERE guild_id = $1 AND discord_id = $2", [guildId, discordId]);
  else await pool.query("DELETE FROM daily_xp_progress WHERE guild_id = $1", [guildId]);
  return result.rowCount ?? 0;
}

/** Câte revendicări au fost în ultima perioadă: pentru statusul din site. */
export async function countRecentDailyXpClaims(guildId: string, config: DailyXpConfig, now = new Date()): Promise<number> {
  await ensureDailyXpTable();
  const result = await pool.query<{ n: string }>(
    "SELECT count(*)::text AS n FROM daily_xp_claims WHERE guild_id = $1 AND last_claim_at > $2::timestamptz - make_interval(hours => $3)",
    [guildId, now, config.cooldownHours],
  );
  return Number(result.rows[0]?.n ?? 0);
}

export interface DailyStreakEntry {
  discordId: string;
  streak: number;
  bestStreak: number;
}

/** Streak-urile care încă țin (revendicate la timp), cele mai lungi primele. */
export async function topDailyStreaks(guildId: string, config: DailyXpConfig, now = new Date(), limit = 10): Promise<DailyStreakEntry[]> {
  await ensureDailyXpTable();
  const result = await pool.query<{ discord_id: string; streak: number; best_streak: number }>(
    `SELECT discord_id, streak, best_streak FROM daily_xp_claims
     WHERE guild_id = $1 AND last_claim_at > $2::timestamptz - make_interval(hours => $3 * 2)
     ORDER BY streak DESC, last_claim_at ASC LIMIT $4`,
    [guildId, now, config.cooldownHours, Math.min(50, Math.max(1, limit))],
  );
  return result.rows.map((row) => ({ discordId: row.discord_id, streak: row.streak, bestStreak: row.best_streak }));
}

/** Streak-ul activ și recordul pentru mai mulți membri deodată (pentru clasamentul public). */
export async function dailyStreaksFor(guildId: string, discordIds: string[], config: DailyXpConfig, now = new Date()): Promise<Map<string, DailyStreakEntry>> {
  const out = new Map<string, DailyStreakEntry>();
  if (!discordIds.length) return out;
  await ensureDailyXpTable();
  const result = await pool.query<{ discord_id: string; streak: number; best_streak: number; alive: boolean }>(
    `SELECT discord_id, streak, best_streak, last_claim_at > $3::timestamptz - make_interval(hours => $4 * 2) AS alive
     FROM daily_xp_claims WHERE guild_id = $1 AND discord_id = ANY($2::text[])`,
    [guildId, discordIds, now, config.cooldownHours],
  );
  for (const row of result.rows) out.set(row.discord_id, { discordId: row.discord_id, streak: row.alive ? row.streak : 0, bestStreak: row.best_streak });
  return out;
}

async function messagesInWindow(db: ActivityQueryable, guildId: string, discordId: string, windowStart: Date): Promise<number> {
  const row = (await db.query<{ messages: number }>(
    "SELECT messages FROM daily_xp_progress WHERE guild_id = $1 AND discord_id = $2 AND window_start = $3",
    [guildId, discordId, windowStart],
  )).rows[0];
  return row?.messages ?? 0;
}

/** Câte mesaje are membrul în fereastra de acum (null = e în cooldown, nu se numără). */
export async function getDailyXpMessages(guildId: string, discordId: string, config: DailyXpConfig, now = new Date()): Promise<{ messages: number; windowStart: Date } | null> {
  await ensureDailyXpTable();
  const last = (await pool.query<{ last_claim_at: Date }>(
    "SELECT last_claim_at FROM daily_xp_claims WHERE guild_id = $1 AND discord_id = $2",
    [guildId, discordId],
  )).rows[0]?.last_claim_at ?? null;
  const windowStart = dailyXpWindowStart(last ? new Date(last) : null, config.cooldownHours, now);
  if (!windowStart) return null;
  return { messages: await messagesInWindow(pool as unknown as ActivityQueryable, guildId, discordId, windowStart), windowStart };
}

/** Pauza minimă între două mesaje numărate, ca spam-ul rapid să nu umple contorul. */
const MESSAGE_GAP_SECONDS = 3;

/**
 * Numără un mesaj pentru Daily XP. Întoarce `reached: true` o singură dată pe
 * fereastră, la mesajul care atinge pragul (atunci botul îi arată butonul).
 */
export async function recordDailyXpMessage(
  guildId: string,
  discordId: string,
  config: DailyXpConfig,
  now = new Date(),
): Promise<{ messages: number; reached: boolean } | null> {
  if (!config.enabled || config.messagesRequired <= 0) return null;
  await ensureDailyXpTable();
  const last = (await pool.query<{ last_claim_at: Date }>(
    "SELECT last_claim_at FROM daily_xp_claims WHERE guild_id = $1 AND discord_id = $2",
    [guildId, discordId],
  )).rows[0]?.last_claim_at ?? null;
  const windowStart = dailyXpWindowStart(last ? new Date(last) : null, config.cooldownHours, now);
  if (!windowStart) return null;
  const counted = await pool.query<{ messages: number; notified: boolean }>(
    `INSERT INTO daily_xp_progress AS p (guild_id, discord_id, window_start, messages, last_counted_at, notified)
     VALUES ($1, $2, $3, 1, $4, false)
     ON CONFLICT (guild_id, discord_id) DO UPDATE SET
       messages = CASE
         WHEN p.window_start <> EXCLUDED.window_start THEN 1
         WHEN p.last_counted_at <= $4::timestamptz - make_interval(secs => $5) THEN p.messages + 1
         ELSE p.messages END,
       notified = CASE WHEN p.window_start <> EXCLUDED.window_start THEN false ELSE p.notified END,
       last_counted_at = CASE
         WHEN p.window_start <> EXCLUDED.window_start OR p.last_counted_at <= $4::timestamptz - make_interval(secs => $5) THEN $4
         ELSE p.last_counted_at END,
       window_start = EXCLUDED.window_start
     RETURNING messages, notified`,
    [guildId, discordId, windowStart, now, MESSAGE_GAP_SECONDS],
  );
  const row = counted.rows[0];
  if (!row) return null;
  if (row.messages < config.messagesRequired || row.notified) return { messages: row.messages, reached: false };
  // Doar primul mesaj care atinge pragul primește butonul.
  const flagged = await pool.query(
    "UPDATE daily_xp_progress SET notified = true WHERE guild_id = $1 AND discord_id = $2 AND window_start = $3 AND notified = false",
    [guildId, discordId, windowStart],
  );
  return { messages: row.messages, reached: (flagged.rowCount ?? 0) > 0 };
}
