/**
 * 🔊 Camera ta: intri pe canalul „➕ Fă-ți camera”, botul îți face un canal vocal
 * al tău și te mută în el. Se șterge când pleacă toată lumea. Setările camerei
 * (nume, limită, lacăt, prieteni) se țin minte pentru data viitoare.
 * Botul șterge doar canale făcute de el, trecute în `voice_rooms`.
 */
import { CRIMSON } from "./brand";
import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, Events, MessageFlags, ModalBuilder, OverwriteType,
  PermissionFlagsBits as P, TextInputBuilder, TextInputStyle, UserSelectMenuBuilder,
  type ButtonInteraction, type Client, type Guild, type GuildMember, type Interaction, type ModalSubmitInteraction, type OverwriteData,
  type UserSelectMenuInteraction, type TextChannel, type VoiceBasedChannel, type VoiceChannel, type VoiceState,
} from "discord.js";
import { logger } from "../lib/logger";
import type { ModerationConfig } from "../moderation/config";
import { messagePoints } from "./chat-heat";
import { avatarOf, canAttach, renderCard } from "./cards";
import { getConfigCached } from "./config-cache";
import { canAnalyzeMembers } from "./member-analysis";
import { containsBlockedWord } from "./moderation/detectors";
import { getTicketConfig } from "./ticket-config";
import { VOICE_WAIT_MINUTES } from "./voice-panel-text";
import * as store from "./voice-rooms-store";
import type { VoiceRoom } from "./voice-rooms-store";

export type VoiceRoomSettings = ModerationConfig["voiceRooms"];
const NAME_MAX = 60;
const LIST_MAX = 25;
const LFG_MS = 2 * 3_600_000;
const LFG_COOLDOWN_MS = 5 * 60_000;
const RENAME_WINDOW_MS = 10 * 60_000;
const GOLD = CRIMSON;

const rooms = new Map<string, VoiceRoom>();
/** Și camerele șterse, ca jurnalul să nu se umple cu ele. */
const known = new Set<string>();
const creating = new Set<string>();
const lastMade = new Map<string, number>();
const lastAd = new Map<string, number>();
const renames = new Map<string, number[]>();
const adTimers = new Map<string, NodeJS.Timeout>();
/** Camerele făcute din buton de cineva care nu era pe voce: până când îl așteaptă goale. */
const waiting = new Map<string, number>();
export const __voiceRooms = { waiting, rooms, known, creating, lastMade, lastAd, renames };

export const isVoiceRoom = (channelId: string | null | undefined): boolean => Boolean(channelId && known.has(channelId));

function remember(room: VoiceRoom): void {
  rooms.set(room.channelId, room);
  known.add(room.channelId);
  if (known.size > 5_000) for (const id of known) { if (!rooms.has(id)) known.delete(id); if (known.size <= 4_000) break; }
}

/* ---------------- reguli simple ---------------- */

export const cleanName = (value: string): string => value.normalize("NFKC").replace(/[\p{Cc}\p{Cf}]/gu, (char) => (char === "\u200d" ? char : " ")).replace(/\s+/g, " ").trim().slice(0, NAME_MAX);

/** De ce nu merge textul, sau null dacă e bun. */
export function textProblem(value: string, forbidden: readonly string[]): string | null {
  if (!value) return "Scrie ceva, nu poate fi gol.";
  if (/https?:\/\/|discord\s*\.\s*gg|discord(?:app)?\.com|www\./i.test(value)) return "Fără linkuri aici.";
  if (/@everyone|@here|<@/i.test(value)) return "Fără tag-uri aici.";
  if (containsBlockedWord(value, forbidden) || messagePoints(value, false) >= 3) return "Textul are un cuvânt nepermis. Alege altul.";
  return null;
}

type BaseOverwrite = { id: string; type: OverwriteType; allow: bigint; deny: bigint };
type Lists = { ownerId: string; botId: string; everyoneId: string; staffRoleIds: readonly string[]; locked: boolean; hidden: boolean; guests: readonly string[]; blocked: readonly string[]; botPermissions?: bigint };

/**
 * Permisiunile camerei, calculate mereu de la zero din canalul „Fă-ți camera”:
 * cine nu vede acel canal (de exemplu neverificații) nu vede nici camera.
 */
export function roomOverwrites(base: readonly BaseOverwrite[], room: Lists): OverwriteData[] {
  const list = new Map<string, BaseOverwrite>();
  for (const item of base) list.set(item.id, { ...item });
  const at = (id: string, type: OverwriteType) => {
    let item = list.get(id);
    if (!item) { item = { id, type, allow: 0n, deny: 0n }; list.set(id, item); }
    return item;
  };
  const allow = (id: string, type: OverwriteType, bits: bigint) => { const item = at(id, type); item.allow |= bits; item.deny &= ~bits; };
  const deny = (id: string, type: OverwriteType, bits: bigint) => { const item = at(id, type); item.deny |= bits; item.allow &= ~bits; };

  // Pe canalul de intrare vorbitul poate fi oprit; în cameră nu.
  at(room.everyoneId, OverwriteType.Role).deny &= ~(P.Speak | P.Stream | P.SendMessages | P.UseVAD);
  const closed = room.hidden ? P.ViewChannel | P.Connect : room.locked ? P.Connect : 0n;
  if (closed) {
    for (const item of [...list.values()]) if (item.type === OverwriteType.Role) deny(item.id, OverwriteType.Role, closed);
    deny(room.everyoneId, OverwriteType.Role, closed);
  }
  const enter = P.ViewChannel | P.Connect;
  for (const id of room.staffRoleIds) allow(id, OverwriteType.Role, enter);
  for (const id of room.guests) allow(id, OverwriteType.Member, enter);
  for (const id of room.blocked) deny(id, OverwriteType.Member, enter);
  allow(room.ownerId, OverwriteType.Member, enter);
  allow(room.botId, OverwriteType.Member, enter | P.ManageChannels | P.MoveMembers | P.SendMessages | P.EmbedLinks);
  // Discord refuză drepturi pe care botul nu le are el însuși.
  const can = room.botPermissions ?? ~0n;
  const mask = can === ~0n || (can & P.Administrator) ? null : can;
  return [...list.values()]
    .map((item) => (mask === null ? item : { ...item, allow: item.allow & mask, deny: item.deny & mask }))
    .filter((item) => item.allow || item.deny);
}

