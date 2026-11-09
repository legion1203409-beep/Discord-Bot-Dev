import OpenAI from "openai";
import type { Message } from "discord.js";
import { ensureBotStateTable } from "./db";
import { pool } from "@workspace/db";
import { logger } from "../lib/logger";

const PREFIX = "translation_channel:";
const channels = new Map<string, string | null>();
const inFlight = new Map<string, number>();
const queues = new Map<string, Promise<void>>();
const lastTranslated = new Map<string, number>();
const languages: Record<string, string> = {
  Romanian: "română", English: "engleză", French: "franceză", German: "germană", Spanish: "spaniolă",
};
const cachedAt = new Map<string, number>();
let client: OpenAI | null = null;

export async function getTranslationChannel(guildId: string): Promise<string | null> {
  if (channels.has(guildId) && Date.now() - (cachedAt.get(guildId) ?? 0) < 30_000) return channels.get(guildId) ?? null;
  await ensureBotStateTable();
  const result = await pool.query("SELECT value FROM bot_state WHERE key = $1", [`${PREFIX}${guildId}`]);
  const channelId = result.rows[0]?.value ?? null;
  channels.set(guildId, channelId);
  cachedAt.set(guildId, Date.now());
  return channelId;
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
  if (!process.env.AI_INTEGRATIONS_OPENAI_BASE_URL || !process.env.AI_INTEGRATIONS_OPENAI_API_KEY) {
    throw new Error("Traducerea AI nu este configurată.");
  }
  const language = languages[targetLanguage];
  if (!language) throw new Error("Limba aleasă nu este acceptată.");
  client ??= new OpenAI({
    apiKey: process.env.AI_INTEGRATIONS_OPENAI_API_KEY,
    baseURL: process.env.AI_INTEGRATIONS_OPENAI_BASE_URL,
    timeout: 20_000,
    maxRetries: 0,
  });
  const response = await client.chat.completions.create({
    model: "gpt-5-mini",
    max_completion_tokens: 1200,
    messages: [
      { role: "system", content: `Tradu textul în ${language}. Păstrează sensul, formatul, linkurile și mențiunile. Răspunde doar cu traducerea, fără explicații.` },
      { role: "user", content: text },
    ],
  });
  const output = response.choices[0]?.message.content?.trim();
  if (!output) throw new Error("Nu s-a primit traducerea. Încearcă din nou.");
  return output;
}

export async function translateDiscordMessage(message: Message): Promise<void> {
  if (!message.guildId || message.author.bot || message.webhookId || !message.content.trim()) return;
  if (message.content.length > 1800 || /^https?:\/\/\S+$/i.test(message.content.trim())) return;
  const key = `${message.guildId}:${message.channelId}`;
  if ((inFlight.get(key) ?? 0) >= 8) return;
  inFlight.set(key, (inFlight.get(key) ?? 0) + 1);
  const previous = queues.get(key) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(async () => {
    const channelId = await getTranslationChannel(message.guildId!);
    if (!channelId || channelId !== message.channelId) return;
    const wait = Math.max(0, 900 - (Date.now() - (lastTranslated.get(key) ?? 0)));
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
    lastTranslated.set(key, Date.now());
    const translated = await translateText(message.content, "Romanian");
    if (translated.toLocaleLowerCase("ro") === message.content.trim().toLocaleLowerCase("ro")) return;
    await message.reply({ content: `🇷🇴 ${translated}`, allowedMentions: { parse: [] } });
  }).catch((err) => {
    logger.warn({ err, guildId: message.guildId, channelId: message.channelId }, "Automatic message translation failed");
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
