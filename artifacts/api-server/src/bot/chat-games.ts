/**
 * Ce au în comun jocurile de pe chat (Fazan, Lumânarea): un singur joc odată pe
 * un canal, pornirea singură când e lume, categoria cu canalele de joc și
 * butonul de pornire.
 */
import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, MessageFlags, OverwriteType, PermissionFlagsBits as P,
  type ButtonInteraction, type CategoryChannel, type ChatInputCommandInteraction, type Guild, type GuildMember, type Message, type TextBasedChannel, type TextChannel,
} from "discord.js";
import { logger } from "../lib/logger";
import type { ModerationConfig } from "../moderation/config";
import { inHourWindow, normalizeWord } from "./fazan-core";
import { noteOwnDeletes } from "./own-deletes";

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
/** Unde se joacă: în chatul mare, dacă serverul vrea (canalul jocului rămâne doar cu butonul), altfel pe canalul jocului. */
export const stageOf = (config: PlayConfig, game: GameId) => (config.gameInvite.playInChat && config.gameInvite.channelId) || config[game].channelId;

const RESULT_MS = 10 * 60_000;
/** Șterge dintr-un canal mesajele date, câte 100. Ce nu se poate șterge rămâne. */
async function wipe(channel: TextBasedChannel, ids: readonly string[]): Promise<void> {
  if (!("bulkDelete" in channel)) return;
  noteOwnDeletes(ids);
  for (let i = 0; i < ids.length; i += 100) {
    await channel.bulkDelete(ids.slice(i, i + 100), true).catch((err: unknown) => logger.warn({ err, channelId: channel.id }, "Game messages could not be deleted"));
  }
}

/** După joc: dispar mesajele botului și cuvintele jucate, iar rezultatul stă încă 10 minute. */
export async function sweepGame(channel: TextBasedChannel, trash: ReadonlySet<string>, result: Message | null): Promise<void> {
  if (trash.size) await wipe(channel, [...trash]);
  if (!result?.id) return;
  setTimeout(() => { noteOwnDeletes([result.id]); void result.delete().catch(() => undefined); }, RESULT_MS).unref?.();
}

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
  if (!game || gameOn(message.channelId) || !config[game].enabled || stageOf(config, game) !== message.channelId) return false;
  const who = `<@${message.author.id}>`, guildId = message.guildId!;
  const started = game === "fazan" ? await (await import("./fazan")).startFazan(message.channel, guildId, config.fazan, who, message.id) : await (await import("./candle")).startCandle(message.channel, guildId, config.lumanare, who, message.id);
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
  const open = (["fazan", "lumanare"] as const).filter((game) => config[game].enabled && config[game].channelId && (settings.playInChat || (config[game].channelId !== message.channelId && message.guild!.channels.cache.has(config[game].channelId))));
  if (!open.length || !autoStartNow(message, "invite", { ...settings, autoStart: true })) return;
  lastEnded.set(message.channelId, Date.now());
  const { panelView } = await import("./panel-view");
  const about: Record<GameId, string> = { fazan: "🐦 **Fazan:** cuvinte cu ultimele 2 litere", lumanare: "🕯️ **Lumânarea:** ghiciți împreună cuvântul ascuns" };
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(open.map((game) => settings.playInChat ? playButton(game, GAME_NAMES[game]) : new ButtonBuilder().setStyle(ButtonStyle.Link)
    .setLabel(GAME_NAMES[game]).setEmoji(game === "fazan" ? "🐦" : "🕯️").setURL(`https://discord.com/channels/${message.guild!.id}/${config[game].channelId}`)));
  const live = open.filter((game) => gameOn(config[game].channelId!) === game);
  const sent = await (message.channel as TextChannel).send(panelView({
    color: 0xffa030, image: null, title: "🎮 Hai la joacă!", actions: row,
    body: [...open.map((game) => about[game]), settings.playInChat ? `Scrie aici ${open.map((game) => `**${GAME_NAMES[game].toLowerCase()}**`).join(" sau ")} ori apasă un buton și începem!` : "", live.length ? `🔥 Se joacă chiar acum: **${live.map((game) => GAME_NAMES[game]).join(" și ")}**!` : ""].filter(Boolean).join("\n"),
  }));
  await invites.get(message.guild.id)?.delete().catch(() => undefined);
  invites.set(message.guild.id, sent);
}

/** Butonul care pornește jocul; merge pe orice mesaj, oricât de vechi. */
export const playRow = (game: GameId, label = "Joacă") => new ActionRowBuilder<ButtonBuilder>().addComponents(
  playButton(game, label),
);
function playButton(game: GameId, label: string) {
  return new ButtonBuilder().setCustomId(`game_${game}`).setLabel(label).setEmoji(game === "fazan" ? "🐦" : "🕯️").setStyle(ButtonStyle.Success);
}

export async function handleGameButton(interaction: ButtonInteraction): Promise<void> {
  const start = interaction.customId === "game_lumanare" ? (await import("./candle")).handleCandleStart : (await import("./fazan")).handleFazanCommand;
  await start(interaction);
}

export type StartInteraction = ChatInputCommandInteraction | ButtonInteraction;
export const whisper = (interaction: StartInteraction, content: string) => interaction.reply({ content, flags: MessageFlags.Ephemeral });

