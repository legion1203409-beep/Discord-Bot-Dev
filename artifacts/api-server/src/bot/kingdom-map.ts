/**
 * 🗺️ Harta Regatului (codelinked.app/harta): fiecare canal e un loc, iar locul
 * se luminează după cât se vorbește acolo. Aici se numără mesajele din ultima
 * oră. Se țin doar ora și cine a scris, în memorie; textul nu se păstrează, iar
 * pe site ajung numai cifre și nume de canale pe care le văd membrii.
 */
import { CRIMSON } from "./brand";
import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, PermissionFlagsBits,
  type Client, type Guild, type GuildBasedChannel, type Message, type VoiceBasedChannel,
} from "discord.js";
import { pool } from "@workspace/db";
import { logger } from "../lib/logger";
import type { ModerationConfig } from "../moderation/config";
import { ensureBotStateTable } from "./db";

export const MAP_URL = "https://codelinked.app/harta";
/** Aceleași locuri ca în status/src/pages/public/map/world.js. `find`: cuvintele după care se potrivește singur canalul. */
export const MAP_PLACES = [
  { id: "castel", find: ["anunt", "noutati", "announcement", "news"] },
  { id: "taverna", find: ["general", "chat", "taverna", "lobby", "discutii"] },
  { id: "sfatul", find: ["ajutor", "suport", "support", "help"] },
  { id: "solia", find: ["aliant", "partener"] },
  { id: "arena", find: ["jocuri", "gaming", "fazan", "games", "joc"] },
  { id: "galeria", find: ["poze", "galerie", "foto", "selfie", "media"] },
  { id: "piata", find: ["meme", "glume", "amuzant", "funny", "piata"] },
  { id: "poarta", find: ["bun-venit", "bine-ai", "welcome", "intrari"] },
  { id: "turnul", find: ["oracol", "comenzi", "bot"] },
  { id: "hanul", find: [] },
] as const;
export type MapPlaceId = (typeof MAP_PLACES)[number]["id"];
export type MapSettings = ModerationConfig["kingdomMap"];

const HOUR_MS = 3_600_000;
const NOW_MS = 30 * 60_000;
const MAX_KEPT = 3_000;
const TEXT_KINDS: ChannelType[] = [ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum];

/* ------------------------------------------------------------------ */
/* Numărătoarea                                                         */
/* ------------------------------------------------------------------ */

type Seen = { at: number; by: string };
const seen = new Map<string, Seen[]>();
const filled = new Map<string, Promise<void>>();
const boosts = new Map<string, number>();
export const __map = { seen, filled, boosts };

/** Canalul de care ține un mesaj: firele și postările de forum numără la părintele lor. */
const homeOf = (channel: { id: string; parentId?: string | null; isThread?: () => boolean }) => (channel.isThread?.() && channel.parentId) || channel.id;

export function noteMapMessage(message: Pick<Message, "guildId" | "author" | "webhookId" | "channel" | "createdTimestamp">, now = Date.now()): void {
  if (!message.guildId || message.author.bot || message.webhookId) return;
  const id = homeOf(message.channel as never);
  const list = (seen.get(id) ?? []).filter((item) => now - item.at < HOUR_MS);
  list.push({ at: message.createdTimestamp, by: message.author.id });
  seen.set(id, list.slice(-MAX_KEPT));
}

export const noteMapBoost = (guildId: string) => void boosts.set(guildId, Date.now());

/** După o repornire, ultima oră se citește o dată din canal, ca harta să nu pornească stinsă. */
function fill(channel: GuildBasedChannel): Promise<void> {
  const known = filled.get(channel.id);
  if (known) return known;
  const work = (async () => {
    if (!("messages" in channel)) return;
    const since = Date.now() - HOUR_MS;
    const old = await channel.messages.fetch({ limit: 100 });
    const have = new Set((seen.get(channel.id) ?? []).map((item) => `${item.at}:${item.by}`));
    const more = [...old.values()].filter((message) => message.createdTimestamp > since && !message.author.bot && !message.webhookId)
      .map((message) => ({ at: message.createdTimestamp, by: message.author.id })).filter((item) => !have.has(`${item.at}:${item.by}`));
    if (more.length) seen.set(channel.id, [...more, ...(seen.get(channel.id) ?? [])].sort((a, b) => a.at - b.at).slice(-MAX_KEPT));
  })().catch((err: unknown) => { logger.debug({ err, channelId: channel.id }, "Map history could not be read"); });
  filled.set(channel.id, work);
  return work;
}