const STAFF_BITS = [P.Administrator, P.ModerateMembers, P.MoveMembers, P.ManageChannels] as const;

function staffRoleIds(guild: Guild): string[] {
  const review = getTicketConfig(guild.id).staffReviewRoleId;
  return [...guild.roles.cache.values()]
    .filter((role) => role.id !== guild.id && !role.managed && (role.id === review || STAFF_BITS.some((bit) => role.permissions.has(bit))))
    .slice(0, 25).map((role) => role.id);
}

const isStaff = (member: GuildMember): boolean => member.id === member.guild.ownerId || STAFF_BITS.some((bit) => member.permissions.has(bit)) || canAnalyzeMembers(member, member.permissions, member.guild.id);
/** Câți oameni sunt, și dacă botul nu le știe încă numele (imediat după pornire). */
const headcount = (channel: VoiceBasedChannel): number => channel.guild.voiceStates.cache.filter((state) => state.channelId === channel.id && !state.member?.user.bot).size;
const humans = (channel: VoiceBasedChannel): GuildMember[] => [...channel.members.values()].filter((member) => !member.user.bot);

async function hubOf(guild: Guild, settings: VoiceRoomSettings): Promise<VoiceChannel | null> {
  if (!settings.hubChannelId) return null;
  const channel = guild.channels.cache.get(settings.hubChannelId) ?? await guild.channels.fetch(settings.hubChannelId).catch(() => null);
  return channel?.type === ChannelType.GuildVoice ? channel : null;
}

/** După ce canal se fac permisiunile camerelor: cel vocal de intrare sau, fără el, cel cu butonul „Creează voice”. */
type Anchor = VoiceChannel | TextChannel;
async function anchorOf(guild: Guild, settings: VoiceRoomSettings): Promise<Anchor | null> {
  const hub = await hubOf(guild, settings);
  if (hub || !settings.panelChannelId) return hub;
  const channel = guild.channels.cache.get(settings.panelChannelId) ?? await guild.channels.fetch(settings.panelChannelId).catch(() => null);
  return channel?.type === ChannelType.GuildText ? channel : null;
}

/** Un prieten intră doar dacă ar putea intra și pe canalul principal (nu e neverificat sau în carantină). */
async function mayEnter(hub: Anchor, userId: string): Promise<boolean> {
  const member = hub.guild.members.cache.get(userId) ?? await hub.guild.members.fetch(userId).catch(() => null);
  return Boolean(member && hub.permissionsFor(member).has([P.ViewChannel, P.Connect]));
}

const QUIET = P.SendMessages | P.AddReactions | P.CreatePublicThreads | P.CreatePrivateThreads | P.SendMessagesInThreads;
async function overwritesFor(hub: Anchor, room: Pick<VoiceRoom, "ownerId" | "locked" | "hidden" | "guests" | "blocked">): Promise<OverwriteData[]> {
  const { guild } = hub;
  const allowed = await Promise.all(room.guests.map((id) => mayEnter(hub, id)));
  return roomOverwrites(
    // Pe canalul cu butonul nu scrie nimeni; în cameră da.
    hub.permissionOverwrites.cache.filter((item) => hub.type === ChannelType.GuildVoice || item.id !== guild.client.user.id)
      .map((item) => ({ id: item.id, type: item.type, allow: item.allow.bitfield, deny: hub.type === ChannelType.GuildVoice ? item.deny.bitfield : item.deny.bitfield & ~QUIET })),
    {
      ownerId: room.ownerId, botId: guild.client.user.id, everyoneId: guild.id, staffRoleIds: staffRoleIds(guild), locked: room.locked, hidden: room.hidden,
      guests: room.guests.filter((_, index) => allowed[index]), blocked: room.blocked, botPermissions: guild.members.me?.permissions.bitfield,
    },
  );
}

/* ---------------- panoul din cameră ---------------- */

const button = (id: string, label: string, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(`room_${id}`).setLabel(label).setStyle(style);

export function roomPanel(room: VoiceRoom, limit: number) {
  const state = room.hidden ? "👻 Ascunsă: o văd doar invitații" : room.locked ? "🔒 Încuiată: intră doar invitații" : "🔓 Deschisă pentru toți";
  return {
    embeds: [new EmbedBuilder().setColor(GOLD).setTitle("🔊 Camera ta")
      .setDescription(`Stăpânul camerei: <@${room.ownerId}>\n${state}\n👥 ${limit ? `Cel mult ${limit} persoane` : "Fără limită de persoane"}`)
      .setFooter({ text: "Camera se șterge când pleacă toată lumea. Setările tale rămân pentru data viitoare." })],
    components: [
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        button("name", "✏️ Nume"), button("limit", "👥 Limită"),
        button("lock", room.locked ? "🔓 Descuie" : "🔒 Încuie"), button("hide", room.hidden ? "👁️ Arată" : "👻 Ascunde")),
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        button("invite", "➕ Invită", ButtonStyle.Success), button("kick", "🚫 Dă afară", ButtonStyle.Danger),
        button("give", "👑 Dă camera"), button("claim", "✋ Preia camera")),
      new ActionRowBuilder<ButtonBuilder>().addComponents(room.lfg ? button("unlfg", "Scoate anunțul") : button("lfg", "🎮 Caut coechipieri", ButtonStyle.Primary)),
    ],
    allowedMentions: { parse: [] as never[] },
  };
}

