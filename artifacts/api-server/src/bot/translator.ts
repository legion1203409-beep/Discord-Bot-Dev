import OpenAI from "openai";
import {
  ChannelType,
  Events,
  PermissionFlagsBits,
  type Client,
  type ChatInputCommandInteraction,
  type Message,
  type MessageContextMenuCommandInteraction,
} from "discord.js";
import { ensureBotStateTable } from "./db";
import { pool } from "@workspace/db";
import { logger } from "../lib/logger";

const PREFIX = "translation_channel:";
const LIMIT_PREFIX = "translation_daily_limit:";
export const MAX_TRANSLATION_INPUT_LENGTH = 4000;
const DISCORD_MESSAGE_CONTENT_LENGTH = 2000;
const USAGE_PREFIX = "translation_daily_usage:";
export const DEFAULT_DAILY_TRANSLATION_LIMIT = 500;
export const MAX_DAILY_TRANSLATION_LIMIT = 10_000;
const channels = new Map<string, string | null>();
const inFlight = new Map<string, number>();
const queues = new Map<string, Promise<void>>();
const lastTranslated = new Map<string, number>();
const lastFailureNoticeAt = new Map<string, number>();
const languages: Record<string, string> = {
  Romanian: "română", English: "engleză", French: "franceză", German: "germană", Spanish: "spaniolă",
};
const cachedAt = new Map<string, number>();
let client: OpenAI | null = null;

function utcDayInfo(now = new Date()): { day: string; resetsAt: string } {
  const day = now.toISOString().slice(0, 10);
  const reset = new Date(`${day}T00:00:00.000Z`);
  reset.setUTCDate(reset.getUTCDate() + 1);
  return { day, resetsAt: reset.toISOString() };
}

export async function getTranslationChannel(guildId: string): Promise<string | null> {
  if (channels.has(guildId) && Date.now() - (cachedAt.get(guildId) ?? 0) < 30_000) return channels.get(guildId) ?? null;
  await ensureBotStateTable();
  const result = await pool.query("SELECT value FROM bot_state WHERE key = $1", [`${PREFIX}${guildId}`]);
  const channelId = result.rows[0]?.value ?? null;
  channels.set(guildId, channelId);
  cachedAt.set(guildId, Date.now());
  return channelId;
}

export async function getTranslationUsage(guildId: string): Promise<{
  dailyLimit: number;
  usedToday: number;
  remainingToday: number;
  limitReached: boolean;
  resetsAt: string;
}> {
  await ensureBotStateTable();
  const { day, resetsAt } = utcDayInfo();
  const [limitResult, usageResult] = await Promise.all([
    pool.query("SELECT value FROM bot_state WHERE key = $1", [`${LIMIT_PREFIX}${guildId}`]),
    pool.query("SELECT value FROM bot_state WHERE key = $1", [`${USAGE_PREFIX}${guildId}`]),
  ]);
  const savedLimit = Number(limitResult.rows[0]?.value);
  const dailyLimit = Number.isInteger(savedLimit) && savedLimit >= 1 && savedLimit <= MAX_DAILY_TRANSLATION_LIMIT
    ? savedLimit
    : DEFAULT_DAILY_TRANSLATION_LIMIT;
  const [usageDay, usageCount] = String(usageResult.rows[0]?.value ?? "").split(":");
  const parsedCount = usageDay === day ? Number(usageCount) : 0;
  const usedToday = Number.isInteger(parsedCount) && parsedCount > 0 ? parsedCount : 0;
  const remainingToday = Math.max(0, dailyLimit - usedToday);
  return { dailyLimit, usedToday, remainingToday, limitReached: remainingToday === 0, resetsAt };
}

export async function saveTranslationDailyLimit(guildId: string, dailyLimit: number): Promise<void> {
  if (!Number.isInteger(dailyLimit) || dailyLimit < 1 || dailyLimit > MAX_DAILY_TRANSLATION_LIMIT) {
    throw new Error(`Limita zilnică trebuie să fie între 1 și ${MAX_DAILY_TRANSLATION_LIMIT}.`);
  }
  await ensureBotStateTable();
  await pool.query(`INSERT INTO bot_state (key,value,updated_at) VALUES ($1,$2,now())
    ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value, updated_at=now()`, [
    `${LIMIT_PREFIX}${guildId}`, String(dailyLimit),
  ]);
}

/**
 * Atomically reserves one translation request before calling the AI service.
 * Failed requests count too, providing a conservative ceiling on paid usage.
 */
export async function reserveTranslationUsage(guildId: string): Promise<boolean> {
  const usage = await getTranslationUsage(guildId);
  if (usage.limitReached) return false;
  const { day } = utcDayInfo();
  await ensureBotStateTable();
  const result = await pool.query(
    `INSERT INTO bot_state (key,value,updated_at) VALUES ($1,$2,now())
     ON CONFLICT(key) DO UPDATE
       SET value = CASE
         WHEN split_part(bot_state.value, ':', 1) = $3
           THEN $3 || ':' || (split_part(bot_state.value, ':', 2)::int + 1)::text
         ELSE $2
       END,
       updated_at = now()
     WHERE split_part(bot_state.value, ':', 1) <> $3
        OR split_part(bot_state.value, ':', 2)::int < $4
     RETURNING value`,
    [`${USAGE_PREFIX}${guildId}`, `${day}:1`, day, usage.dailyLimit],
  );
  return result.rows.length > 0;
}

