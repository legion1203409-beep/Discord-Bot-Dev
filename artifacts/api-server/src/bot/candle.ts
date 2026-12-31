/**
 * Lumânarea pe chat: tot canalul ghicește împreună un cuvânt, literă cu literă.
 * La fiecare greșeală lumânarea 3D se topește; la a șasea se stinge. Tabla stă
 * aproape de ultimul mesaj: se editează, iar când a rămas mult în sus se mută jos.
 *
 * Jocul ține doar în memorie: la o repornire a botului, jocul în curs se pierde.
 */
import type { GuildMember, Message, TextBasedChannel } from "discord.js";
import { logger } from "../lib/logger";
import type { ModerationConfig } from "../moderation/config";
import {
  CANDLE_LIVES, asCandleGuess, candleMask, newCandle, pickWord, playCandle, type CandleGuess, type CandleResult, type CandleState,
} from "./candle-core";
import { autoStartNow, freeChannel, gameOn, localDay, playRow, playsHere, takeChannel, whisper, type GameXp, type StartInteraction } from "./chat-games";
import { getConfigCached } from "./config-cache";
import { getConfig } from "./moderation/engine";
import { panelView } from "./panel-view";

type Settings = ModerationConfig["lumanare"];
type Game = {
  guildId: string; channel: TextBasedChannel; state: CandleState; settings: Settings;
  timer: NodeJS.Timeout | null; board: Message | null;
  /** Câte mesaje s-au scris sub tablă. */
  below: number; last: string;
  members: Map<string, GuildMember | null>;
  /** Încercările și schimbările tablei merg pe rând. */
  queue: Promise<void>; drawing: Promise<void> | null; dirty: boolean;
};

const games = new Map<string, Game>();
const recentWords = new Map<string, string[]>();
/** membru → câte jocuri i-au dat XP azi */
const paid = new Map<string, { day: string; count: number }>();
/** După atâtea mesaje tabla nu se mai vede și se mută jos. */
const MOVE_AFTER = 7;

let xp: GameXp = async () => undefined;
export function setCandleXp(award: GameXp): void { xp = award; }

const SITE = "https://codelinked.app/sali";
const COLORS = [0xffb347, 0xffa030, 0xff8c1a, 0xf57a12, 0xe0600c, 0xc23a0a, 0x5b5563];
let served = false;
/** Filmul lumânării, de pe site. Cât se publică o versiune nouă poate lipsi, iar Discord ține minte eșecul: până atunci, fără poză. */
export async function candleImage(step: number | "gata"): Promise<string | null> {
  const url = `${SITE}/lumanare-${step}.gif`;
  if (!served) {
    const response = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(4_000) }).catch(() => null);
    served = Boolean(response?.ok && response.headers.get("content-type")?.startsWith("image/"));
  }
  return served ? url : null;
}

const left = (state: CandleState) => CANDLE_LIVES - state.wrong.length;
const secretOf = (state: CandleState) => state.word.toLocaleUpperCase("ro");

async function boardView({ state, last, settings }: Game) {
  const n = left(state);
  return { ...panelView({
    color: COLORS[state.wrong.length]!, image: await candleImage(state.wrong.length), alt: `Lumânarea, după ${state.wrong.length} greșeli`,
    title: "🕯️ Lumânarea", body: `# \`${candleMask(state)}\`\n**${state.hint}** · ${[...state.word].length} litere`,
    blocks: [[
      n === 1 ? "🔥 **Ultima șansă!** Încă o greșeală și se stinge." : `🔥 Mai ține **${n}** greșeli`,
      state.wrong.length ? `❌ Greșite: ${state.wrong.map((item) => `**${item}**`).join(", ")}` : "",
      last,
    ].filter(Boolean).join("\n")],
    foot: `Scrie o literă sau tot cuvântul${settings.xpWinner ? ` · cine îl termină ia ${settings.xpWinner} XP` : ""}`,
  }) };
}

const send = async (channel: TextBasedChannel, payload: object) => ("send" in channel ? channel.send(payload as never).catch(() => null) as Promise<Message | null> : null);

/** Aduce tabla la zi; dacă între timp s-a mai schimbat ceva, o mai face o dată. */
function draw(game: Game): Promise<void> {
  game.dirty = true;
  game.drawing ??= (async () => {
    while (game.dirty && games.get(game.channel.id) === game) {
      game.dirty = false;
      const view = await boardView(game), old = game.board;
      if (old && game.below < MOVE_AFTER && await old.edit(view as never).then(() => true, () => false)) continue;
      const next = await send(game.channel, view);
      if (!next) break;
      game.board = next;
      game.below = 0;
      await old?.delete().catch(() => undefined);
    }
  })().catch((err: unknown) => logger.warn({ err, guildId: game.guildId }, "Candle board failed")).finally(() => { game.drawing = null; });
  return game.drawing;
}

function arm(game: Game) {
  if (game.timer) clearTimeout(game.timer);
  game.timer = setTimeout(() => void finish(game, "late").catch(() => undefined), game.settings.idleSeconds * 1_000);
  game.timer.unref?.();
}

/** XP-ul se dă la un număr de jocuri pe zi, ca nimeni să nu joace singur doar pentru el. */
async function pay(game: Game, userId: string, amount: number): Promise<number> {
  const key = `${game.guildId}:${userId}`, day = localDay(), today = paid.get(key), count = today?.day === day ? today.count : 0;
  if (amount <= 0 || count >= game.settings.xpGamesPerDay) return 0;
  paid.set(key, { day, count: count + 1 });
  await xp(game.guildId, userId, amount, game.members.get(userId) ?? null).catch(() => undefined);
  return amount;
}

