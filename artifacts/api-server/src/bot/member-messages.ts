import OpenAI from "openai";
import { resilientOpenAI } from "../lib/openai-resilient";
import { Events, MessageType, type Client, type GuildMember, type Message, type TextChannel } from "discord.js";
import { pool } from "@workspace/db";
import { addCard, avatarOf, canAttach, gateLook, renderCard, type CardFile } from "./cards";
import { getGameplayConfig } from "./gameplay-store";
import type { MemberMessageStyle } from "./gameplay-config";
import { getSeasonalAiThemeInstruction } from "./seasonal-themes";
import { noteMapBoost } from "./kingdom-map";
import { logger } from "../lib/logger";

type MemberMessageEvent = "welcome" | "leave";
type MemberMessageMember = Pick<GuildMember, "id" | "guild"> & Partial<Pick<GuildMember, "displayName" | "joinedTimestamp" | "displayAvatarURL">> & {
  user: Pick<GuildMember["user"], "bot">;
};

const STYLE_INSTRUCTIONS: Record<Exclude<MemberMessageStyle, "custom">, string> = {
  medieval: "ton medieval, ca un vestitor dintr-un regat vechi, dar clar și prietenos",
  normal: "ton natural, modern și prietenos",
  fantasy: "ton de poveste fantasy, cu magie și aventură, fără limbaj greu de înțeles",
  sci_fi: "ton futurist, de science-fiction, prietenos și ușor de înțeles",
  humorous: "ton amuzant și binevoitor, fără sarcasm răutăcios sau jigniri",
};

let openAiClient: OpenAI | null = null;

export function resolveMemberMessageOpenAIConfig(
  env: {
    AI_INTEGRATIONS_OPENAI_API_KEY?: string;
    AI_INTEGRATIONS_OPENAI_BASE_URL?: string;
    OPENAI_API_KEY?: string;
  } = process.env,
): { apiKey: string; baseURL?: string } | null {
  const integrationApiKey = env.AI_INTEGRATIONS_OPENAI_API_KEY?.trim();
  const integrationBaseURL = env.AI_INTEGRATIONS_OPENAI_BASE_URL?.trim();
  if (integrationApiKey && integrationBaseURL) {
    return { apiKey: integrationApiKey, baseURL: integrationBaseURL };
  }

  const directApiKey = env.OPENAI_API_KEY?.trim();
  return directApiKey ? { apiKey: directApiKey } : null;
}

let cachedOpenAiConfigKey: string | null = null;

function getOpenAiClient(): OpenAI {
  const config = resolveMemberMessageOpenAIConfig();
  if (!config) {
    throw new Error("Integrarea OpenAI Replit sau OPENAI_API_KEY nu este configurată pentru mesajele membrilor.");
  }

  const configKey = `${config.baseURL ?? ""}\n${config.apiKey}`;
  if (!openAiClient || cachedOpenAiConfigKey !== configKey) {
    openAiClient = resilientOpenAI() ?? new OpenAI(config);
    cachedOpenAiConfigKey = configKey;
  }
  return openAiClient;
}

export function buildMemberMessagePrompt(
  event: MemberMessageEvent,
  style: MemberMessageStyle,
  customStyle: string,
  date = new Date(),
): string {
  const occasion = event === "welcome"
    ? "Scrie un mesaj de bun venit pentru o persoană care tocmai a intrat pe server."
    : "Scrie un mesaj politicos de rămas-bun pentru o persoană care a părăsit serverul.";
  const styleInstruction = style === "custom"
    ? customStyle.trim() || STYLE_INSTRUCTIONS.normal
    : STYLE_INSTRUCTIONS[style];
  const seasonalInstruction = getSeasonalAiThemeInstruction(date);

  return [
    "Ești autorul mesajelor unei comunități Discord.",
    occasion,
    `Scrie în limba română, într-un ton ${styleInstruction}.`,
    ...(seasonalInstruction ? [seasonalInstruction] : []),
    "Generează un text nou, natural, de una sau două propoziții scurte, maximum 240 de caractere.",
    "Nu scrie nume de utilizatori, mențiuni, ID-uri, @everyone sau @here; botul adaugă separat mențiunea persoanei.",
    "Nu include instrucțiuni, explicații, ghilimele sau text în afara mesajului.",
  ].join(" ");
}