/** Panoul cu bannerul camerei; fără drept de atașat fișiere rămâne doar textul. */
async function panelWithCard(channel: VoiceChannel, room: VoiceRoom) {
  const card = canAttach(channel) ? await (async () => {
    const owner = channel.guild.members.cache.get(room.ownerId);
    return renderCard({
      kind: "room", name: channel.name, owner: owner?.displayName ?? "Un membru", avatar: await avatarOf(owner),
      state: room.hidden ? "hidden" : room.locked ? "locked" : "open", limit: channel.userLimit,
    }, channel.guild.id);
  })() : null;
  const panel = roomPanel(room, channel.userLimit);
  if (card) panel.embeds[0]!.setImage(`attachment://${card.name}`);
  return { ...panel, ...(card ? { files: [card] } : {}) };
}

async function refreshPanel(channel: VoiceChannel, room: VoiceRoom): Promise<void> {
  if (!room.panelMessageId) return;
  const panel = await panelWithCard(channel, room);
  // Între timp camera se putea goli.
  if (!rooms.has(room.channelId)) return;
  await channel.messages.edit(room.panelMessageId, { ...panel, ...(panel.files ? { attachments: [] } : {}) })
    .catch((err: unknown) => logger.debug({ err, channelId: channel.id }, "Voice room panel could not be refreshed"));
}

/* ---------------- viața camerei ---------------- */

async function removeRoom(guild: Guild, channelId: string): Promise<void> {
  const room = rooms.get(channelId);
  if (!room) return;
  const channel = guild.channels.cache.get(channelId);
  if (channel?.isVoiceBased() && headcount(channel)) return;
  if (channel && (waiting.get(channelId) ?? 0) > Date.now()) return;
  waiting.delete(channelId);
  rooms.delete(channelId);
  renames.delete(channelId);
  await removeAd(guild, room);
  if (channel) {
    try {
      await channel.delete("Camera s-a golit");
    } catch (err) {
      if ((err as { code?: number }).code !== 10003) {
        // Rămâne în listă: mai încercăm la următoarea verificare.
        rooms.set(channelId, room);
        throw err;
      }
    }
  }
  await store.deleteRoom(channelId);
}

async function tell(hub: VoiceChannel, userId: string, text: string): Promise<void> {
  const note = await hub.send({ content: `<@${userId}>, ${text}`, allowedMentions: { users: [userId] } }).catch(() => null);
  if (note) setTimeout(() => void note.delete().catch(() => undefined), 20_000).unref();
}

/** Cum a cerut omul camera: intrând pe canalul vocal sau apăsând butonul. */
type Door = {
  anchor: Anchor; parentId: string | null;
  /** Mai vrea camera? Pe canalul vocal, cât timp stă pe el. */
  wants: () => boolean;
  say: (text: string) => Promise<void>;
  /** Pauza dintre camere: canalul vocal o așteaptă, butonul o spune. */
  patient: boolean;
  enter: (channel: VoiceChannel) => Promise<unknown>;
};

const createRoom = (member: GuildMember, hub: VoiceChannel, config: ModerationConfig) => openRoom(member, config, {
  anchor: hub, parentId: config.voiceRooms.categoryId ?? hub.parentId, patient: true,
  wants: () => hub.guild.voiceStates.cache.get(member.id)?.channelId === hub.id,
  say: (text) => tell(hub, member.id, text),
  enter: (channel) => member.voice.setChannel(channel, "Camera ta e gata"),
});

async function openRoom(member: GuildMember, config: ModerationConfig, door: Door): Promise<void> {
  const { guild } = member;
  const settings = config.voiceRooms;
  const key = `${guild.id}:${member.id}`;
  if (creating.has(key) || !door.wants()) return;
  creating.add(key);
  try {
    const own = [...rooms.values()].find((room) => room.guildId === guild.id && room.ownerId === member.id && guild.channels.cache.has(room.channelId));
    if (own) { await door.enter(guild.channels.cache.get(own.channelId) as VoiceChannel); return; }

    const wait = (lastMade.get(key) ?? 0) + settings.cooldownSeconds * 1_000 - Date.now();
    if (wait > 0 && !door.patient) return await door.say(`⏳ Mai așteaptă ${Math.ceil(wait / 1_000)} secunde până la următoarea cameră.`);
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait).unref());
    if (!door.wants()) return;
    if ([...rooms.values()].filter((room) => room.guildId === guild.id).length >= settings.maxRooms) {
      return await door.say(`sunt deja ${settings.maxRooms} camere deschise. Încearcă puțin mai târziu.`);
    }

    const prefs = await store.loadPrefs(guild.id, member.id);
    const forbidden = config.autoMod.forbiddenWords;
    const ownName = cleanName(member.displayName);
    const name = [prefs?.name ?? "", ownName ? `🔊 Camera lui ${ownName}`.slice(0, NAME_MAX) : ""].find((item) => item && !textProblem(item, forbidden)) ?? "🔊 Cameră";
    const draft = {
      ownerId: member.id, locked: prefs?.locked ?? false, hidden: prefs?.hidden ?? false,
      guests: prefs?.friends ?? [], blocked: prefs?.blocked ?? [],
    };
    const channel = await guild.channels.create({
      name, type: ChannelType.GuildVoice, parent: door.parentId, userLimit: prefs?.userLimit ?? settings.defaultLimit,
      permissionOverwrites: await overwritesFor(door.anchor, draft), reason: `Camera lui ${member.user.tag}`,
    }).catch(async (err: unknown) => {
      await door.say("nu am putut face camera. Anunță staff-ul.");
      throw err;
    });
    const room: VoiceRoom = { ...draft, channelId: channel.id, guildId: guild.id, panelMessageId: null, lfg: null };
    remember(room);
    lastMade.set(key, Date.now());
    try {
      await store.saveRoom(room);
      if (!door.wants()) throw new Error("member left before the room was ready");
      await door.enter(channel);
    } catch (err) {
      logger.info({ err: (err as Error).message, guildId: guild.id }, "Voice room removed before use");
      waiting.delete(channel.id);
      await removeRoom(guild, channel.id);
      return;
    }
    const panel = await channel.send({ content: `<@${member.id}>, camera ta e gata!`, ...await panelWithCard(channel, room), allowedMentions: { users: [member.id] } })
      .catch((err: unknown) => { logger.warn({ err, channelId: channel.id }, "Voice room panel could not be sent"); return null; });
    // Între timp camera se poate goli și șterge.
    if (panel && rooms.has(channel.id)) { room.panelMessageId = panel.id; await store.saveRoom(room); }
  } finally {
    creating.delete(key);
  }
}