/* ------------------------------------------------------------------ */
/* Ce canal e la fiecare loc                                            */
/* ------------------------------------------------------------------ */

const STAFF_FLAGS = [PermissionFlagsBits.ModerateMembers, PermissionFlagsBits.ManageMessages, PermissionFlagsBits.ManageGuild, PermissionFlagsBits.Administrator];

/** Îl vede oricine sau un rol obișnuit? Canalele de staff și tichetele nu ajung pe site, nici dacă sunt alese. */
export function seenByMembers(guild: Guild, channel: GuildBasedChannel, staffRoleIds: readonly string[]): boolean {
  if (!("permissionOverwrites" in channel)) return false;
  if (channel.permissionOverwrites.cache.some((overwrite) => overwrite.type === 1 && overwrite.id !== guild.client.user.id)) return false;
  const sees = (role: { permissionsIn(id: string): { has(flag: bigint): boolean } }) => role.permissionsIn(channel.id).has(PermissionFlagsBits.ViewChannel);
  return sees(guild.roles.everyone)
    || guild.roles.cache.some((role) => role.id !== guild.id && !role.managed && !staffRoleIds.includes(role.id) && !role.permissions.any(STAFF_FLAGS) && sees(role));
}

const plain = (text: string) => text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export type PlaceChannel = { id: MapPlaceId; channel: GuildBasedChannel | null; why: "auto" | "chosen" | "none" | "hidden" };

export function placesFor(guild: Guild, settings: MapSettings, staffRoleIds: readonly string[], busiest: (channelId: string) => number = (id) => seen.get(id)?.length ?? 0): PlaceChannel[] {
  const chosen = new Set(Object.values(settings.places));
  const free = guild.channels.cache.filter((channel) => TEXT_KINDS.includes(channel.type) && !chosen.has(channel.id) && seenByMembers(guild, channel, staffRoleIds)).map((channel) => channel);
  const used = new Set<string>();
  return MAP_PLACES.map(({ id, find }): PlaceChannel => {
    const pick = settings.places[id] ?? "auto";
    if (pick === "none") return { id, channel: null, why: "none" };
    if (pick !== "auto") {
      const channel = guild.channels.cache.get(pick);
      return channel && seenByMembers(guild, channel, staffRoleIds) ? { id, channel, why: "chosen" } : { id, channel: null, why: "hidden" };
    }
    // Cuvintele sunt în ordinea potrivirii; la egalitate câștigă canalul unde se vorbește mai mult.
    const best = free.filter((channel) => !used.has(channel.id))
      .map((channel) => ({ channel, rank: find.findIndex((word) => plain(channel.name).includes(word)) })).filter((item) => item.rank >= 0)
      .sort((a, b) => a.rank - b.rank || busiest(b.channel.id) - busiest(a.channel.id))[0]?.channel ?? null;
    if (best) used.add(best.id);
    return { id, channel: best, why: "auto" };
  });
}

/* ------------------------------------------------------------------ */
/* Ce vede site-ul                                                      */
/* ------------------------------------------------------------------ */

export type PublicPlace = { id: MapPlaceId; channel: string; url: string; messages: number; people: number; lastAt: number | null };
/** `members` și `boosts` hotărăsc ce s-a construit pe insulă și ce armură are dragonul. */
export type PublicMap = { enabled: boolean; places: PublicPlace[]; boostAt: number | null; members: number; boosts: number };

function voicePlace(guild: Guild, own: GuildBasedChannel | null, auto: boolean, staffRoleIds: readonly string[]): PublicPlace | null {
  if (!own && !auto) return null;
  const rooms = guild.channels.cache.filter((channel): channel is VoiceBasedChannel => channel.isVoiceBased() && channel.id !== guild.afkChannelId
    && (!own || channel.id === own.id || channel.parentId === own.id) && seenByMembers(guild, channel, staffRoleIds)).map((channel) => channel);
  if (!rooms.length) return null;
  const count = (room: VoiceBasedChannel) => room.members.filter((member) => !member.user.bot).size;
  const fullest = [...rooms].sort((a, b) => count(b) - count(a))[0]!;
  return {
    id: "hanul", channel: rooms.length === 1 ? rooms[0]!.name : own ? own.name : "canalele de voce", url: `https://discord.com/channels/${guild.id}/${fullest.id}`,
    messages: 0, people: rooms.reduce((sum, room) => sum + count(room), 0), lastAt: null,
  };
}

