/**
 * Fazan pe chat.
 *
 * Botul pornește jocul cu /fazan sau singur, din când în când, când e lume pe
 * canalul ales. Membrii răspund cu un cuvânt care începe cu ultimele 2 litere;
 * botul pune ✅ sau ❌ și, dacă serverul vrea, întreabă AI-ul dacă e un cuvânt
 * românesc adevărat. Cine spune ultimul cuvânt bun înainte să treacă timpul
 * închide runda și câștigă.
 *
 * Jocul ține doar în memorie: la o repornire a botului, jocul în curs se pierde.
 */
import { CRIMSON } from "./brand";
import { EmbedBuilder, MessageFlags, type ChatInputCommandInteraction, type GuildMember, type Message, type TextBasedChannel } from "discord.js";
import { logger } from "../lib/logger";
import { resilientOpenAI } from "../lib/openai-resilient";
import type { ModerationConfig } from "../moderation/config";
import {
  FAZAN_START_WORDS, applyFazanMove, asFazanWord, checkFazanMove, fazanEnding, fazanRejectText, fazanStandings,
  inHourWindow, newFazanState, normalizeWord, type FazanState,
} from "./fazan-core";
import { getConfig } from "./moderation/engine";
import { avatarOf, canAttach, renderCard } from "./cards";
import { getConfigCached } from "./config-cache";

type Settings = ModerationConfig["fazan"];
export type FazanXp = (guildId: string, userId: string, amount: number, member: GuildMember | null) => Promise<void>;

type Game = {
  guildId: string;
  channelId: string;
  state: FazanState;
  timer: NodeJS.Timeout | null;
  settings: Settings;
  /** Membrii care au spus cuvântul de acum; cine îl spune ultimul închide. */
  lastMember: GuildMember | null;
  /** Mutările se verifică pe rând, ca două răspunsuri simultane să nu treacă amândouă. */
  queue: Promise<void>;
};

const games = new Map<string, Game>();
/** guild → { zi, câte jocuri a pornit botul singur } */
const autoStarts = new Map<string, { day: string; count: number }>();
/** canal → ultimele mesaje (timp, autor), ca să știm dacă e lume pe chat. */
const recent = new Map<string, Array<{ at: number; userId: string }>>();
const lastEnded = new Map<string, number>();
/** Cuvinte deja verificate de AI. */
const wordCache = new Map<string, boolean>();

let xp: FazanXp = async () => undefined;
export function setFazanXp(award: FazanXp): void {
  xp = award;
}

const TIME_ZONE = process.env.DISCORD_STATS_TIMEZONE || "Europe/Bucharest";
function localHour(now = new Date()): number {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: TIME_ZONE, hour: "2-digit", hourCycle: "h23" }).format(now)) % 24;
}
function localDay(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(now);
}

/** Întreabă AI-ul dacă e un cuvânt românesc. Fără AI sau la eroare: îl acceptăm, ca jocul să nu se blocheze. */
export async function isRomanianWord(word: string): Promise<boolean> {
  const key = normalizeWord(word);
  const cached = wordCache.get(key);
  if (cached !== undefined) return cached;
  const client = resilientOpenAI();
  if (!client) return true;
  try {
    const response = await client.chat.completions.create({
      model: process.env.ORACLE_AI_MODEL?.trim() || "gpt-5.4-mini",
      max_completion_tokens: 300,
      messages: [
        { role: "system", content: "Ești arbitrul jocului Fazan. Spui dacă un cuvânt există în limba română (DEX), în orice formă flexionară (plural, articulat, conjugat). Nume proprii, abrevieri, cuvinte inventate sau străine neadaptate nu sunt acceptate. Diacriticele lipsă nu contează. Răspunzi doar DA sau NU." },
        { role: "user", content: word },
      ],
    }, { timeout: 10_000, maxRetries: 0 });
    const answer = (response.choices[0]?.message.content ?? "").trim().toUpperCase();
    const ok = !answer.startsWith("NU");
    if (wordCache.size > 5_000) wordCache.clear();
    wordCache.set(key, ok);
    return ok;
  } catch (error) {
    logger.warn({ err: (error as Error)?.message }, "Fazan word check failed; accepting the word");
    return true;
  }
}

function startEmbed(word: string, settings: Settings, starter: string | null) {
  return new EmbedBuilder()
    .setColor(CRIMSON)
    .setTitle("🐦 Hai să jucăm fazan!")
    .setDescription([
      starter ? `${starter} a pornit jocul.` : "Încep eu.",
      "",
      `Primul cuvânt: **${word.toUpperCase()}**`,
      `Următorul trebuie să înceapă cu **${fazanEnding(word).toUpperCase()}**.`,
    ].join("\n"))
    .addFields({
      name: "Reguli",
      value: [
        "• Scrie un singur cuvânt românesc, care începe cu ultimele 2 litere ale celui de dinainte.",
        "• Nu poți spune două cuvinte la rând și nu repeți cuvinte.",
        `• Dacă în **${settings.closeSeconds} secunde** nu mai vine niciun cuvânt bun, cine a spus ultimul cuvânt **închide** și câștigă.`,
        settings.xpWinner || settings.xpPerWord ? `• XP: **${settings.xpPerWord}** pe cuvânt, **${settings.xpWinner}** pentru cine închide.` : "",
      ].filter(Boolean).join("\n"),
    });
}