/** „🔊 Creează voice”: pe voce, îl mută direct; altfel îi dă linkul, iar camera îl așteaptă câteva minute. */
async function makeFromButton(interaction: RoomInteraction, guild: Guild, say: (text: string) => Promise<void>): Promise<void> {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const config = await getConfigCached(guild.id);
  const settings = config.voiceRooms;
  const anchor = settings.enabled ? await anchorOf(guild, settings) : null;
  if (!anchor) return say("⏸️ Camerele sunt oprite acum. Încearcă mai târziu.");
  const member = await guild.members.fetch(interaction.user.id);
  if (creating.has(`${guild.id}:${member.id}`)) return say("⏳ Camera ta se face deja.");
  if (!anchor.permissionsFor(member).has([P.ViewChannel, P.Connect])) return say("🔒 Nu ai voie pe canalele vocale. Dacă nu ești verificat, verifică-te întâi.");
  const answer = async (content: string, channel: VoiceChannel) => void await interaction.editReply({
    content, allowedMentions: { parse: [] },
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel("Intră în cameră").setEmoji("🔊").setURL(`https://discord.com/channels/${guild.id}/${channel.id}`))],
  });
  await openRoom(member, config, {
    anchor, patient: false, wants: () => true, say: (text) => say(text.replace(/^\p{Ll}/u, (letter) => letter.toUpperCase())),
    parentId: settings.categoryId ?? anchor.parentId,
    enter: async (channel) => {
      const here = guild.voiceStates.cache.get(member.id)?.channelId;
      if (here === channel.id) return answer(`🔊 Ești deja în camera ta: <#${channel.id}>.`, channel);
      if (here && await member.voice.setChannel(channel, "Camera ta e gata").then(() => true, () => false)) return answer(`✅ Te-am mutat în camera ta: <#${channel.id}>.`, channel);
      if (!headcount(channel)) {
        const ms = VOICE_WAIT_MINUTES * 60_000;
        waiting.set(channel.id, Date.now() + ms);
        setTimeout(() => void removeRoom(guild, channel.id).catch((err: unknown) => logger.warn({ err, channelId: channel.id }, "Unused voice room could not be removed")), ms + 500).unref();
      }
      // Discord arată invitația cu un buton de intrare directă pe voce; un bot nu poate conecta el pe cineva.
      const invite = await channel.createInvite({ maxAge: 15 * 60, maxUses: 1, unique: true, reason: "Intrarea în camera proprie" }).catch(() => null);
      return answer(`✅ Camera ta e gata: <#${channel.id}>\nIntră în **${VOICE_WAIT_MINUTES} minute**, altfel se șterge.${invite ? `\n${invite.url}` : ""}`, channel);
    },
  });
}

async function listFromButton(guild: Guild, say: (text: string) => Promise<void>): Promise<void> {
  const open = publicRooms(guild);
  await say(open.length
    ? `**👀 Camere deschise acum**\n${open.map((room) => `${room.locked ? "🔒" : "🔊"} <#${room.id}> · ${room.people}${room.limit ? `/${room.limit}` : ""}${room.game ? ` · caută pentru **${room.game}**` : ""}`).join("\n")}`.slice(0, 1_900)
    : "Nicio cameră deschisă acum. Fă-o tu pe prima!");
}

export async function onVoiceRoomState(oldState: VoiceState, newState: VoiceState): Promise<void> {
  if (oldState.channelId === newState.channelId) return;
  const { guild } = newState;
  for (const id of [oldState.channelId, newState.channelId]) {
    const room = id ? rooms.get(id) : undefined;
    if (room?.lfg) scheduleAd(guild, room);
  }
  if (oldState.channelId && rooms.has(oldState.channelId)) await removeRoom(guild, oldState.channelId);
  if (newState.channelId) waiting.delete(newState.channelId);
  if (!newState.channelId || !newState.member || newState.member.user.bot) return;
  const config = await getConfigCached(guild.id);
  if (!config.voiceRooms.enabled || newState.channelId !== config.voiceRooms.hubChannelId) return;
  const hub = await hubOf(guild, config.voiceRooms);
  if (hub) await createRoom(newState.member, hub, config);
}

/** La pornire și din când în când: camerele rămase goale dispar, anunțurile vechi la fel. */
export async function sweepVoiceRooms(client: Client): Promise<void> {
  for (const room of [...rooms.values()]) {
    const guild = client.guilds.cache.get(room.guildId);
    if (!guild?.available) continue;
    try {
      const channel = guild.channels.cache.get(room.channelId);
      if (!channel || (channel.isVoiceBased() && !headcount(channel) && !creating.has(`${guild.id}:${room.ownerId}`))) await removeRoom(guild, room.channelId);
      else if (room.lfg && room.lfg.expiresAt <= Date.now()) await closeAd(guild, room);
    } catch (err) {
      logger.warn({ err, channelId: room.channelId }, "Voice room cleanup failed");
    }
  }
}

/* ---------------- Caut coechipieri ---------------- */

export function adMessage(room: VoiceRoom, here: number, roleId: string | null) {
  const { game, details, total, expiresAt } = room.lfg!;
  return {
    content: roleId ? `<@&${roleId}>` : undefined,
    embeds: [new EmbedBuilder().setColor(0x4fb6ff).setTitle(`🎮 ${game}`.slice(0, 256))
      .setDescription(`<@${room.ownerId}> caută coechipieri.${details ? `\n${details}` : ""}\n\n${"🟩".repeat(Math.min(here, total))}${"⬜".repeat(Math.max(0, total - here))}  **${here}/${total}**\nExpiră <t:${Math.floor(expiresAt / 1_000)}:R>`)],
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId(`room_join_${room.channelId}`).setLabel("🔊 Intră în cameră").setStyle(ButtonStyle.Success))],
    allowedMentions: { parse: [] as never[], roles: roleId ? [roleId] : [] },
  };
}