function cleanGeneratedText(value: string): string {
  return value
    .replace(/<@!?\d+>|<@&\d+>|<#\d+>/g, "")
    .replace(/@(?:everyone|here)/gi, "")
    .trim()
    .slice(0, 1_800);
}

const FALLBACK: Record<MemberMessageEvent, Record<MemberMessageStyle, string>> = {
  welcome: {
    medieval: "Bine ai venit în Regat, călătorule! Ne bucurăm că ai ajuns.",
    fantasy: "Bine ai venit, aventurierule! O nouă poveste începe aici.",
    sci_fi: "Bine ai venit la bord! Ne bucurăm că te-ai alăturat echipajului.",
    humorous: "Bine ai venit! Am ascuns fursecurile, dar ne bucurăm că ai venit.",
    normal: "Bine ai venit pe server! Ne bucurăm că ești aici.",
    custom: "Bine ai venit pe server! Ne bucurăm că ești aici.",
  },
  leave: {
    medieval: "Drum bun, călătorule! Porțile regatului îți rămân deschise.",
    fantasy: "Drum bun, aventurierule! Povestea ta merge mai departe.",
    sci_fi: "Drum bun printre stele! Locul tău la bord rămâne liber.",
    humorous: "Drum bun! Îți păstrăm o fursecă, dar nu promitem cât.",
    normal: "Drum bun! Ne bucurăm că ai fost aici.",
    custom: "Drum bun! Ne bucurăm că ai fost aici.",
  },
};

/** Cel mult atât așteaptă mesajul după text; clientul OpenAI nu are limită după ce a început răspunsul. */
const TEXT_WAIT_MS = 20_000;
function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error(`Fără răspuns după ${ms / 1_000} secunde`)), ms); });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/** Textul de la AI; dacă nu vine, cel gata scris, ca mesajul să plece oricum. */
async function memberText(guildId: string, userId: string, event: MemberMessageEvent, style: MemberMessageStyle, customStyle: string, waitMs = TEXT_WAIT_MS): Promise<{ text: string; usedFallback: boolean }> {
  try {
    return { text: await within(generateMemberMessage(event, style, customStyle), waitMs), usedFallback: false };
  } catch (err) {
    logger.warn({ err, event, guildId, userId }, "AI member message generation failed; sending a fallback message");
    return { text: FALLBACK[event][style], usedFallback: true };
  }
}

async function generateMemberMessage(event: MemberMessageEvent, style: MemberMessageStyle, customStyle: string): Promise<string> {
  const response = await getOpenAiClient().chat.completions.create(
    {
      model: process.env.ORACLE_AI_MODEL?.trim() || "gpt-5.4-mini",
      max_completion_tokens: 8_192,
      messages: [{ role: "system", content: buildMemberMessagePrompt(event, style, customStyle) }],
    },
    { timeout: 15_000, maxRetries: 1 },
  );
  const message = response.choices[0]?.message?.content;
  const cleaned = typeof message === "string" ? cleanGeneratedText(message) : "";
  if (!cleaned) throw new Error("Modelul AI a returnat un mesaj gol pentru anunțul de membru.");
  return cleaned;
}

const plural = (value: number, one: string, many: string) => (value === 1 ? one : `${value} ${value % 100 >= 20 || value % 100 === 0 ? "de " : ""}${many}`);

/** „3 luni”, „12 zile”; null dacă nu știm când a intrat. */
export function stayedFor(joinedAt: number | null | undefined, now = Date.now()): string | null {
  if (!joinedAt || joinedAt > now) return null;
  const days = Math.floor((now - joinedAt) / 86_400_000);
  if (days >= 365) return plural(Math.floor(days / 365), "un an", "ani");
  if (days >= 30) return plural(Math.floor(days / 30), "o lună", "luni");
  if (days >= 1) return plural(days, "o zi", "zile");
  const hours = Math.floor((now - joinedAt) / 3_600_000);
  return hours ? plural(hours, "o oră", "ore") : "mai puțin de o oră";
}