export async function saveTranslationChannel(guildId: string, channelId: string | null): Promise<void> {
  await ensureBotStateTable();
  if (channelId) {
    await pool.query(`INSERT INTO bot_state (key,value,updated_at) VALUES ($1,$2,now())
      ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value, updated_at=now()`, [`${PREFIX}${guildId}`, channelId]);
  } else {
    await pool.query("DELETE FROM bot_state WHERE key = $1", [`${PREFIX}${guildId}`]);
  }
  channels.set(guildId, channelId);
  cachedAt.set(guildId, Date.now());
}

export async function translateText(text: string, targetLanguage: string): Promise<string> {
  if (text.length > MAX_TRANSLATION_INPUT_LENGTH) {
    throw new Error(`Textul depășește limita de ${MAX_TRANSLATION_INPUT_LENGTH.toLocaleString("ro-RO")} de caractere.`);
  }
  if (!process.env.AI_INTEGRATIONS_OPENAI_BASE_URL || !process.env.AI_INTEGRATIONS_OPENAI_API_KEY) {
    throw new Error("Traducerea AI nu este configurată.");
  }
  const language = languages[targetLanguage];
  if (!language) throw new Error("Limba aleasă nu este acceptată.");
  client ??= new OpenAI({
    apiKey: process.env.AI_INTEGRATIONS_OPENAI_API_KEY,
    baseURL: process.env.AI_INTEGRATIONS_OPENAI_BASE_URL,
    timeout: 45_000,
    maxRetries: 0,
  });
  const response = await client.chat.completions.create({
    model: "gpt-5.4-mini",
    max_completion_tokens: 8192,
    messages: [
      { role: "system", content: `Tradu textul în ${language}. Păstrează sensul, formatul, linkurile și mențiunile. Răspunde doar cu traducerea, fără explicații.` },
      { role: "user", content: text },
    ],
  });
  const choice = response.choices[0];
  if (choice?.finish_reason === "length") throw new Error("Traducerea a depășit limita de generare. Încearcă un mesaj mai scurt.");
  const output = choice?.message.content?.trim();
  if (!output) throw new Error("Nu s-a primit traducerea. Încearcă din nou.");
  return output;
}

export function splitDiscordTranslation(text: string, maxLength = DISCORD_MESSAGE_CONTENT_LENGTH): string[] {
  if (!Number.isInteger(maxLength) || maxLength < 2) {
    throw new Error("Limita mesajului Discord trebuie să fie un număr întreg de cel puțin 2.");
  }

  const translation = text.trim();
  const chunks: string[] = [];
  let start = 0;

  while (start < translation.length) {
    let end = Math.min(start + maxLength, translation.length);
    if (end < translation.length) {
      const preferredStart = start + Math.floor(maxLength * 0.6);
      const lineBreak = translation.lastIndexOf("\n", end - 1);
      const space = translation.lastIndexOf(" ", end - 1);
      const tab = translation.lastIndexOf("\t", end - 1);
      const boundary = Math.max(lineBreak, space, tab);
      if (boundary >= preferredStart) end = boundary + 1;

      // Do not split a surrogate pair if a long word has no whitespace.
      const beforeBoundary = translation.charCodeAt(end - 1);
      const afterBoundary = translation.charCodeAt(end);
      if (beforeBoundary >= 0xd800 && beforeBoundary <= 0xdbff &&
          afterBoundary >= 0xdc00 && afterBoundary <= 0xdfff) {
        end -= 1;
      }
    }

    chunks.push(translation.slice(start, end));
    start = end;
  }

  return chunks;
}

function publicTranslationPayload(chunk: string) {
  return { content: chunk, allowedMentions: { parse: [] as const } };
}

async function sendInteractionTranslation(
  interaction: ChatInputCommandInteraction | MessageContextMenuCommandInteraction,
  translation: string,
): Promise<void> {
  const [first, ...remaining] = splitDiscordTranslation(translation);
  if (!first) throw new Error("Nu s-a primit traducerea.");
  await interaction.editReply(publicTranslationPayload(first));
  for (const chunk of remaining) {
    await interaction.followUp(publicTranslationPayload(chunk));
  }
}

export async function handleTranslateCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  const text = interaction.options.getString("text", true);
  const targetLanguage = interaction.options.getString("limba", true);
  await interaction.deferReply();
  let translated: string;
  try {
    if (!interaction.guildId || !(await reserveTranslationUsage(interaction.guildId))) {
      await interaction.editReply("Traducerea automată este oprită pentru astăzi: limita zilnică a serverului a fost atinsă. Se resetează la miezul nopții UTC.");
      return;
    }
    translated = await translateText(text, targetLanguage);
  } catch (err) {
    logger.warn({ err, guildId: interaction.guildId, userId: interaction.user.id }, "Manual Discord translation failed");
    await interaction.editReply("Traducerea nu a reușit acum. Încearcă din nou.");
    return;
  }

  await sendInteractionTranslation(interaction, translated);
}