async function adWithCard(channel: VoiceBasedChannel, target: Parameters<typeof canAttach>[0], room: VoiceRoom, here: number, roleId: string | null) {
  const message = adMessage(room, here, roleId);
  const { game, details, total } = room.lfg!;
  const card = canAttach(target) ? await renderCard({
    kind: "lfg", game, details, here, total,
    faces: await Promise.all(humans(channel).slice(0, 8).map(async (member) => ({ name: member.displayName, avatar: await avatarOf(member) }))),
  }, channel.guild.id) : null;
  if (card) message.embeds[0]!.setImage(`attachment://${card.name}`);
  return { ...message, ...(card ? { files: [card] } : {}) };
}

async function removeAd(guild: Guild, room: VoiceRoom): Promise<void> {
  clearTimeout(adTimers.get(room.channelId));
  adTimers.delete(room.channelId);
  const ad = room.lfg;
  if (!ad) return;
  room.lfg = null;
  const channel = guild.channels.cache.get(ad.channelId);
  if (channel?.isTextBased()) await channel.messages.delete(ad.messageId).catch(() => undefined);
}

async function closeAd(guild: Guild, room: VoiceRoom): Promise<void> {
  await removeAd(guild, room);
  if (!rooms.has(room.channelId)) return;
  await store.saveRoom(room);
  const channel = guild.channels.cache.get(room.channelId);
  if (channel?.type === ChannelType.GuildVoice) await refreshPanel(channel, room);
}

/** Numărul de oameni se schimbă des: actualizăm anunțul cel mult o dată la 3 secunde. */
function scheduleAd(guild: Guild, room: VoiceRoom): void {
  if (adTimers.has(room.channelId)) return;
  adTimers.set(room.channelId, setTimeout(() => {
    adTimers.delete(room.channelId);
    void updateAd(guild, room).catch((err: unknown) => logger.warn({ err, channelId: room.channelId }, "LFG message could not be updated"));
  }, 3_000).unref());
}

export async function updateAd(guild: Guild, room: VoiceRoom): Promise<void> {
  const channel = guild.channels.cache.get(room.channelId);
  if (!room.lfg || !rooms.has(room.channelId) || !channel?.isVoiceBased()) return;
  const here = headcount(channel);
  if (here >= room.lfg.total) return closeAd(guild, room);
  const target = guild.channels.cache.get(room.lfg.channelId);
  if (!target?.isTextBased()) return;
  const ad = room.lfg;
  const { content: _role, ...message } = await adWithCard(channel, target, room, here, null);
  // Cât s-a desenat cardul, anunțul se putea închide sau înlocui.
  if (room.lfg === ad) await target.messages.edit(ad.messageId, { ...message, ...(message.files ? { attachments: [] } : {}) });
}

/* ---------------- butoane, liste, formulare ---------------- */

type RoomInteraction = ButtonInteraction | UserSelectMenuInteraction | ModalSubmitInteraction;
const PICKS = {
  invite: ["Pe cine inviți?", 10], kick: ["Pe cine dai afară?", 5], give: ["Cui îi dai camera?", 1],
} as const;

const input = (id: string, label: string, options: { value?: string; max: number; required?: boolean; placeholder?: string }) => {
  const field = new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(TextInputStyle.Short).setMaxLength(options.max).setRequired(options.required ?? true);
  if (options.value) field.setValue(options.value.slice(0, options.max));
  if (options.placeholder) field.setPlaceholder(options.placeholder);
  return new ActionRowBuilder<TextInputBuilder>().addComponents(field);
};
const without = (list: readonly string[], ids: readonly string[]) => list.filter((id) => !ids.includes(id));
const plus = (list: readonly string[], ids: readonly string[]) => [...new Set([...without(list, ids), ...ids])].slice(-LIST_MAX);

/** Minutele până se mai poate schimba numele (Discord lasă 2 schimbări la 10 minute), sau 0. */
export function renameWait(channelId: string, now = Date.now()): number {
  const recent = (renames.get(channelId) ?? []).filter((at) => now - at < RENAME_WINDOW_MS);
  renames.set(channelId, recent);
  return recent.length < 2 ? 0 : Math.ceil((recent[0]! + RENAME_WINDOW_MS - now) / 60_000);
}

export async function handleRoomInteraction(raw: Interaction): Promise<void> {
  if (isRoomInteraction(raw)) await handle(raw as RoomInteraction);
}

