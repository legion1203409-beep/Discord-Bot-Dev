/**
 * Mulțumiri: /multumesc @cineva [motiv] îi dă omului un punct de respect.
 * Fiecare are câteva pe zi și nu-i poate mulțumi aceluiași om la nesfârșit,
 * ca punctele să însemne ceva. Topul pe 30 de zile apare pe pagina serverului.
 */
import { CRIMSON } from "./brand";
import { EmbedBuilder, MessageFlags, type ChatInputCommandInteraction, type Guild, type GuildMember } from "discord.js";
import { pool } from "@workspace/db";
import { logger } from "../lib/logger";
import type { ModerationConfig } from "../moderation/config";
import { getConfigCached } from "./config-cache";

const REASON_MAX = 200;
const DAY_MS = 86_400_000;
export type ThanksSettings = ModerationConfig["thanks"];

let tableReady: Promise<void> | null = null;
export function ensureThanksTable(): Promise<void> {
  tableReady ??= pool.query(`
    CREATE TABLE IF NOT EXISTS member_thanks (
      id bigserial PRIMARY KEY,
      guild_id text NOT NULL,
      from_id text NOT NULL,
      to_id text NOT NULL,
      reason text,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS member_thanks_to_idx ON member_thanks (guild_id, to_id, created_at);
    CREATE INDEX IF NOT EXISTS member_thanks_from_idx ON member_thanks (guild_id, from_id, created_at);
  `).then(() => undefined).catch((error: unknown) => { tableReady = null; throw error; });
  return tableReady;
}

type Award = (guildId: string, userId: string, amount: number, member: GuildMember | null) => Promise<void>;
let award: Award = async () => undefined;
/** Pus de bot la pornire: XP-ul merge în XP-ul de activitate. */
export function setThanksXp(next: Award): void { award = next; }

export type ThanksResult =
  | { ok: true; total: number; left: number }
  | { ok: false; why: "daily" | "same"; retryAt: Date };

/** Salvează mulțumirea dacă omul mai are voie. Blocată pe cel care dă: două comenzi deodată nu trec de limită. */
export async function giveThanks(
  input: { guildId: string; fromId: string; toId: string; reason: string | null },
  limits: Pick<ThanksSettings, "perDay" | "samePersonHours">,
  now = new Date(),
): Promise<ThanksResult> {
  await ensureThanksTable();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`thanks:${input.guildId}:${input.fromId}`]);
    const longest = Math.max(DAY_MS, limits.samePersonHours * 3_600_000);
    const { rows } = await client.query<{ to_id: string; created_at: Date }>(
      "SELECT to_id, created_at FROM member_thanks WHERE guild_id = $1 AND from_id = $2 AND created_at > $3 ORDER BY created_at DESC",
      [input.guildId, input.fromId, new Date(now.getTime() - longest)],
    );
    const same = rows.find((row) => row.to_id === input.toId);
    const sameUntil = same ? same.created_at.getTime() + limits.samePersonHours * 3_600_000 : 0;
    const recent = rows.filter((row) => now.getTime() - row.created_at.getTime() < DAY_MS);
    if (sameUntil > now.getTime() || recent.length >= limits.perDay) {
      await client.query("ROLLBACK");
      if (sameUntil > now.getTime()) return { ok: false, why: "same", retryAt: new Date(sameUntil) };
      // Se eliberează un loc când cea care ține limita împlinește o zi.
      return { ok: false, why: "daily", retryAt: new Date(recent[limits.perDay - 1]!.created_at.getTime() + DAY_MS) };
    }
    await client.query(
      "INSERT INTO member_thanks (guild_id, from_id, to_id, reason, created_at) VALUES ($1, $2, $3, $4, $5)",
      [input.guildId, input.fromId, input.toId, input.reason, now],
    );
    const total = await client.query<{ total: string }>("SELECT COUNT(*) AS total FROM member_thanks WHERE guild_id = $1 AND to_id = $2", [input.guildId, input.toId]);
    await client.query("COMMIT");
    return { ok: true, total: Number(total.rows[0]!.total), left: limits.perDay - recent.length - 1 };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** Motivul apare public, scris de bot: fără linkuri, care altfel ar ocoli protecția serverului. */
export function reasonProblem(reason: string): string | null {
  return /https?:\/\/|www\.|discord(?:app)?\s*\.\s*(?:gg|com)|\b[a-z0-9-]+\.(?:gg|com|net|ro|io|me|xyz|link)\b/i.test(reason)
    ? "Motivul nu poate avea linkuri." : null;
}

const points = (value: number) => (value === 1 ? "un punct" : `${value.toLocaleString("ro-RO")} ${value % 100 >= 20 || value % 100 === 0 ? "de puncte" : "puncte"}`);

