/**
 * Casele membrilor de pe Harta Regatului: fiecare membru cu XP are o casă care
 * crește cu nivelul. Pe site ajung numele de pe server, nivelul, tema de la
 * /rank și dacă dă boost, niciodată ID-ul de Discord. Cine nu vrea, își ascunde
 * casa din butonul „Casa mea” de sub mesajul cu harta.
 */
import { createHmac } from "node:crypto";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, type ButtonInteraction, type Guild, type GuildMember } from "discord.js";
import { pool } from "@workspace/db";
import { logger } from "../lib/logger";
import type { ModerationConfig } from "../moderation/config";
import { ensureActivityRanksTable } from "./activity-ranks";
import { activityLevelForXp } from "./activity-ranks-core";
import { getConfigCached } from "./config-cache";
import { ensureBotStateTable } from "./db";
import { rankThemesOf } from "./rank-themes";

/** 20 de insule a câte 36 de case; aceleași numere ca în status/src/pages/public/map/village.js. */
export const HOMES_MAX = 720;
const PER_ISLAND = 36;
/** Aceleași trepte ca HOME_STEPS din village.js. */
export const HOME_STEPS = [["cort", 0], ["colibă", 5], ["casă", 15], ["conac", 30], ["castel", 50]] as const;
export type PublicHome = { id: string; name: string; level: number; theme: string; boost: boolean };

const hiddenKey = (guildId: string, userId: string) => `home_hidden:${guildId}:${userId}`;
/** Un nume public pentru casă, din care nu se poate afla contul. */
export const homeId = (guildId: string, userId: string) => createHmac("sha256", process.env.SESSION_SECRET ?? "harta").update(`home:${guildId}:${userId}`).digest("base64url").slice(0, 12);

const gone = new Map<string, number>();
export const __homes = { gone };
const GONE_MS = 6 * 3_600_000;

/** Membrii ceruți, din ce știe botul; pe ceilalți îi întreabă la Discord câte 100. Cine a plecat nu mai e întrebat 6 ore. */
async function membersOf(guild: Guild, ids: string[], now: number): Promise<Map<string, GuildMember>> {
  const found = new Map<string, GuildMember>(), missing: string[] = [];
  for (const id of ids) {
    const member = guild.members.cache.get(id);
    if (member) found.set(id, member);
    else if (now - (gone.get(`${guild.id}:${id}`) ?? 0) > GONE_MS) missing.push(id);
  }
  for (let at = 0; at < missing.length; at += 100) {
    const part = missing.slice(at, at + 100);
    const got = await guild.members.fetch({ user: part }).catch((err: unknown) => { logger.debug({ err, guildId: guild.id }, "Home owners could not be fetched"); return null; });
    if (!got) break;
    for (const id of part) { const member = got.get(id); if (member) found.set(id, member); else gone.set(`${guild.id}:${id}`, now); }
  }
  return found;
}

/** Toate casele, cele mai mari întâi. */
export async function publicHomes(guild: Guild, settings: ModerationConfig["kingdomMap"], now = Date.now()): Promise<PublicHome[]> {
  if (!settings.enabled || !settings.homes) return [];
  await Promise.all([ensureActivityRanksTable(), ensureBotStateTable()]);
  const { rows } = await pool.query<{ discord_id: string; total_xp: number }>(
    `SELECT discord_id, total_xp FROM activity_ranks
     WHERE guild_id = $1 AND total_xp > 0 AND NOT EXISTS (SELECT 1 FROM bot_state WHERE key = 'home_hidden:' || $1 || ':' || discord_id)
     ORDER BY total_xp DESC, discord_id ASC LIMIT $2`,
    [guild.id, HOMES_MAX + 280],
  );
  const members = await membersOf(guild, rows.map((row) => row.discord_id), now);
  const owners = rows.flatMap((row) => { const member = members.get(row.discord_id); return member && !member.user.bot ? [{ member, xp: row.total_xp }] : []; }).slice(0, HOMES_MAX);
  const themes = await rankThemesOf(guild.id, owners.map(({ member }) => ({ userId: member.id, booster: Boolean(member.premiumSince) })));
  return owners.map(({ member, xp }, i) => ({
    id: homeId(guild.id, member.id), name: member.displayName.replace(/\s+/g, " ").trim().slice(0, 32) || "Un membru",
    level: activityLevelForXp(xp), theme: themes[i]!.id, boost: Boolean(member.premiumSince),
  }));
}

