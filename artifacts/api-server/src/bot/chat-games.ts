/**
 * Ce au în comun jocurile de pe chat (Fazan, Lumânarea): un singur joc odată pe
 * un canal, pornirea singură când e lume, categoria cu canalele de joc și
 * butonul de pornire.
 */
import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, MessageFlags,
  type ButtonInteraction, type ChatInputCommandInteraction, type Guild, type GuildMember, type Message, type TextChannel,
} from "discord.js";
import { logger } from "../lib/logger";
import type { ModerationConfig } from "../moderation/config";
import { inHourWindow } from "./fazan-core";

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
export function autoStartNow(message: Message, game: GameId, settings: AutoSettings, random: () => number = Math.random): boolean {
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

/** Canalul jocului, în categoria jocurilor; categoria se face o singură dată. În canal rămâne fixat mesajul cu butonul. */
export async function provisionGameChannel(guild: Guild, game: GameId, config: Pick<ModerationConfig, GameId>): Promise<{ id: string; name: string; created: boolean }> {
  const mine = config[game].channelId ? guild.channels.cache.get(config[game].channelId) : null;
  if (mine?.type === ChannelType.GuildText) return { id: mine.id, name: mine.name, created: false };
  const parent = guild.channels.cache.find((channel) => channel.type === ChannelType.GuildCategory && /arena jocurilor/i.test(channel.name))
    ?? await guild.channels.create({ name: CATEGORY, type: ChannelType.GuildCategory, reason: "Categoria jocurilor, din panou" });
  const about = CHANNELS[game];
  const made = await guild.channels.create({ name: about.name, type: ChannelType.GuildText, parent: parent.id, topic: about.topic, reason: "Canal de joc, creat din panou" });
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