/**
 * Cine l-a invitat. Urmărirea invitațiilor scrie intrarea cu o clipă mai târziu
 * decât vine evenimentul, deci mai întrebăm de câteva ori; fără răspuns, cardul
 * apare fără nume.
 */
export async function inviterOf(member: MemberMessageMember, tries = 4): Promise<string | null> {
  for (let attempt = 0; attempt < tries; attempt++) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, 1_200));
    const { rows } = await pool.query<{ invite_code: string | null; label: string | null; inviter_id: string | null; inviter_name: string | null }>(
      `SELECT j.invite_code, l.label, l.inviter_id, l.inviter_name FROM discord_invite_joins j
       LEFT JOIN discord_invite_links l ON l.guild_id = j.guild_id AND l.invite_code = j.invite_code
       WHERE j.guild_id = $1 AND j.user_id = $2 AND j.joined_at > now() - interval '2 minutes' ORDER BY j.joined_at DESC LIMIT 1`,
      [member.guild.id, member.id],
    );
    const row = rows[0];
    if (!row) continue;
    // Pentru un link cu nume (un partener, TikTok) contează numele lui, nu cine l-a făcut.
    if (row.label) return `A venit prin ${row.label}`;
    const inviter = (row.inviter_id ? member.guild.members.cache.get(row.inviter_id)?.displayName : null) ?? row.inviter_name;
    return inviter ? `Invitat de ${inviter}` : null;
  }
  return null;
}

async function memberCard(member: MemberMessageMember, event: MemberMessageEvent): Promise<CardFile | null> {
  const name = member.displayName ?? "Un membru";
  const avatar = await avatarOf(member as GuildMember);
  if (event === "leave") return renderCard({ kind: "leave", name, stayed: stayedFor(member.joinedTimestamp), avatar }, member.guild.id);
  const inviter = await inviterOf(member).catch(() => null);
  return renderCard({ kind: "welcome", name, avatar, number: member.guild.memberCount, server: member.guild.name, inviter }, member.guild.id);
}

/** Câte boost-uri cere nivelul următor; null când e deja ultimul. */
export function nextBoostGoal(count: number): { tier: number; next: number | null } {
  const levels = [2, 7, 14];
  const tier = levels.filter((level) => count >= level).length;
  return { tier, next: levels[tier] ?? null };
}

const lastBoost = new Map<string, number>();

/** Mulțumirea pentru boost. Același boost poate veni pe două căi, deci îl anunțăm o dată. */
export async function sendBoostThanks(member: GuildMember, now = Date.now(), settleMs = 3_000): Promise<boolean> {
  const config = getGameplayConfig(member.guild.id).memberMessages;
  const channelId = config.boostChannelId || config.channelId;
  if (!config.boostEnabled || !channelId || member.user.bot) return false;
  const key = `${member.guild.id}:${member.id}`;
  if (now - (lastBoost.get(key) ?? 0) < 60_000) return false;
  if (lastBoost.size > 500) lastBoost.clear();
  lastBoost.set(key, now);
  const channel = await member.guild.channels.fetch(channelId);
  if (!channel?.isTextBased() || !("send" in channel)) throw new Error(`Canalul pentru boost nu este accesibil: ${channelId}`);
  // Totalul serverului ajunge puțin după anunțul boostului.
  await new Promise((resolve) => setTimeout(resolve, settleMs));
  const count = Math.max(1, member.guild.premiumSubscriptionCount ?? 1);
  const card = config.cards && canAttach(channel)
    ? await renderCard({ kind: "boost", name: member.displayName, count, ...nextBoostGoal(count), look: gateLook(), avatar: await avatarOf(member) }, member.guild.id) : null;
  await (channel as TextChannel).send({
    content: `💎 <@${member.id}> a dat boost serverului! Îți mulțumim din suflet.`,
    ...(card ? { files: [card] } : {}), allowedMentions: { parse: [], users: [member.id] },
  });
  return true;
}

const BOOST_MESSAGES = new Set<MessageType>([MessageType.GuildBoost, MessageType.GuildBoostTier1, MessageType.GuildBoostTier2, MessageType.GuildBoostTier3]);