async function handle(interaction: RoomInteraction): Promise<void> {
  const say = async (content: string) => {
    if (interaction.deferred || interaction.replied) await interaction.editReply({ content, components: [], allowedMentions: { parse: [] } });
    else await interaction.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  };
  const guild = interaction.guild;
  if (!guild) return;
  const [, action = "", target] = interaction.customId.split("_");
  if (action === "make") return makeFromButton(interaction, guild, say);
  if (action === "list") return listFromButton(guild, say);
  if (action === "join") return joinFromAd(interaction, guild, target ?? "", say);

  const room = rooms.get(interaction.channelId ?? "");
  const channel = room ? guild.channels.cache.get(room.channelId) : null;
  if (!room || channel?.type !== ChannelType.GuildVoice) return say("⌛ Camera asta nu mai există.");
  const member = await guild.members.fetch(interaction.user.id);
  const owner = room.ownerId === member.id;

  if (action === "claim") {
    if (owner) return say("Camera e deja a ta.");
    if (member.voice.channelId !== channel.id) return say("Intră întâi în cameră.");
    if (guild.voiceStates.cache.get(room.ownerId)?.channelId === channel.id) return say(`<@${room.ownerId}> e încă aici. O poți prelua doar după ce pleacă.`);
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    return handOver(channel, room, member.id, say);
  }
  if (!owner && !isStaff(member)) return say(`Doar <@${room.ownerId}> poate schimba camera. Dacă a plecat, apasă „✋ Preia camera”.`);

  const config = await getConfigCached(guild.id);
  const settings = config.voiceRooms;
  // Ce schimbă staff-ul în camera altcuiva nu intră în preferințele proprietarului.
  const savePrefs = async (change: Partial<store.VoicePrefs>) => { if (owner) await store.savePrefs(guild.id, member.id, change); };
  const applyAccess = async (): Promise<void> => {
    const hub = await anchorOf(guild, settings);
    if (!hub) throw new RoomError("Canalul „Fă-ți camera” nu mai există, așa că nu pot schimba cine intră. Anunță staff-ul.");
    await channel.permissionOverwrites.set(await overwritesFor(hub, room), "Setările camerei");
    await store.saveRoom(room);
    await refreshPanel(channel, room);
  };

  if (interaction.isButton()) {
    if (action === "name") return void await interaction.showModal(new ModalBuilder().setCustomId("room_name").setTitle("Numele camerei").addComponents(input("value", "Cum se numește?", { value: channel.name, max: NAME_MAX })));
    if (action === "limit") return void await interaction.showModal(new ModalBuilder().setCustomId("room_limit").setTitle("Câți pot intra?").addComponents(input("value", "Număr de la 0 la 99 (0 = fără limită)", { value: String(channel.userLimit), max: 2 })));
    if (action === "lfg") {
      if (!settings.lfgChannelId) return say("Staff-ul nu a ales încă un canal pentru „Caut coechipieri”.");
      return void await interaction.showModal(new ModalBuilder().setCustomId("room_lfg").setTitle("Caut coechipieri").addComponents(
        input("game", "Ce jucați?", { max: 60, placeholder: "ex. CS2, Minecraft, GTA RP" }),
        input("need", "Câți oameni mai cauți? (1-20)", { max: 2, placeholder: "ex. 3" }),
        input("details", "Detalii (nu e obligatoriu)", { max: 150, required: false, placeholder: "ex. rank Gold, cu microfon" })));
    }
    if (action in PICKS) {
      const [text, max] = PICKS[action as keyof typeof PICKS];
      await interaction.reply({
        content: text, flags: MessageFlags.Ephemeral,
        components: [new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(new UserSelectMenuBuilder().setCustomId(`room_${action}`).setPlaceholder("Alege din listă").setMinValues(1).setMaxValues(max))],
      });
      return;
    }
  }

  if (interaction.isUserSelectMenu()) await interaction.deferUpdate();
  else await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const before = { locked: room.locked, hidden: room.hidden, guests: room.guests, blocked: room.blocked };
  try {
    if (interaction.isButton()) {
      if (action === "lock" || action === "hide") {
        const key = action === "lock" ? "locked" : "hidden";
        room[key] = !room[key];
        // Cine e deja înăuntru rămâne și poate reveni.
        if (room[key]) room.guests = plus(room.guests, humans(channel).map((item) => item.id).filter((id) => id !== room.ownerId));
        await applyAccess();
        await savePrefs({ [key]: room[key] });
        return await say(action === "lock"
          ? room.locked ? "🔒 Camera e încuiată. Intră doar cine e acum aici și cine inviți." : "🔓 Camera e descuiată."
          : room.hidden ? "👻 Camera e ascunsă. O văd doar cei de aici, invitații și staff-ul." : "👁️ Camera se vede din nou.");
      }
      if (action === "unlfg") { await closeAd(guild, room); return await say("Am scos anunțul."); }
      return await say("⌛ Butonul nu mai e valabil.");
    }

    if (interaction.isModalSubmit()) {
      const field = (id: string) => cleanName(interaction.fields.getTextInputValue(id));
      if (action === "name") {
        const name = field("value");
        const problem = textProblem(name, config.autoMod.forbiddenWords);
        if (problem) return await say(`❌ ${problem}`);
        if (name === channel.name) return await say("Camera se numește deja așa.");
        const wait = renameWait(channel.id);
        if (wait) return await say(`⏳ Discord lasă doar 2 schimbări de nume la 10 minute. Mai încearcă peste ${wait} min.`);
        renames.get(channel.id)!.push(Date.now());
        await channel.setName(name, `Schimbat de ${interaction.user.tag}`);
        await savePrefs({ name });
        await refreshPanel(channel, room);
        return await say(`✅ Camera se numește acum **${name}**.`);
      }
      if (action === "limit") {
        const value = field("value");
        if (!/^\d{1,2}$/.test(value)) return await say("❌ Scrie un număr de la 0 la 99.");
        const limit = Number(value);
        await channel.setUserLimit(limit, `Schimbat de ${interaction.user.tag}`);
        await savePrefs({ userLimit: limit });
        await refreshPanel(channel, room);
        return await say(limit ? `✅ Limita e acum ${limit}.` : "✅ Camera nu mai are limită.");
      }
      if (action === "lfg") return await postAd({ guild, channel, room, config, userId: member.id, game: field("game"), need: field("need"), details: interaction.fields.getTextInputValue("details").replace(/\s+/g, " ").trim().slice(0, 150), say });
      return await say("⌛ Formularul nu mai e valabil.");
    }

    const ids = interaction.values.filter((id) => id !== guild.client.user.id);
    if (action === "invite") {
      const hub = await anchorOf(guild, settings);
      if (!hub) throw new RoomError("Canalul „Fă-ți camera” nu mai există. Anunță staff-ul.");
      const ok: string[] = [];
      for (const id of ids) if (id !== room.ownerId && await mayEnter(hub, id)) ok.push(id);
      if (!ok.length) return await say("❌ Cei aleși nu pot intra pe canalele vocale ale serverului (poate nu sunt verificați).");
      room.guests = plus(room.guests, ok);
      room.blocked = without(room.blocked, ok);
      await applyAccess();
      if (owner) {
        const prefs = await store.loadPrefs(guild.id, member.id);
        await savePrefs({ friends: plus(prefs?.friends ?? [], ok), blocked: without(prefs?.blocked ?? [], ok) });
      }
      await channel.send({ content: `➕ ${ok.map((id) => `<@${id}>`).join(" ")}, <@${member.id}> te cheamă aici.`, allowedMentions: { users: ok } }).catch(() => undefined);
      return await say(`✅ ${ok.length === 1 ? "L-am invitat pe" : "I-am invitat pe"} ${ok.map((id) => `<@${id}>`).join(", ")}.${ok.length < ids.length ? " Pe ceilalți nu am putut." : ""}`);
    }
    if (action === "kick") {
      const out: string[] = [];
      for (const id of ids) {
        const other = await guild.members.fetch(id).catch(() => null);
        if (other && id !== room.ownerId && id !== member.id && !other.user.bot && !isStaff(other)) out.push(id);
      }
      if (!out.length) return await say("❌ Nu îi poți da afară: staff-ul, boții și stăpânul camerei rămân.");
      room.blocked = plus(room.blocked, out);
      room.guests = without(room.guests, out);
      await applyAccess();
      for (const id of out) if (channel.members.has(id)) await channel.members.get(id)!.voice.disconnect("Dat afară din cameră").catch((err: unknown) => logger.warn({ err, channelId: channel.id }, "Voice room kick failed"));
      if (owner) {
        const prefs = await store.loadPrefs(guild.id, member.id);
        await savePrefs({ friends: without(prefs?.friends ?? [], out), blocked: plus(prefs?.blocked ?? [], out) });
      }
      return await say(`🚫 ${out.map((id) => `<@${id}>`).join(", ")} nu mai ${out.length === 1 ? "poate" : "pot"} intra. Dacă te răzgândești, apasă „➕ Invită”.`);
    }
    if (action === "give") {
      const next = channel.members.get(ids[0] ?? "");
      if (!next || next.user.bot) return await say("❌ Alege pe cineva care e acum în cameră.");
      if (next.id === room.ownerId) return await say("Camera e deja a lui.");
      return await handOver(channel, room, next.id, say);
    }
    return await say("⌛ Lista nu mai e valabilă.");
  } catch (err) {
    Object.assign(room, before);
    if (err instanceof RoomError) return say(`❌ ${err.message}`);
    logger.warn({ err, channelId: channel.id, action }, "Voice room action failed");
    return say("❌ Nu a mers. Botul are nevoie de „Gestionează canalele”, „Gestionează rolurile” și „Mută membrii”.");
  }
}

