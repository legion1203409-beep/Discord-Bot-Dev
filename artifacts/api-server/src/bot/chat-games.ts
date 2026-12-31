/**
 * Ce au în comun jocurile de pe chat (Fazan, Lumânarea): un singur joc odată pe
 * un canal, pornirea singură când e lume, categoria cu canalele de joc și
 * butonul de pornire.
 */
import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, MessageFlags, OverwriteType, PermissionFlagsBits as P,
  type ButtonInteraction, type CategoryChannel, type ChatInputCommandInteraction, type Guild, type GuildMember, type Message, type TextChannel,
} from "discord.js";
import { logger } from "../lib/logger";
import type { ModerationConfig } from "../moderation/config";
import { inHourWindow, normalizeWord } from "./fazan-core";

export type GameId = "fazan" | "lumanare";
export type GameXp = (guildId: string, userId: string, amount: number, member: GuildMember | null) => Promise<void>;
export const GAME_NAMES: Record<GameId, string> = { fazan: "Fazan", lumanare: "Lumânarea" };

/** canal → jocul de acum. Două jocuri pe același canal și-ar lua mesajele unul altuia. */
const playing = new Map<string, GameId>();
const lastEnded = new Map<string, number>();
export const gameOn = (channelId: string) => playing.get(channelId) ?? null;
export function takeChannel(channelId: string, game: GameId): boolean {
  if (playing.has(channelId)) return false;
  playing.set(channelId, game);
  return true;
}
export function freeChannel(channelId: string, game: GameId): void {
  if (playing.get(channelId) !== game) return;
  playing.delete(channelId);
  lastEnded.set(channelId, Date.now());
}

const TIME_ZONE = process.env.DISCORD_STATS_TIMEZONE || "Europe/Bucharest";
const localHour = () => Number(new Intl.DateTimeFormat("en-US", { timeZone: TIME_ZONE, hour: "2-digit", hourCycle: "h23" }).format(new Date())) % 24;
export const localDay = () => new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(new Date());

/** canal → ultimele mesaje, ca să știm dacă e lume pe chat. */
const recent = new Map<string, Array<{ id: string; at: number; userId: string }>>();
const autoStarts = new Map<string, { day: string; count: number }>();

type AutoSettings = { autoStart: boolean; maxPerDay: number; startHour: number; endHour: number };
/** E momentul ca botul să pornească singur jocul? Dacă da, îl și numără. */
export function autoStartNow(message: Message, game: GameId | "invite", settings: AutoSettings, random: () => number = Math.random): boolean {
  const now = Date.now(), list = (recent.get(message.channelId) ?? []).filter((item) => now - item.at < 10 * 60_000);
  // Când ambele jocuri sunt pe același canal, mesajul trece pe aici de două ori.
  if (!list.some((item) => item.id === message.id)) list.push({ id: message.id, at: now, userId: message.author.id });
  recent.set(message.channelId, list.slice(-30));
  if (!settings.autoStart || settings.maxPerDay <= 0 || !inHourWindow(localHour(), settings.startHour, settings.endHour)) return false;
  if (now - (lastEnded.get(message.channelId) ?? 0) < 2 * 60 * 60_000) return false;
  const key = `${message.guildId}:${game}`, day = localDay(), today = autoStarts.get(key), count = today?.day === day ? today.count : 0;
  if (count >= settings.maxPerDay || list.length < 6 || new Set(list.map((item) => item.userId)).size < 2 || random() > 0.08) return false;
  autoStarts.set(key, { day, count: count + 1 });
  recent.set(message.channelId, []);
  return true;
}

/** server → ultima invitație din chat; cea nouă îi ia locul. */
const invites = new Map<string, Message>();

type PlayConfig = Pick<ModerationConfig, GameId | "gameInvite">;
/** Jocul se joacă pe canalul lui și, dacă serverul vrea, și în chatul mare. */
export const playsHere = (config: PlayConfig, game: GameId, channelId: string) =>
  config[game].enabled && (config[game].channelId === channelId || (config.gameInvite.playInChat && config.gameInvite.channelId === channelId));

const CALLS = new Set(["hai", "haideti", "la", "un", "o", "joc", "jucam", "sa"]);
/** „fazan”, „Lumânarea!”, „hai la fazan”: mesajul cere un joc. O propoziție în care doar apare cuvântul nu pornește nimic. */
export function askedGame(content: string): GameId | null {
  if (content.length > 40) return null;
  const words = content.trim().split(/\s+/).map(normalizeWord).filter(Boolean);
  while (words.length > 1 && CALLS.has(words[0]!)) words.shift();
  return words.length !== 1 ? null : words[0] === "fazan" ? "fazan" : words[0] === "lumanarea" || words[0] === "lumanare" ? "lumanare" : null;
}