export async function publicMap(guild: Guild, config: Pick<ModerationConfig, "kingdomMap" | "permissions">, now = Date.now()): Promise<PublicMap> {
  const settings = config.kingdomMap;
  const members = guild.memberCount, given = guild.premiumSubscriptionCount ?? 0;
  if (!settings.enabled) return { enabled: false, places: [], boostAt: null, members, boosts: given };
  const staff = config.permissions.staffRoleIds;
  const places = placesFor(guild, settings, staff);
  await Promise.all(places.map(({ id, channel }) => (channel && id !== "hanul" ? fill(channel) : undefined)));
  const open = places.flatMap(({ id, channel, why }): PublicPlace[] => {
    if (id === "hanul") { const voice = voicePlace(guild, channel, why === "auto", staff); return voice ? [voice] : []; }
    if (!channel) return [];
    const list = (seen.get(channel.id) ?? []).filter((item) => now - item.at < HOUR_MS);
    return [{
      id, channel: `#${channel.name}`, url: `https://discord.com/channels/${guild.id}/${channel.id}`, messages: list.length,
      people: new Set(list.filter((item) => now - item.at < NOW_MS).map((item) => item.by)).size, lastAt: list.at(-1)?.at ?? null,
    }];
  });
  return { enabled: true, places: open, boostAt: boosts.get(guild.id) ?? null, members, boosts: given };
}

/* ------------------------------------------------------------------ */
/* Mesajul de pe Discord                                                */
/* ------------------------------------------------------------------ */

export class MapPostError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

const postKey = (guildId: string) => `kingdom_map_post:${guildId}`;
/** Unde e mesajul cu harta, dacă a fost pus. */
export async function postedMap(guildId: string): Promise<{ channelId: string; messageId: string } | null> {
  await ensureBotStateTable();
  const { rows } = await pool.query<{ value: string }>("SELECT value FROM bot_state WHERE key = $1", [postKey(guildId)]);
  const [channelId, messageId] = (rows[0]?.value ?? "").split(":");
  return channelId && messageId ? { channelId, messageId } : null;
}

/** Pune mesajul cu harta; pe același canal îl schimbă pe cel vechi, nu face altul. */
export async function postMap(client: Client | null, guildId: string, channelId: string): Promise<{ url: string }> {
  const channel = await client?.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased() || !("guildId" in channel) || channel.guildId !== guildId || !("send" in channel)) throw new MapPostError(404, "Nu găsesc canalul ales pe server.");
  const payload = {
    embeds: [new EmbedBuilder().setColor(CRIMSON).setTitle("🗺️ Harta Regatului")
      .setDescription("Fiecare canal e un loc din regat. Unde se vorbește, se aprind luminile.\n\nApasă pe un loc și ajungi direct pe canalul lui. Te poți plimba prin regat pe jos, aduni cele 10 scântei ale zilei și zbori pe dragon prin inele, contra cronometru.\n\nDe la nivelul 20 ai și tu o casă acolo, care crește cu nivelul tău. Alegi pe site ce acoperiș, steag și lumină are, iar la vecini poți lăsa o torță sau o floare.\n\nApasă pe **Casa mea** ca să afli unde e, s-o decorezi sau s-o ascunzi.")
      .setImage("https://codelinked.app/map/harta.gif?v=2").setFooter({ text: "Se deschide în browser, pe telefon și pe calculator." })],
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(MAP_URL).setLabel("Deschide harta").setEmoji("🐉"),
      new ButtonBuilder().setStyle(ButtonStyle.Secondary).setCustomId("home_mine").setLabel("Casa mea").setEmoji("🏠"))],
    allowedMentions: { parse: [] as never[] },
  };
  const known = await postedMap(guildId);
  const old = known?.channelId === channelId ? await channel.messages.fetch(known.messageId).catch(() => null) : null;
  let sent: Message;
  try { sent = old ? await old.edit(payload) : await channel.send(payload); }
  catch (err) {
    logger.warn({ err, guildId, channelId }, "Kingdom map message could not be sent");
    throw new MapPostError(403, "Botul nu poate scrie acolo. Dă-i pe canal: Vezi canalul, Trimite mesaje și Inserează linkuri.");
  }
  await pool.query("INSERT INTO bot_state (key, value, updated_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()", [postKey(guildId), `${channelId}:${sent.id}`]);
  return { url: sent.url };
}
