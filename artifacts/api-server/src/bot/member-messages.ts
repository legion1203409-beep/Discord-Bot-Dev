import OpenAI from "openai";
import { resilientOpenAI } from "../lib/openai-resilient";
import { Events, type Client, type GuildMember, type TextChannel } from "discord.js";
import { getGameplayConfig } from "./gameplay-store";
import type { MemberMessageStyle } from "./gameplay-config";
import { getSeasonalAiThemeInstruction } from "./seasonal-themes";
import { logger } from "../lib/logger";

type MemberMessageEvent = "welcome" | "leave";
type MemberMessageMember = Pick<GuildMember, "id" | "guild"> & {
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

function fallbackWelcomeMessage(style: MemberMessageStyle): string {
  switch (style) {
    case "medieval":
      return "Bine ai venit în Regat, călătorule! Ne bucurăm că ai ajuns.";
    case "fantasy":
      return "Bine ai venit, aventurierule! O nouă poveste începe aici.";
    case "sci_fi":
      return "Bine ai venit la bord! Ne bucurăm că te-ai alăturat echipajului.";
    case "humorous":
      return "Bine ai venit! Am ascuns fursecurile, dar ne bucurăm că ai venit.";
    case "normal":
    case "custom":
      return "Bine ai venit pe server! Ne bucurăm că ești aici.";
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

export async function sendAiMemberMessage(member: MemberMessageMember, event: MemberMessageEvent): Promise<boolean> {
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

  let generatedMessage: string;
  let usedFallback = false;
  try {
    generatedMessage = await generateMemberMessage(event, config.style, config.customStyle);
  } catch (err) {
    if (event !== "welcome") throw err;
    usedFallback = true;
    generatedMessage = fallbackWelcomeMessage(config.style);
    logger.warn(
      { err, event, guildId: member.guild.id, userId: member.id },
      "AI member message generation failed; sending a fallback message",
    );
  }
  const content = `<@${member.id}> ${generatedMessage}`.slice(0, 2_000);
  await (fetchedChannel as TextChannel).send({
    content,
    allowedMentions: { parse: [], users: [member.id] },
  });
  logger.info(
    { event, guildId: member.guild.id, channelId: config.channelId, usedFallback },
    "Member message posted",
  );
  return true;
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
