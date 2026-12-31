/**
 * Sancțiuni cu termen pe care Discord nu le ține singur: banul temporar (botul
 * scoate banul la timp) și mute-ul peste 28 de zile (limita Discord), pe care
 * botul îl prelungește din mers. Termenele stau în baza de date, deci rămân și
 * după o repornire.
 */
import { Events, type Client, type Guild } from "discord.js";
import { pool } from "@workspace/db";
import { logger } from "../../lib/logger";

export type DurationUnit = "secunde" | "minute" | "ore" | "zile" | "saptamani" | "luni";
/** Unitatea, în minute. O lună are 30 de zile. */
export const UNIT_MINUTES: Record<DurationUnit, number> = { secunde: 1 / 60, minute: 1, ore: 60, zile: 1_440, saptamani: 10_080, luni: 43_200 };
export const DURATION_UNITS: ReadonlyArray<{ name: string; value: DurationUnit }> = [
  { name: "secunde", value: "secunde" }, { name: "minute", value: "minute" }, { name: "ore", value: "ore" },
  { name: "zile", value: "zile" }, { name: "săptămâni", value: "saptamani" }, { name: "luni", value: "luni" },
];
/** 12 luni. */
export const MAX_SANCTION_MINUTES = 518_400;
export const MIN_SANCTION_MINUTES = 1 / 60;
const DAY = 24 * 60 * 60_000;
/** Cât acceptă Discord odată, cu un minut de rezervă pentru diferența de ceas. */
export const DISCORD_MUTE_MS = 28 * DAY - 60_000;

export const durationMs = (minutes: number) => Math.round(Math.max(MIN_SANCTION_MINUTES, Math.min(MAX_SANCTION_MINUTES, minutes)) * 60) * 1_000;

/** Timpul din comandă, în minute; textul de eroare dacă lipsește ceva sau e prea mult. */
export function commandDuration(amount: number | null, unit: string | null): { minutes?: number; problem?: string } {
  if (amount === null && unit === null) return {};
  if (amount === null) return { problem: "Ai ales unitatea, dar nu și cât timp. Completează `timp`." };
  if (unit === null || !(unit in UNIT_MINUTES)) return { problem: "Ai scris cât timp, dar nu și unitatea. Alege din `unitate`: secunde, minute, ore, zile, săptămâni sau luni." };
  const minutes = amount * UNIT_MINUTES[unit as DurationUnit];
  return minutes > MAX_SANCTION_MINUTES ? { problem: "Durata e de cel mult 12 luni." } : { minutes };
}

type Kind = "ban" | "mute";
let ready: Promise<unknown> | null = null;
const ensureTable = () => ready ??= pool.query(`
  CREATE TABLE IF NOT EXISTS moderation_timed_sanctions (
    guild_id text NOT NULL, user_id text NOT NULL, kind text NOT NULL,
    ends_at timestamptz NOT NULL, applied_until timestamptz, retry_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (guild_id, user_id, kind)
  )`).catch((error: unknown) => { ready = null; throw error; });

let running: Client | null = null;
const wake = (ms: number) => { if (running && ms < 60_000) setTimeout(() => { if (running) void sweepTimedSanctions(running); }, ms + 250).unref(); };

/** Ține minte termenul. `appliedUntil` = până când ține mute-ul pus acum pe Discord. */
export async function rememberTimed(guildId: string, userId: string, kind: Kind, endsAt: Date, appliedUntil: Date | null = null): Promise<void> {
  await ensureTable();
  await pool.query(
    `INSERT INTO moderation_timed_sanctions (guild_id, user_id, kind, ends_at, applied_until) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (guild_id, user_id, kind) DO UPDATE SET ends_at = EXCLUDED.ends_at, applied_until = EXCLUDED.applied_until, retry_at = NULL, created_at = now()`,
    [guildId, userId, kind, endsAt, appliedUntil]);
  wake(endsAt.getTime() - Date.now());
}