/** La câte cuvinte reapare tăblița, ca lumea să nu caute în sus cuvântul de acum. */
const BOARD_EVERY = 10;
const words = (count: number) => (count === 1 ? "1 cuvânt" : `${count} ${count % 100 >= 20 || count % 100 === 0 ? "de " : ""}cuvinte`);

async function boardFiles(channel: TextBasedChannel, word: string, spoken = 0) {
  if (!canAttach(channel)) return {};
  const card = await renderCard({ kind: "fazan", word, note: `Următorul cuvânt începe cu ${fazanEnding(word).toUpperCase()}${spoken ? ` · ${words(spoken)} până acum` : ""}` }, "guildId" in channel ? channel.guildId : null);
  return card ? { files: [card] } : {};
}

async function sendTo(channel: TextBasedChannel, payload: Parameters<Extract<TextBasedChannel, { send: unknown }>["send"]>[0]) {
  if (!("send" in channel)) return null;
  return channel.send(payload as never).catch(() => null);
}

function armTimer(game: Game, channel: TextBasedChannel) {
  if (game.timer) clearTimeout(game.timer);
  game.timer = setTimeout(() => void finish(game, channel), game.settings.closeSeconds * 1_000);
  game.timer.unref?.();
}

async function finish(game: Game, channel: TextBasedChannel) {
  if (games.get(game.channelId) !== game) return;
  games.delete(game.channelId);
  lastEnded.set(game.channelId, Date.now());
  if (game.timer) clearTimeout(game.timer);
  const winnerId = game.state.lastAuthorId;
  const standings = fazanStandings(game.state).slice(0, 5);
  if (!winnerId) {
    await sendTo(channel, { content: `🐦 Nimeni n-a continuat după **${game.state.current.toUpperCase()}**. Jocul s-a terminat; poate data viitoare!` });
    return;
  }
  if (game.settings.xpWinner) await xp(game.guildId, winnerId, game.settings.xpWinner, game.lastMember).catch(() => undefined);
  const embed = new EmbedBuilder()
    .setColor(CRIMSON)
    .setTitle("🏁 FAZAN!")
    .setDescription(`<@${winnerId}> a închis cu **${game.state.current.toUpperCase()}** și câștigă runda!${game.settings.xpWinner ? ` (+${game.settings.xpWinner} XP)` : ""}`)
    .addFields({
      name: `Cuvinte spuse: ${game.state.used.size - 1}`,
      value: standings.map((row, index) => `${["🥇", "🥈", "🥉"][index] ?? "▫️"} <@${row.userId}> · ${row.words} ${row.words === 1 ? "cuvânt" : "cuvinte"}`).join("\n") || "—",
    })
    .setFooter({ text: "Mai jucăm? /fazan" });
  const card = canAttach(channel) ? await renderCard({
    kind: "fazan-win", name: game.lastMember?.displayName ?? "Câștigătorul", word: game.state.current, avatar: await avatarOf(game.lastMember),
    detail: `${words(game.state.used.size - 1)} în rundă${game.settings.xpWinner ? ` · +${game.settings.xpWinner} XP` : ""}`,
  }, "guildId" in channel ? channel.guildId : null) : null;
  if (card) embed.setImage(`attachment://${card.name}`);
  await sendTo(channel, { embeds: [embed], ...(card ? { files: [card] } : {}), allowedMentions: { parse: [] } });
}

/** Pornește un joc pe canal; null dacă deja e unul. */
export async function startFazan(channel: TextBasedChannel, guildId: string, settings: Settings, starter: string | null): Promise<boolean> {
  if (games.has(channel.id)) return false;
  const word = FAZAN_START_WORDS[Math.floor(Math.random() * FAZAN_START_WORDS.length)]!;
  const game: Game = { guildId, channelId: channel.id, state: newFazanState(word), timer: null, settings, lastMember: null, queue: Promise.resolve() };
  games.set(channel.id, game);
  const sent = await sendTo(channel, { ...await boardFiles(channel, word), embeds: [startEmbed(word, settings, starter)], allowedMentions: { parse: [] } });
  if (!sent) {
    games.delete(channel.id);
    return false;
  }
  // Primul timp e mai lung: lumea trebuie să vadă că a început.
  if (game.timer) clearTimeout(game.timer);
  game.timer = setTimeout(() => void finish(game, channel), Math.max(settings.closeSeconds, 120) * 1_000);
  game.timer.unref?.();
  return true;
}

async function rejectWith(message: Message, text: string) {
  await message.react("❌").catch(() => undefined);
  const reply = await message.reply({ content: `❌ ${text}`, allowedMentions: { repliedUser: false } }).catch(() => null);
  if (reply) setTimeout(() => void reply.delete().catch(() => undefined), 6_000).unref?.();
}