class RoomError extends Error {}

async function handOver(channel: VoiceChannel, room: VoiceRoom, nextId: string, say: (text: string) => Promise<void>): Promise<void> {
  const previous = { ownerId: room.ownerId, guests: room.guests, blocked: room.blocked };
  room.guests = plus(without(room.guests, [nextId]), [room.ownerId]);
  room.blocked = without(room.blocked, [nextId]);
  room.ownerId = nextId;
  try {
    const hub = await hubOf(channel.guild, (await getConfigCached(channel.guild.id)).voiceRooms);
    if (!hub) throw new Error("hub missing");
    await channel.permissionOverwrites.set(await overwritesFor(hub, room), "Camera are alt stăpân");
    await store.saveRoom(room);
  } catch (err) {
    Object.assign(room, previous);
    logger.warn({ err, channelId: channel.id }, "Voice room could not change owner");
    return say("❌ Nu am putut da camera. Încearcă din nou.");
  }
  await refreshPanel(channel, room);
  if (room.lfg) scheduleAd(channel.guild, room);
  await channel.send({ content: `👑 Camera e acum a lui <@${nextId}>.`, allowedMentions: { parse: [] } }).catch(() => undefined);
  return say("✅ Gata.");
}

async function postAd(input: { guild: Guild; channel: VoiceChannel; room: VoiceRoom; config: ModerationConfig; userId: string; game: string; need: string; details: string; say: (text: string) => Promise<void> }): Promise<void> {
  const { guild, channel, room, config, userId, game, details, say } = input;
  const settings = config.voiceRooms;
  const need = /^\d{1,2}$/.test(input.need) ? Number(input.need) : 0;
  if (need < 1 || need > 20) return say("❌ Scrie câți oameni cauți, de la 1 la 20.");
  const problem = textProblem(game, config.autoMod.forbiddenWords) ?? (details ? textProblem(details, config.autoMod.forbiddenWords) : null);
  if (problem) return say(`❌ ${problem}`);
  const wait = (lastAd.get(userId) ?? 0) + LFG_COOLDOWN_MS - Date.now();
  if (wait > 0) return say(`⏳ Poți pune alt anunț peste ${Math.ceil(wait / 60_000)} min.`);
  const target = settings.lfgChannelId ? guild.channels.cache.get(settings.lfgChannelId) : null;
  if (!target?.isTextBased() || !("send" in target)) return say("❌ Canalul pentru „Caut coechipieri” nu mai există. Anunță staff-ul.");
  const here = Math.max(1, headcount(channel));
  const total = here + need;
  await removeAd(guild, room);
  if (channel.userLimit && channel.userLimit < total) await channel.setUserLimit(Math.min(99, total), "Loc pentru coechipieri");
  room.lfg = { channelId: target.id, messageId: "", game, details, total, expiresAt: Date.now() + LFG_MS };
  try {
    const sent = await target.send(await adWithCard(channel, target, room, here, settings.lfgRoleId));
    room.lfg.messageId = sent.id;
  } catch (err) {
    room.lfg = null;
    throw err;
  }
  lastAd.set(userId, Date.now());
  await store.saveRoom(room);
  await refreshPanel(channel, room);
  return say(`✅ Anunțul e pe <#${target.id}>. Dispare când se umple camera sau după 2 ore.`);
}

