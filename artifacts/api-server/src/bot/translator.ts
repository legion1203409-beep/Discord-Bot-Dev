import OpenAI from "openai";
import {
  AttachmentBuilder,
  ChannelType,
  EmbedBuilder,
  PermissionFlagsBits,
  type ChatInputCommandInteraction,
  type Message,
  type MessageContextMenuCommandInteraction,
} from "discord.js";
import { ensureBotStateTable } from "./db";
import { pool } from "@workspace/db";
import { logger } from "../lib/logger";

const PREFIX = "translation_channel:";
export const MAX_TRANSLATION_INPUT_LENGTH = 4000;
const DISCORD_MESSAGE_CONTENT_LENGTH = 2000;
const DISCORD_EMBED_DESCRIPTION_LENGTH = 4096;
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
    model: "gpt-4o-mini",
    max_tokens: 2500,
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

function publicTranslationPayload(text: string, title: string) {
  const translation = text.trim();
  const heading = `🌐 **${title}:**\n`;
  const allowedMentions = { parse: [] as const };

  if (`${heading}${translation}`.length <= DISCORD_MESSAGE_CONTENT_LENGTH) {
    return { content: `${heading}${translation}`, allowedMentions };
  }
  if (translation.length <= DISCORD_EMBED_DESCRIPTION_LENGTH) {
    return {
      embeds: [new EmbedBuilder().setTitle(title).setDescription(translation)],
      allowedMentions,
    };
  }
  return {
    content: `🌐 **${title}** — traducerea completă este atașată.`,
    files: [new AttachmentBuilder(Buffer.from(translation, "utf8"), { name: "traducere.txt" })],
    allowedMentions,
  };
}

export async function handleTranslateCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  const text = interaction.options.getString("text", true);
  const targetLanguage = interaction.options.getString("limba", true);
  await interaction.deferReply();
  let translated: string;
  try {
    translated = await translateText(text, targetLanguage);
  } catch (err) {
    logger.warn({ err, guildId: interaction.guildId, userId: interaction.user.id }, "Manual Discord translation failed");
    await interaction.editReply("Traducerea nu a reușit acum. Încearcă din nou.");
    return;
  }

  const language = languages[targetLanguage] ?? targetLanguage;
  await interaction.editReply(publicTranslationPayload(translated, `Traducere în ${language}`));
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
    const translated = await translateText(text, "Romanian");
    await interaction.editReply(publicTranslationPayload(translated, "Traducere în română"));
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
    lastTranslated.set(key, Date.now());
    const translated = await translateText(message.content, "Romanian");
    if (translated.toLocaleLowerCase("ro") === message.content.trim().toLocaleLowerCase("ro")) return;
    await message.reply(publicTranslationPayload(translated, "Traducere în română"));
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