async function playMove(game: Game, message: Message, word: string) {
  if (games.get(game.channelId) !== game) return;
  const check = checkFazanMove(game.state, word, message.author.id);
  if (!check.ok) {
    // Același autor de două ori: doar o reacție, ca să nu umplem chatul.
    if (check.reason === "same-author") await message.react("⏳").catch(() => undefined);
    else await rejectWith(message, fazanRejectText(check, game.state.current));
    return;
  }
  if (game.settings.aiCheck && !(await isRomanianWord(word))) {
    await rejectWith(message, `**${word.toUpperCase()}** nu pare un cuvânt românesc.`);
    return;
  }
  if (games.get(game.channelId) !== game) return;
  applyFazanMove(game.state, word, message.author.id);
  game.lastMember = message.member;
  await message.react("✅").catch(() => undefined);
  if (game.settings.xpPerWord) await xp(game.guildId, message.author.id, game.settings.xpPerWord, message.member).catch(() => undefined);
  armTimer(game, message.channel);
  const spoken = game.state.used.size - 1;
  if (spoken % BOARD_EVERY === 0) void postBoard(game, message.channel, word, spoken);
}

/** Tăblița se desenează pe lângă joc; dacă între timp s-a spus alt cuvânt, nu mai apare. */
async function postBoard(game: Game, channel: TextBasedChannel, word: string, spoken: number) {
  const files = await boardFiles(channel, word, spoken);
  if ("files" in files && games.get(game.channelId) === game && game.state.current === word) await sendTo(channel, files);
}

/** E destulă lume pe chat ca să pornească botul singur un joc? */
function chatIsAlive(channelId: string, now: number): boolean {
  const list = (recent.get(channelId) ?? []).filter((item) => now - item.at < 10 * 60_000);
  recent.set(channelId, list);
  return list.length >= 6 && new Set(list.map((item) => item.userId)).size >= 2;
}

async function maybeAutoStart(message: Message, settings: Settings) {
  const now = Date.now();
  const list = recent.get(message.channelId) ?? [];
  list.push({ at: now, userId: message.author.id });
  recent.set(message.channelId, list.slice(-30));
  if (!settings.autoStart || settings.maxPerDay <= 0) return;
  if (!inHourWindow(localHour(), settings.startHour, settings.endHour)) return;
  if (now - (lastEnded.get(message.channelId) ?? 0) < 2 * 60 * 60_000) return;
  const day = localDay();
  const today = autoStarts.get(message.guildId!);
  const count = today?.day === day ? today.count : 0;
  if (count >= settings.maxPerDay) return;
  if (!chatIsAlive(message.channelId, now)) return;
  if (Math.random() > 0.08) return;
  autoStarts.set(message.guildId!, { day, count: count + 1 });
  recent.set(message.channelId, []);
  await startFazan(message.channel, message.guildId!, settings, null);
}

/** Pentru fiecare mesaj de pe server; ignoră tot ce nu ține de fazan. */
export async function handleFazanMessage(message: Message): Promise<void> {
  if (message.author.bot || !message.guildId) return;
  const game = games.get(message.channelId);
  if (game) {
    const word = asFazanWord(message.content ?? "");
    if (!word) return; // se poate vorbi normal în timpul jocului
    game.queue = game.queue.then(() => playMove(game, message, word)).catch((error) =>
      logger.warn({ err: error, guildId: message.guildId }, "Fazan move failed"));
    return;
  }
  const config = await getConfigCached(message.guildId).catch(() => null);
  const settings = config?.fazan;
  if (!settings?.enabled || settings.channelId !== message.channelId) return;
  await maybeAutoStart(message, settings);
}

export async function handleFazanCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guildId || !interaction.channel) {
    await interaction.reply({ content: "Fazanul se joacă pe server.", flags: MessageFlags.Ephemeral });
    return;
  }
  const config = await getConfig(interaction.guildId);
  const settings = config.fazan;
  if (!settings.enabled || !settings.channelId) {
    await interaction.reply({ content: "Fazanul nu e pornit pe acest server.", flags: MessageFlags.Ephemeral });
    return;
  }
  if (interaction.channelId !== settings.channelId) {
    await interaction.reply({ content: `Fazanul se joacă în <#${settings.channelId}>.`, flags: MessageFlags.Ephemeral });
    return;
  }
  if (games.has(interaction.channelId)) {
    await interaction.reply({ content: `Un joc e deja în desfășurare: următorul cuvânt începe cu **${fazanEnding(games.get(interaction.channelId)!.state.current).toUpperCase()}**.`, flags: MessageFlags.Ephemeral });
    return;
  }
  await interaction.reply({ content: "🐦 Pornesc jocul…", flags: MessageFlags.Ephemeral });
  const started = await startFazan(interaction.channel, interaction.guildId, settings, `<@${interaction.user.id}>`);
  if (!started) await interaction.editReply({ content: "Nu am putut porni jocul aici. Verifică dacă botul poate scrie pe canal." });
}

/** Doar pentru teste. */
export function __fazanGames() {
  return games;
}