export async function handleThanksCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const { thanks: settings } = await getConfigCached(guild.id);
  const user = interaction.options.getUser("membru", true);
  const reason = interaction.options.getString("motiv")?.replace(/\s+/g, " ").trim().slice(0, REASON_MAX) || null;
  const stop = async (content: string) => { await interaction.editReply({ content }); };

  if (!settings.enabled) return stop("Mulțumirile nu sunt pornite pe acest server.");
  if (user.id === interaction.user.id) return stop("Frumos că ești mândru de tine, dar punctele vin doar de la alții. 😄");
  if (user.bot) return stop("Boții se bucură, dar nu strâng puncte. Mulțumește-i unui om.");
  const member = await guild.members.fetch(user.id).catch(() => null);
  if (!member) return stop("Omul ăsta nu mai e pe server.");
  const problem = reason ? reasonProblem(reason) : null;
  if (problem) return stop(problem);

  const result = await giveThanks({ guildId: guild.id, fromId: interaction.user.id, toId: user.id, reason }, settings);
  if (!result.ok) {
    const when = `<t:${Math.ceil(result.retryAt.getTime() / 1000)}:R>`;
    return stop(result.why === "same" ? `I-ai mulțumit deja lui <@${user.id}>. Poți din nou ${when}.` : `Ai dat toate mulțumirile de azi. Următoarea: ${when}.`);
  }
  if (settings.xp > 0) {
    await award(guild.id, user.id, settings.xp, member).catch((err: unknown) => logger.warn({ err, guildId: guild.id }, "Thanks XP failed"));
  }
  await stop(result.left > 0 ? `Trimis! Mai ai ${result.left} ${result.left === 1 ? "mulțumire" : "mulțumiri"} pe azi.` : "Trimis! Asta a fost ultima pe azi.");
  const embed = new EmbedBuilder()
    .setColor(CRIMSON)
    .setAuthor({ name: "💌 O mulțumire în regat" })
    .setThumbnail(member.displayAvatarURL({ size: 128 }))
    .setDescription(`<@${interaction.user.id}> îi mulțumește lui <@${user.id}>${reason ? `\n> ${reason}` : ""}`)
    .setFooter({ text: `${member.displayName} are acum ${points(result.total)} de respect` });
  await interaction.followUp({ content: `<@${user.id}>`, embeds: [embed], allowedMentions: { users: [user.id] } });
}

/** Câte mulțumiri a primit fiecare, între două zile (inclusiv), în fusul orar al statisticilor. */
export async function thanksReceived(guildId: string, userIds: readonly string[], fromDay: string, toDay: string, timeZone: string): Promise<Array<{ user_id: string; day: string; total: string }>> {
  await ensureThanksTable();
  const { rows } = await pool.query<{ user_id: string; day: string; total: string }>(
    `SELECT to_id AS user_id, to_char(created_at AT TIME ZONE $5, 'YYYY-MM-DD') AS day, COUNT(*) AS total FROM member_thanks
     WHERE guild_id = $1 AND to_id = ANY($2::text[]) AND (created_at AT TIME ZONE $5)::date BETWEEN $3::date AND $4::date GROUP BY 1, 2`,
    [guildId, [...userIds], fromDay, toDay, timeZone],
  );
  return rows;
}

/** Pentru profil: câte a primit un membru și, dacă se cere, ultimele, cu cine și de ce. */
export async function memberThanks(guildId: string, userId: string, latest: number): Promise<{ total: number; rows: Array<{ fromId: string; reason: string | null; at: Date }> }> {
  await ensureThanksTable();
  const total = await pool.query<{ total: number }>("SELECT COUNT(*)::int AS total FROM member_thanks WHERE guild_id = $1 AND to_id = $2", [guildId, userId]);
  const { rows } = latest > 0
    ? await pool.query<{ from_id: string; reason: string | null; created_at: Date }>(
        "SELECT from_id, reason, created_at FROM member_thanks WHERE guild_id = $1 AND to_id = $2 ORDER BY created_at DESC LIMIT $3", [guildId, userId, latest])
    : { rows: [] };
  return { total: total.rows[0]?.total ?? 0, rows: rows.map((row) => ({ fromId: row.from_id, reason: row.reason, at: row.created_at })) };
}

export type ThanksTop = { enabled: boolean; total: number; top: Array<{ name: string; avatarUrl: string; count: number }> };

/** Pentru pagina publică: cine a primit cele mai multe în 30 de zile. Fără motive și fără cine a mulțumit. */
export async function thanksTop(guild: Guild, enabled: boolean, limit = 5): Promise<ThanksTop> {
  if (!enabled) return { enabled: false, total: 0, top: [] };
  await ensureThanksTable();
  const { rows } = await pool.query<{ to_id: string; total: string }>(
    `SELECT to_id, COUNT(*) AS total FROM member_thanks WHERE guild_id = $1 AND created_at > now() - interval '30 days'
     GROUP BY to_id ORDER BY COUNT(*) DESC, MAX(created_at) LIMIT 1000`, [guild.id]);
  const top: ThanksTop["top"] = [];
  // Cine a plecat nu mai apare; ne uităm la puțin mai mulți ca să umplem lista.
  for (const row of rows.slice(0, limit * 4)) {
    if (top.length >= limit) break;
    const member = guild.members.cache.get(row.to_id) ?? await guild.members.fetch(row.to_id).catch(() => null);
    if (member) top.push({ name: member.displayName, avatarUrl: member.displayAvatarURL({ size: 64 }), count: Number(row.total) });
  }
  return { enabled: true, total: rows.reduce((sum, row) => sum + Number(row.total), 0), top };
}