const cache = new Map<string, { at: number; value: Promise<PublicHome[]> }>();
/** Se socotesc cel mult o dată pe minut, oricâți vizitatori ar fi. */
export function cachedHomes(guild: Guild, now = Date.now()): Promise<PublicHome[]> {
  const known = cache.get(guild.id);
  if (known && now - known.at < 60_000) return known.value;
  const value = getConfigCached(guild.id).then((config) => publicHomes(guild, config.kingdomMap));
  value.catch(() => cache.delete(guild.id));
  cache.set(guild.id, { at: now, value });
  return value;
}

/* ------------------------------------------------------------------ */
/* Butonul „Casa mea”                                                   */
/* ------------------------------------------------------------------ */

async function myHome(guild: Guild, userId: string) {
  await Promise.all([ensureActivityRanksTable(), ensureBotStateTable()]);
  const [{ rows }, hidden] = await Promise.all([
    pool.query<{ total_xp: number }>("SELECT total_xp FROM activity_ranks WHERE guild_id = $1 AND discord_id = $2", [guild.id, userId]),
    pool.query("SELECT 1 FROM bot_state WHERE key = $1", [hiddenKey(guild.id, userId)]),
  ]);
  const flags = MessageFlags.Ephemeral as const, none = { parse: [] as never[] };
  if ((hidden.rows ?? []).length) {
    return { flags, allowedMentions: none, content: "🙈 Casa ta e ascunsă. Numele tău nu apare pe hartă.", components: [new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId("home_show").setStyle(ButtonStyle.Success).setLabel("Arată-mi casa"))] };
  }
  const xp = rows[0]?.total_xp ?? 0;
  if (xp <= 0) return { flags, allowedMentions: none, content: "⛺ Încă n-ai casă pe hartă. Scrie pe chat sau intră pe voce și îți apare un cort.", components: [] };
  const level = activityLevelForXp(xp), step = HOME_STEPS.filter(([, from]) => level >= from).length - 1, next = HOME_STEPS[step + 1];
  const homes = await cachedHomes(guild).catch(() => [] as PublicHome[]), id = homeId(guild.id, userId), at = homes.findIndex((home) => home.id === id);
  return {
    flags, allowedMentions: none,
    content: `🏠 Ai nivelul **${level}**, deci stai în **${HOME_STEPS[step]![0]}**${at >= 0 ? `, pe insula ${Math.floor(at / PER_ISLAND) + 1}` : ""}.\n${next ? `De la nivelul **${next[1]}** se face **${next[0]}**.` : "E cea mai mare casă din regat."}\nAcoperișul are culoarea temei tale de la \`/rank\`.${at < 0 ? "\nPe hartă apare în cel mult câteva minute." : ""}`,
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(`https://codelinked.app/harta?casa=${id}`).setLabel("Vezi casa mea"),
      new ButtonBuilder().setCustomId("home_hide").setStyle(ButtonStyle.Secondary).setLabel("Ascunde-mi casa"),
    )],
  };
}

export async function handleHomeButton(interaction: ButtonInteraction): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  const { customId, user } = interaction;
  if (customId === "home_mine") {
    const { kingdomMap } = await getConfigCached(guild.id);
    if (!kingdomMap.enabled || !kingdomMap.homes) { await interaction.reply({ content: "Casele de pe hartă sunt oprite pentru moment.", flags: MessageFlags.Ephemeral }); return; }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  } else {
    await interaction.deferUpdate();
    await ensureBotStateTable();
    if (customId === "home_hide") await pool.query("INSERT INTO bot_state (key, value, updated_at) VALUES ($1, '1', now()) ON CONFLICT (key) DO NOTHING", [hiddenKey(guild.id, user.id)]);
    else await pool.query("DELETE FROM bot_state WHERE key = $1", [hiddenKey(guild.id, user.id)]);
    cache.delete(guild.id);
  }
  const { flags: _flags, ...reply } = await myHome(guild, user.id);
  await interaction.editReply(reply);
}
