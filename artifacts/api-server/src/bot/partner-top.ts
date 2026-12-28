/**
 * 🏆 Topul partenerilor: ce servere partene ne-au adus oameni care chiar scriu.
 * Pe 1 ale lunii, după prânz, apare topul lunii trecute; din panou se poate
 * trimite oricând, pe ultimele 30 de zile. Ordinea: câți au scris, câți mai
 * sunt aici, câți au intrat.
 */
import { CRIMSON } from "./brand";
import { randomUUID } from "node:crypto";
import { EmbedBuilder, type Client, type Guild } from "discord.js";
import { pool } from "@workspace/db";
import { logger } from "../lib/logger";
import { canAttach, renderCard } from "./cards";
import { ensureDailyStatsTables, shiftStatsDay, statsDay } from "./daily-stats";
import { ensureBotStateTable, loadInviteTrackingConfig } from "./db";
import { partnerServerNames } from "./invite-sources";
import { claimReport, ensureInviteStatsTables, markReportSent, releaseReportClaim } from "./invite-stats";

const TIME_ZONE = process.env.DISCORD_STATS_TIMEZONE || "Europe/Bucharest";
const POST_HOUR = 12;
/** Dacă botul a fost oprit pe 1, mai încearcă două zile. */
const POST_DAYS = 3;
const TOP = 10;

export type PartnerRow = { name: string; joined: number; here: number; wrote: number; messages: number };

/** Partenerii cu cel puțin o intrare între două zile (inclusiv). Linkurile cu același nume se adună. */
export async function partnerTop(guildId: string, fromDay: string, toDay: string, limit = TOP): Promise<PartnerRow[]> {
  await ensureInviteStatsTables();
  await ensureDailyStatsTables();
  const { rows } = await pool.query<PartnerRow>(
    `WITH people AS (
       SELECT DISTINCT ON (user_id) user_id, invite_code, joined_at, left_at FROM discord_invite_joins
       WHERE guild_id = $1 AND (joined_at AT TIME ZONE $4)::date BETWEEN $2::date AND $3::date ORDER BY user_id, joined_at DESC
     ), written AS (
       SELECT p.user_id, SUM(d.message_count)::int AS messages FROM people p
       JOIN discord_daily_users d ON d.guild_id = $1 AND d.user_id = p.user_id AND d.day >= to_char(p.joined_at AT TIME ZONE $4, 'YYYY-MM-DD')
       GROUP BY p.user_id
     )
     SELECT MIN(l.label) AS name, COUNT(*)::int AS joined, COUNT(*) FILTER (WHERE p.left_at IS NULL)::int AS here,
            COUNT(*) FILTER (WHERE w.messages > 0)::int AS wrote, COALESCE(SUM(w.messages), 0)::int AS messages
       FROM people p
       JOIN discord_invite_links l ON l.guild_id = $1 AND l.invite_code = p.invite_code AND l.label IS NOT NULL AND l.is_partner
       LEFT JOIN written w ON w.user_id = p.user_id
      GROUP BY lower(l.label) ORDER BY wrote DESC, here DESC, joined DESC, name LIMIT $5`,
    [guildId, fromDay, toDay, TIME_ZONE, limit],
  );
  return rows;
}

const hiddenKey = (guildId: string) => `hidden_partners:${guildId}`;
const sameName = (name: string) => name.trim().toLowerCase();

/** Partenerii pe care staff-ul i-a scos de pe pagina publică (nume cu litere mici). */
export async function hiddenPartners(guildId: string): Promise<string[]> {
  await ensureBotStateTable();
  const { rows } = await pool.query<{ value: string }>("SELECT value FROM bot_state WHERE key = $1", [hiddenKey(guildId)]);
  try {
    const list: unknown = JSON.parse(rows[0]?.value ?? "[]");
    return Array.isArray(list) ? list.filter((item): item is string => typeof item === "string") : [];
  } catch { return []; }
}

export async function setPartnerHidden(guildId: string, name: string, hidden: boolean): Promise<string[]> {
  const next = (await hiddenPartners(guildId)).filter((item) => item !== sameName(name));
  if (hidden) next.push(sameName(name));
  await pool.query(
    "INSERT INTO bot_state (key, value, updated_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()",
    [hiddenKey(guildId), JSON.stringify(next.slice(-200))]);
  publicCache.delete(guildId);
  return next;
}

const publicCache = new Map<string, { at: number; value: PublicPartners }>();

/** Ca `publicPartners`, dar recalculat cel mult o dată la 5 minute; o ascundere se vede imediat. */
export async function cachedPublicPartners(guildId: string): Promise<PublicPartners> {
  const known = publicCache.get(guildId);
  if (known && Date.now() - known.at < 5 * 60_000) return known.value;
  const value = await publicPartners(guildId);
  publicCache.set(guildId, { at: Date.now(), value });
  return value;
}

export type PublicPartners = { top: Array<{ name: string; joined: number; here: number; wrote: number }>; others: string[] };

/** Pentru pagina publică: topul pe 30 de zile, apoi partenerii cu alianța publicată care nu-s încă în el. */
export async function publicPartners(guildId: string, now = Date.now()): Promise<PublicPartners> {
  const today = statsDay(now);
  const [all, names, hiddenList] = await Promise.all([
    partnerTop(guildId, shiftStatsDay(today, -29), today, 50),
    ensureBotStateTable().then(() => partnerServerNames()),
    hiddenPartners(guildId),
  ]);
  const hidden = new Set(hiddenList);
  const rows = all.filter((row) => !hidden.has(sameName(row.name))).slice(0, 5);
  const shown = new Set(rows.map((row) => row.name.toLowerCase()));
  return {
    top: rows.map(({ name, joined, here, wrote }) => ({ name, joined, here, wrote })),
    others: names.filter((name) => !shown.has(name.toLowerCase()) && !hidden.has(sameName(name))).slice(0, 12),
  };
}