export async function handleTranslateMessageContext(interaction: MessageContextMenuCommandInteraction): Promise<void> {
  const text = interaction.targetMessage.content.trim();
  if (!text) {
    await interaction.reply({
      content: "Mesajul selectat nu conține text pe care să-l pot traduce.",
    });
    return;
  }
  if (text.length > MAX_TRANSLATION_INPUT_LENGTH) {
    await interaction.reply({
      content: `Mesajul depășește limita de ${MAX_TRANSLATION_INPUT_LENGTH.toLocaleString("ro-RO")} de caractere pentru traducere.`,
    });
    return;
  }

  await interaction.deferReply();
  try {
    if (!interaction.guildId || !(await reserveTranslationUsage(interaction.guildId))) {
      await interaction.editReply("Traducerea este oprită pentru astăzi: limita zilnică a serverului a fost atinsă. Se resetează la miezul nopții UTC.");
      return;
    }
    const translated = await translateText(text, "Romanian");
    await sendInteractionTranslation(interaction, translated);
  } catch (err) {
    logger.warn(
      { err, guildId: interaction.guildId, userId: interaction.user.id, messageId: interaction.targetMessage.id },
      "Discord message-context translation failed",
    );
    await interaction.editReply("Traducerea nu a reușit acum. Încearcă din nou.");
  }
}

export async function handleTranslationConfigCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guildId) {
    await interaction.reply("Folosește această comandă într-un server Discord.");
    return;
  }
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
    await interaction.reply("Doar administratorii pot configura traducerea automată.");
    return;
  }

  if (interaction.options.getSubcommand() === "opreste") {
    await saveTranslationChannel(interaction.guildId, null);
    await interaction.reply("Traducerea automată a fost oprită pentru acest server.");
    return;
  }

  const channel = interaction.options.getChannel("canal", true);
  if (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement) {
    await interaction.reply("Alege un canal text sau un canal de anunțuri.");
    return;
  }

  await saveTranslationChannel(interaction.guildId, channel.id);
  await interaction.reply(
    `Traducerea automată în română este activată public în <#${channel.id}>. ` +
    "Mesajele membrilor vor primi traducerea ca răspuns în același canal.",
  );
}

export async function translateDiscordMessage(message: Message): Promise<void> {
  if (!message.guildId || message.author.bot || message.webhookId || !message.content.trim()) return;
  if (message.content.length > MAX_TRANSLATION_INPUT_LENGTH || /^https?:\/\/\S+$/i.test(message.content.trim())) return;
  const key = `${message.guildId}:${message.channelId}`;
  if ((inFlight.get(key) ?? 0) >= 8) return;
  inFlight.set(key, (inFlight.get(key) ?? 0) + 1);
  const previous = queues.get(key) ?? Promise.resolve();
  let matchedTranslationChannel = false;
  const next = previous.catch(() => undefined).then(async () => {
    const channelId = await getTranslationChannel(message.guildId!);
    if (!channelId || channelId !== message.channelId) return;
    matchedTranslationChannel = true;
    const wait = Math.max(0, 900 - (Date.now() - (lastTranslated.get(key) ?? 0)));
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
    if (!(await reserveTranslationUsage(message.guildId!))) return;
    lastTranslated.set(key, Date.now());
    const translated = await translateText(message.content, "Romanian");
    if (translated.toLocaleLowerCase("ro") === message.content.trim().toLocaleLowerCase("ro")) return;
    for (const chunk of splitDiscordTranslation(translated)) {
      await message.reply(publicTranslationPayload(chunk));
    }
    logger.info({
      guildId: message.guildId,
      channelId: message.channelId,
      messageId: message.id,
      inputLength: message.content.length,
      outputLength: translated.length,
    }, "Automatic message translation posted");
  }).catch(async (err) => {
    logger.warn({ err, guildId: message.guildId, channelId: message.channelId }, "Automatic message translation failed");
    if (!matchedTranslationChannel) return;
    const lastNoticeAt = lastFailureNoticeAt.get(key) ?? 0;
    if (Date.now() - lastNoticeAt < 60_000) return;
    lastFailureNoticeAt.set(key, Date.now());
    try {
      await message.reply({
        content: "⚠️ Traducerea nu a reușit acum. Încearcă din nou peste puțin timp.",
        allowedMentions: { parse: [] },
      });
    } catch (replyError) {
      logger.warn({ err: replyError, guildId: message.guildId, channelId: message.channelId }, "Could not report automatic translation failure");
    }
  }).finally(() => {
    const remaining = (inFlight.get(key) ?? 1) - 1;
    if (remaining) inFlight.set(key, remaining);
    else inFlight.delete(key);
    if (queues.get(key) === next) queues.delete(key);
  });
  queues.set(key, next);
  try {
    await next;
  } catch { /* logged in the queued operation */ }
}

/** Register the automatic translator on Discord's real message-create event. */
export function registerTranslationMessageHandler(client: Client): void {
  client.on(Events.MessageCreate, (message) => {
    void translateDiscordMessage(message);
  });
}