/** Pornește jocul cerut pe nume; true dacă mesajul a fost o cerere. */
async function startByWord(message: Message, config: ModerationConfig): Promise<boolean> {
  const game = askedGame(message.content ?? "");
  if (!game || gameOn(message.channelId) || !playsHere(config, game, message.channelId)) return false;
  const who = `<@${message.author.id}>`, guildId = message.guildId!;
  const started = game === "fazan" ? await (await import("./fazan")).startFazan(message.channel, guildId, config.fazan, who) : await (await import("./candle")).startCandle(message.channel, guildId, config.lumanare, who);
  if (started) await message.react(game === "fazan" ? "🐦" : "🕯️").catch(() => undefined);
  return true;
}

/** Pentru fiecare mesaj: pornește jocul cerut pe nume; când e lume pe chatul mare, îi cheamă la joacă, cu butoane spre canale. */
export async function handleGameInvite(message: Message): Promise<void> {
  if (message.author.bot || !message.guild) return;
  const { getConfigCached } = await import("./config-cache");
  const config = await getConfigCached(message.guild.id).catch(() => null), settings = config?.gameInvite;
  if (config && await startByWord(message, config)) return;
  if (!config || !settings?.enabled || settings.channelId !== message.channelId || gameOn(message.channelId)) return;
  // Un joc care se joacă chiar în chatul ăsta nu are nevoie de invitație.
  const open = (["fazan", "lumanare"] as const).filter((game) => config[game].enabled && config[game].channelId && config[game].channelId !== message.channelId && message.guild!.channels.cache.has(config[game].channelId));
  if (!open.length || !autoStartNow(message, "invite", { ...settings, autoStart: true })) return;
  lastEnded.set(message.channelId, Date.now());
  const { panelView } = await import("./panel-view");
  const about: Record<GameId, string> = { fazan: "🐦 **Fazan:** cuvinte cu ultimele 2 litere", lumanare: "🕯️ **Lumânarea:** ghiciți împreună cuvântul ascuns" };
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(open.map((game) => new ButtonBuilder().setStyle(ButtonStyle.Link)
    .setLabel(GAME_NAMES[game]).setEmoji(game === "fazan" ? "🐦" : "🕯️").setURL(`https://discord.com/channels/${message.guild!.id}/${config[game].channelId}`)));
  const live = open.filter((game) => gameOn(config[game].channelId!) === game);
  const sent = await (message.channel as TextChannel).send(panelView({
    color: 0xffa030, image: null, title: "🎮 Hai la joacă!", actions: row,
    body: [...open.map((game) => about[game]), settings.playInChat ? `Scrie aici ${open.map((game) => `**${GAME_NAMES[game].toLowerCase()}**`).join(" sau ")} și începem, ori mergi în canalul lor:` : "", live.length ? `🔥 Se joacă chiar acum: **${live.map((game) => GAME_NAMES[game]).join(" și ")}**!` : ""].filter(Boolean).join("\n"),
  }));
  await invites.get(message.guild.id)?.delete().catch(() => undefined);
  invites.set(message.guild.id, sent);
}

/** Butonul care pornește jocul; merge pe orice mesaj, oricât de vechi. */
export const playRow = (game: GameId, label = "Joacă") => new ActionRowBuilder<ButtonBuilder>().addComponents(
  new ButtonBuilder().setCustomId(`game_${game}`).setLabel(label).setEmoji(game === "fazan" ? "🐦" : "🕯️").setStyle(ButtonStyle.Success),
);

export async function handleGameButton(interaction: ButtonInteraction): Promise<void> {
  const start = interaction.customId === "game_lumanare" ? (await import("./candle")).handleCandleStart : (await import("./fazan")).handleFazanCommand;
  await start(interaction);
}

export type StartInteraction = ChatInputCommandInteraction | ButtonInteraction;
export const whisper = (interaction: StartInteraction, content: string) => interaction.reply({ content, flags: MessageFlags.Ephemeral });