/** Pornirea din comandă sau din buton: din canalul jocului ori de unde se joacă, jocul începe acolo unde se joacă. */
export async function startFrom(interaction: StartInteraction, game: GameId, config: ModerationConfig, start: (channel: TextBasedChannel) => Promise<boolean>): Promise<void> {
  const settings = config[game], name = GAME_NAMES[game], stage = stageOf(config, game);
  if (!settings.enabled || !stage) return void await whisper(interaction, `${name}: jocul nu e pornit pe acest server.`);
  if (![stage, settings.channelId].includes(interaction.channelId)) return void await whisper(interaction, `${name} se joacă în <#${stage}>.`);
  const here = stage === interaction.channelId, where = here ? "aici" : `în <#${stage}>`;
  if (gameOn(stage)) return void await whisper(interaction, `Se joacă deja ${GAME_NAMES[gameOn(stage)!]} ${where}. ${gameOn(stage) === game ? "Intră și tu în joc!" : "Încearcă după ce se termină."}`);
  await interaction.reply({ content: `${game === "fazan" ? "🐦" : "🕯️"} Pornesc jocul ${where}…`, flags: MessageFlags.Ephemeral });
  const channel = here ? interaction.channel : interaction.guild?.channels.cache.get(stage);
  const started = channel?.isTextBased() ? await start(channel) : false;
  if (!started) await interaction.editReply({ content: `Nu am putut porni jocul ${where}. Verifică dacă botul poate scrie pe canal.` });
  else if (!here) await interaction.editReply({ content: `${game === "fazan" ? "🐦" : "🕯️"} Jocul a început în <#${stage}>. Hai acolo!` });
}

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
  void introduce(made, game, null).catch((err: unknown) => logger.warn({ err, game, guildId: guild.id }, "Game intro could not be posted"));
  return { id: made.id, name: made.name, created: true };
}

/**
 * Canalele jocurilor rămân doar cu butonul: mesajul fixat e pus din nou, restul se șterge și nu mai scrie nimeni acolo.
 * Când jocurile nu se mai joacă în chat, canalele se deschid la loc. Doar în categoria jocurilor, niciodată în chat.
 */
export async function tidyGameChannels(guild: Guild, config: PlayConfig): Promise<{ done: string[]; skipped: string[] }> {
  const buttons = Boolean(config.gameInvite.playInChat && config.gameInvite.channelId), done: string[] = [], skipped: string[] = [];
  const access = await likeMainChat(guild), bot = guild.client.user.id;
  for (const game of ["fazan", "lumanare"] as const) {
    const channel = config[game].channelId ? guild.channels.cache.get(config[game].channelId) : null;
    if (channel?.type !== ChannelType.GuildText) continue;
    if (channel.id === config.gameInvite.channelId || !/arena jocurilor/i.test(channel.parent?.name ?? "")) { skipped.push(channel.name); continue; }
    const now = [...channel.permissionOverwrites.cache.values()].map((item) => ({ id: item.id, type: item.type, allow: item.allow.bitfield, deny: item.deny.bitfield }));
    const rights = now.some((item) => item.id === guild.id) ? now : [...now, { id: guild.id, type: OverwriteType.Role, allow: 0n, deny: 0n }];
    const TALK = P.SendMessages | P.SendMessagesInThreads | P.CreatePublicThreads | P.CreatePrivateThreads;
    if (buttons) await channel.permissionOverwrites.set(rights.map((item) => (item.id === bot ? item : { ...item, allow: item.allow & ~TALK, deny: item.deny | TALK })), "Canalul rămâne doar cu butonul jocului");
    else await channel.permissionOverwrites.set(access?.overwrites ?? rights.map((item) => (item.id === bot ? item : { ...item, deny: item.deny & ~TALK })), "Jocul se joacă din nou pe canalul lui");
    if (buttons) {
      const intro = await introduce(channel, game, config.gameInvite.channelId);
      for (let round = 0; round < 20; round++) {
        const page = [...(await channel.messages.fetch({ limit: 100 })).values()].filter((message) => message.id !== intro.id && Date.now() - message.createdTimestamp < 13 * 24 * 60 * 60_000);
        if (!page.length) break;
        await wipe(channel, page.map((message) => message.id));
      }
    }
    done.push(channel.name);
  }
  return { done, skipped };
}

async function introduce(channel: TextChannel, game: GameId, chatId: string | null) {
  const [{ panelView }, { canAttach, renderCard }, { candleImage }] = await Promise.all([import("./panel-view"), import("./cards"), import("./candle")]);
  const { title, text } = CHANNELS[game], picture = game === "lumanare" ? await candleImage(0) : null;
  const card = !picture && canAttach(channel) ? await renderCard({ kind: "hall", scene: "dice", title: GAME_NAMES[game] }, channel.guild.id) : null;
  const sent = await channel.send({
    ...panelView({ color: game === "fazan" ? 0x8ee04a : 0xffa030, image: picture ?? (card ? `attachment://${card.name}` : null), title, body: chatId ? `${text}\n\n👇 Apasă butonul și jocul începe în <#${chatId}>.` : text, actions: playRow(game), foot: chatId ? "✦ Oricine poate porni un joc. Se joacă toată lumea de pe chat." : "✦ Oricine poate porni un joc. Se joacă toți cei de pe canal." }),
    files: card ? [card] : [],
  });
  await sent.pin().catch(() => undefined);
  return sent;
}