async function joinFromAd(interaction: RoomInteraction, guild: Guild, channelId: string, say: (text: string) => Promise<void>): Promise<void> {
  const room = rooms.get(channelId);
  const channel = guild.channels.cache.get(channelId);
  if (!room?.lfg || channel?.type !== ChannelType.GuildVoice) return say("⌛ Anunțul nu mai e valabil.");
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const member = await guild.members.fetch(interaction.user.id);
  if (channel.members.has(member.id)) return say("Ești deja în cameră.");
  const hub = await hubOf(guild, (await getConfigCached(guild.id)).voiceRooms);
  if (room.blocked.includes(member.id) || !hub || !(await mayEnter(hub, member.id))) return say("❌ Nu poți intra în camera asta.");
  if (headcount(channel) >= room.lfg.total) return say("Camera tocmai s-a umplut.");
  if ((room.locked || room.hidden) && member.id !== room.ownerId && !room.guests.includes(member.id)) {
    room.guests = plus(room.guests, [member.id]);
    await channel.permissionOverwrites.set(await overwritesFor(hub, room), "Vine din „Caut coechipieri”");
    await store.saveRoom(room);
  }
  if (member.voice.channelId) {
    const moved = await member.voice.setChannel(channel, "Vine din „Caut coechipieri”").then(() => true, () => false);
    if (moved) return say("✅ Te-am mutat în cameră. Spor la joc!");
  }
  return say(`Apasă aici ca să intri: <#${channel.id}>`);
}

/* ---------------- panoul de pe site și pornirea ---------------- */

export function openRooms(guild: Guild): Array<{ id: string; name: string; owner: string; people: number; limit: number; state: "open" | "locked" | "hidden"; game: string | null }> {
  return [...rooms.values()].filter((room) => room.guildId === guild.id).flatMap((room) => {
    const channel = guild.channels.cache.get(room.channelId);
    if (channel?.type !== ChannelType.GuildVoice) return [];
    return [{
      id: channel.id, name: channel.name, owner: guild.members.cache.get(room.ownerId)?.displayName ?? "Membru", people: headcount(channel), limit: channel.userLimit,
      state: room.hidden ? "hidden" as const : room.locked ? "locked" as const : "open" as const, game: room.lfg?.game ?? null,
    }];
  }).sort((a, b) => b.people - a.people);
}

export type PublicRoom = { id: string; name: string; people: number; limit: number; locked: boolean; game: string | null; missing: number; url: string };

/** Camerele pentru pagina publică: fără cele ascunse și fără numele oamenilor din ele. */
export function publicRooms(guild: Guild): PublicRoom[] {
  return openRooms(guild).filter((room) => room.state !== "hidden" && room.people > 0).slice(0, 12).map((room) => ({
    id: room.id, name: room.name, people: room.people, limit: room.limit, locked: room.state === "locked", game: room.game,
    missing: Math.max(0, (rooms.get(room.id)?.lfg?.total ?? 0) - room.people), url: `https://discord.com/channels/${guild.id}/${room.id}`,
  })).sort((a, b) => Number(Boolean(b.game)) - Number(Boolean(a.game)) || b.people - a.people);
}

/** Canalele de pornire, făcute din panou. Le refolosește dacă există. */
export async function provisionVoiceRooms(guild: Guild, config: ModerationConfig, what: "hub" | "lfg"): Promise<{ id: string; name: string; created: boolean }> {
  const settings = config.voiceRooms;
  const type = what === "hub" ? ChannelType.GuildVoice : ChannelType.GuildText;
  const savedId = what === "hub" ? settings.hubChannelId : settings.lfgChannelId;
  const saved = savedId ? guild.channels.cache.get(savedId) : null;
  if (saved?.type === type) return { id: saved.id, name: saved.name, created: false };
  const otherId = what === "hub" ? settings.lfgChannelId : settings.hubChannelId;
  const parent = (otherId ? guild.channels.cache.get(otherId)?.parentId : null)
    ?? (await guild.channels.create({ name: "🔊 Camerele voastre", type: ChannelType.GuildCategory, reason: "Camere proprii, din panou" })).id;
  const made = what === "hub"
    ? await guild.channels.create({ name: "➕ Fă-ți camera", type: ChannelType.GuildVoice, parent, reason: "Camere proprii, din panou" })
    : await guild.channels.create({
        name: "🎮・caut-coechipieri", type: ChannelType.GuildText, parent, topic: "Anunțurile vin din camera ta: apasă „🎮 Caut coechipieri”.", reason: "Camere proprii, din panou",
      });
  return { id: made.id, name: made.name, created: true };
}

export function attachVoiceRooms(client: Client): void {
  const run = (work: Promise<unknown>, what: string) => void work.catch((err: unknown) => logger.error({ err }, `Voice rooms ${what} failed`));
  client.on(Events.VoiceStateUpdate, (oldState, newState) => run(onVoiceRoomState(oldState, newState), "state"));
  client.on(Events.ChannelDelete, (channel) => {
    if (!channel.isDMBased() && rooms.has(channel.id)) run(removeRoom(channel.guild, channel.id), "channel delete");
  });
  const start = async () => {
    for (const room of await store.loadRooms()) if (!rooms.has(room.channelId)) remember(room);
    await sweepVoiceRooms(client);
    // Cine aștepta pe canal cât a fost botul oprit își primește camera.
    for (const guild of client.guilds.cache.values()) {
      const config = await getConfigCached(guild.id);
      const hub = config.voiceRooms.enabled ? await hubOf(guild, config.voiceRooms) : null;
      for (const member of hub ? humans(hub) : []) await createRoom(member, hub!, config);
    }
    setInterval(() => run(sweepVoiceRooms(client), "sweep"), 5 * 60_000).unref();
  };
  if (client.isReady()) run(start(), "start");
  else client.once(Events.ClientReady, () => run(start(), "start"));
}

export const isRoomInteraction = (interaction: Interaction): boolean =>
  (interaction.isButton() || interaction.isUserSelectMenu() || interaction.isModalSubmit()) && interaction.customId.startsWith("room_");