const CHANNELS: Record<GameId, { name: string; topic: string; title: string; text: string }> = {
  fazan: {
    name: "🐦・fazan", topic: "Fazan: un cuvânt care începe cu ultimele 2 litere ale celui de dinainte. Pornești cu butonul sau cu /fazan.",
    title: "🐦 Fazan", text: "Spui un cuvânt care începe cu **ultimele 2 litere** ale celui de dinainte.\n> castel → **el**efant → **nt**…\nNu poți răspunde de două ori la rând. Cine spune ultimul cuvânt bun **închide** și câștigă!",
  },
  lumanare: {
    name: "🕯️・lumânarea", topic: "Lumânarea: ghiciți împreună cuvântul, literă cu literă, până nu se topește. Pornești cu butonul sau cu /lumanarea.",
    title: "🕯️ Lumânarea", text: "Ghiciți **împreună** cuvântul ascuns, literă cu literă.\nScrii pe chat o literă sau direct tot cuvântul. La fiecare greșeală lumânarea se topește, iar la a șasea **se stinge**!",
  },
};
const CATEGORY = "⚜ ──ARENA JOCURILOR── ⚜";

/** Jocurile le vede cine vede chatul mare: aceleași drepturi ca acolo, plus ce îi trebuie botului. Null = chatul nu e ales sau e deschis tuturor. */
async function likeMainChat(guild: Guild) {
  const { getGameplayConfig } = await import("./gameplay-store");
  const chat = guild.channels.cache.get(getGameplayConfig(guild.id).memberMessages.channelId ?? "");
  if (!chat || !("permissionOverwrites" in chat) || !chat.permissionOverwrites.cache.size) return null;
  const bot = guild.client.user.id;
  return { chat, overwrites: [
    ...[...chat.permissionOverwrites.cache.values()].filter((item) => item.id !== bot).map((item) => ({ id: item.id, type: item.type, allow: item.allow.bitfield, deny: item.deny.bitfield })),
    { id: bot, type: OverwriteType.Member, allow: [P.ViewChannel, P.SendMessages, P.EmbedLinks, P.AttachFiles, P.ReadMessageHistory, P.AddReactions], deny: [] },
  ] };
}

/** Canalul jocului, în categoria jocurilor; categoria se face o singură dată. În canal rămâne fixat mesajul cu butonul. */
export async function provisionGameChannel(guild: Guild, game: GameId, config: Pick<ModerationConfig, GameId>): Promise<{ id: string; name: string; created: boolean }> {
  const mine = config[game].channelId ? guild.channels.cache.get(config[game].channelId) : null;
  const access = await likeMainChat(guild), found = guild.channels.cache.find((channel) => channel.type === ChannelType.GuildCategory && /arena jocurilor/i.test(channel.name)) as CategoryChannel | undefined;
  const rights = access ? { permissionOverwrites: access.overwrites } : {};
  // O categorie făcută fără drepturi ar arăta jocurile și celor neverificați.
  if (found && access && !found.permissionOverwrites.cache.size) {
    await found.permissionOverwrites.set(access.overwrites, "Aceleași drepturi ca în chatul mare");
    for (const channel of guild.channels.cache.filter((item) => item.parentId === found.id && item.type === ChannelType.GuildText).values()) await (channel as TextChannel).permissionOverwrites.set(access.overwrites, "Aceleași drepturi ca în chatul mare");
    if (access.chat.parent) await found.setPosition(access.chat.parent.position + 1).catch(() => undefined);
  }
  if (mine?.type === ChannelType.GuildText) return { id: mine.id, name: mine.name, created: false };
  const parent = found ?? await guild.channels.create({
    name: CATEGORY, type: ChannelType.GuildCategory, reason: "Categoria jocurilor, din panou", ...rights, ...(access?.chat.parent ? { position: access.chat.parent.position + 1 } : {}),
  });
  const about = CHANNELS[game];
  const made = await guild.channels.create({ name: about.name, type: ChannelType.GuildText, parent: parent.id, topic: about.topic, reason: "Canal de joc, creat din panou", ...rights });
  void introduce(made, game).catch((err: unknown) => logger.warn({ err, game, guildId: guild.id }, "Game intro could not be posted"));
  return { id: made.id, name: made.name, created: true };
}

async function introduce(channel: TextChannel, game: GameId) {
  const [{ panelView }, { canAttach, renderCard }, { candleImage }] = await Promise.all([import("./panel-view"), import("./cards"), import("./candle")]);
  const { title, text } = CHANNELS[game], picture = game === "lumanare" ? await candleImage(0) : null;
  const card = !picture && canAttach(channel) ? await renderCard({ kind: "hall", scene: "dice", title: GAME_NAMES[game] }, channel.guild.id) : null;
  const sent = await channel.send({
    ...panelView({ color: game === "fazan" ? 0x8ee04a : 0xffa030, image: picture ?? (card ? `attachment://${card.name}` : null), title, body: text, actions: playRow(game), foot: "✦ Oricine poate porni un joc. Se joacă toți cei de pe canal." }),
    files: card ? [card] : [],
  });
  await sent.pin().catch(() => undefined);
}