const people = (value: number, one: string, many: string) =>
  (value === 1 ? one : `${value.toLocaleString("ro-RO")} ${value % 100 >= 20 || (value > 0 && value % 100 === 0) ? "de " : ""}${many}`);
const clean = (text: string) => text.replace(/([*_~`|>\\[\]])/g, "\\$1").replace(/@/g, "@\u200b").replace(/\s+/g, " ").trim().slice(0, 80);
const MEDALS = ["🥇", "🥈", "🥉"];

export function partnerTopEmbed(rows: readonly PartnerRow[], period: string): EmbedBuilder {
  const first = rows[0]!;
  const intro = first.wrote > 0
    ? `Cei mai mulți oameni activi au venit de la **${clean(first.name)}**. Vă mulțumim! 🤝`
    : "Mulțumim tuturor partenerilor care ne-au adus oameni noi! 🤝";
  const lines = rows.map((row, index) =>
    `${MEDALS[index] ?? `**${index + 1}.**`} **${clean(row.name)}**\n${people(row.joined, "un membru nou", "membri noi")} · ${people(row.here, "unul e încă aici", "sunt încă aici")} · ${people(row.wrote, "unul a scris", "au scris")}`);
  return new EmbedBuilder()
    .setColor(CRIMSON)
    .setTitle("🏆 Topul partenerilor")
    .setDescription(`${intro}\n\n${lines.join("\n\n")}`)
    .setFooter({ text: `${period} · Contează întâi câți scriu, apoi câți rămân` });
}

/** Trimite topul; null dacă niciun partener n-a adus pe nimeni. */
export async function sendPartnerTop(guild: Guild, channelId: string, fromDay: string, toDay: string, period: string): Promise<string | null> {
  const rows = await partnerTop(guild.id, fromDay, toDay);
  if (!rows.length) return null;
  const channel = guild.channels.cache.get(channelId) ?? await guild.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased() || !("send" in channel)) throw new Error("Canalul topului partenerilor nu mai există.");
  const podium = canAttach(channel) ? await renderCard({
    kind: "podium", title: "Topul partenerilor", period,
    rows: rows.slice(0, 3).map((row) => ({ name: row.name, value: row.wrote ? people(row.wrote, "1 om a scris", "oameni au scris") : people(row.joined, "1 om a intrat", "oameni au intrat") })),
  }, guild.id) : null;
  const embed = partnerTopEmbed(rows, period);
  if (podium) embed.setImage(`attachment://${podium.name}`);
  const message = await channel.send({
    embeds: [embed], allowedMentions: { parse: [] },
    ...(podium ? { files: [podium] } : {}),
  });
  return message.id;
}

export function sendPartnerTopNow(guild: Guild, channelId: string, now = Date.now()): Promise<string | null> {
  const today = statsDay(now);
  return sendPartnerTop(guild, channelId, shiftStatsDay(today, -29), today, "Ultimele 30 de zile");
}

export type DueMonth = { key: string; fromDay: string; toDay: string; period: string };

/** Luna trecută, dacă e vremea ei: 1–3 ale lunii, după ora 12. */
export function duePartnerMonth(now = Date.now()): DueMonth | null {
  const today = statsDay(now);
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, hour: "2-digit", hourCycle: "h23" }).format(new Date(now)));
  const dayOfMonth = Number(today.slice(8));
  if (dayOfMonth > POST_DAYS || (dayOfMonth === 1 && hour < POST_HOUR)) return null;
  const toDay = shiftStatsDay(`${today.slice(0, 8)}01`, -1);
  const name = new Intl.DateTimeFormat("ro-RO", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${toDay}T12:00:00Z`));
  return { key: `partners:${toDay.slice(0, 7)}`, fromDay: `${toDay.slice(0, 8)}01`, toDay, period: name.charAt(0).toUpperCase() + name.slice(1) };
}

const empty = new Set<string>();
/** Rulat din minut în minut de programatorul invitațiilor; o lună se postează o singură dată. */
export async function publishScheduledPartnerTop(client: Client, guildId: string, now = Date.now()): Promise<boolean> {
  const due = duePartnerMonth(now);
  if (!due || empty.has(`${guildId}:${due.key}`)) return false;
  const config = await loadInviteTrackingConfig(guildId);
  if (!config.enabled || !config.partnerReportChannelId) return false;
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return false;
  await ensureInviteStatsTables();
  const token = randomUUID();
  if (!await claimReport(guildId, due.key, token)) return false;
  try {
    const messageId = await sendPartnerTop(guild, config.partnerReportChannelId, due.fromDay, due.toDay, due.period);
    if (!messageId) {
      empty.add(`${guildId}:${due.key}`);
      await releaseReportClaim(guildId, due.key, token);
      return false;
    }
    await markReportSent(guildId, due.key, token, messageId);
    logger.info({ guildId, reportKey: due.key, messageId }, "Published the monthly partner top");
    return true;
  } catch (error) {
    // Rezervarea expiră singură în două minute; atunci se încearcă din nou.
    logger.warn({ error, guildId, reportKey: due.key }, "Monthly partner top failed");
    return false;
  }
}