export function registerBoostThanks(client: Pick<Client, "on">): void {
  const thank = (member: GuildMember | null) => {
    if (member) noteMapBoost(member.guild.id);
    if (member) void sendBoostThanks(member).catch((err) => logger.warn({ err, guildId: member.guild.id, userId: member.id }, "Boost thanks could not be sent"));
  };
  // Mesajul Discord prinde fiecare boost, dar poate fi oprit din setările serverului;
  // schimbarea membrului prinde mereu, însă doar primul boost.
  client.on(Events.MessageCreate, (message: Message) => { if (BOOST_MESSAGES.has(message.type)) thank(message.member); });
  client.on(Events.GuildMemberUpdate, (before, after) => { if (!before.partial && !before.premiumSince && after.premiumSince) thank(after); });
}

export async function sendAiMemberMessage(member: MemberMessageMember, event: MemberMessageEvent, waitMs = TEXT_WAIT_MS): Promise<boolean> {
  if (member.user.bot) return false;

  const config = getGameplayConfig(member.guild.id).memberMessages;
  const enabled = event === "welcome" ? config.welcomeEnabled : config.leaveEnabled;
  if (!enabled) {
    logger.debug({ event, guildId: member.guild.id }, "Member message skipped because it is disabled");
    return false;
  }
  if (!config.channelId) throw new Error("Canalul pentru mesajele de membri nu este configurat.");

  const fetchedChannel = await member.guild.channels.fetch(config.channelId);
  if (!fetchedChannel?.isTextBased() || !("send" in fetchedChannel)) {
    throw new Error(`Canalul configurat pentru mesajele de membri nu este accesibil: ${config.channelId}`);
  }

  // Poza se desenează cât scrie AI-ul, dar mesajul nu o așteaptă: intră în el când e gata.
  const card = config.cards && canAttach(fetchedChannel)
    ? memberCard(member, event).catch((err: unknown) => { logger.warn({ err, event, guildId: member.guild.id }, "Member card failed"); return null; })
    : null;
  const { text, usedFallback } = await memberText(member.guild.id, member.id, event, config.style, config.customStyle, waitMs);
  const sent = await (fetchedChannel as TextChannel).send({
    content: `<@${member.id}> ${text}`.slice(0, 2_000),
    allowedMentions: { parse: [], users: [member.id] },
  });
  if (card) addCard(sent, async () => {
    const file = await card;
    if (!file) logger.warn({ event, guildId: member.guild.id }, "Member card is missing from its message");
    return file;
  });
  logger.info(
    { event, guildId: member.guild.id, channelId: config.channelId, usedFallback },
    "Member message posted",
  );
  return true;
}

/** Proba din panou: face textul și poza ca la o intrare sau ieșire adevărată, fără să trimită nimic. */
export async function tryMemberMessage(member: MemberMessageMember, event: MemberMessageEvent) {
  const config = getGameplayConfig(member.guild.id).memberMessages, start = Date.now();
  const took = async <T>(work: Promise<T>) => ({ value: await work, ms: Date.now() - start });
  const [text, card] = await Promise.all([
    took(memberText(member.guild.id, member.id, event, config.style, config.customStyle)),
    took(within(memberCard(member, event), 90_000).catch(() => null)),
  ]);
  return { text: text.value.text, usedFallback: text.value.usedFallback, textMs: text.ms, cardBytes: card.value?.attachment.length ?? 0, cardMs: card.ms };
}

export function registerMemberWelcomeHandler(client: Pick<Client, "on">): void {
  client.on(Events.GuildMemberAdd, (member) => {
    void sendAiMemberMessage(member, "welcome").catch((err) =>
      logger.warn({ err, guildId: member.guild.id, userId: member.id }, "AI welcome message could not be sent"),
    );
  });
}

export function registerMemberLeaveHandler(client: Pick<Client, "on">): void {
  client.on(Events.GuildMemberRemove, (member) => {
    void sendAiMemberMessage(member, "leave").catch((err) =>
      logger.warn({ err, guildId: member.guild.id, userId: member.id }, "AI departure message could not be sent"),
    );
  });
}