async function finish(game: Game, how: "win" | "out" | "late", winnerId?: string) {
  const { state, settings, channel } = game;
  if (games.get(channel.id) !== game) return;
  games.delete(channel.id);
  freeChannel(channel.id, "lumanare");
  if (game.timer) clearTimeout(game.timer);
  await game.drawing;
  const rows: string[] = [];
  if (how === "win" && winnerId) {
    const got = await pay(game, winnerId, settings.xpWinner);
    rows.push(`🏆 <@${winnerId}> a terminat cuvântul${got ? ` · **+${got} XP**` : ""}`);
    for (const [userId, count] of [...state.helpers].filter(([id]) => id !== winnerId).sort((a, b) => b[1] - a[1]).slice(0, 8)) {
      const bit = await pay(game, userId, settings.xpHelper);
      rows.push(`🤝 <@${userId}> · ${count === 1 ? "o literă" : `${count} litere`}${bit ? ` · **+${bit} XP**` : ""}`);
    }
  }
  const won = how === "win";
  await game.board?.delete().catch(() => undefined);
  await send(channel, panelView({
    color: won ? 0xffd15c : COLORS[CANDLE_LIVES]!, image: await candleImage(won ? "gata" : CANDLE_LIVES), alt: won ? "Cuvântul a fost ghicit" : "Lumânarea s-a stins",
    title: won ? "🎉 Ați ghicit!" : how === "out" ? "💨 Lumânarea s-a stins" : "💨 Lumânarea s-a stins singură",
    body: `# ${secretOf(state)}\n**${state.hint}**${won ? "" : how === "out" ? "\nAți fost aproape! Mai încercați o dată?" : "\nN-a mai ghicit nimeni nicio literă."}`,
    blocks: rows.length ? [rows.join("\n")] : [], actions: playRow("lumanare", "Încă un joc"),
  }));
}

/** Pornește un joc pe canal; false dacă e deja unul sau botul nu poate scrie. */
export async function startCandle(channel: TextBasedChannel, guildId: string, settings: Settings, starter: string | null): Promise<boolean> {
  if (!takeChannel(channel.id, "lumanare")) return false;
  const recent = recentWords.get(guildId) ?? [], picked = pickWord(settings.words, recent);
  recentWords.set(guildId, [picked.word, ...recent].slice(0, 60));
  const game: Game = {
    guildId, channel, state: newCandle(picked), settings, timer: null, board: null, below: 0, last: starter ? `👋 ${starter} a aprins lumânarea` : "👋 Hai să ghicim împreună un cuvânt!",
    members: new Map(), queue: Promise.resolve(), drawing: null, dirty: false,
  };
  games.set(channel.id, game);
  await draw(game);
  if (!game.board) {
    games.delete(channel.id);
    freeChannel(channel.id, "lumanare");
    return false;
  }
  arm(game);
  return true;
}

const MARK: Record<CandleResult, string> = { hit: "✅", win: "🎉", miss: "❌", out: "💨", repeat: "🔁" };

async function play(game: Game, message: Message, guess: CandleGuess) {
  if (games.get(game.channel.id) !== game) return;
  const result = playCandle(game.state, guess, message.author.id), shown = guess.text.toUpperCase();
  void message.react(MARK[result]).catch(() => undefined);
  if (result === "repeat") return;
  game.members.set(message.author.id, message.member);
  if (result === "win" || result === "out") return finish(game, result, message.author.id);
  game.last = result === "hit" ? `✅ <@${message.author.id}> a găsit **${shown}**` : `❌ <@${message.author.id}> a încercat **${shown}**`;
  arm(game);
  void draw(game);
}

/** Pentru fiecare mesaj de pe server; ignoră tot ce nu ține de joc. */
export async function handleCandleMessage(message: Message): Promise<void> {
  if (message.author.bot || !message.guildId) return;
  const game = games.get(message.channelId);
  if (game) {
    game.below++;
    // Se citește când îi vine rândul: între timp se pot deschide alte litere.
    game.queue = game.queue.then(async () => {
      const guess = asCandleGuess(message.content ?? "", game.state);
      if (guess) await play(game, message, guess);
    }).catch((err: unknown) => logger.warn({ err, guildId: message.guildId }, "Candle guess failed"));
    return;
  }
  const settings = (await getConfigCached(message.guildId).catch(() => null))?.lumanare;
  if (!settings?.enabled || settings.channelId !== message.channelId || gameOn(message.channelId)) return;
  if (autoStartNow(message, "lumanare", settings)) await startCandle(message.channel, message.guildId, settings, null);
}

/** `/lumanarea` și butonul „Joacă”. */
export async function handleCandleStart(interaction: StartInteraction): Promise<void> {
  if (!interaction.guildId || !interaction.channel) return void await whisper(interaction, "Jocul se joacă pe server.");
  const config = await getConfig(interaction.guildId), settings = config.lumanare;
  if (!settings.enabled || !settings.channelId) return void await whisper(interaction, "Lumânarea nu e pornită pe acest server.");
  if (!playsHere(config, "lumanare", interaction.channelId)) return void await whisper(interaction, `Lumânarea se joacă în <#${settings.channelId}>.`);
  if (gameOn(interaction.channelId)) return void await whisper(interaction, "Se joacă deja aici! Uită-te la ultima tablă și scrie o literă.");
  await whisper(interaction, "🕯️ Aprind lumânarea…");
  const started = await startCandle(interaction.channel, interaction.guildId, settings, `<@${interaction.user.id}>`);
  if (!started) await interaction.editReply({ content: "Nu am putut porni jocul aici. Verifică dacă botul poate scrie pe canal." });
}

/** Doar pentru teste. */
export const __candleGames = () => games;
