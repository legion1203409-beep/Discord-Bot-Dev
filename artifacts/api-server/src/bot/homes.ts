/**
 * Casele membrilor de pe Harta Regatului: de la nivelul 20, fiecare membru are o casă care
 * crește cu nivelul. Pe site ajung numele de pe server, nivelul, tema de la
 * /rank, dacă dă boost, decorul și câte daruri are la poartă, niciodată ID-ul de Discord. Cine nu vrea, își ascunde
 * casa din butonul „Casa mea” de sub mesajul cu harta.
 */
import { createHmac } from "node:crypto";
import { ActionRowBuilder, ButtonBuilder, EmbedBuilder, PermissionFlagsBits, ButtonStyle, MessageFlags, escapeMarkdown, type ButtonInteraction, type Guild, type GuildMember, type GuildTextBasedChannel } from "discord.js";
import { pool } from "@workspace/db";
import { logger } from "../lib/logger";
import type { ModerationConfig } from "../moderation/config";
import { CRIMSON } from "./brand";
import { ensureActivityRanksTable } from "./activity-ranks";
import { activityLevelForXp } from "./activity-ranks-core";
import { avatarOf, canAttach, renderCard } from "./cards";
import { getConfigCached } from "./config-cache";
import { ensureBotStateTable } from "./db";
import { BRICKS_A_DAY, BUILDINGS, HOME_LEVEL, HOME_XP, HomeError, bricksOf, buildAtHome, buildingsOf, giftsOf, homeOwner, leaveGift, saveHomeStyle, styleColors, styleOptions, stylesOf, visitedToday, visitsTo, wornStyle, type GiftCount } from "./home-style";
import { placesFor } from "./kingdom-map";
import { rankThemesOf } from "./rank-themes";

/** 20 de insule a câte 15 case; aceleași numere ca în status/src/pages/public/map/village.js. */
export const HOMES_MAX = 300;
const PER_ISLAND = 15;
/** Aceleași trepte ca HOME_STEPS din village.js. */
const NO_HOME = `Casa îți apare pe hartă de la nivelul ${HOME_LEVEL}. Crești în nivel dacă scrii pe chat și stai pe voce.`;
export const HOME_STEPS = [["cort", HOME_LEVEL], ["colibă", 30], ["casă", 40], ["conac", 60], ["castel", 80]] as const;
/** `roof`, `flag`, `light`: culorile alese (null = cele obișnuite); `star`: una dintre cele mai vizitate case ale săptămânii. */
export type PublicHome = { id: string; name: string; level: number; theme: string; boost: boolean; roof: string | null; flag: string | null; light: string | null; model: string; gifts: GiftCount; star: boolean; built: string[] };
const STARS = 3, STAR_FROM = 3;

