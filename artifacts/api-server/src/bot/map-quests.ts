/**
 * Jocurile de pe Harta Regatului: cele zece scântei ale zilei și zborul pe
 * dragon prin inele. Se joacă în browser; aici se dă premiul, o dată pe zi
 * pentru fiecare, și se ține cel mai rapid zbor al zilei. Doar pe Regatul Cenușii.
 */
import type { Guild } from "discord.js";
import { pool } from "@workspace/db";
import { z } from "zod";
import { logger } from "../lib/logger";
import { ensureActivityRanksTable } from "./activity-ranks";
import { getConfigCached } from "./config-cache";
import { ensureBotStateTable } from "./db";
import { HomeError, giveBricks } from "./home-style";
import { isHomeHidden } from "./homes";
import { MAIN_GUILD_ID } from "./license-core";
import { localDayAndHour } from "./oracle-settings";
import { giveSiteXp } from "./treasure";

export const QUEST_XP = 40;
export const QUEST_BRICKS = 30;
/** Mai repede de atât dragonul nu poate trece prin toate inelele; se verifică în status/src/pages/public/map/quests.test.ts. */
export const MIN_FLIGHT_MS = 12_000;
const MAX_FLIGHT_MS = 600_000;
const TIME_ZONE = "Europe/Bucharest";

const claimSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("scantei") }),
  z.object({ kind: z.literal("zbor"), ms: z.number().min(MIN_FLIGHT_MS).max(MAX_FLIGHT_MS).transform(Math.round) }),
]);
/** Ce a făcut un membru azi; ce e din altă zi se suprascrie. */
const doneSchema = z.object({ day: z.string(), done: z.array(z.enum(["scantei", "zbor"])), best: z.number().nullable() });
const recordSchema = z.object({ day: z.string(), userId: z.string(), name: z.string(), ms: z.number() });
const doneKey = (guildId: string, userId: string) => `quest:${guildId}:${userId}`;
const recordKey = (guildId: string) => `flight:${guildId}`;
const today = (now = new Date()) => localDayAndHour(now, TIME_ZONE).day;

const parse = <T>(schema: z.ZodType<T>, raw: string | undefined): T | null => {
  try { return raw === undefined ? null : schema.parse(JSON.parse(raw)); } catch { return null; }
};
/** Schimbă o valoare din `bot_state` fără să calce peste ce s-a scris chiar atunci; `next` întoarce `null` când n-are ce schimba. */
async function change<T>(key: string, schema: z.ZodType<T>, next: (old: T | null) => T | null): Promise<T | null> {
  for (let turn = 0; turn < 5; turn++) {
    const { rows } = await pool.query<{ value: string }>("SELECT value FROM bot_state WHERE key = $1", [key]);
    const value = next(parse(schema, rows[0]?.value));
    if (!value) return null;
    const { rowCount } = rows[0]
      ? await pool.query("UPDATE bot_state SET value = $2, updated_at = now() WHERE key = $1 AND value = $3", [key, JSON.stringify(value), rows[0].value])
      : await pool.query("INSERT INTO bot_state (key, value, updated_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO NOTHING", [key, JSON.stringify(value)]);
    if (rowCount) return value;
  }
  throw new HomeError(409, "S-a trimis de mai multe ori deodată. Reîncarcă pagina.");
}

/** Ce vede oricine pe hartă: premiul și recordul zilei. Cine și-a ascuns casa apare fără nume. */
export async function publicQuests(guildId: string): Promise<{ xp: number; bricks: number; record: { name: string; ms: number } | null } | null> {
  if (guildId !== MAIN_GUILD_ID) return null;
  await ensureBotStateTable();
  const { rows } = await pool.query<{ value: string }>("SELECT value FROM bot_state WHERE key = $1", [recordKey(guildId)]);
  const best = parse(recordSchema, rows[0]?.value), fresh = best?.day === today() ? best : null;
  return { xp: QUEST_XP, bricks: QUEST_BRICKS, record: fresh && { name: await isHomeHidden(guildId, fresh.userId) ? "Un membru" : fresh.name, ms: fresh.ms } };
}

/** `record` = tocmai a făcut cel mai rapid zbor de azi. A doua oară în aceeași zi premiul e zero, dar timpul tot se pune. */
export async function finishQuest(guild: Guild, userId: string, input: unknown): Promise<{ xp: number; bricks: number; best: number | null; record: boolean }> {
  const { kingdomMap } = await getConfigCached(guild.id);
  if (!kingdomMap.enabled || !kingdomMap.quests) throw new HomeError(403, "Premiile de pe hartă sunt oprite pentru moment.");
  const claim = claimSchema.safeParse(input);
  if (!claim.success) throw new HomeError(400, "Rezultatul nu s-a citit bine. Mai joacă o dată.");
  const { kind } = claim.data, ms = claim.data.kind === "zbor" ? claim.data.ms : null, day = today();
  await Promise.all([ensureActivityRanksTable(), ensureBotStateTable()]);
  const { rowCount } = await pool.query("SELECT 1 FROM activity_ranks WHERE guild_id = $1 AND discord_id = $2 AND total_xp > 0", [guild.id, userId]);
  if (!rowCount) throw new HomeError(403, "Scrie întâi ceva pe server, apoi vino după premiu.");

  let first = false, best = ms;
  await change(doneKey(guild.id, userId), doneSchema, (old) => {
    const known = old?.day === day ? old : { day, done: [], best: null };
    first = !known.done.includes(kind);
    best = ms === null ? known.best : Math.min(ms, known.best ?? ms);
    return first || best !== known.best ? { day, done: first ? [...known.done, kind] : known.done, best } : null;
  });
  const member = guild.members.cache.get(userId) ?? await guild.members.fetch(userId).catch(() => null);
  const record = ms !== null && Boolean(await change(recordKey(guild.id), recordSchema, (old) => (
    old?.day === day && old.ms <= ms ? null : { day, userId, ms, name: member?.displayName.replace(/\s+/g, " ").trim().slice(0, 32) || "Un membru" }
  )));
  if (!first) return { xp: 0, bricks: 0, best, record };
  await giveBricks(guild.id, userId, QUEST_BRICKS);
  await giveSiteXp(guild.id, userId, QUEST_XP, member).catch((err: unknown) => logger.warn({ err, guildId: guild.id, userId }, "Quest XP could not be given"));
  return { xp: QUEST_XP, bricks: QUEST_BRICKS, best, record };
}