export async function forgetTimed(guildId: string, userId: string, kind: Kind): Promise<void> {
  await ensureTable();
  await pool.query("DELETE FROM moderation_timed_sanctions WHERE guild_id = $1 AND user_id = $2 AND kind = $3", [guildId, userId, kind]);
}

const codeOf = (error: unknown) => (error as { code?: unknown } | null)?.code;

type Row = { guild_id: string; user_id: string; kind: Kind; ends_at: Date; applied_until: Date | null };

async function settle(guild: Guild, row: Row, now: number): Promise<void> {
  const { guild_id: guildId, user_id: userId } = row;
  if (row.kind === "ban") {
    // 10026: nu mai e banat, l-a scos altcineva.
    await guild.bans.remove(userId, "A expirat banul temporar.").catch((error: unknown) => { if (codeOf(error) !== 10026) throw error; });
    return forgetTimed(guildId, userId, "ban");
  }
  if (row.ends_at.getTime() <= now) return forgetTimed(guildId, userId, "mute"); // Discord l-a ridicat singur.
  const member = await guild.members.fetch({ user: userId, force: true }).catch((error: unknown) => { if (codeOf(error) === 10007) return null; throw error; });
  if (!member) return void await pool.query("UPDATE moderation_timed_sanctions SET retry_at = now() + interval '1 minute' WHERE guild_id = $1 AND user_id = $2 AND kind = 'mute'", [guildId, userId]);
  // Mute-ul pus de bot mai era în vigoare, dar pe Discord e altul sau niciunul: l-a schimbat cineva de mână.
  const applied = row.applied_until?.getTime() ?? 0;
  if (applied > now && Math.abs((member.communicationDisabledUntilTimestamp ?? 0) - applied) > 60_000) return forgetTimed(guildId, userId, "mute");
  const length = Math.min(DISCORD_MUTE_MS, row.ends_at.getTime() - now);
  await member.timeout(length, "Prelungirea unui mute de peste 28 de zile.");
  await pool.query("UPDATE moderation_timed_sanctions SET applied_until = $3 WHERE guild_id = $1 AND user_id = $2 AND kind = 'mute'", [guildId, userId, new Date(now + length)]);
}

let sweeping = false;
export async function sweepTimedSanctions(client: Client, now = Date.now()): Promise<void> {
  if (sweeping || !client.isReady()) return;
  sweeping = true;
  try {
    await ensureTable();
    const { rows } = await pool.query<Row>(
      `SELECT guild_id, user_id, kind, ends_at, applied_until FROM moderation_timed_sanctions
        WHERE (ends_at <= $1 OR (kind = 'mute' AND applied_until < ends_at AND applied_until <= $2)) AND (retry_at IS NULL OR retry_at <= $1)
        ORDER BY ends_at LIMIT 50`, [new Date(now), new Date(now + DAY)]);
    for (const row of rows) {
      const guild = client.guilds.cache.get(row.guild_id);
      if (!guild) continue;
      try { await settle(guild, row, now); } catch (error) {
        logger.warn({ error, guildId: row.guild_id, userId: row.user_id, kind: row.kind }, "Timed sanction could not be updated; retrying later");
        await pool.query("UPDATE moderation_timed_sanctions SET retry_at = now() + interval '10 minutes' WHERE guild_id = $1 AND user_id = $2 AND kind = $3", [row.guild_id, row.user_id, row.kind]).catch(() => undefined);
      }
    }
  } catch (error) {
    logger.warn({ error }, "Timed sanctions could not be checked");
  } finally { sweeping = false; }
}

export function startTimedSanctions(client: Client): void {
  if (running) return;
  running = client;
  // Scos de mână: un ban nou, definitiv, nu trebuie ridicat la termenul celui vechi.
  client.on(Events.GuildBanRemove, (ban) => void forgetTimed(ban.guild.id, ban.user.id, "ban").catch((error: unknown) => logger.warn({ error }, "Timed ban could not be forgotten")));
  void sweepTimedSanctions(client);
  setInterval(() => void sweepTimedSanctions(client), 60_000).unref();
}