const hiddenKey = (guildId: string, userId: string) => `home_hidden:${guildId}:${userId}`;
/** Cine și-a ascuns casa nu vrea să-i apară numele pe hartă, nici altundeva. */
export const isHomeHidden = async (guildId: string, userId: string): Promise<boolean> => Boolean((await pool.query("SELECT 1 FROM bot_state WHERE key = $1", [hiddenKey(guildId, userId)])).rowCount);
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
     WHERE guild_id = $1 AND total_xp >= $3 AND NOT EXISTS (SELECT 1 FROM bot_state WHERE key = 'home_hidden:' || $1 || ':' || discord_id)
     ORDER BY total_xp DESC, discord_id ASC LIMIT $2`,
    [guild.id, HOMES_MAX + 280, HOME_XP],
  );
  const members = await membersOf(guild, rows.map((row) => row.discord_id), now);
  const owners = rows.flatMap((row) => { const member = members.get(row.discord_id); return member && !member.user.bot ? [{ member, xp: row.total_xp }] : []; }).slice(0, HOMES_MAX);
  const [themes, styles, gifts, built] = await Promise.all([
    rankThemesOf(guild.id, owners.map(({ member }) => ({ userId: member.id, booster: Boolean(member.premiumSince) }))),
    stylesOf(guild.id, owners.map(({ member }) => member.id)), giftsOf(guild.id), buildingsOf(guild.id, owners.map(({ member }) => member.id)),
  ]);
  const homes = owners.map(({ member, xp }, i) => {
    const level = activityLevelForXp(xp), boost = Boolean(member.premiumSince), style = wornStyle(styles.get(member.id), { level, boost });
    return {
      id: homeId(guild.id, member.id), name: member.displayName.replace(/\s+/g, " ").trim().slice(0, 32) || "Un membru",
      level, theme: themes[i]!.id, boost, ...styleColors(style), model: style.model, gifts: gifts.get(member.id) ?? { torta: 0, floare: 0 }, star: false, built: built.get(member.id) ?? [],
    };
  });
  const guests = (home: PublicHome) => home.gifts.torta + home.gifts.floare;
  for (const home of [...homes].sort((a, b) => guests(b) - guests(a)).slice(0, STARS)) home.star = guests(home) >= STAR_FROM;
  return homes;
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
/* Casa mea, pe site                                                    */
/* ------------------------------------------------------------------ */

async function homesAreOpen(guild: Guild): Promise<void> {
  const { kingdomMap } = await getConfigCached(guild.id);
  if (!kingdomMap.enabled || !kingdomMap.homes) throw new HomeError(403, "Casele de pe hartă sunt oprite pentru moment.");
}

/** Ce vede stăpânul: decorul, ce poate alege și cine a trecut pe la el. `home: null` = încă n-are casă. */
export async function siteHome(guild: Guild, userId: string) {
  await homesAreOpen(guild);
  const owner = await homeOwner(guild, userId);
  const visited = (await visitedToday(guild.id, userId)).map((id) => homeId(guild.id, id));
  if (!owner) return { home: null, visited, note: NO_HOME };
  const [styles, visits, { left, built }] = await Promise.all([stylesOf(guild.id, [userId]), visitsTo(guild, userId), bricksOf(guild.id, userId)]);
  return { visited, home: { id: homeId(guild.id, userId), ...owner, style: wornStyle(styles.get(userId), owner), options: styleOptions(owner), visits, bricks: left, bricksADay: BRICKS_A_DAY, buildings: BUILDINGS.map((item) => ({ ...item, built: built.includes(item.id) })) } };
}

/** Pune o construcție lângă casă, din cărămizile strânse. */
export async function buildHome(guild: Guild, userId: string, id: unknown) {
  await homesAreOpen(guild);
  if (!(await homeOwner(guild, userId))) throw new HomeError(404, NO_HOME);
  await buildAtHome(guild.id, userId, id);
  cache.delete(guild.id);
}

export async function decorateHome(guild: Guild, userId: string, input: unknown) {
  await homesAreOpen(guild);
  const owner = await homeOwner(guild, userId);
  if (!owner) throw new HomeError(404, NO_HOME);
  await saveHomeStyle(guild.id, userId, owner, input);
  cache.delete(guild.id);
}

/** Lasă un dar la casa cu numele public `id`. Se poate doar la casele care se văd pe hartă. */
export async function visitHome(guild: Guild, visitorId: string, id: unknown, gift: unknown): Promise<void> {
  await homesAreOpen(guild);
  if (typeof id !== "string" || !(await cachedHomes(guild)).some((home) => home.id === id)) throw new HomeError(404, "Casa asta nu mai e pe hartă.");
  const { rows } = await pool.query<{ discord_id: string }>("SELECT discord_id FROM activity_ranks WHERE guild_id = $1 AND total_xp >= $2", [guild.id, HOME_XP]);
  const owner = rows.find((row) => homeId(guild.id, row.discord_id) === id)?.discord_id;
  if (!owner || (await homeOwner(guild, owner))?.hidden !== false) throw new HomeError(404, "Casa asta nu mai e pe hartă.");
  await leaveGift(guild.id, visitorId, owner, gift);
  cache.delete(guild.id);
}

/* ------------------------------------------------------------------ */
/* Anunțul „ai primit casă”                                             */
/* ------------------------------------------------------------------ */

/** Canalul unde scrie botul despre hartă: cel ales în panou, altfel chatul general (canalul Tavernei), altfel `spare`. */
export function chatChannel(guild: Guild, kingdomMap: ModerationConfig["kingdomMap"], staffRoleIds: readonly string[], spare: string | null = null): GuildTextBasedChannel | null {
  const chat = placesFor(guild, kingdomMap, staffRoleIds).find((place) => place.id === "taverna")?.channel?.id, me = guild.members.me;
  for (const id of [kingdomMap.homesChannelId, chat, spare]) {
    const channel = id ? guild.channels.cache.get(id) : undefined;
    if (channel?.isTextBased() && me && channel.permissionsFor(me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) return channel;
  }
  return null;
}

/** Îi spune membrului, în chat, că și-a deblocat casa. O singură dată pentru fiecare om, chiar dacă pierde și recapătă nivelul. */
export async function announceHome(member: GuildMember, level: number, levelsChannelId: string | null): Promise<boolean> {
  const { guild } = member;
  const { kingdomMap, permissions } = await getConfigCached(guild.id);
  if (!kingdomMap.enabled || !kingdomMap.homes || member.user.bot) return false;
  if ((await homeOwner(guild, member.id))?.hidden !== false) return false;
  const channel = chatChannel(guild, kingdomMap, permissions.staffRoleIds, levelsChannelId);
  if (!channel) { logger.warn({ guildId: guild.id, userId: member.id }, "New home not announced: no channel the bot can write in"); return false; }
  const key = `home_told:${guild.id}:${member.id}`;
  const first = await pool.query("INSERT INTO bot_state (key, value, updated_at) VALUES ($1, '1', now()) ON CONFLICT (key) DO NOTHING", [key]);
  if (!first.rowCount) return false;
  cache.delete(guild.id);
  try {
    const card = canAttach(channel) ? await renderCard({ kind: "home", name: member.displayName, level, step: HOME_STEPS[0][0], avatar: await avatarOf(member) }, guild.id) : null;
    const embed = new EmbedBuilder().setColor(CRIMSON).setTitle("🏠 Ai casă în regat!")
      .setDescription(`### Ai ajuns la nivelul ${level}\nȚi s-a ridicat un ${HOME_STEPS[0][0]} pe Harta Regatului, cu numele tău pe el.`)
      .addFields(
        { name: "📈 Crește cu tine", value: `La nivelul **${HOME_STEPS[1][1]}** se face ${HOME_STEPS[1][0]},\nla **${HOME_STEPS[4][1]}** ajunge ${HOME_STEPS[4][0]}`, inline: true },
        { name: "🧱 Construiește", value: "Un mesaj = o cărămidă.\nGard, moară, portal, dragon", inline: true },
      );
    if (card) embed.setImage(`attachment://${card.name}`); else embed.setThumbnail(member.displayAvatarURL({ size: 256 }));
    await channel.send({
      content: `<@${member.id}>, ți-ai deblocat casa!`,
      embeds: [embed], files: card ? [card] : [],
      components: [new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(`https://codelinked.app/harta?casa=${homeId(guild.id, member.id)}`).setLabel("Vezi casa").setEmoji("🏠"),
        new ButtonBuilder().setStyle(ButtonStyle.Link).setURL("https://codelinked.app/harta?casa=mea").setLabel("Construiește").setEmoji("🧱"),
      )],
      allowedMentions: { users: [member.id] },
    });
  } catch (error) {
    await pool.query("DELETE FROM bot_state WHERE key = $1", [key]);
    throw error;
  }
  return true;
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
  const level = activityLevelForXp(xp);
  if (level < HOME_LEVEL) return { flags, allowedMentions: none, content: `⛺ ${NO_HOME} Acum ai nivelul **${level}**.`, components: [] };
  const step = HOME_STEPS.filter(([, from]) => level >= from).length - 1, next = HOME_STEPS[step + 1];
  const [homes, visits, { left }] = await Promise.all([cachedHomes(guild).catch(() => [] as PublicHome[]), visitsTo(guild, userId), bricksOf(guild.id, userId)]), id = homeId(guild.id, userId), at = homes.findIndex((home) => home.id === id);
  return {
    flags, allowedMentions: none,
    content: `🏠 Ai nivelul **${level}**, deci stai în **${HOME_STEPS[step]![0]}**${at >= 0 ? `, pe insula ${Math.floor(at / PER_ISLAND) + 1}` : ""}.\n${next ? `De la nivelul **${next[1]}** se face **${next[0]}**.` : "E cea mai mare casă din regat."}\n🧱 Ai **${left}** cărămizi: fiecare mesaj aduce una. Pe site construiești din ele și îți alegi culorile.${visits.length ? `\nAu trecut pe la tine săptămâna asta: ${visits.slice(0, 8).map(({ name, gift }) => `${gift === "torta" ? "🔥" : "🌹"} ${escapeMarkdown(name)}`).join(", ")}${visits.length > 8 ? " și alții" : ""}.` : ""}${at < 0 ? "\nPe hartă apare în cel mult câteva minute." : ""}`,
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setStyle(ButtonStyle.Link).setURL("https://codelinked.app/harta?casa=mea").setLabel("Decorează casa"),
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
