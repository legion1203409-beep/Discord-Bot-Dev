import { HALL_FILE, componentIds, editPanel, panelPrint } from "./panel-view";
import { scenePanel } from "./ticket-panel-view";
import { hallColor } from "./card-theme";
import { CRIMSON, DARK_CRIMSON, GOLD } from "./brand";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  ModalBuilder,
  ModalSubmitInteraction,
  PermissionFlagsBits,
  RoleSelectMenuBuilder,
  type RoleSelectMenuInteraction,
  StringSelectMenuInteraction,
  TextInputBuilder,
  TextInputStyle,
  type GuildMember,
  type Message,
} from "discord.js";
import { randomUUID } from "node:crypto";
import { handleWebAppealButton, handleWebAppealModal } from "../moderation/appeals-ui";
import { logger } from "../lib/logger";
import { alliancePost, allianceCardText, allianceHall, pingByDefault, usesAllianceCard, type AlliancePostInput } from "./alliance-post";
import { checkAllianceRules } from "./alliance-rules";
import { loadAllianceRecruitmentText, saveTicketConfig } from "./db";
import { moderationStore } from "../moderation/store";
import { IMG } from "./assets";
import {
  claimTicketAlliancePublication,
  finishTicketAlliancePublication,
  updateTicketAllianceMessage,
  loadTicketProgress,
  loadTicketProgressForChannel,
  rejectTicketAlliance,
  releaseTicketAlliancePublication,
  saveTicketProgress,
  type TicketProgressRecord,
} from "./db";
import { addCard, type CardFile, type TicketVerdict } from "./cards";
import type { OracleTicketKind } from "./oracle-chat";
import { handleStaffTestButton, handleStaffTestModal, startStaffTest } from "./staff-test";
import { DEFAULT_TICKET_CONFIG, getTicketConfig, setTicketConfig, type TicketFlowConfig } from "./ticket-config";
import { giveAcceptRoles } from "./accept-roles";
import { canAnalyzeMembers, memberAnalysisEmbedFor } from "./member-analysis";
import { OLD_TICKET_LOBBY_TOPIC, TICKET_LOBBY_TOPIC, botTicketOpener, isTicketLobby, ownedTicketTopic, privateTicketName, privateTicketOverwrites, seenByEveryone, ticketOwnerFromTopic } from "./ticket-lobby";

const TICKET_COLORS: Record<OracleTicketKind, number> = {
  staff: CRIMSON,
  partnership: GOLD,
  help_report: 0xd66a4d,
  appeal: DARK_CRIMSON,
};

const TICKET_LABELS: Record<OracleTicketKind, string> = {
  staff: "Aplicare Staff",
  partnership: "Propunere de Parteneriat",
  help_report: "Ajutor / Raportare",
  appeal: "Contestație sancțiune",
};

const TICKET_ICONS: Record<OracleTicketKind, string> = {
  staff: "🛡️",
  partnership: "🤝",
  help_report: "🕯️",
  appeal: "⚖️",
};

const TICKET_SEAL = IMG.ticketSeal;
export const STAFF_REVIEW_ROLE_ID = DEFAULT_TICKET_CONFIG.staffReviewRoleId;
/** The historical alliance destination, valid only in its owning guild. */
export const ALLIANCE_PUBLIC_CHANNEL_ID = DEFAULT_TICKET_CONFIG.alliancePublicChannelId;
const ALLIANCE_OWNER_GUILD_ID = DEFAULT_TICKET_CONFIG.allianceOwnerGuildId;
export const INCOMPLETE_TICKET_TIMEOUT_MS = DEFAULT_TICKET_CONFIG.incompleteTimeoutMinutes * 60 * 1000;
export const INCOMPLETE_TICKET_FIRST_WARNING_AFTER_MS = DEFAULT_TICKET_CONFIG.firstWarningMinutes * 60 * 1000;
export const INCOMPLETE_TICKET_SECOND_WARNING_AFTER_MS = DEFAULT_TICKET_CONFIG.secondWarningMinutes * 60 * 1000;
/** Backwards-compatible alias for the first warning threshold. */
export const INCOMPLETE_TICKET_WARNING_AFTER_MS = INCOMPLETE_TICKET_FIRST_WARNING_AFTER_MS;
const REGAT_RECRUITMENT_GIF_URL =
  "https://media.discordapp.net/attachments/1477699914732404977/1477704399936688212/standard.gif?ex=6a45e937&is=6a4497b7&hm=f9c71749fd5197b10bcdb4d367da427d7e2e58283087d29907d73fc8d12015b0";
const REGAT_INVITE_URL = "https://discord.gg/regatulcenusii";
const REGATUL_CENUSII_DESCRIPTION =
  "Regatul Cenușii este o comunitate Discord dark-fantasy, cu moderare, tichete, verificarea membrilor și statistici de activitate.";

function publicTicketImageUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw)) return raw;
  const domain = (process.env.REPLIT_DOMAINS ?? process.env.REPLIT_DEV_DOMAIN ?? "")
    .split(",")[0]?.trim();
  return domain && raw.startsWith("/") ? `https://${domain}${raw}` : null;
}

function setTicketImage(embed: EmbedBuilder, raw: string | undefined): void {
  const imageUrl = publicTicketImageUrl(raw);
  if (imageUrl) embed.setImage(imageUrl);
}

function setTicketMedia(
  embed: EmbedBuilder,
  imageUrl: string | undefined,
  thumbnailUrl: string | undefined,
): void {
  setTicketImage(embed, imageUrl);
  const publicThumbnailUrl = publicTicketImageUrl(thumbnailUrl);
  if (publicThumbnailUrl) embed.setThumbnail(publicThumbnailUrl);
}

type RoleMembership = {
  roles:
    | readonly string[]
    | {
        cache: {
          has(roleId: string): boolean;
        };
      };
};

export function memberHasStaffReviewRole(
  member: RoleMembership | null | undefined,
  roleId = STAFF_REVIEW_ROLE_ID,
): boolean {
  if (!member) return false;
  return "cache" in member.roles
    ? member.roles.cache.has(roleId)
    : member.roles.includes(roleId);
}

const postedTicketPanels = new Set<string>();
const ticketPanelLocks = new Map<string, Promise<boolean>>();
const ticketDeletionTimers = new Map<string, ReturnType<typeof setTimeout>>();
const ticketWarningTimers = new Map<string, ReturnType<typeof setTimeout>[]>();
type TicketProgressState = TicketProgressRecord;
const ticketProgress = new Map<string, TicketProgressState>();

const DISCORD_SHORT_INPUT_MAX_LENGTH = 200;
const DISCORD_PARAGRAPH_INPUT_MAX_LENGTH = 900;
/** Descrierea serverului la parteneriate poate fi mai lungă: încape în anunț (max 4000) și pe site. */
const PARTNERSHIP_DESCRIPTION_MAX_LENGTH = 4_000; // cât permite Discord într-o căsuță de formular
/** Cât scrie cel care cere alianța: destul ca anunțul să nu fie gol, dar să încapă mereu în cardul 3D. Staff-ul poate modifica liber. */
const PARTNER_DESCRIPTION = { min: 200, max: 1_500, text: "Între 200 și 1.500 de caractere." };
const isPartnerDescription = (kind: OracleTicketKind, question: TicketQuestion) =>
  kind === "partnership" && Boolean(question.multiline) && (question.key === "description" || /descrier/i.test(question.label));
const DISCORD_MODAL_PLACEHOLDER_MAX_LENGTH = 100;
const DISCORD_MODAL_LABEL_MAX_LENGTH = 45;
const DISCORD_MESSAGE_MAX_LENGTH = 2000;

const TICKET_PANEL_TITLES: Record<OracleTicketKind, string> = {
  staff: "🛡️ Contract de Staff · Deschide aplicația",
  partnership: "🤝 Contract de Parteneriat · Deschide propunerea",
  help_report: "🕯️ Solicitare pentru Staff · Deschide sesizarea",
  appeal: "⚖️ Contestație sancțiune · Deschide cererea",
};

const TICKET_STATUS_LABELS: Record<
  "completed" | "rejected",
  string
> = {
  completed: "✅ Contract închis · complet",
  rejected: "⛔ Contract închis · respins",
};

function ticketProgressKey(channelId: string, applicantId: string): string {
  return `${channelId}:${applicantId}`;
}

type TicketQuestion = {
  key: string;
  label: string;
  description: string;
  placeholder: string;
  multiline?: boolean;
  required?: boolean;
  imageUrl?: string;
  thumbnailUrl?: string;
};

const TICKET_QUESTIONS: Record<OracleTicketKind, TicketQuestion[]> = {
  staff: [
    {
      key: "name",
      label: "1. Nume",
      description: "Care este numele tău?",
      placeholder: "Ex.: Andrei",
    },
    {
      key: "age",
      label: "2. Vârstă",
      description: "Ce vârstă ai?",
      placeholder: "Ex.: 21",
    },
    {
      key: "moderation",
      label: "3. Experiență în moderare",
      description: "Ai experiență în moderare?",
      placeholder: "Unde ai mai moderat și ce ai învățat?",
      multiline: true,
    },
    {
      key: "availability",
      label: "4. Timp disponibil",
      description: "Cât timp poți dedica serverului?",
      placeholder: "Ex.: 1–2 ore pe zi",
    },
    {
      key: "motivation",
      label: "5. De ce dorești rolul?",
      description: "De ce dorești rolul de staff?",
      placeholder: "Ce te motivează să ajuți Regatul?",
      multiline: true,
    },
    {
      key: "conflict",
      label: "6. Conflict între membri",
      description: "Cum ai rezolva un conflict între membri?",
      placeholder: "Descrie pașii pe care i-ai urma.",
      multiline: true,
    },
    {
      key: "improvements",
      label: "7. Îmbunătățiri pentru server",
      description: "Ce ai îmbunătăți pe server?",
      placeholder: "Propune una sau mai multe îmbunătățiri.",
      multiline: true,
    },
    {
      key: "server_tag",
      label: "8. Tag-ul serverului",
      description: "Accepți să porți tag-ul serverului?",
      placeholder: "Răspunde clar cu Da sau Nu.",
    },
  ],
  partnership: [
    {
      key: "server_name",
      label: "1. Numele serverului",
      description: "Cum se numește serverul vostru?",
      placeholder: "Ex.: Regatul Umbrelor",
    },
    {
      key: "representative",
      label: "2. Reprezentantul serverului",
      description: "Cine reprezintă serverul în această alianță?",
      placeholder: "Numele și username-ul reprezentantului",
    },
    {
      key: "invite",
      label: "3. Linkul serverului",
      description: "Care este invitația Discord a serverului?",
      placeholder: "https://discord.gg/...",
    },
    {
      key: "members",
      label: "4. Membri și activitate",
      description: "Câți membri aveți și câți sunt activi aproximativ?",
      placeholder: "Ex.: 2.000 total · 300 activi",
    },
    {
      key: "description",
      label: "5. Descrierea serverului",
      description: "Descrieți serverul, tematica și comunitatea. Nu includeți linkul aici.",
      placeholder: "Prezentați serverul și atmosfera comunității.",
      multiline: true,
    },
    {
      key: "motivation",
      label: "6. Motivul alianței",
      description: "De ce doriți o alianță cu Regatul Cenușii?",
      placeholder: "Ce vă face să căutați acest pact?",
      multiline: true,
    },
    {
      key: "offer",
      label: "7. Ce oferă serverul vostru",
      description: "Ce puteți oferi în cadrul alianței?",
      placeholder: "Promovare, evenimente, comunitate sau alte beneficii.",
      multiline: true,
    },
    {
      key: "terms",
      label: "8. Așteptări și reguli",
      description: "Ce așteptați de la Regatul Cenușii și acceptați regulile pactului?",
      placeholder: "Scrieți condițiile și confirmați că veți respecta alianța.",
      multiline: true,
    },
  ],
  help_report: [
    {
      key: "type",
      label: "Tipul solicitării",
      description: "Este ajutor tehnic sau raportare?",
      placeholder: "Ex.: ajutor tehnic / raportare",
    },
    {
      key: "target",
      label: "Membrul raportat",
      description: "Completează dacă este o raportare.",
      placeholder: "Numele sau mențiunea membrului",
    },
    {
      key: "description",
      label: "Ce s-a întâmplat?",
      description: "Descrie cazul cât mai clar.",
      placeholder: "Povestește ce s-a întâmplat.",
      multiline: true,
    },
    {
      key: "when",
      label: "Când s-a întâmplat?",
      description: "Data sau momentul aproximativ.",
      placeholder: "Ex.: astăzi, în jurul orei 18:00",
    },
    {
      key: "evidence",
      label: "Dovezi",
      description: "Linkuri, capturi sau mesaje relevante.",
      placeholder: "Adaugă linkuri sau explică ce dovezi ai.",
      multiline: true,
    },
  ],
  appeal: [
    {
      key: "case_id",
      label: "ID-ul cazului",
      description: "Introdu ID-ul sancțiunii pe care o contești.",
      placeholder: "UUID-ul cazului de moderare",
    },
    {
      key: "reason",
      label: "Motivul contestației",
      description: "Explică de ce consideri că sancțiunea trebuie revizuită.",
      placeholder: "Descrie situația și adaugă contextul relevant.",
      multiline: true,
    },
  ],
};

function ticketFlow(guildId: string | null | undefined, kind: OracleTicketKind): TicketFlowConfig {
  return getTicketConfig(guildId).flows[kind];
}

function ticketQuestions(guildId: string | null | undefined, kind: OracleTicketKind): TicketQuestion[] {
  const flow = ticketFlow(guildId, kind);
  const questions = flow.mode === "custom" ? flow.questions : TICKET_QUESTIONS[kind];
  return questions.map((question) => isPartnerDescription(kind, question) ? { ...question, description: `${question.description}\n✍️ ${PARTNER_DESCRIPTION.text}` } : question);
}

/** Întrebările, una sub alta: „**1.** Nume”, cu explicația dedesubt dacă încape. */
export function ticketQuestionList(questions: readonly TicketQuestion[], details: boolean, max: number): string {
  const lines = questions.map((question, index) => {
    const line = `**${index + 1}.** ${question.label}${question.required === false ? " *(opțional)*" : ""}`;
    return details ? `${line}\n> ${question.description.replace(/\s*\n\s*/g, "\n> ")}` : line;
  });
  let text = "";
  for (const [index, line] of lines.entries()) {
    const rest = lines.length - index, more = `\n…și încă ${rest}`;
    if (text.length + line.length + 1 + (rest > 1 ? more.length + 2 : 0) > max) return `${text}${more}`.slice(0, max);
    text += `${text ? "\n" : ""}${line}`;
  }
  return text;
}

/** Private ticket summaries include every configured question, regardless of public posting settings. */
function privateQuestionSummaryEmbeds(
  first: EmbedBuilder,
  questions: TicketQuestion[],
  answers: Record<string, string>,
): EmbedBuilder[] {
  const embeds = [first];
  // Discord caps embeds at 25 fields and 6000 characters across the entire message.
  // Send additional embeds as separate messages below if the total exceeds that limit.
  let current = first;
  let length = JSON.stringify(first.toJSON()).length;
  let fields = first.toJSON().fields?.length ?? 0;
  for (const question of questions) {
    const answer = (answers[question.key]?.trim() || "—").replace(/@/g, "@\u200b");
    for (let start = 0, part = 1; start < answer.length; start += 1024, part++) {
      const name = part === 1
        ? question.label.slice(0, 256)
        : `${question.label.slice(0, 225)} (continuare ${part})`;
      const value = answer.slice(start, start + 1024);
      if (fields >= 25 || length + name.length + value.length > 4800) {
        current = new EmbedBuilder().setColor(CRIMSON).setTitle("📜 Rezumat · continuare");
        embeds.push(current);
        length = 100;
        fields = 0;
      }
      current.addFields({ name, value, inline: false });
      length += name.length + value.length;
      fields++;
    }
  }
  return embeds;
}

async function sendPrivateSummary(
  channel: { send: (payload: any) => Promise<Message> },
  embeds: EmbedBuilder[],
  payload: { content?: string; components?: ActionRowBuilder<ButtonBuilder>[]; allowedMentions: { parse: never[]; roles?: string[] } },
): Promise<Message> {
  // Keep the actionable summary last; all previous chunks contain only private answers.
  for (let i = 0; i < embeds.length - 1; i++) {
    await channel.send({ embeds: [embeds[i]!], allowedMentions: { parse: [] } });
  }
  return channel.send({ ...payload, embeds: [embeds[embeds.length - 1]!] });
}

async function removePreviousContinuation(
  interaction: ModalSubmitInteraction,
  previousMessageId: string | undefined,
): Promise<void> {
  if (!previousMessageId || !interaction.channel || !("messages" in interaction.channel)) return;
  try {
    const previous = await interaction.channel.messages.fetch(previousMessageId);
    if (previous.id === previousMessageId &&
      previous.components.some((row) => "components" in row && row.components.some((component) =>
        "customId" in component && typeof component.customId === "string" &&
        /^ticket_next_(staff|partnership|help_report|appeal)_\d+$/.test(component.customId),
      ))) {
      await previous.edit({ components: [] });
    }
  } catch (err) {
    logger.debug({ err, channelId: interaction.channelId, previousMessageId }, "Could not clear old ticket continuation");
  }
}

async function dismissTicketSuccess(interaction: ModalSubmitInteraction): Promise<void> {
  try {
    await interaction.deleteReply();
  } catch (err) {
    logger.debug({ err, channelId: interaction.channelId }, "Could not dismiss successful ticket modal reply");
  }
}

function ticketQuestion(
  kind: OracleTicketKind,
  key: string,
  guildId?: string | null,
): TicketQuestion | null {
  return ticketQuestions(guildId, kind).find((question) => question.key === key) ?? null;
}

function ticketPanelFallback(kind: OracleTicketKind): string {
  if (kind === "staff") {
    return (
      "🛡️ **Aplicare Staff**\n\n" +
      "Tag-ul serverului este obligatoriu pentru validarea aplicației.\n" +
      "Fără tag → aplicația este respinsă automat.\n\n" +
      "Apasă butonul pentru a răspunde la întrebări în ordinea afișată."
    );
  }
  if (kind === "partnership") {
    return (
      "🤝 **Propunere de Parteneriat**\n\n" +
      "Alege din meniul interactiv informațiile despre server, comunitate și colaborare."
    );
  }
  return "🕯️ **Ajutor / Raportare**\n\nAlege din meniul interactiv ce vrei să descrii pentru staff.";
}

export function isLegacyOracleTicketPromptText(content: string): boolean {
  const hasTicketTitle =
    /(?:Aplicare Staff|Propunere de Parteneriat|Ajutor\s*\/\s*Raportare)/i.test(content);
  const numberedQuestions = content.match(/(?:^|\n)\s*\d+[.)]\s/g)?.length ?? 0;
  const hasFormLanguage =
    /(?:în această ordine|trimite-mi aceste câmpuri|completează.+(?:câmp|întreb)|formular|răspunde.+(?:punct|întreb))/i.test(
      content,
    );
  return numberedQuestions >= 5 && (hasTicketTitle || hasFormLanguage || numberedQuestions >= 8);
}

function isLegacyOracleTicketPrompt(message: Message, botId: string): boolean {
  if (message.author.id !== botId || message.components.length > 0) return false;
  return isLegacyOracleTicketPromptText(message.content ?? "");
}

function ticketStartButton(kind: OracleTicketKind, label?: string): ButtonBuilder {
  const rawLabel = label ?? "Deschide contractul";
  const customEmoji = /<(a?):([a-zA-Z0-9_]+):(\d+)>/.exec(rawLabel);
  const button = new ButtonBuilder()
    .setCustomId(`ticket_start_${kind}`)
    .setLabel(rawLabel.replace(/<(?:a?):[a-zA-Z0-9_]+:\d+>/g, "").trim() || "Deschide contractul")
    .setStyle(ButtonStyle.Primary);
  if (customEmoji) {
    button.setEmoji({ id: customEmoji[3], name: customEmoji[2], animated: customEmoji[1] === "a" });
  } else if (!/\p{Extended_Pictographic}/u.test(rawLabel)) {
    button.setEmoji(TICKET_ICONS[kind]);
  }
  return button;
}

/** Butonul care deschide tichetul și, lângă el, ce trebuie pregătit înainte (doar pentru cine apasă). */
function ticketStartRow(kind: OracleTicketKind, label?: string): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    ticketStartButton(kind, label),
    new ButtonBuilder().setCustomId(`ticket_requirements_${kind}`).setLabel("Ce îmi trebuie?").setEmoji("📋").setStyle(ButtonStyle.Secondary),
  );
}

const LOBBY_STYLES: Record<OracleTicketKind, ButtonStyle> = {
  staff: ButtonStyle.Success, partnership: ButtonStyle.Primary, help_report: ButtonStyle.Success, appeal: ButtonStyle.Danger,
};

/** The ticket's single absolute deadline is anchored to channel creation. */
export function ticketDeadlineForChannel(
  channel: unknown,
  now = Date.now(),
): number {
  const guildId =
    channel &&
    typeof channel === "object" &&
    "guildId" in channel &&
    typeof channel.guildId === "string"
      ? channel.guildId
      : undefined;
  const timeoutMs = getTicketConfig(guildId).incompleteTimeoutMinutes * 60 * 1000;
  const createdTimestamp =
    channel &&
    typeof channel === "object" &&
    "createdTimestamp" in channel &&
    typeof channel.createdTimestamp === "number" &&
    Number.isFinite(channel.createdTimestamp)
      ? channel.createdTimestamp
      : now;
  return createdTimestamp + timeoutMs;
}

export function ticketStatusRow(
  kind: OracleTicketKind,
  status: "completed" | "rejected",
): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`ticket_status_${kind}_${status}`)
      .setLabel(TICKET_STATUS_LABELS[status])
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(true),
  );
}

/** Tichetele pe care staffului le poate accepta sau respinge dintr-un buton. */
export type DecidableTicketKind = "staff" | "help_report";

const TICKET_DECISION_TEXT: Record<DecidableTicketKind, {
  accept: string; reject: string; acceptedTitle: string; rejectedTitle: string;
  acceptedLine: string; rejectedLine: string; dmAccepted: string; dmRejected: string;
}> = {
  staff: {
    accept: "✅ Acceptă aplicația",
    reject: "⛔ Respinge aplicația",
    acceptedTitle: "✅ Aplicație acceptată",
    rejectedTitle: "⛔ Aplicație respinsă",
    acceptedLine: "Aplicația ta de staff a fost acceptată. Un membru al echipei îți scrie cu pașii următori.",
    rejectedLine: "Aplicația ta de staff a fost respinsă.",
    dmAccepted: "aplicația ta de staff a fost **acceptată**",
    dmRejected: "aplicația ta de staff a fost **respinsă**",
  },
  help_report: {
    accept: "✅ Rezolvat",
    reject: "⛔ Respinge cererea",
    acceptedTitle: "✅ Cerere rezolvată",
    rejectedTitle: "⛔ Cerere respinsă",
    acceptedLine: "Cererea ta a fost rezolvată de echipă.",
    rejectedLine: "Cererea ta a fost respinsă.",
    dmAccepted: "cererea ta a fost **rezolvată**",
    dmRejected: "cererea ta a fost **respinsă**",
  },
};

/** Butonul care arată staffului tot ce știe botul despre membru, fără să scrie comanda. */
export function ticketAnalyzeButton(applicantId: string): ButtonBuilder {
  return new ButtonBuilder()
    .setCustomId(`ticket_analyze_${applicantId}`)
    .setLabel("🔎 Analiză")
    .setStyle(ButtonStyle.Secondary);
}

/** Butoanele de decizie de sub rezumatul ticketului. Le apasă doar staffului. */
export function ticketDecisionRow(kind: DecidableTicketKind, applicantId: string): ActionRowBuilder<ButtonBuilder> {
  const text = TICKET_DECISION_TEXT[kind];
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`ticket_decide_accept_${kind}_${applicantId}`).setLabel(text.accept).setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`ticket_decide_reject_${kind}_${applicantId}`).setLabel(text.reject).setStyle(ButtonStyle.Danger),
    ticketAnalyzeButton(applicantId),
  );
}

/** Butoanele rămân la vedere după decizie, dar blocate, ca să se vadă ce s-a ales. */
function decidedRow(kind: DecidableTicketKind, accepted: boolean, applicantId: string): ActionRowBuilder<ButtonBuilder> {
  const text = TICKET_DECISION_TEXT[kind];
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`ticket_decided_${kind}`)
      .setLabel(accepted ? text.acceptedTitle : text.rejectedTitle)
      .setStyle(accepted ? ButtonStyle.Success : ButtonStyle.Danger)
      .setDisabled(true),
    ticketAnalyzeButton(applicantId),
  );
}

export function ticketRejectReasonModal(kind: DecidableTicketKind, applicantId: string): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(`ticket_form_decide_${kind}_${applicantId}`)
    .setTitle("Respinge ticketul")
    .addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId("decision_reason")
          .setLabel("Motivul (se trimite membrului)")
          .setPlaceholder("Scrie pe scurt de ce. Poți lăsa gol.")
          .setStyle(TextInputStyle.Paragraph)
          .setMaxLength(DISCORD_PARAGRAPH_INPUT_MAX_LENGTH)
          .setRequired(false),
      ),
    );
}

/** După formularul de staff complet: testul cu situații. Dacă pică, aplicația rămâne valabilă fără el. */
async function beginStaffTest(interaction: ModalSubmitInteraction, withDecision: boolean): Promise<void> {
  const channel = interaction.channel;
  if (!channel?.isTextBased() || !("send" in channel)) return;
  try {
    await startStaffTest(channel as never, interaction.user.id, getTicketConfig(interaction.guildId).staffTest, withDecision);
  } catch (err) {
    logger.warn({ err, channelId: interaction.channelId }, "Staff test could not be started");
  }
}

/** Anunță decizia în ticket, blochează butoanele și încearcă un mesaj privat către membru. */
async function applyTicketDecision(
  interaction: ButtonInteraction | ModalSubmitInteraction,
  kind: DecidableTicketKind,
  applicantId: string,
  accepted: boolean,
  reason: string,
): Promise<void> {
  const text = TICKET_DECISION_TEXT[kind];
  const trimmed = reason.trim().slice(0, DISCORD_PARAGRAPH_INPUT_MAX_LENGTH);
  const embed = new EmbedBuilder()
    .setTitle(accepted ? text.acceptedTitle : text.rejectedTitle)
    .setColor(accepted ? 0x2f8f5b : 0x8f2d3d)
    .setDescription(`${accepted ? text.acceptedLine : text.rejectedLine}\n\nDecizia a fost luată de <@${interaction.user.id}>.`)
    .setTimestamp();
  if (trimmed) embed.addFields({ name: "📝 Motivul", value: trimmed, inline: false });
  const roles = accepted && kind === "staff" && interaction.guild
    ? await giveAcceptRoles(interaction.guild, applicantId, getTicketConfig(interaction.guildId).staffAcceptRoleIds, interaction.user.id)
      .catch((err: unknown) => { logger.warn({ err, channelId: interaction.channelId }, "Accepted staff roles could not be given"); return { given: [], failed: ["Rolurile nu s-au putut da. Dă-le de mână."] }; })
    : { given: [], failed: [] };
  if (roles.given.length) embed.addFields({ name: "🎖️ Roluri primite", value: roles.given.map((id) => `<@&${id}>`).join(" "), inline: false });

  const channel = interaction.channel;
  const card = verdictCard(channel, kind, applicantId, !accepted ? "rejected" : kind === "staff" ? "accepted" : "solved");
  if (channel?.isTextBased() && "send" in channel) {
    addCard(await channel.send({ embeds: [embed], content: `<@${applicantId}>`, allowedMentions: { parse: [], users: [applicantId] } }), () => card);
  }

  try {
    await interaction.message?.edit({ components: [decidedRow(kind, accepted, applicantId)] });
  } catch (err) {
    logger.warn({ err, channelId: interaction.channelId }, "Ticket decision buttons could not be locked");
  }

  try {
    const user = await interaction.client.users.fetch(applicantId);
    addCard(await user.send({
      content: `Pe **${interaction.guild?.name ?? "Regatul Cenușii"}**, ${accepted ? text.dmAccepted : text.dmRejected}.${trimmed ? `\n\n**Motiv:** ${trimmed}` : ""}`,
    }), () => card);
  } catch {
    // Membrul are mesajele private închise: decizia rămâne în ticket.
  }

  await interaction.editReply({
    content: accepted ? `✅ Decizia a fost trimisă.${roles.failed.length ? `\n⚠️ Nu am putut da:\n${roles.failed.map((line) => `• ${line}`).join("\n")}`.slice(0, 1_800) : ""}` : "⛔ Ticketul a fost respins și membrul a fost anunțat.",
  });
  if (roles.given.length && interaction.guild && channel?.isTextBased() && "send" in channel) {
    try {
      const [{ rankGuide }, { ensureAttach }, { config }] = await Promise.all([import("./kept-panels"), import("./cards"), moderationStore.getConfig(interaction.guild.id)]);
      const guide = await rankGuide(interaction.guild, config, applicantId, roles.given, await ensureAttach(channel));
      if (guide) await channel.send(guide);
    } catch (err) {
      logger.warn({ err, channelId: interaction.channelId }, "Staff guide could not be shown in the ticket");
    }
  }
}

function appealDecisionRow(caseId: string): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`ticket_appeal_decide_accept_${caseId}`).setLabel("Acceptă contestația").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`ticket_appeal_decide_reject_${caseId}`).setLabel("Respinge contestația").setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`ticket_appeal_ask_${caseId}`).setLabel("Cere clarificări").setStyle(ButtonStyle.Primary),
  );
}

function appealClarificationAnswerRow(caseId: string, clarificationId: string): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`ticket_appeal_answer_${caseId}_${clarificationId}`)
      .setLabel("Răspunde clarificării")
      .setStyle(ButtonStyle.Primary),
  );
}

function appealClarificationCleanupRow(caseId: string, clarificationId: string): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`ticket_appeal_cleanup_${caseId}_${clarificationId}`)
      .setLabel("Reîncearcă anularea")
      .setStyle(ButtonStyle.Danger),
  );
}

/** Un tichet mai vechi de atât, fără formularul botului, a fost dus altfel: nu-l mai deranjăm. */
const SETTLED_TICKET_AGE_MS = 24 * 60 * 60 * 1000;
const NO_DEADLINE_TEXT = "Completează formularul când ești gata. Tichetul acesta nu se șterge singur.";

export function ticketPanelPayload(
  kind: OracleTicketKind,
  deadline = ticketDeadlineForChannel(undefined),
  guildId?: string | null,
): {
  embeds: EmbedBuilder[];
  components: ActionRowBuilder<ButtonBuilder>[];
} {
  const color = TICKET_COLORS[kind];
  const flow = ticketFlow(guildId, kind);
  if (flow.mode === "custom") {
    const embed = new EmbedBuilder()
      .setColor(color)
      .setTitle(flow.title)
      .setDescription(flow.panelDescription)
      .addFields(
        { name: `📜 Ce te întrebăm (${flow.questions.length})`, value: ticketQuestionList(flow.questions, false, 1_024), inline: false },
        // Un câmp Discord ține cel mult 1024 de caractere.
        { name: "📖 Bine de știut", value: flow.requirementsText.slice(0, 1_024), inline: false },
        {
          name: "⏳ Termen și stare",
          value: deadline <= Date.now() ? NO_DEADLINE_TEXT
            : `Completează ticketul până la <t:${Math.floor(deadline / 1000)}:F> ` +
              `(<t:${Math.floor(deadline / 1000)}:R>).`,
          inline: false,
        },
      )
      .setFooter({ text: "Regatul Cenușii · Citește informațiile înainte de a începe" });
    if (TICKET_SEAL) embed.setThumbnail(TICKET_SEAL);
    setTicketMedia(embed, flow.panelImageUrl, flow.panelThumbnailUrl);
    return {
      embeds: [embed],
      components: [ticketStartRow(kind, flow.startButtonLabel)],
    };
  }
  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(TICKET_PANEL_TITLES[kind])
    .setDescription(
      kind === "staff"
        ? "Un contract de candidatură pentru Regatul Cenușii.\n" +
          "Răspunde pe rând la fiecare întrebare; formularul de staff are două pagini."
        : kind === "partnership"
          ? "Un contract de colaborare între două comunități.\n" +
            "Completează cele două pagini pentru ca stafful să poată verifica pactul."
          : "O declarație pentru staff, cu detaliile necesare pentru ajutor sau raportare.\n" +
            "Întrebările se deschid una câte una, în ordinea contractului.",
    )
    .addFields(
      kind === "staff"
        ? [
            {
              name: "⚠️ Condiție obligatorie",
              value:
                "Tag-ul serverului este **OBLIGATORIU** pentru validarea aplicației.\n" +
                "Fără tag, aplicația este respinsă automat.",
            },
            {
              name: "📜 Contractul",
                value:
                  `${TICKET_QUESTIONS.staff.length} întrebări · două pagini de formular.\n` +
                  "Pagina 1 colectează primele cinci răspunsuri; pagina 2 închide candidatura.",
            },
          ]
        : kind === "partnership"
          ? [
              {
                name: "📜 Contractul",
                value:
                  `${TICKET_QUESTIONS[kind].length} întrebări · două pagini de formular.\n` +
                  "Verifică rezumatul înainte ca stafful să confirme publicarea.",
              },
            ]
          : [
              {
                name: "📜 Traseul sesizării",
                value:
                  `${TICKET_QUESTIONS[kind].length} întrebări · un răspuns pe pas.\n` +
                  "Meniul păstrează ordinea contractului.",
              },
            ],
    )
    .addFields({
      name: "⏳ Termen și stare",
      value: deadline <= Date.now() ? NO_DEADLINE_TEXT :
        `Completează ticketul până la <t:${Math.floor(deadline / 1000)}:F> ` +
        `(<t:${Math.floor(deadline / 1000)}:R>).\n` +
        `Avertismentele vin după ${getTicketConfig(guildId).firstWarningMinutes} și ` +
        `${getTicketConfig(guildId).secondWarningMinutes} de minute; un contract incomplet ` +
        `este șters după ${getTicketConfig(guildId).incompleteTimeoutMinutes} de minute.`,
      inline: false,
    })
    .setFooter({ text: "Regatul Cenușii · Citește contractul înainte de a începe" });
  if (TICKET_SEAL) embed.setThumbnail(TICKET_SEAL);

  return { embeds: [embed], components: [ticketStartRow(kind)] };
}

/** Panoul din canalul public. Nu are termen, pentru că nu e un tichet, și arată ca celelalte panouri. */
async function lobbyPanel(channel: Message["channel"], kind: OracleTicketKind, card: Pick<CardFile, "name"> & Partial<CardFile> | null) {
  const guildId = "guildId" in channel && typeof channel.guildId === "string" ? channel.guildId : undefined, files = card?.attachment ? [card as CardFile] : [];
  // Până când serverul scrie textele lui în panou, apar cele din start.
  const flow = ticketFlow(guildId, kind), custom = flow.mode === "custom", words = custom ? flow : DEFAULT_TICKET_CONFIG.flows[kind];
  const actions = ticketStartRow(kind, words.startButtonLabel);
  actions.components[0]!.setStyle(LOBBY_STYLES[kind]);
  const image = (custom ? publicTicketImageUrl(flow.panelImageUrl) : null) ?? (card ? `attachment://${card.name}` : null);
  const color = guildId ? await hallColor(guildId, kind) : null;
  return { ...scenePanel(kind, words, { image, actions, form: true, color: color ? Number.parseInt(color.slice(1), 16) : undefined, thumbnail: custom ? publicTicketImageUrl(flow.panelThumbnailUrl) : null }), files };
}

/** Panoul de pe Discord arată deja ca acum? Atunci nu se mai desenează și nu se mai editează la fiecare pornire. */
const lobbyIsFresh = async (panel: Message, channel: Message["channel"], kind: OracleTicketKind) =>
  panelPrint(panel.components) === panelPrint((await lobbyPanel(channel, kind, { name: HALL_FILE })).components);

/** Bannerul panoului public; o imagine pusă de server în setări are prioritate. */
async function panelBanner(channel: Message["channel"], kind: OracleTicketKind) {
  const flow = ticketFlow("guildId" in channel ? channel.guildId as string | null : null, kind);
  if (flow.mode === "custom" && publicTicketImageUrl(flow.panelImageUrl)) return null;
  const { ticketLobbyCard } = await import("./external-ticket-rating");
  return ticketLobbyCard(channel, kind).catch(() => null);
}

/** Biletul cu ștampilă; null dacă nu iese. Intră în mesaj cu `addCard`, după ce mesajul a plecat. */
async function verdictCard(channel: unknown, kind: OracleTicketKind, userId: string, verdict: TicketVerdict): Promise<CardFile | null> {
  const { ticketVerdictCard } = await import("./external-ticket-rating");
  return ticketVerdictCard(channel, kind, userId, verdict).catch(() => null);
}

/** „▰▰▰▱▱ 3 din 5” */
export function ticketProgressBar(done: number, total: number): string {
  const size = Math.min(10, Math.max(1, total));
  const full = Math.min(size, Math.round((done / Math.max(1, total)) * size));
  return `${"▰".repeat(full)}${"▱".repeat(size - full)} **${done} din ${total}**`;
}

type LobbyGuild = { id: string; client: { user?: { id: string } | null }; channels: { cache: Iterable<[string, unknown]> } };
/** Canalele publice cu butonul fiecărui formular. */
export function ticketLobbies(guild: LobbyGuild): Array<{ id: string; kind: OracleTicketKind; channel: unknown }> {
  const kinds = new Map(Object.entries(getTicketConfig(guild.id).categories).filter(([, id]) => id).map(([kind, id]) => [id, kind as OracleTicketKind]));
  return [...guild.channels.cache].flatMap(([id, channel]) => {
    const { parentId } = channel as { parentId?: string | null }, kind = parentId ? kinds.get(parentId) : undefined;
    return kind && isTicketLobby(channel) ? [{ id, kind, channel }] : [];
  });
}

/** Panourile care există primesc textele și bannerul de acum; nu postează altele. */
export async function updateTicketLobbies(guild: LobbyGuild): Promise<{ updated: number; missing: number; failed: number }> {
  const done = { updated: 0, missing: 0, failed: 0 }, botId = guild.client.user?.id;
  for (const { id, kind, channel: found } of ticketLobbies(guild)) {
    const channel = found as Message["channel"];
    try {
      const panel = botId ? (await channel.messages.fetch({ limit: 100 })).find((entry) => isTicketPanelMessage(entry, botId, kind)) : undefined;
      if (!panel) { done.missing++; continue; }
      const card = await panelBanner(channel, kind);
      await editPanel(panel, await lobbyPanel(channel, kind, card));
      done.updated++;
    } catch (err) { done.failed++; logger.warn({ err, channelId: id }, "Ticket lobby panel could not be updated"); }
  }
  return done;
}

/** După salvarea setărilor, panourile din canalele publice primesc imediat textele noi. */
export async function refreshTicketLobbies(guild: LobbyGuild): Promise<void> {
  const botId = guild.client.user?.id;
  if (!botId) return;
  for (const { id, kind, channel } of ticketLobbies(guild)) {
    postedTicketPanels.delete(id);
    await postTicketPanelIfMissing(channel as Message["channel"], kind, botId)
      .catch((err) => logger.warn({ err, channelId: id }, "Ticket lobby panel could not be refreshed"));
  }
}

export async function postTicketPanelIfMissing(
  channel: Message["channel"],
  kind: OracleTicketKind,
  botId: string,
): Promise<boolean> {
  if (postedTicketPanels.has(channel.id)) return false;
  const pending = ticketPanelLocks.get(channel.id);
  if (pending) {
    await pending;
    return false;
  }

  const operation = (async () => {
    if (!channel.isTextBased() || !("messages" in channel) || !("send" in channel)) {
      return false;
    }

    const lobby = channel as { topic?: string | null; setTopic?: (topic: string, reason: string) => Promise<unknown> };
    if (lobby.topic?.trim() === OLD_TICKET_LOBBY_TOPIC) void lobby.setTopic?.(TICKET_LOBBY_TOPIC, "Text pe înțelesul membrilor").catch(() => undefined);
    const recent = await channel.messages.fetch({ limit: 100 }).catch((err) => {
      logger.warn({ err, channelId: channel.id, ticketKind: kind }, "Ticket panel history unavailable; publication skipped to avoid duplicates");
      return null;
    });
    if (!recent) return false;
    const legacyPrompts = recent?.filter((entry) => isLegacyOracleTicketPrompt(entry, botId));
    if (legacyPrompts?.size) {
      await Promise.all(
        legacyPrompts.map((entry) =>
          entry.delete().catch((err) => {
            logger.debug(
              { err, channelId: channel.id, messageId: entry.id },
              "Could not remove legacy Oracle ticket prompt",
            );
          }),
        ),
      );
    }
    const existingPanel = recent?.find((entry) =>
      isTicketPanelMessage(entry, botId, kind),
    );
    if (existingPanel) {
      if (componentIds(existingPanel.components).includes(`ticket_start_${kind}`)) {
        // Panourile publice de dinainte trec singure pe forma nouă, cu sala 3D.
        const refreshed = (isTicketLobby(channel) && await lobbyIsFresh(existingPanel, channel, kind)) || await (isTicketLobby(channel)
          ? editPanel(existingPanel, await lobbyPanel(channel, kind, await panelBanner(channel, kind)))
          : existingPanel.edit(ticketPanelPayload(kind, ticketDeadlineForChannel(channel), "guildId" in channel ? channel.guildId as string : undefined))
        ).then(() => true).catch((err) => {
          logger.warn(
            { err, channelId: channel.id, ticketKind: kind },
            "Could not refresh existing interactive ticket panel",
          );
          return false;
        });
        if (!refreshed) return false;
      }
      postedTicketPanels.add(channel.id);
      return false;
    }

    const createdAt = (channel as { createdTimestamp?: number | null }).createdTimestamp;
    if (!isTicketLobby(channel) && typeof createdAt === "number" && Date.now() - createdAt > SETTLED_TICKET_AGE_MS) return false;

    let interactiveSent = false;
    try {
      // Biletul stă liber deasupra panoului, ca editările de mai târziu ale panoului să nu-l piardă.
      const { externalTicketCard } = await import("./external-ticket-rating");
      if (isTicketLobby(channel)) await channel.send(await lobbyPanel(channel, kind, await panelBanner(channel, kind)));
      else {
        const sent = await channel.send(ticketPanelPayload(kind, ticketDeadlineForChannel(channel), "guildId" in channel ? channel.guildId as string : undefined));
        addCard(sent, () => externalTicketCard(channel, kind));
      }
      interactiveSent = true;
    } catch (err) {
      logger.error(
        { err, channelId: channel.id, ticketKind: kind },
        "Interactive ticket panel failed — sending plain-text fallback",
      );
      try {
        await channel.send({
          content: ticketPanelFallback(kind),
          allowedMentions: { parse: [] },
        });
      } catch (fallbackErr) {
        logger.error(
          { err: fallbackErr, channelId: channel.id, ticketKind: kind },
          "Ticket panel fallback could not be posted",
        );
        return false;
      }
    }
    if (interactiveSent) {
      postedTicketPanels.add(channel.id);
      return true;
    }
    // A plain-text fallback is useful to the user, but it is not a posted
    // panel: retry after reconnect so the interactive contract is available.
    return false;
  })();

  ticketPanelLocks.set(channel.id, operation);
  try {
    return await operation;
  } finally {
    ticketPanelLocks.delete(channel.id);
  }
}

function hasFinishedTicketStatus(message: {
  components?: readonly { components?: readonly { customId?: string | null }[] }[];
}): boolean {
  return (message.components ?? []).some((row) =>
    (row.components ?? []).some((component) =>
      typeof component.customId === "string" &&
      /^ticket_status_(staff|partnership|help_report|appeal)_(completed|rejected)$/.test(component.customId),
    ),
  );
}

async function ticketHasFinishedStatus(channel: {
  messages?: {
    fetch?: (options: { limit: number }) => Promise<Iterable<{ components?: readonly { components?: readonly { customId?: string | null }[] }[] }>>;
  };
}): Promise<boolean> {
  const messages = await channel.messages?.fetch?.({ limit: 100 }).catch(() => null);
  if (!messages) return false;
  for (const message of messages) {
    if (hasFinishedTicketStatus(message)) return true;
  }
  return false;
}

function ticketMemberOverwrites(channel: {
  client?: { user?: { id: string } | null };
  permissionOverwrites?: {
    cache?: Iterable<{
      id?: string;
      type?: number | string;
      allow?: { has?: (permission: bigint) => boolean };
    }> | {
      values(): IterableIterator<{
        id?: string;
        type?: number | string;
        allow?: { has?: (permission: bigint) => boolean };
      }>;
    };
  };
}): string[] {
  const cache = channel.permissionOverwrites?.cache;
  const overwrites = cache && "values" in cache ? cache.values() : cache ?? [];
  return [...overwrites].filter((overwrite) =>
    (overwrite.type === 1 || overwrite.type === "member") &&
    typeof overwrite.id === "string" &&
    overwrite.id !== channel.client?.user?.id &&
    overwrite.allow?.has?.(PermissionFlagsBits.ViewChannel) === true,
  ).map((overwrite) => overwrite.id!);
}

export function scheduleIncompleteTicketDeletion(channel: unknown): void {
  if (!channel || typeof channel !== "object") return;
  const candidate = channel as {
    id?: string;
    guildId?: string | null;
    createdTimestamp?: number;
    delete?: (reason?: string) => Promise<unknown>;
    client?: { user?: { id: string } | null };
    send?: (payload: {
      content: string;
      allowedMentions: { parse: never[]; users?: string[] };
    }) => Promise<unknown>;
    permissionOverwrites?: Parameters<typeof ticketMemberOverwrites>[0]["permissionOverwrites"];
    messages?: {
      fetch?: (options: { limit: number }) => Promise<Iterable<{ components?: readonly { components?: readonly { customId?: string | null }[] }[] }>>;
    };
  };
  if (
    !candidate.id ||
    typeof candidate.createdTimestamp !== "number" ||
    typeof candidate.delete !== "function"
  ) {
    return;
  }

  const existingTimer = ticketDeletionTimers.get(candidate.id);
  if (existingTimer) clearTimeout(existingTimer);
  // Un tichet e privat și al cuiva. Panoul public, un canal de staff sau unul mutat din greșeală
  // în categorie nu e tichet: nu primește avertismente și nu se șterge niciodată singur.
  const isTicket = () => !seenByEveryone(channel) && ticketMemberOverwrites(candidate).length > 0;
  // Termenul a trecut înainte să-l urmărim (categorie legată abia acum, bot oprit): membrul nu a fost
  // avertizat, deci tichetul rămâne și îl închide staff-ul.
  const deadline = ticketDeadlineForChannel(candidate);
  if (!isTicket() || deadline <= Date.now()) {
    for (const timer of ticketWarningTimers.get(candidate.id) ?? []) clearTimeout(timer);
    ticketWarningTimers.delete(candidate.id);
    ticketDeletionTimers.delete(candidate.id);
    return;
  }
  for (const existingWarningTimer of ticketWarningTimers.get(candidate.id) ?? []) {
    clearTimeout(existingWarningTimer);
  }
  ticketWarningTimers.delete(candidate.id);
  const deleteChannel = candidate.delete;
  if (!deleteChannel) return;

  const ticketConfig = getTicketConfig(candidate.guildId);
  const sendWarning = async (warningNumber: 1 | 2): Promise<void> => {
    const channelId = candidate.id!;
    if (!isTicket() || await ticketHasFinishedStatus(candidate)) return;
    if (typeof candidate.send !== "function") return;
    let applicants: Awaited<ReturnType<typeof loadTicketProgressForChannel>>;
    try {
      applicants = await loadTicketProgressForChannel(channelId);
    } catch (err) {
      logger.warn({ err, channelId }, "Could not verify ticket completion before warning");
      return;
    }
    if (applicants.some(({ progress }) => progress.status)) return;
    const fallbackMembers = ticketMemberOverwrites(candidate);
    const applicantId = applicants.length === 1
      ? applicants[0]!.applicantId
      : applicants.length === 0 && fallbackMembers.length === 1 ? fallbackMembers[0] : undefined;
    const mention = applicantId ? `<@${applicantId}> ` : "";

    await candidate.send({
      content:
        `${warningNumber === 1 ? "⚠️" : "🚨"} ${mention}**Avertisment ${warningNumber}/2 — ticket incomplet**\n` +
        `Au trecut ${warningNumber === 1 ? ticketConfig.firstWarningMinutes : ticketConfig.secondWarningMinutes} de minute. ` +
        `Formularul nu a fost finalizat. Dacă nu îl completezi până la <t:${Math.floor(deadline / 1000)}:R>, ` +
        "ticketul va fi șters automat.",
      allowedMentions: applicantId ? { parse: [], users: [applicantId] } : { parse: [] },
    }).catch((err) => {
      logger.debug({ err, channelId }, "Incomplete ticket warning could not be posted");
    });
  };

  const warningTimers = [
    setTimeout(() => { void sendWarning(1); }, Math.max(
      0,
      candidate.createdTimestamp + ticketConfig.firstWarningMinutes * 60 * 1000 - Date.now(),
    )),
    setTimeout(() => { void sendWarning(2); }, Math.max(
      0,
      candidate.createdTimestamp + ticketConfig.secondWarningMinutes * 60 * 1000 - Date.now(),
    )),
  ];
  for (const warningTimer of warningTimers) warningTimer.unref?.();
  ticketWarningTimers.set(candidate.id, warningTimers);

  const delay = Math.max(
    0,
    deadline - Date.now(),
  );
  const timer = setTimeout(async () => {
    ticketDeletionTimers.delete(candidate.id!);
    const channelId = candidate.id!;
    if (!isTicket() || await ticketHasFinishedStatus(candidate)) return;
    try {
      const applicants = await loadTicketProgressForChannel(channelId);
      if (applicants.some(({ progress }) => progress.status)) return;
    } catch (err) {
      logger.warn({ err, channelId }, "Could not verify ticket completion before deletion");
      return;
    }

    try {
      for (const warningTimer of ticketWarningTimers.get(channelId) ?? []) {
        clearTimeout(warningTimer);
      }
      ticketWarningTimers.delete(channelId);
      await deleteChannel.call(candidate, `Ticket incomplet după ${ticketConfig.incompleteTimeoutMinutes} de minute`);
      postedTicketPanels.delete(channelId);
      for (const key of ticketProgress.keys()) {
        if (key.startsWith(`${channelId}:`)) ticketProgress.delete(key);
      }
      logger.info({ channelId }, "Incomplete ticket deleted after 60 minutes");
    } catch (err) {
      logger.debug({ err, channelId }, "Incomplete ticket could not be deleted");
    }
  }, delay);
  timer.unref?.();
  ticketDeletionTimers.set(candidate.id, timer);
}

function input(
  customId: string,
  label: string,
  placeholder: string,
  style = TextInputStyle.Short,
  required = true,
  maxLength = style === TextInputStyle.Paragraph
    ? DISCORD_PARAGRAPH_INPUT_MAX_LENGTH
    : DISCORD_SHORT_INPUT_MAX_LENGTH,
): TextInputBuilder {
  return new TextInputBuilder()
    .setCustomId(customId)
    .setLabel(label.slice(0, DISCORD_MODAL_LABEL_MAX_LENGTH))
    .setPlaceholder(placeholder.slice(0, DISCORD_MODAL_PLACEHOLDER_MAX_LENGTH))
    .setStyle(style)
    .setRequired(required)
    .setMaxLength(Math.min(Math.max(1, maxLength), 4000));
}

export function ticketModal(kind: OracleTicketKind): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId(`ticket_form_${kind}`)
    .setTitle(
      kind === "staff"
        ? "Aplicare Staff · 1/2"
        : kind === "partnership"
          ? "Propunere de Parteneriat · 1/2"
          : TICKET_LABELS[kind],
    );

  const fields =
    kind === "staff"
      ? [
          input("staff_name", "Nume", "Ex.: Andrei"),
          input("staff_age", "Vârsta", "Ex.: 21"),
          input("staff_experience", "Experiență în moderare", "Unde ai mai moderat și ce ai învățat?", TextInputStyle.Paragraph),
          input("staff_availability", "Timp disponibil", "Ex.: 1–2 ore pe zi"),
          input("staff_motivation", "De ce staff?", "De ce vrei să ajuți Regatul?", TextInputStyle.Paragraph),
        ]
      : kind === "partnership"
        ? [
            input("partnership_name", "Numele serverului", "Ex.: Regatul Umbrelor"),
            input("partnership_representative", "Reprezentantul serverului", "Nume și username Discord"),
            input("partnership_invite", "Invitație / link", "https://discord.gg/..."),
            input("partnership_members", "Membri și activitate", "Ex.: 2.000 total · 300 activi"),
            input(
              "partnership_description",
              "Descrierea serverului",
              `${PARTNER_DESCRIPTION.text} Tematică, comunitate și ce oferiți, fără link.`,
              TextInputStyle.Paragraph,
              true,
              PARTNER_DESCRIPTION.max,
            ).setMinLength(PARTNER_DESCRIPTION.min),
          ]
        : [
            input("help_type", "Tipul solicitării", "Ajutor tehnic sau raportare membru"),
            input("help_target", "Membrul raportat", "Completează doar dacă este o raportare", TextInputStyle.Short, false),
            input("help_description", "Ce s-a întâmplat?", "Descrie cazul cât mai clar", TextInputStyle.Paragraph),
            input("help_when", "Când s-a întâmplat?", "Data sau momentul aproximativ"),
            input("help_evidence", "Dovezi", "Linkuri, capturi sau mesaje relevante", TextInputStyle.Paragraph, false),
          ];

  for (const field of fields) {
    modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(field));
  }
  return modal;
}

export function staffDetailsModal(): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId("ticket_form_staff_details")
    .setTitle("Aplicare Staff · 2/2");
  modal.addComponents(
    new ActionRowBuilder<TextInputBuilder>().addComponents(
      input(
        "staff_conflict",
        "Cum ai rezolva un conflict?",
        "Descrie cum ai gestiona un conflict între membri",
        TextInputStyle.Paragraph,
      ),
    ),
    new ActionRowBuilder<TextInputBuilder>().addComponents(
      input(
        "staff_improvements",
        "Ce ai îmbunătăți pe server?",
        "Propune una sau mai multe îmbunătățiri",
        TextInputStyle.Paragraph,
      ),
    ),
    new ActionRowBuilder<TextInputBuilder>().addComponents(
      input(
        "staff_tag",
        "Accepți să porți tag-ul?",
        "Răspunde clar cu Da sau Nu.",
      ),
    ),
  );
  return modal;
}

export function partnershipDetailsModal(): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId("ticket_form_partnership_details")
    .setTitle("Propunere de Parteneriat · 2/2");
  modal.addComponents(
    new ActionRowBuilder<TextInputBuilder>().addComponents(
      input(
        "partnership_motivation",
        "Motivul alianței",
        "De ce doriți o alianță cu Regatul Cenușii?",
        TextInputStyle.Paragraph,
      ),
    ),
    new ActionRowBuilder<TextInputBuilder>().addComponents(
      input(
        "partnership_offer",
        "Ce oferă serverul vostru",
        "Promovare, evenimente, comunitate sau alte beneficii.",
        TextInputStyle.Paragraph,
      ),
    ),
    new ActionRowBuilder<TextInputBuilder>().addComponents(
      input(
        "partnership_terms",
        "Așteptări și reguli",
        "Ce așteptați și acceptați regulile pactului?",
        TextInputStyle.Paragraph,
      ),
    ),
  );
  return modal;
}

export function ticketRequirementsEmbed(kind: OracleTicketKind, guildId?: string | null): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setColor(TICKET_COLORS[kind])
    .setTitle(`${TICKET_ICONS[kind]} ${TICKET_LABELS[kind]} · Ghidul contractului`)
    .setFooter({ text: "Răspunde sincer și clar · Regatul Cenușii" });
  if (TICKET_SEAL) embed.setThumbnail(TICKET_SEAL);
  const flow = ticketFlow(guildId, kind);
  if (flow.mode === "custom") {
    embed.setDescription(
      `${flow.requirementsText}\n\n${ticketQuestionList(flow.questions, true, 4_000 - flow.requirementsText.length)}`,
    );
    return embed;
  }

  if (kind === "staff") {
    embed.setDescription(
      "Tag-ul serverului este obligatoriu pentru validarea aplicației.\n\n" +
        "1. Care este numele tău?\n" +
        "2. Ce vârstă ai?\n" +
        "3. Ai experiență în moderare?\n" +
        "4. Cât timp poți dedica serverului?\n" +
        "5. De ce dorești rolul de staff?\n" +
        "6. Cum ai rezolva un conflict între membri?\n" +
        "7. Ce ai îmbunătăți pe server?\n" +
        "8. Accepți să porți tag-ul serverului?",
    );
  } else if (kind === "partnership") {
    embed.setDescription(
      "Pentru parteneriat, pregătește:\n\n" +
        "• numele serverului;\n" +
        "• reprezentantul serverului;\n" +
        "• invitația sau linkul serverului;\n" +
        "• numărul total și activ de membri;\n" +
        "• descrierea serverului — fără linkul de invitație în acest răspuns;\n" +
        "• motivul alianței;\n" +
        "• ce poate oferi serverul și ce așteaptă de la Regatul Cenușii;\n" +
        "• acceptarea regulilor pactului.",
    );
  } else {
    embed.setDescription(
      "Pentru ajutor, explică problema și pașii care au dus la ea.\n\n" +
        "Pentru raportare, include membrul raportat, ce s-a întâmplat, când s-a întâmplat și dovezile disponibile.\n\n" +
        "Raportările rămân confidențiale și sunt analizate de staff.",
    );
  }
  return embed;
}

function shortened(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 40).trimEnd()}…\n*(textul întreg e în anunț)*`;
}

/** Un text lung în bucăți de cel mult `max` caractere, tăiat la rânduri sau la spații. */
export function chunkText(value: string, max: number): string[] {
  const chunks: string[] = [];
  let rest = value;
  while (rest.length > max) {
    const line = rest.lastIndexOf("\n", max), space = rest.lastIndexOf(" ", max);
    const cut = line > max / 2 ? line : space > max / 2 ? space : max;
    chunks.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  if (rest) chunks.push(rest);
  return chunks;
}

const embedLength = (embed: EmbedBuilder) => {
  const data = embed.toJSON();
  return (data.title?.length ?? 0) + (data.description?.length ?? 0) + (data.footer?.text.length ?? 0) + (data.author?.name.length ?? 0)
    + (data.fields ?? []).reduce((sum, field) => sum + field.name.length + field.value.length, 0);
};

/** Rezumatul + previzualizarea, ca împreună să încapă în limita Discord (6000 de caractere pe mesaj). */
function reviewEmbeds(draft: EmbedBuilder, preview: EmbedBuilder, rules?: EmbedBuilder): EmbedBuilder[] {
  const room = 5_900 - embedLength(draft) - (rules ? embedLength(rules) : 0) - (embedLength(preview) - (preview.toJSON().description?.length ?? 0));
  const description = preview.toJSON().description ?? "";
  if (description.length > room) {
    preview.setDescription(`${description.slice(0, Math.max(200, room - 60)).trimEnd()}…\n*(textul întreg apare la publicare)*`);
  }
  return rules ? [draft, rules, preview] : [draft, preview];
}

/**
 * Mesajul anunțului de alianță: un text lung se împarte în mai multe embed-uri
 * (Discord: 4096 pe embed, 6000 pe mesaj); în modul text, peste 2000 de
 * caractere trece singur pe embed-uri.
 */
export function allianceAnnouncementMessage(text: string, ticketConfig: ReturnType<typeof getTicketConfig>) {
  const image = allianceAnnouncementImageEmbed(
    ticketConfig.allianceAnnouncementImageUrl,
    ticketConfig.allianceAnnouncementImageMode,
    ticketConfig.allianceAnnouncementThumbnailUrl,
  );
  if (ticketConfig.allianceAnnouncementMode !== "embed" && text.length <= 2_000) {
    return { content: text, ...(image ? { embeds: [image] } : {}) };
  }
  const chunks = chunkText(text.slice(0, 5_800), 4_000);
  const embeds = chunks.map((chunk, index) => index === 0
    ? allianceAnnouncementEmbed(chunk, ticketConfig.allianceAnnouncementImageUrl, ticketConfig.allianceAnnouncementImageMode, ticketConfig.allianceAnnouncementThumbnailUrl)
    : new EmbedBuilder().setColor(CRIMSON).setDescription(chunk));
  return { embeds };
}

/** Un text lung în mai multe câmpuri de embed (Discord: max 1024 pe câmp), tăiat la rânduri. */
export function longField(name: string, value: string): Array<{ name: string; value: string; inline: false }> {
  const chunks: string[] = [];
  let rest = value;
  while (rest.length > 1024) {
    const cut = rest.lastIndexOf("\n", 1024) > 500 ? rest.lastIndexOf("\n", 1024) : rest.lastIndexOf(" ", 1024) > 500 ? rest.lastIndexOf(" ", 1024) : 1024;
    chunks.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  chunks.push(rest || "—");
  return chunks.map((chunk, index) => ({ name: index ? `${name} (continuare)` : name, value: chunk, inline: false as const }));
}

function safeAnswer(
  value: string | undefined,
  fallback = "—",
  maxLength = DISCORD_PARAGRAPH_INPUT_MAX_LENGTH,
): string {
  return (value?.trim() || fallback)
    .replace(/@/g, "@\u200b")
    .slice(0, Math.min(Math.max(1, maxLength), PARTNERSHIP_DESCRIPTION_MAX_LENGTH));
}

export function staffOracleReviewPayload(username: string, staffRoleId = STAFF_REVIEW_ROLE_ID): {
  content: string;
  embeds: EmbedBuilder[];
  allowedMentions: { parse: never[]; roles: string[] };
} {
  const safeUsername = safeAnswer(username, "călătorul");
  const embed = new EmbedBuilder()
    .setColor(GOLD)
    .setTitle("🕯️ Oracolul · Rezumat pentru evaluare")
    .setDescription(
      `Am primit și am așezat sub lumina Cenușii cele opt răspunsuri ale lui **${safeUsername}**. ` +
        "Contractul este complet; urmează verificarea omenească, nu un verdict automat.",
    )
    .addFields(
      {
        name: "📊 Starea dosarului",
        value: "COMPLET · în așteptarea evaluării staffului",
        inline: false,
      },
      {
        name: "🛡️ Responsabili",
        value:
          `Rolul <@&${staffRoleId}> verifică răspunsurile și comunică decizia finală.`,
        inline: false,
      },
      {
        name: "📜 Următorul pas",
        value:
          "Rămâi în ticket până când Străjerii rostesc hotărârea. " +
          "Oracolul nu promite acceptarea.",
        inline: false,
      },
    )
    .setFooter({ text: "Oracolul Cenușii · Contract pecetluit pentru revizuire" })
    .setTimestamp();
  if (TICKET_SEAL) embed.setThumbnail(TICKET_SEAL);

  return {
    content: `<@&${staffRoleId}>`,
    embeds: [embed],
    allowedMentions: { parse: [], roles: [staffRoleId] },
  };
}

export function partnershipSummaryEmbed(
  username: string,
  answers: Record<string, string>,
  statusText = "COMPLET · pregătit pentru publicarea automată",
  includeLegacyFields = true,
): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setColor(CRIMSON)
    .setTitle("🤝 Contract de Parteneriat · Cerere completată")
    .setAuthor({
      name: `${safeAnswer(username, "Reprezentant", 256)} · Solicitant`,
    })
    .setDescription(
      "Datele de mai jos formează anunțul alianței, care va fi publicat automat.",
    )
    .addFields({
      name: "📊 Starea dosarului",
      value: statusText,
      inline: false,
    })
    .setFooter({ text: "Regatul Cenușii · Publicare automată în canalul configurat" })
    .setTimestamp();
  if (TICKET_SEAL) embed.setThumbnail(TICKET_SEAL);
  if (includeLegacyFields) embed.addFields(
      {
        name: "🏰 Numele serverului",
        value: safeAnswer(answers.server_name),
        inline: false,
      },
      {
        // Rezumatul arată începutul; textul întreg e în previzualizare și în anunț.
        name: "📝 Descrierea serverului",
        value: shortened(safeAnswer(answers.description, "—", PARTNERSHIP_DESCRIPTION_MAX_LENGTH), 1_000),
        inline: false,
      },
      {
        name: "🔗 Linkul serverului",
        value: safeAnswer(answers.invite),
        inline: false,
      },
      {
        name: "👤 Reprezentantul serverului",
        value: safeAnswer(answers.representative),
        inline: false,
      },
      {
        name: "👥 Membri și activitate",
        value: safeAnswer(answers.members),
        inline: false,
      },
      {
        name: "🕯️ Motivul alianței",
        value: safeAnswer(answers.motivation),
        inline: false,
      },
      {
        name: "🎁 Ce oferă serverul",
        value: safeAnswer(answers.offer),
        inline: false,
      },
      {
        name: "📜 Așteptări și reguli",
        value: safeAnswer(answers.terms),
        inline: false,
      },
  );
  return embed;
}

function partnershipAnswersForCustomFlow(
  flow: TicketFlowConfig,
  answers: Record<string, string>,
): Record<string, string> {
  const legacyKeys = [
    "server_name",
    "representative",
    "invite",
    "members",
    "description",
    "motivation",
    "offer",
    "terms",
  ];
  const orderedAnswers = flow.questions.map((question) => answers[question.key]);
  return {
    ...answers,
    ...Object.fromEntries(
      legacyKeys.map((key, index) => [
        key,
        answers[key] ?? orderedAnswers[index] ?? "—",
      ]),
    ),
  };
}

export function partnershipConfirmRow(userId: string): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`ticket_alliance_post_${userId}`)
      .setLabel("📣 Confirmă și publică")
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`ticket_alliance_reject_${userId}`)
      .setLabel("Refuză pactul")
      .setStyle(ButtonStyle.Danger),
  );
}

export function partnershipHasUnder200Members(value: string | undefined): boolean {
  const normalized = value?.trim().replace(/\s/g, "") ?? "";
  const match = normalized.match(/\d{1,3}(?:[.,]\d{3})*|\d+/);
  if (!match) return false;
  const total = Number(match[0].replace(/[.,](?=\d{3}(?:\D|$))/g, ""));
  return Number.isFinite(total) && total < 200;
}

function addSmallServerPromotionRule(
  embed: EmbedBuilder,
  members: string | undefined,
): void {
  if (partnershipHasUnder200Members(members)) {
    embed.addFields({
      name: "📌 Regula promovării",
      value: "Serverele cu sub 200 de membri se promovează fără niciun ping.",
      inline: false,
    });
  }
}

/** După publicare: link spre site și „Repostează” (anunțul pleacă din nou, sus în canal). */
export function allianceAfterPostRow(applicantId: string): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(ALLIANCES_SITE_URL).setLabel("🌐 Vezi pe site"),
    new ButtonBuilder().setCustomId(`ticket_alliance_repost_${applicantId}`).setStyle(ButtonStyle.Secondary).setLabel("🔁 Repostează"),
  );
}

export function partnershipDraftEmbed(
  username: string,
  answers: Record<string, string>,
  statusText?: string,
): EmbedBuilder {
  const embed = partnershipSummaryEmbed(username, answers, statusText)
    .setColor(GOLD)
    .setTitle("🤝 Contract de Parteneriat · Draft de publicare")
    .setDescription(
      "Draftul este vizibil doar în ticket. Revizuiește informațiile, apoi editează sau publică pactul.",
    )
    .addFields({
      name: "👤 Persoana care a deschis ticketul",
      value: safeAnswer(username, "Reprezentant"),
      inline: false,
    })
    .setFooter({ text: "Draft diplomatic · Nu este publicat încă" })
    .setTimestamp();
  addSmallServerPromotionRule(embed, answers.members);
  if (TICKET_SEAL) embed.setThumbnail(TICKET_SEAL);
  return embed;
}

function partnershipPublishedEmbed(
  username: string,
  answers: Record<string, string>,
): EmbedBuilder {
  return partnershipDraftEmbed(
    username,
    answers,
    "PUBLICAT · anunțul a fost trimis în canalul configurat",
  )
    .setTitle("🤝 Contract de Parteneriat · Publicat")
    .setDescription("Anunțul comunității partenere este publicat în canalul alianțelor.")
    .setFooter({ text: "Parteneriat publicat · Regatul Cenușii" });
}

/** Pagina publică unde apar alianțele publicate. */
export const ALLIANCES_SITE_URL = "https://codelinked.app/promovare";

export function partnershipPublishRow(userId: string): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`ticket_alliance_post_${userId}`)
      .setLabel("✅ Acceptă și publică")
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`ticket_alliance_edit_${userId}`)
      .setLabel("✏️ Modifică")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`ticket_alliance_reject_${userId}`)
      .setLabel("⛔ Respinge")
      .setStyle(ButtonStyle.Danger),
  );
}

/** A doua linie de butoane la verificarea alianței: regulile și tag-ul la publicare. */
export function partnershipToolsRow(userId: string, ping: boolean, mention: string): ActionRowBuilder<ButtonBuilder> {
  const label = mention === "everyone" ? "@everyone" : mention === "here" ? "@here" : mention ? "rolul ales" : "";
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`ticket_alliance_rules_${userId}`).setLabel("🔍 Verifică regulile").setStyle(ButtonStyle.Secondary),
    ...(label ? [new ButtonBuilder()
      .setCustomId(`ticket_alliance_ping_${userId}`)
      .setLabel(ping ? `🔔 Tag la publicare: ${label}` : "🔕 Fără tag la publicare")
      .setStyle(ping ? ButtonStyle.Primary : ButtonStyle.Secondary)] : []),
    new ButtonBuilder().setCustomId(`ticket_alliance_tag_${userId}`).setLabel(label ? "✏️ Alt tag" : "🔔 Alege tag-ul").setStyle(ButtonStyle.Secondary),
  );
}

/** Tag-ul pentru anunțul de alianță, dacă e cerut. */
export function allianceMentionPayload(mention: string, ping: boolean): { content: string; allowedMentions: { parse: Array<"everyone">; roles: string[] } } | null {
  if (!ping || !mention) return null;
  if (mention === "everyone" || mention === "here") return { content: `@${mention}`, allowedMentions: { parse: ["everyone"], roles: [] } };
  return { content: `<@&${mention}>`, allowedMentions: { parse: [], roles: [mention] } };
}

/** Rezumatul, regulile și previzualizarea. `keepHall` = sala e deja în mesaj și nu s-a schimbat, deci nu se mai desenează. */
async function allianceReviewPayload(
  client: ModalSubmitInteraction["client"],
  guildId: string | null,
  channelId: string | null,
  applicantId: string,
  state: TicketProgressRecord,
  fallbackName: string,
  keepHall = false,
) {
  const ticketConfig = getTicketConfig(guildId);
  const answers = state.answers!, name = state.applicantUsername ?? fallbackName;
  const [input, rules] = await Promise.all([
    alliancePostInput(client, guildId, answers, name, applicantId),
    checkAllianceRules(client as never, ticketConfig.allianceRules, answers, `ticket_progress:${channelId}:${applicantId}`)
      .catch(() => null),
  ]);
  const preview = await allianceAnnouncementPreview(input, keepHall);
  const ping = state.alliancePing ?? pingByDefault(ticketConfig.allianceMention, input.stats.totalMembers);
  return {
    payload: {
      embeds: reviewEmbeds(partnershipDraftEmbed(name, answers), preview.embed, rules?.embed),
      components: [partnershipPublishRow(applicantId), partnershipToolsRow(applicantId, ping, ticketConfig.allianceMention)],
      ...(keepHall ? {} : { files: preview.files, attachments: [] }),
    },
    rulesEmbed: rules?.embed ?? null,
  };
}

/** Sala din previzualizare e deja în mesaj? */
const hasHall = (message: { attachments?: { some?: (test: (file: { name: string }) => boolean) => boolean } }) => message.attachments?.some?.((file) => file.name === HALL_FILE) === true;

/** Cine poate schimba tag-ul alianțelor pentru tot serverul. */
const canChooseTag = (interaction: ButtonInteraction | RoleSelectMenuInteraction) =>
  memberHasStaffReviewRole(interaction.member, getTicketConfig(interaction.guildId).staffReviewRoleId) && interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) === true;

function allianceTagMenu(applicantId: string) {
  const button = (value: string, label: string) => new ButtonBuilder().setCustomId(`ticket_alliance_tagset_${value}_${applicantId}`).setLabel(label).setStyle(ButtonStyle.Secondary);
  return {
    content: "🔔 **Pe cine anunță botul când publică o alianță?**\nAlege un rol sau apasă un buton. Rămâne așa la toate alianțele; pentru una anume îl poți opri din tichet.",
    components: [
      new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(new RoleSelectMenuBuilder().setCustomId(`ticket_alliance_tagrole_${applicantId}`).setPlaceholder("Alege rolul")),
      new ActionRowBuilder<ButtonBuilder>().addComponents(button("here", "@here"), button("everyone", "@everyone"), button("none", "Fără tag")),
    ],
  };
}

/** Salvează tag-ul ales din Discord și îl arată pe butonul din tichet. */
export async function handleAllianceTagChoice(interaction: ButtonInteraction | RoleSelectMenuInteraction): Promise<boolean> {
  const picked = /^ticket_alliance_tag(?:set_(here|everyone|none)|role)_(\d+)$/.exec(interaction.customId);
  if (!picked || !interaction.guildId || !interaction.channelId) return false;
  if (!canChooseTag(interaction)) {
    await interaction.reply({ content: "🛡️ Tag-ul îl alege cineva din staff care poate gestiona serverul.", flags: MessageFlags.Ephemeral });
    return true;
  }
  const mention = interaction.isRoleSelectMenu() ? interaction.values[0] ?? "" : picked[1] === "none" ? "" : picked[1]!;
  if (mention === interaction.guildId) {
    await interaction.reply({ content: "Pentru toți membrii apasă butonul **@everyone**.", flags: MessageFlags.Ephemeral });
    return true;
  }
  await interaction.deferUpdate();
  const next = { ...getTicketConfig(interaction.guildId), allianceMention: mention };
  await saveTicketConfig(interaction.guildId, next);
  setTicketConfig(interaction.guildId, next);
  await interaction.editReply({
    content: mention ? `✅ De acum, la publicarea unei alianțe botul anunță ${mention === "here" || mention === "everyone" ? `@${mention}` : `<@&${mention}>`}.` : "✅ De acum, alianțele se publică fără tag.",
    components: [], allowedMentions: { parse: [] },
  });
  const applicantId = picked[2]!, state = await getTicketProgress(interaction.channelId, applicantId, true);
  if (!state?.answers || state.status !== "completed" || state.alliancePosted || !state.responseMessageId) return true;
  // Alegerea de acum contează mai mult decât un „fără tag” apăsat înainte.
  if (state.alliancePing !== undefined) { delete state.alliancePing; await persistTicketProgress(interaction.channelId, applicantId, state); }
  const message = await interaction.channel?.messages.fetch(state.responseMessageId).catch(() => null);
  if (message) {
    const { payload } = await allianceReviewPayload(interaction.client, interaction.guildId, interaction.channelId, applicantId, state, "Reprezentant", hasHall(message));
    await message.edit(payload).catch((err) => logger.warn({ err, channelId: interaction.channelId }, "Alliance review message could not be refreshed"));
  }
  return true;
}

export interface AllianceInviteStats {
  totalMembers: number | null;
  onlineMembers: number | null;
  expiresAt: string | null;
  expiryChecked: boolean;
  /** Iconița serverului partener, pentru card. */
  iconUrl?: string | null;
}

interface AllianceInviteClient {
  fetchInvite?: unknown;
}

function manualAllianceStats(value: string | undefined): AllianceInviteStats {
  const numbers = (value ?? "").match(/\d[\d.,\s]*/g)
    ?.map((entry) => Number(entry.replace(/[.,\s]/g, "")))
    .filter((entry) => Number.isFinite(entry)) ?? [];
  return {
    totalMembers: numbers[0] ?? null,
    onlineMembers: numbers[1] ?? null,
    expiresAt: null,
    expiryChecked: false,
  };
}

export async function fetchAllianceInviteStats(
  client: AllianceInviteClient,
  invite: string | undefined,
): Promise<AllianceInviteStats> {
  if (!invite?.trim() || typeof client.fetchInvite !== "function") {
    return { totalMembers: null, onlineMembers: null, expiresAt: null, expiryChecked: false };
  }
  try {
    const fetched = await (
      client.fetchInvite as (
        invite: string,
        options: { withCounts: boolean },
      ) => Promise<{
        memberCount?: number | null;
        presenceCount?: number | null;
        expiresAt?: Date | null;
        guild?: { iconURL?: (options: { extension: "png"; size: 256; forceStatic: true }) => string | null } | null;
      }>
    )(invite.trim(), { withCounts: true });
    return {
      totalMembers: typeof fetched.memberCount === "number"
        ? fetched.memberCount
        : null,
      onlineMembers: typeof fetched.presenceCount === "number"
        ? fetched.presenceCount
        : null,
      expiresAt: fetched.expiresAt?.toISOString() ?? null,
      expiryChecked: true,
      iconUrl: fetched.guild?.iconURL?.({ extension: "png", size: 256, forceStatic: true }) ?? null,
    };
  } catch (error) {
    logger.debug({ error }, "Alliance invite counts are unavailable");
    return { totalMembers: null, onlineMembers: null, expiresAt: null, expiryChecked: false };
  }
}

export function allianceAnnouncementText(
  answers: Record<string, string>,
  applicantUsername: string,
  applicantId?: string,
  template = DEFAULT_TICKET_CONFIG.allianceAnnouncementTemplate,
  stats?: AllianceInviteStats,
  /** Când a fost publicat; la o editare rămâne data veche. */
  publishedAt = Date.now(),
): string {
  const applicantMention = applicantId && /^\d+$/.test(applicantId)
    ? `<@${applicantId}>`
    : safeAnswer(applicantUsername, "Reprezentant");
  const manualStats = manualAllianceStats(answers.members);
  const timestamp = Math.floor(publishedAt / 1_000);
  const values: Record<string, string> = {
    server_name: safeAnswer(answers.server_name, "Comunitatea parteneră", 200),
    representative: safeAnswer(answers.representative, "Reprezentant"),
    invite: safeAnswer(answers.invite, "Nedisponibil", 300),
    members: safeAnswer(answers.members, "Nedisponibil"),
    members_total: String(stats?.totalMembers ?? manualStats.totalMembers ?? "Nedisponibil"),
    members_online: String(stats?.onlineMembers ?? manualStats.onlineMembers ?? "Nedisponibil"),
    description: safeAnswer(answers.description, "Comunitatea nu a oferit o descriere.", PARTNERSHIP_DESCRIPTION_MAX_LENGTH),
    motivation: safeAnswer(answers.motivation),
    offer: safeAnswer(answers.offer),
    terms: safeAnswer(answers.terms),
    applicant: safeAnswer(applicantUsername, "Reprezentant"),
    applicant_mention: applicantMention,
    timestamp: `<t:${timestamp}:F>`,
    timestamp_relative: `<t:${timestamp}:R>`,
    date: `<t:${timestamp}:D>`,
    time: `<t:${timestamp}:t>`,
    year: String(new Date().getUTCFullYear()),
  };
  return template
    .replace(/\{([a-z0-9_]+)\}/gi, (match, key: string) => values[key] ?? match)
    .slice(0, 5_800);
}

export function allianceAnnouncementEmbed(
  text: string,
  imageUrl?: string,
  imageMode: "none" | "large" | "thumbnail" = "none",
  thumbnailUrl?: string,
): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setColor(CRIMSON)
    .setDescription(text)
    .setFooter({ text: "Parteneriat publicat · Regatul Cenușii" })
    .setTimestamp();
  applyAllianceAnnouncementImage(embed, imageUrl, imageMode, thumbnailUrl);
  return embed;
}

function applyAllianceAnnouncementImage(
  embed: EmbedBuilder,
  rawImageUrl: string | undefined,
  imageMode: "none" | "large" | "thumbnail",
  rawThumbnailUrl?: string,
): void {
  const imageUrl = publicTicketImageUrl(rawImageUrl);
  const thumbnailUrl = publicTicketImageUrl(rawThumbnailUrl);
  if (thumbnailUrl) embed.setThumbnail(thumbnailUrl);
  if (!imageUrl) return;
  if (imageMode === "thumbnail") {
    if (!thumbnailUrl) embed.setThumbnail(imageUrl);
  } else if (imageMode === "large") {
    embed.setImage(imageUrl);
  }
}

export function allianceAnnouncementImageEmbed(
  imageUrl: string | undefined,
  imageMode: "none" | "large" | "thumbnail",
  thumbnailUrl?: string,
): EmbedBuilder | null {
  if (
    !publicTicketImageUrl(thumbnailUrl) &&
    (!publicTicketImageUrl(imageUrl) || imageMode === "none")
  ) return null;
  const embed = new EmbedBuilder().setColor(CRIMSON);
  applyAllianceAnnouncementImage(embed, imageUrl, imageMode, thumbnailUrl);
  return embed;
}

export function allianceRecruitmentEmbed(
  answers: Record<string, string>,
  applicantUsername: string,
): EmbedBuilder {
  const serverName = safeAnswer(answers.server_name, "Comunitatea parteneră");
  const embed = new EmbedBuilder()
    .setColor(CRIMSON)
    .setTitle(`🤝 ${serverName} · Partener al Regatului Cenușii`.slice(0, 256))
    .setDescription(
      `✨ Descoperă comunitatea **${serverName}** și legătura ei cu Regatul Cenușii.\n\n` +
        safeAnswer(answers.description, "Comunitatea nu a oferit o descriere."),
    )
    .addFields(
      {
        name: "👤 Reprezentantul serverului",
        value: safeAnswer(answers.representative || applicantUsername),
        inline: true,
      },
      {
        name: "🧑‍💻 Propus de",
        value: safeAnswer(applicantUsername),
        inline: true,
      },
      {
        name: "👥 Membri și activitate",
        value: safeAnswer(answers.members),
        inline: true,
      },
      {
        name: "🔗 Link de invitație",
        value: safeAnswer(answers.invite),
        inline: false,
      },
      {
        name: "🕯️ De ce caută alianța",
        value: safeAnswer(answers.motivation),
        inline: false,
      },
      {
        name: "🎁 Ce oferă comunitatea",
        value: safeAnswer(answers.offer),
        inline: false,
      },
      {
        name: "📜 Așteptări și reguli",
        value: safeAnswer(answers.terms),
        inline: false,
      },
    )
    .setFooter({ text: "Alianță confirmată de staff · Regatul Cenușii" })
    .setTimestamp();
  if (TICKET_SEAL) embed.setThumbnail(TICKET_SEAL);
  return embed;
}

export function allianceStaffNotificationText(
  applicantUsername: string,
  staffRoleId = STAFF_REVIEW_ROLE_ID,
): string {
  const applicant = safeAnswer(applicantUsername, "un membru");
  return (
    `<@&${staffRoleId}>\n` +
    `📨 O nouă cerere de alianță a fost completată de ${applicant} și așteaptă confirmarea staffului.`
  );
}

export const DEFAULT_ALLIANCE_RECRUITMENT_TEXT = [
    "🌫️ Regatul Cenușii își deschide porțile",
    "Pentru cei destul de curajoși să pășească în umbră, Regatul Cenușii rămâne un tărâm unde magia veche, cavalerii de oțel și forțele întunecate coexistă într-o armonie plină de mister și eleganță. 👑⚔️",
    "",
    "🕯️ Ce te așteaptă în Regat:",
    "✨ Comunitate activă, primitoare și matură",
    "⚔️ Evenimente tematice, activități și provocări pentru toți",
    "🎭 Roluri unice, progresie pe nivel și sisteme bine puse la punct",
    "📜 Zone de socializare, jocuri, confesiuni și relaxare",
    "🛡️ Staff prezent, organizat și gata să ajute",
    "🌌 Atmosferă cinematică, cu identitate și lore propriu",
    "🎮 Mini-joc interactiv personalizat, creat special pentru membrii regatului — un sistem unic care aduce viață și dinamism poveștii",
    "",
    "Fiecare membru devine parte din legenda noastră, iar fiecare pas în regat te apropie de umbra care te alege.",
    "",
    "Tag: || @here || || @everyone ||",
    REGAT_RECRUITMENT_GIF_URL,
    `🔗${REGAT_INVITE_URL}`,
  ].join("\n");

export function allianceRecruitmentAnnouncementText(customText?: string): string {
  return (customText?.trim() || DEFAULT_ALLIANCE_RECRUITMENT_TEXT).slice(
    0,
    DISCORD_MESSAGE_MAX_LENGTH,
  );
}

export function allianceRecruitmentTextModal(currentText: string): ModalBuilder {
  const text = new TextInputBuilder()
    .setCustomId("alliance_recruitment_text")
    .setLabel("Textul mesajului de alianță")
    .setStyle(TextInputStyle.Paragraph)
    .setRequired(true)
    .setMaxLength(DISCORD_MESSAGE_MAX_LENGTH)
    .setValue(currentText.slice(0, DISCORD_MESSAGE_MAX_LENGTH));

  return new ModalBuilder()
    .setCustomId("alliance_recruitment_text_modal")
    .setTitle("Editează textul alianței")
    .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(text));
}

export async function allianceRecruitmentTextForGuild(
  guildId: string,
): Promise<string> {
  const customText = await loadAllianceRecruitmentText(guildId);
  return allianceRecruitmentAnnouncementText(customText ?? undefined);
}

export function partnershipEditModal(
  userId: string,
  answers: Record<string, string>,
): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId(`ticket_form_alliance_edit_submit_${userId}`)
    .setTitle("Editează draftul alianței");
  const serverName = input("alliance_server_name", "Numele serverului", "Ex.: Regatul Umbrelor");
  const description = input(
    "alliance_description",
    "Descrierea serverului",
    "Descrieți serverul fără linkul de invitație.",
    TextInputStyle.Paragraph,
    true,
    PARTNERSHIP_DESCRIPTION_MAX_LENGTH,
  );
  const invite = input("alliance_invite", "Linkul serverului", "https://discord.gg/...");
  const regatDescription = input(
    "alliance_regat_description",
    "Descrierea Regatului Cenușii",
    "Descrierea care va apărea în anunț.",
    TextInputStyle.Paragraph,
  );
  serverName.setValue(safeAnswer(answers.server_name, "", DISCORD_SHORT_INPUT_MAX_LENGTH));
  description.setValue(
    safeAnswer(answers.description, "", PARTNERSHIP_DESCRIPTION_MAX_LENGTH),
  );
  invite.setValue(safeAnswer(answers.invite, "", DISCORD_SHORT_INPUT_MAX_LENGTH));
  regatDescription.setValue(
    REGATUL_CENUSII_DESCRIPTION.slice(0, DISCORD_PARAGRAPH_INPUT_MAX_LENGTH),
  );
  modal.addComponents(
    new ActionRowBuilder<TextInputBuilder>().addComponents(serverName),
    new ActionRowBuilder<TextInputBuilder>().addComponents(description),
    new ActionRowBuilder<TextInputBuilder>().addComponents(invite),
    new ActionRowBuilder<TextInputBuilder>().addComponents(regatDescription),
  );
  return modal;
}

function fieldValue(interaction: ModalSubmitInteraction, id: string): string {
  return interaction.fields.getTextInputValue(id);
}

export function isStaffTagRefusal(value: string): boolean {
  const normalized = value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  return /^(nu|n|no)\b/.test(normalized) ||
    /\b(refuz|nu vreau|nu accept|nu pot|niciodata)\b/.test(normalized);
}

export function ticketQuestionModal(
  kind: OracleTicketKind,
  key: string,
  guildId?: string | null,
  channelId?: string | null,
): ModalBuilder | null {
  const question = ticketQuestion(kind, key, guildId);
  if (!question) return null;
  const limited = isPartnerDescription(kind, question);
  const field = input(
    "answer",
    question.label.slice(0, 45),
    limited ? `${PARTNER_DESCRIPTION.text} ${question.placeholder}` : question.placeholder,
    question.multiline ? TextInputStyle.Paragraph : TextInputStyle.Short,
    question.required !== false,
    ...(limited ? [PARTNER_DESCRIPTION.max] : []),
  );
  if (limited) field.setMinLength(PARTNER_DESCRIPTION.min);
  const caseId = kind === "appeal" && channelId && isAppealCaseQuestion(question) ? appealCasePrefill.get(channelId) : undefined;
  if (caseId) field.setValue(caseId);

  return new ModalBuilder()
    .setCustomId(`ticket_answer_${kind}_${question.key}`)
    .setTitle(`${TICKET_LABELS[kind]} · Răspuns`)
    .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(field));
}

/**
 * Appeal tickets opened from the "Contestă" button of a warn or timeout DM:
 * channel id → the case id, so the case question comes filled in.
 */
const appealCasePrefill = new Map<string, string>();

function isAppealCaseQuestion(question: TicketQuestion): boolean {
  return question.key === "case_id" || /\bcaz/i.test(question.label);
}

/**
 * The "Contestă" button in a warn or timeout DM: opens the member's private
 * appeal ticket on that server, with the case id filled in. Only the
 * sanctioned member can use it, and only while they are still on the server.
 */
async function handleSanctionDmAppealButton(interaction: ButtonInteraction): Promise<boolean> {
  const match = interaction.customId.match(/^ticket_appealcase_(\d{15,25})_([0-9a-f-]{36})$/i);
  if (!match) return false;
  const guildId = match[1]!;
  const caseId = match[2]!;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const guild = interaction.client.guilds.cache.get(guildId);
  if (!guild) {
    await interaction.editReply({ content: "❌ Botul nu mai este pe acel server." });
    return true;
  }
  const member = await guild.members.fetch(interaction.user.id).catch(() => null);
  if (!member) {
    await interaction.editReply({ content: "❌ Nu mai ești pe server, deci nu poți deschide un tichet acolo." });
    return true;
  }
  const sanctionCase = await moderationStore.getCase(guildId, caseId).catch(() => null);
  if (!sanctionCase || sanctionCase.subjectId !== interaction.user.id) {
    await interaction.editReply({ content: "❌ Cazul nu a fost găsit sau nu este al tău." });
    return true;
  }
  const ticketConfig = getTicketConfig(guildId);
  const parentId = ticketConfig.categories.appeal;
  if (!parentId) {
    await interaction.editReply({ content: "❌ Serverul nu are tichetele de contestație pornite. Scrie-i unui membru din staff." });
    return true;
  }
  const wantedTopic = ownedTicketTopic("appeal", interaction.user.id);
  const open = guild.channels.cache.find((channel) =>
    channel.parentId === parentId && "topic" in channel && (channel as { topic?: string | null }).topic === wantedTopic);
  if (open) {
    appealCasePrefill.set(open.id, caseId);
    await interaction.editReply({ content: `📨 Ai deja un tichet de contestație deschis: <#${open.id}>` });
    return true;
  }
  try {
    const ticket = await guild.channels.create({
      name: privateTicketName("appeal", interaction.user.username),
      type: 0,
      parent: parentId,
      topic: wantedTopic,
      permissionOverwrites: privateTicketOverwrites(guild, interaction.client.user!.id, interaction.user.id, ticketConfig.staffReviewRoleId),
      reason: `Appeal ticket for case ${caseId} opened by ${interaction.user.id} from the sanction DM`,
    });
    appealCasePrefill.set(ticket.id, caseId);
    await ticket.send({
      content: `⚖️ <@${interaction.user.id}> contestă cazul \`${caseId}\`. Apasă butonul de mai jos ca să începi: ID-ul cazului e deja completat.`,
      allowedMentions: { users: [interaction.user.id] },
    }).catch(() => null);
    await interaction.editReply({ content: `🔒 Tichetul tău de contestație a fost creat pe **${guild.name}**: <#${ticket.id}>` });
  } catch (error) {
    logger.error({ error, guildId, userId: interaction.user.id, caseId }, "Could not create appeal ticket from sanction DM");
    await interaction.editReply({ content: "❌ Tichetul nu a putut fi creat. Scrie-i unui membru din staff." });
  }
  return true;
}

export function isTicketPanelMessage(
  message: Message,
  botId: string,
  expectedKind?: OracleTicketKind,
): boolean {
  if (message.author.id !== botId) return false;
  const ids = componentIds(message.components);
  return ids.some((id) => /^ticket_(?:start_(?:staff|partnership|help_report|appeal)|status_(?:staff|partnership|help_report|appeal)_(?:completed|rejected))$/.test(id))
    && (!expectedKind || ids.some((id) => id === `ticket_start_${expectedKind}` || id.startsWith(`ticket_status_${expectedKind}_`)));
}

async function lockTicketPanel(
  interaction: ModalSubmitInteraction,
  kind: OracleTicketKind,
  status: "completed" | "rejected",
): Promise<void> {
  const state = await getTicketProgress(interaction.channelId, interaction.user.id);
  if (!state?.panelMessageId || !interaction.channel?.isTextBased() || !("messages" in interaction.channel)) {
    return;
  }

  try {
    const panelMessage = await interaction.channel.messages.fetch(state.panelMessageId);
    await panelMessage.edit({ components: [ticketStatusRow(kind, status)] });
  } catch (err) {
    logger.warn(
      { err, channelId: interaction.channelId, panelMessageId: state.panelMessageId, status },
      "Could not lock completed ticket contract button",
    );
  }
}

type AlliancePublicationResult =
  | { status: "published"; progress: TicketProgressState; publicChannelId: string }
  | { status: "already-published"; progress: TicketProgressState }
  | { status: "in-progress" }
  | { status: "failed"; message: string; publicMessageSent: boolean };

async function publishCompletedAlliance(
  interaction: ModalSubmitInteraction,
): Promise<AlliancePublicationResult> {
  const guildId = interaction.guildId;
  const channelId = interaction.channelId;
  const applicantId = interaction.user.id;
  const ticketConfig = getTicketConfig(guildId);
  if (!guildId || !channelId || guildId !== ticketConfig.allianceOwnerGuildId) {
    return {
      status: "failed",
      message: "Publicarea automată nu este configurată pentru acest server.",
      publicMessageSent: false,
    };
  }
  if (!ticketConfig.alliancePublicChannelId) {
    return {
      status: "failed",
      message: "Canalul public al alianțelor nu este configurat.",
      publicMessageSent: false,
    };
  }

  const publicChannel = await interaction.client.channels
    .fetch(ticketConfig.alliancePublicChannelId)
    .catch(() => null);
  const fetchedGuildId =
    publicChannel &&
    typeof publicChannel === "object" &&
    "guildId" in publicChannel &&
    typeof publicChannel.guildId === "string"
      ? publicChannel.guildId
      : null;
  if (
    !publicChannel?.isTextBased() ||
    !("send" in publicChannel) ||
    fetchedGuildId !== guildId
  ) {
    return {
      status: "failed",
      message: `Canalul alianțelor (<#${ticketConfig.alliancePublicChannelId}>) nu este disponibil în acest server.`,
      publicMessageSent: false,
    };
  }

  const claimedState = await claimTicketAlliancePublication(
    channelId,
    applicantId,
  );
  if (!claimedState) {
    const currentState = await getTicketProgress(
      channelId,
      applicantId,
      true,
    );
    if (currentState?.alliancePosted) {
      return { status: "already-published", progress: currentState };
    }
    return { status: "in-progress" };
  }
  ticketProgress.set(
    ticketProgressKey(channelId, applicantId),
    claimedState,
  );

  let publicMessageSent = false;
  try {
    const input = await alliancePostInput(interaction.client, guildId, claimedState.answers!, claimedState.applicantUsername ?? interaction.user.username, applicantId);
    const inviteStats = input.stats;
    const { payload } = await alliancePost(input, publicChannel, null);
    const publicMessage = await publicChannel.send({ ...payload, allowedMentions: { parse: [], users: [applicantId] } });
    publicMessageSent = true;
    const finishedState = await finishTicketAlliancePublication(
      channelId,
      applicantId,
      publicMessage.id,
      publicChannel.id,
      inviteStats.expiresAt ? new Date(inviteStats.expiresAt) : null,
      inviteStats.expiryChecked,
    );
    if (!finishedState) {
      throw new Error("Alliance publication claim was lost before it could be finalized");
    }
    ticketProgress.set(
      ticketProgressKey(channelId, applicantId),
      finishedState,
    );
    return {
      status: "published",
      progress: finishedState,
      publicChannelId: ticketConfig.alliancePublicChannelId,
    };
  } catch (error) {
    logger.error(
      {
        error,
        guildId,
        channelId: interaction.channelId,
        publicChannelId: ticketConfig.alliancePublicChannelId,
      },
      "Automatic alliance announcement could not be published",
    );
    if (!publicMessageSent) {
      const releasedState = await releaseTicketAlliancePublication(
        channelId,
        applicantId,
      ).catch(() => null);
      if (releasedState) {
        ticketProgress.set(
          ticketProgressKey(channelId, applicantId),
          releasedState,
        );
      }
    }
    return {
      status: "failed",
      message: publicMessageSent
        ? "Anunțul a fost trimis, dar starea nu s-a putut salva. Verifică acel canal înainte de o nouă încercare."
        : "Publicarea automată a eșuat. Verifică permisiunile botului în canalul alianțelor.",
      publicMessageSent,
    };
  }
}

async function updateAutoPublishedAllianceSummary(
  interaction: ModalSubmitInteraction,
  responseMessage: Message,
  result: AlliancePublicationResult,
): Promise<void> {
  const applicantId = interaction.user.id;
  const username = interaction.user.globalName ?? interaction.user.username;
  try {
    const currentState = await getTicketProgress(interaction.channelId, applicantId, true);
    const answers = currentState?.answers;
    if (!answers) return;

    if (result.status === "published") {
      await responseMessage.edit({
        content: `✅ Cererea a fost publicată automat în <#${result.publicChannelId}>.`,
        embeds: [partnershipPublishedEmbed(username, answers)],
        components: [],
        allowedMentions: { parse: [] },
      });
      return;
    }
    if (result.status === "already-published") {
      const channelId = result.progress.alliancePublicChannelId;
      await responseMessage.edit({
        content: channelId
          ? `✅ Cererea era deja publicată în <#${channelId}>.`
          : "✅ Cererea era deja publicată.",
        embeds: [partnershipPublishedEmbed(username, answers)],
        components: [],
        allowedMentions: { parse: [] },
      });
      return;
    }
    if (result.status === "in-progress") {
      await responseMessage.edit({
        content: "⏳ Publicarea automată a cererii este deja în curs. Botul nu va trimite un duplicat.",
        embeds: [partnershipSummaryEmbed(username, answers, "PUBLICARE AUTOMATĂ · în curs")],
        components: [],
        allowedMentions: { parse: [] },
      });
      return;
    }

    const staffRoleId = getTicketConfig(interaction.guildId).staffReviewRoleId;
    await responseMessage.edit({
      content: `<@&${staffRoleId}>\n⚠️ ${result.message}`,
      embeds: [partnershipSummaryEmbed(username, answers, "PUBLICARE AUTOMATĂ · necesită verificare tehnică")],
      components: result.publicMessageSent ? [] : [partnershipPublishRow(applicantId)],
      allowedMentions: { parse: [], roles: [staffRoleId] },
    });
  } catch (error) {
    logger.warn(
      { error, channelId: interaction.channelId, responseMessageId: responseMessage.id },
      "Automatic alliance summary could not be updated",
    );
  }
}

/** Ce știe botul despre o alianță, gata pentru anunț și pentru previzualizare. */
async function alliancePostInput(client: ModalSubmitInteraction["client"], guildId: string | null, answers: Record<string, string>, applicantName: string, applicantId: string): Promise<AlliancePostInput> {
  return {
    guildId: guildId ?? "", guildName: client.guilds?.cache?.get(guildId ?? "")?.name ?? "Regatul Cenușii", answers, applicantId, applicantName,
    config: getTicketConfig(guildId), stats: await fetchAllianceInviteStats(client, answers.invite),
  };
}

/** Previzualizarea anunțului, într-un embed vizibil doar în tichet: textul și poza care apar în canalul alianțelor. */
async function allianceAnnouncementPreview(input: AlliancePostInput, attached: boolean): Promise<{ embed: EmbedBuilder; files: CardFile[] }> {
  const { config } = input, author = { name: "👁️ Previzualizare · așa va arăta anunțul publicat" };
  const image = publicTicketImageUrl(config.allianceAnnouncementImageUrl), thumbnail = publicTicketImageUrl(config.allianceAnnouncementThumbnailUrl);
  if (usesAllianceCard(input)) {
    const { title, body, blocks } = allianceCardText(input), own = config.allianceAnnouncementImageMode === "large" ? image : undefined;
    const hall = own || attached ? null : await allianceHall(input);
    const embed = new EmbedBuilder().setColor(GOLD).setDescription([title ? `## ${title}` : "", body, ...blocks.map((block) => `\n${block}`)].filter(Boolean).join("\n").slice(0, 4_000)).setAuthor(author)
      .setFooter({ text: "La publicare are și butonul „Intră pe server”" });
    if (own || hall || attached) embed.setImage(own ?? `attachment://${HALL_FILE}`);
    if (thumbnail) embed.setThumbnail(thumbnail);
    return { embed, files: hall ? [hall] : [] };
  }
  const text = allianceAnnouncementText(input.answers, input.applicantName, input.applicantId, config.allianceAnnouncementTemplate, input.stats).slice(0, 4_000);
  if (config.allianceAnnouncementMode !== "text") {
    return { embed: allianceAnnouncementEmbed(text, config.allianceAnnouncementImageUrl, config.allianceAnnouncementImageMode, config.allianceAnnouncementThumbnailUrl).setAuthor(author), files: [] };
  }
  const plain = new EmbedBuilder().setColor(0x2b2d31).setDescription(text).setAuthor(author);
  applyAllianceAnnouncementImage(plain, config.allianceAnnouncementImageUrl, config.allianceAnnouncementImageMode, config.allianceAnnouncementThumbnailUrl);
  return { embed: plain, files: [] };
}

/** Formular complet: arată stafului cum va arăta anunțul și așteaptă decizia lui. */
async function showAllianceReview(
  interaction: ModalSubmitInteraction,
  responseMessage: Message,
): Promise<void> {
  const applicantId = interaction.user.id;
  const username = interaction.user.globalName ?? interaction.user.username;
  try {
    const state = await getTicketProgress(interaction.channelId, applicantId, true);
    if (!state?.answers) return;
    const { payload: review } = await allianceReviewPayload(interaction.client, interaction.guildId, interaction.channelId, applicantId, state, username);
    const reviewRoleId = getTicketConfig(interaction.guildId).staffReviewRoleId;
    await responseMessage.edit({
      content:
        `${reviewRoleId ? `<@&${reviewRoleId}> ` : ""}📜 Formular complet. Mai jos: regulile alianței și anunțul exact cum va fi publicat. ` +
        "Stafful îl poate **accepta și publica**, **modifica** sau **respinge**.",
      ...review,
      allowedMentions: { parse: [], roles: reviewRoleId ? [reviewRoleId] : [] },
    });
  } catch (error) {
    logger.error({ error, guildId: interaction.guildId, channelId: interaction.channelId }, "Alliance review could not be shown");
  }
}

async function autoPublishCompletedAlliance(
  interaction: ModalSubmitInteraction,
  responseMessage: Message,
): Promise<void> {
  let result: AlliancePublicationResult;
  try {
    result = await publishCompletedAlliance(interaction);
  } catch (error) {
    logger.error(
      { error, guildId: interaction.guildId, channelId: interaction.channelId },
      "Automatic alliance publication failed before sending",
    );
    result = {
      status: "failed",
      message: "Publicarea automată nu a putut porni. Stafful poate reîncerca din ticket.",
      publicMessageSent: false,
    };
  }
  await updateAutoPublishedAllianceSummary(interaction, responseMessage, result);
}

function messageHasButton(message: Message | undefined, customId: string): boolean {
  return componentIds(message?.components).includes(customId);
}

function actionMatchesResponseMessage(
  interaction: ButtonInteraction,
  responseMessageId: string | undefined,
): boolean {
  return Boolean(
    responseMessageId &&
      interaction.message?.id === responseMessageId,
  );
}

async function rejectTicketAction(
  interaction: ButtonInteraction,
  content: string,
): Promise<true> {
  await interaction.reply({ content, flags: MessageFlags.Ephemeral });
  return true;
}

export async function handleTicketQuestionSelect(
  interaction: StringSelectMenuInteraction,
): Promise<boolean> {
  const match = interaction.customId.match(/^ticket_questions_(staff|partnership|help_report|appeal)$/);
  if (!match) return false;

  const kind = match[1] as OracleTicketKind;
  const selectedKey = interaction.values[0] ?? "";
  const question = ticketQuestion(kind, selectedKey, interaction.guildId);
  const questions = ticketQuestions(interaction.guildId, kind);
  const state = await getTicketProgress(interaction.channelId, interaction.user.id);
  const expectedIndex = (state?.currentStep ?? 0) + 1;
  const selectedIndex = question
    ? questions.findIndex((entry) => entry.key === question.key) + 1
    : -1;
  if (!state || state.status || selectedIndex !== expectedIndex) {
    await interaction.reply({
      content: state?.status
        ? state.status === "completed"
          ? "✅ Contractul este deja completat."
          : "❌ Contractul a fost deja respins."
        : `⏳ Continuă cu pasul ${expectedIndex}/${questions.length}.`,
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }
  const modal = ticketQuestionModal(kind, selectedKey, interaction.guildId, interaction.channelId);
  if (!modal) {
    await interaction.reply({
      content: "❌ Întrebarea nu mai este disponibilă. Folosește meniul din nou.",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  await interaction.showModal(modal);
  return true;
}

export async function handleTicketButton(interaction: ButtonInteraction): Promise<boolean> {
  if (await handleWebAppealButton(interaction)) return true;
  if (await handleSanctionDmAppealButton(interaction)) return true;
  const appealClarificationCleanup = interaction.customId.match(
    /^ticket_appeal_cleanup_([0-9a-f-]{36})_([0-9a-f-]{36})$/i,
  );
  if (appealClarificationCleanup) {
    if (!memberHasStaffReviewRole(interaction.member, getTicketConfig(interaction.guildId).staffReviewRoleId)) {
      await interaction.reply({
        content: "🛡️ Doar rolul configurat pentru analiza contestațiilor poate anula solicitarea.",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    if (!interaction.guildId || !interaction.channelId || !messageHasButton(interaction.message, interaction.customId)) {
      return rejectTicketAction(interaction, "❌ Acest ticket sau buton de recuperare nu mai este disponibil.");
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      const cancelled = await moderationStore.cancelAppealClarification({
        guildId: interaction.guildId,
        caseId: appealClarificationCleanup[1]!,
        channelId: interaction.channelId,
        actorId: interaction.user.id,
        clarificationId: appealClarificationCleanup[2]!,
      });
      await interaction.editReply({
        content: cancelled
          ? "✅ Solicitarea nelivrată a fost anulată. Poți cere din nou clarificări din ticket."
          : "ℹ️ Solicitarea nu mai este activă în ticket. Reîncarcă panoul; dacă blocajul persistă, contactează un administrator.",
      });
    } catch (error) {
      logger.error(
        {
          error,
          guildId: interaction.guildId,
          channelId: interaction.channelId,
          caseId: appealClarificationCleanup[1],
          clarificationId: appealClarificationCleanup[2],
        },
        "Retrying cancellation of an undelivered appeal clarification failed",
      );
      await interaction.editReply({
        content:
          "❌ Anularea a eșuat din nou, iar solicitarea poate bloca alte întrebări. Încearcă mai târziu; dacă butonul expiră, contactează un administrator pentru curățarea solicitării vechi.",
      });
    }
    return true;
  }

  const appealClarificationRequest = interaction.customId.match(/^ticket_appeal_ask_([0-9a-f-]{36})$/i);
  if (appealClarificationRequest) {
    if (!memberHasStaffReviewRole(interaction.member, getTicketConfig(interaction.guildId).staffReviewRoleId)) {
      await interaction.reply({ content: "🛡️ Doar rolul configurat pentru analiza contestațiilor poate cere clarificări.", flags: MessageFlags.Ephemeral });
      return true;
    }
    if (!interaction.guildId || !interaction.channelId || !messageHasButton(interaction.message, interaction.customId)) {
      return rejectTicketAction(interaction, "❌ Acest ticket sau buton nu mai este disponibil.");
    }
    const modal = new ModalBuilder()
      .setCustomId(`ticket_form_appeal_ask_${appealClarificationRequest[1]}`)
      .setTitle("Cere clarificări")
      .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(
        input("clarification_question", "Ce informații lipsesc?", "Formulează o întrebare clară pentru membru.", TextInputStyle.Paragraph),
      ));
    await interaction.showModal(modal);
    return true;
  }

  const appealClarificationAnswer = interaction.customId.match(
    /^ticket_appeal_answer_([0-9a-f-]{36})_([0-9a-f-]{36})$/i,
  );
  if (appealClarificationAnswer) {
    if (!interaction.guildId || !interaction.channelId || !messageHasButton(interaction.message, interaction.customId)) {
      return rejectTicketAction(interaction, "❌ Această solicitare de clarificare nu mai este disponibilă.");
    }
    const modal = new ModalBuilder()
      .setCustomId(`ticket_form_appeal_answer_${appealClarificationAnswer[1]}_${appealClarificationAnswer[2]}`)
      .setTitle("Răspunde clarificării")
      .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(
        input("clarification_answer", "Răspunsul tău", "Răspunde la întrebarea personalului.", TextInputStyle.Paragraph),
      ));
    await interaction.showModal(modal);
    return true;
  }

  const appealDecision = interaction.customId.match(/^ticket_appeal_decide_(accept|reject)_([0-9a-f-]{36})$/i);
  if (appealDecision) {
    if (!memberHasStaffReviewRole(interaction.member, getTicketConfig(interaction.guildId).staffReviewRoleId)) {
      await interaction.reply({ content: "🛡️ Doar rolul configurat pentru analiza contestațiilor poate lua o decizie.", flags: MessageFlags.Ephemeral });
      return true;
    }
    if (!messageHasButton(interaction.message, interaction.customId)) {
      return rejectTicketAction(interaction, "❌ Acest buton de decizie nu mai este activ.");
    }
    const action = appealDecision[1] === "accept" ? "accepted" : "rejected";
    const modal = new ModalBuilder()
      .setCustomId(`ticket_form_appeal_decision_${action}_${appealDecision[2]}`)
      .setTitle(action === "accepted" ? "Acceptă contestația" : "Respinge contestația")
      .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(
        input("decision_note", "Notă pentru decizie", "Explică pe scurt motivul deciziei.", TextInputStyle.Paragraph),
      ));
    await interaction.showModal(modal);
    return true;
  }

  const analyzeMatch = interaction.customId.match(/^ticket_analyze_(\d{5,25})$/);
  if (analyzeMatch) {
    const subjectId = analyzeMatch[1]!;
    if (!canAnalyzeMembers(interaction.member as GuildMember | null, interaction.memberPermissions, interaction.guildId)) {
      await interaction.reply({ content: "🛡️ Analiza membrilor e doar pentru staff.", flags: MessageFlags.Ephemeral });
      return true;
    }
    if (!interaction.guild) {
      await interaction.reply({ content: "❌ Butonul merge doar pe server.", flags: MessageFlags.Ephemeral });
      return true;
    }
    // O văd toți din tichet, ca staff-ul să n-o ceară fiecare.
    await interaction.deferReply();
    try {
      const embed = await memberAnalysisEmbedFor(interaction.guild, subjectId);
      if (!embed) {
        await interaction.editReply("❌ Nu am găsit contul acestui membru.");
        return true;
      }
      await interaction.editReply({ embeds: [embed], allowedMentions: { parse: [] } });
      await moderationStore.writeAudit({
        guildId: interaction.guild.id, actorId: interaction.user.id, eventType: "member.analyzed",
        targetType: "user", targetId: subjectId, detail: { source: "ticket" },
      }).catch(() => undefined);
    } catch (err) {
      logger.error({ err, guildId: interaction.guildId, userId: subjectId }, "Ticket member analysis failed");
      await interaction.editReply("❌ Nu am putut face analiza. Încearcă din nou peste un minut.").catch(() => undefined);
    }
    return true;
  }

  if (interaction.customId.startsWith("ticket_stest_")) {
    return handleStaffTestButton(interaction, () =>
      memberHasStaffReviewRole(interaction.member, getTicketConfig(interaction.guildId).staffReviewRoleId)
      || canAnalyzeMembers(interaction.member as GuildMember | null, interaction.memberPermissions, interaction.guildId));
  }

  const ticketDecision = interaction.customId.match(/^ticket_decide_(accept|reject)_(staff|help_report)_(\d{5,25})$/);
  if (ticketDecision) {
    const accepted = ticketDecision[1] === "accept";
    const kind = ticketDecision[2] as DecidableTicketKind;
    const applicantId = ticketDecision[3]!;
    if (!memberHasStaffReviewRole(interaction.member, getTicketConfig(interaction.guildId).staffReviewRoleId)) {
      await interaction.reply({ content: "🛡️ Doar staffului poate decide pe acest ticket.", flags: MessageFlags.Ephemeral });
      return true;
    }
    if (!messageHasButton(interaction.message, interaction.customId)) {
      await interaction.reply({ content: "❌ Butonul nu mai e activ: ticketul a primit deja o decizie.", flags: MessageFlags.Ephemeral });
      return true;
    }
    if (!accepted) {
      await interaction.showModal(ticketRejectReasonModal(kind, applicantId));
      return true;
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await applyTicketDecision(interaction, kind, applicantId, true, "");
    return true;
  }

  const rejectAllianceMatch = interaction.customId.match(/^ticket_alliance_reject_(\d+)$/);
  if (rejectAllianceMatch) {
    if (!memberHasStaffReviewRole(interaction.member, getTicketConfig(interaction.guildId).staffReviewRoleId)) {
      await interaction.reply({
        content: "🛡️ Doar membrii cu rolul de staff al alianțelor pot refuza acest pact.",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    const applicantId = rejectAllianceMatch[1]!;
    const state = await getTicketProgress(interaction.channelId, applicantId, true);
    if (
      !state?.answers ||
      state.status !== "completed" ||
      !actionMatchesResponseMessage(interaction, state.responseMessageId) ||
      !messageHasButton(interaction.message, interaction.customId)
    ) {
      await interaction.reply({
        content: "❌ Acest buton nu mai aparține rezumatului activ al contractului.",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    const rejectedState = await rejectTicketAlliance(interaction.channelId, applicantId);
    if (!rejectedState) {
      await interaction.reply({
        content: "❌ Pactul a fost deja publicat, refuzat sau este în curs de publicare.",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    ticketProgress.set(ticketProgressKey(interaction.channelId, applicantId), rejectedState);
    await interaction.update({
      content: `❌ Pactul propus de <@${applicantId}> a fost refuzat de staff.`,
      embeds: [
        partnershipSummaryEmbed(
          rejectedState.applicantUsername ?? "Reprezentant",
          rejectedState.answers!,
          "REFUZAT · propunerea nu va fi publicată",
        )
          .setTitle("⛔ Contract de Parteneriat · Refuzat")
          .setColor(0x8f2d3d)
          .setFooter({ text: "Pact refuzat · Regatul Cenușii" }),
      ],
      components: [],
      allowedMentions: { parse: [], users: [applicantId] },
    });
    return true;
  }

  const confirmAllianceMatch = interaction.customId.match(/^ticket_alliance_confirm_(\d+)$/);
  if (confirmAllianceMatch) {
    if (!memberHasStaffReviewRole(interaction.member, getTicketConfig(interaction.guildId).staffReviewRoleId)) {
      await interaction.reply({
        content: "🛡️ Doar membrii cu rolul de staff al alianțelor pot confirma acest pact.",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    const applicantId = confirmAllianceMatch[1]!;
    const state = await getTicketProgress(interaction.channelId, applicantId, true);
    if (
      !state?.answers ||
      state.status !== "completed" ||
      !actionMatchesResponseMessage(interaction, state.responseMessageId) ||
      !messageHasButton(interaction.message, interaction.customId)
    ) {
      await interaction.reply({
        content: "❌ Acest buton nu mai aparține rezumatului activ al contractului.",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    if (state.alliancePosted) {
      await interaction.reply({
        content: "✅ Alianța a fost deja publicată.",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    await interaction.update({
      embeds: [
        partnershipDraftEmbed(state.applicantUsername ?? "Reprezentant", state.answers),
      ],
      components: [partnershipPublishRow(applicantId)],
    });
    return true;
  }

  const toolMatch = interaction.customId.match(/^ticket_alliance_(rules|ping|tag)_(\d+)$/);
  if (interaction.customId.startsWith("ticket_alliance_tagset_")) return handleAllianceTagChoice(interaction);
  if (toolMatch) {
    const ticketConfig = getTicketConfig(interaction.guildId);
    if (!memberHasStaffReviewRole(interaction.member, ticketConfig.staffReviewRoleId)) {
      await interaction.reply({ content: "🛡️ Doar staff-ul alianțelor poate folosi butonul ăsta.", flags: MessageFlags.Ephemeral });
      return true;
    }
    const applicantId = toolMatch[2]!;
    const state = await getTicketProgress(interaction.channelId, applicantId, true);
    if (!state?.answers || state.status !== "completed" || state.alliancePosted || !actionMatchesResponseMessage(interaction, state.responseMessageId)) {
      await interaction.reply({ content: "❌ Butonul nu mai aparține unei alianțe care așteaptă decizia.", flags: MessageFlags.Ephemeral });
      return true;
    }
    if (toolMatch[1] === "tag") {
      await interaction.reply(canChooseTag(interaction) ? { ...allianceTagMenu(applicantId), flags: MessageFlags.Ephemeral }
        : { content: "🛡️ Tag-ul îl alege cineva din staff care poate gestiona serverul.", flags: MessageFlags.Ephemeral });
      return true;
    }
    await interaction.deferUpdate();
    if (toolMatch[1] === "ping") state.alliancePing = !(state.alliancePing ?? pingByDefault(ticketConfig.allianceMention, (await fetchAllianceInviteStats(interaction.client, state.answers.invite)).totalMembers));
    if (toolMatch[1] === "ping") await persistTicketProgress(interaction.channelId, applicantId, state);
    const { rulesEmbed, payload } = await allianceReviewPayload(interaction.client, interaction.guildId, interaction.channelId, applicantId, state, "Reprezentant", hasHall(interaction.message));
    const edited = await interaction.message.edit(payload).then(() => true, (err) => {
      logger.warn({ err, channelId: interaction.channelId }, "Alliance review message could not be refreshed");
      return false;
    });
    // Regulile stau mai sus în mesaj, în afara ecranului: cine apasă primește rezultatul și sub buton.
    if (toolMatch[1] === "rules" || !edited) {
      await interaction.followUp({
        ...(toolMatch[1] === "rules" && rulesEmbed ? { embeds: [rulesEmbed] } : { content: "❌ Nu am putut verifica acum. Mai încearcă o dată." }),
        flags: MessageFlags.Ephemeral,
      });
    }
    return true;
  }

  const repostMatch = interaction.customId.match(/^ticket_alliance_repost_(\d+)$/);
  if (repostMatch) {
    const ticketConfig = getTicketConfig(interaction.guildId);
    if (!memberHasStaffReviewRole(interaction.member, ticketConfig.staffReviewRoleId) || !interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) {
      await interaction.reply({ content: "🛡️ Doar stafful alianțelor poate reposta anunțul.", flags: MessageFlags.Ephemeral });
      return true;
    }
    const applicantId = repostMatch[1]!;
    const state = await getTicketProgress(interaction.channelId, applicantId, true);
    if (!state?.answers || !state.alliancePosted) {
      await interaction.reply({ content: "❌ Alianța asta nu a fost publicată încă.", flags: MessageFlags.Ephemeral });
      return true;
    }
    const publicChannel = ticketConfig.alliancePublicChannelId
      ? await interaction.client.channels.fetch(ticketConfig.alliancePublicChannelId).catch(() => null)
      : null;
    if (!publicChannel?.isTextBased() || !("send" in publicChannel) || !("guildId" in publicChannel) || publicChannel.guildId !== interaction.guildId) {
      await interaction.reply({ content: "❌ Canalul alianțelor nu mai e disponibil.", flags: MessageFlags.Ephemeral });
      return true;
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const input = await alliancePostInput(interaction.client, interaction.guildId, state.answers, state.applicantUsername ?? "Reprezentant", applicantId);
    const { payload } = await alliancePost(input, publicChannel, null);
    const sent = await publicChannel.send({ ...payload, allowedMentions: { parse: [], users: [applicantId] } }).catch(() => null);
    if (!sent) {
      await interaction.editReply({ content: "❌ Botul nu a putut scrie în canalul alianțelor." });
      return true;
    }
    // Anunțul vechi dispare, ca să nu fie de două ori în canal.
    if (state.alliancePublicMessageId && state.alliancePublicChannelId) {
      const oldChannel = await interaction.client.channels.fetch(state.alliancePublicChannelId).catch(() => null);
      if (oldChannel?.isTextBased()) await oldChannel.messages.delete(state.alliancePublicMessageId).catch(() => undefined);
    }
    const updated = await updateTicketAllianceMessage(interaction.channelId, applicantId, sent.id, publicChannel.id);
    if (updated) ticketProgress.set(ticketProgressKey(interaction.channelId, applicantId), updated);
    await interaction.editReply({ content: `🔁 Anunțul a fost repostat: ${sent.url}` });
    return true;
  }

  const postAllianceMatch = interaction.customId.match(/^ticket_alliance_post_(\d+)$/);
  if (postAllianceMatch) {
    if (!memberHasStaffReviewRole(interaction.member, getTicketConfig(interaction.guildId).staffReviewRoleId)) {
      await interaction.reply({
        content: "🛡️ Doar membrii cu rolul de staff al alianțelor pot publica acest pact.",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    const applicantId = postAllianceMatch[1]!;
    const state = await getTicketProgress(interaction.channelId, applicantId, true);
    if (
      !state?.answers ||
      state.status !== "completed" ||
      !actionMatchesResponseMessage(interaction, state.responseMessageId) ||
      !messageHasButton(interaction.message, interaction.customId)
    ) {
      await interaction.reply({
        content: "❌ Acest buton nu mai aparține rezumatului activ al contractului.",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) {
      await interaction.reply({
        content: "🛡️ Doar stafful cu permisiunea de gestionare a canalelor poate publica pactul.",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    if (state.alliancePosted) {
      await interaction.reply({
        content: "✅ Alianța a fost deja publicată.",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    // O publicare rămasă blocată (>2 min) e preluată de claim-ul de mai jos.

    const ticketConfig = getTicketConfig(interaction.guildId);
    if (interaction.guildId !== ticketConfig.allianceOwnerGuildId) {
      await interaction.reply({
        content: ticketConfig.allianceOwnerGuildId
          ? "❌ Publicarea alianțelor nu este configurată pentru acest server. " +
            "Destinația este disponibilă doar în serverul Regatului Cenușii."
          : "❌ Publicarea alianțelor este oprită pe acest server. Un administrator o poate porni din panou, la Tichete › Parteneriate.",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    if (!ticketConfig.alliancePublicChannelId) {
      await interaction.reply({
        content: "❌ Canalul public al alianțelor nu este configurat. Adaugă o destinație în setările tichetelor.",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    const publicChannel = await interaction.client.channels
      .fetch(ticketConfig.alliancePublicChannelId)
      .catch(() => null);
    const fetchedGuildId =
      publicChannel &&
      typeof publicChannel === "object" &&
      "guildId" in publicChannel &&
      typeof publicChannel.guildId === "string"
        ? publicChannel.guildId
        : null;
    if (
      !publicChannel?.isTextBased() ||
      !("send" in publicChannel) ||
      fetchedGuildId !== interaction.guildId
    ) {
      await interaction.reply({
        content:
          `❌ Canalul alianțelor (<#${ticketConfig.alliancePublicChannelId}>) ` +
          "nu este disponibil sau nu aparține serverului Regatului Cenușii.",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const claimedState = await claimTicketAlliancePublication(
      interaction.channelId,
      applicantId,
    );
    if (!claimedState) {
      const currentState = await getTicketProgress(interaction.channelId, applicantId, true);
      await interaction.reply({
        content: currentState?.alliancePosted
          ? "✅ Alianța a fost deja publicată."
          : "⏳ Publicarea alianței este deja în curs. Așteaptă confirmarea rezultatului.",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    ticketProgress.set(ticketProgressKey(interaction.channelId, applicantId), claimedState);

    let announcementSent = false;
    try {
      // Sala se desenează câteva secunde; Discord așteaptă răspunsul doar trei.
      await interaction.deferUpdate();
      const input = await alliancePostInput(interaction.client, interaction.guildId, claimedState.answers!, claimedState.applicantUsername ?? "Reprezentant", applicantId);
      const inviteStats = input.stats;
      const tag = allianceMentionPayload(ticketConfig.allianceMention, claimedState.alliancePing ?? pingByDefault(ticketConfig.allianceMention, inviteStats.totalMembers));
      const { payload } = await alliancePost(input, publicChannel, tag?.content ?? null);
      const publicMessage = await publicChannel.send({
        ...payload,
        allowedMentions: { parse: tag?.allowedMentions.parse ?? [], roles: tag?.allowedMentions.roles ?? [], users: [applicantId] },
      });
      announcementSent = true;
      const finishedState = await finishTicketAlliancePublication(
        interaction.channelId,
        applicantId,
        publicMessage.id,
        publicChannel.id,
        inviteStats.expiresAt ? new Date(inviteStats.expiresAt) : null,
        inviteStats.expiryChecked,
      );
      if (!finishedState) {
        throw new Error("Alliance publication claim was lost before it could be finalized");
      }
      ticketProgress.set(ticketProgressKey(interaction.channelId, applicantId), finishedState);
      await interaction.editReply({
        content:
          `✅ Alianța a fost aprobată și publicată în <#${ticketConfig.alliancePublicChannelId}>.\n` +
          `🌐 Apare și pe site, la alianțe: ${ALLIANCES_SITE_URL}`,
        embeds: [
          partnershipPublishedEmbed(
            finishedState.applicantUsername ?? "Reprezentant",
            finishedState.answers!,
          ),
        ],
        components: [allianceAfterPostRow(applicantId)],
        attachments: [],
        allowedMentions: { parse: [] },
      });
      await interaction.followUp({
        content: "✅ Pactul a fost publicat în canalul alianțelor.",
        flags: MessageFlags.Ephemeral,
      });
    } catch (err) {
      logger.error(
        {
          err,
          channelId: interaction.channelId,
          publicChannelId: ticketConfig.alliancePublicChannelId,
        },
        "Alliance announcement could not be published",
      );
      if (!announcementSent) {
        const releasedState = await releaseTicketAlliancePublication(
          interaction.channelId,
          applicantId,
        ).catch(() => null);
        if (releasedState) {
          ticketProgress.set(ticketProgressKey(interaction.channelId, applicantId), releasedState);
        }
      }
      await interaction.followUp({
        content: "❌ Pactul nu a putut fi publicat. Verifică permisiunile botului în canalul alianțelor.",
        flags: MessageFlags.Ephemeral,
      });
    }
    return true;
  }

  const editAllianceMatch = interaction.customId.match(/^ticket_alliance_edit_(\d+)$/);
  if (editAllianceMatch) {
    if (!memberHasStaffReviewRole(interaction.member, getTicketConfig(interaction.guildId).staffReviewRoleId)) {
      await interaction.reply({
        content: "🛡️ Doar membrii cu rolul de staff al alianțelor pot edita acest pact.",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    const applicantId = editAllianceMatch[1]!;
    const state = await getTicketProgress(interaction.channelId, applicantId, true);
    if (
      !state?.answers ||
      state.alliancePosted ||
      state.alliancePublishing ||
      !actionMatchesResponseMessage(interaction, state.responseMessageId) ||
      !messageHasButton(interaction.message, interaction.customId)
    ) {
      await interaction.reply({
        content: "❌ Acest buton nu mai aparține draftului activ.",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    await interaction.showModal(partnershipEditModal(applicantId, state.answers));
    return true;
  }

  if (interaction.customId === "ticket_copy_partnership") {
    await interaction.reply({
      content: "📋 Copierea simplă nu mai este disponibilă. Folosește **Confirmă alianța** pentru a crea draftul de publicare.",
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    });
    return true;
  }

  const startMatch = interaction.customId.match(/^ticket_start_(staff|partnership|help_report|appeal)$/);
  if (startMatch) {
    const kind = startMatch[1] as OracleTicketKind;
    const flow = ticketFlow(interaction.guildId, kind);
    if (!messageHasButton(interaction.message, interaction.customId)) {
      return rejectTicketAction(
        interaction,
        "❌ Acest buton nu mai aparține panoului activ al ticketului.",
      );
    }
    const topic = interaction.channel && "topic" in interaction.channel
      ? (interaction.channel as { topic?: string | null }).topic ?? ""
      : "";
    const opener = botTicketOpener(topic);
    const owner = opener ? { kind, userId: opener } : ticketOwnerFromTopic(topic);
    if (owner && owner.userId !== interaction.user.id) {
      return rejectTicketAction(interaction, "🔒 Acest ticket privat aparține altui membru.");
    }
    // Din canalul public (sau, la contestații, din orice canal fără proprietar):
    // botul deschide pentru membru un canal privat în aceeași categorie.
    if (!owner && (kind === "appeal" || isTicketLobby(interaction.channel))) {
      const guild = interaction.guild;
      const ticketConfig = getTicketConfig(interaction.guildId);
      const parentId = ticketConfig.categories[kind];
      if (!guild || !parentId) {
        return rejectTicketAction(interaction, "❌ Tichetele de acest fel nu sunt configurate pentru acest server.");
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const wantedTopic = ownedTicketTopic(kind, interaction.user.id);
      const open = guild.channels.cache?.find((channel) =>
        channel.parentId === parentId && "topic" in channel && (channel as { topic?: string | null }).topic === wantedTopic);
      if (open) {
        await interaction.editReply({ content: `📨 Ai deja un ticket deschis: <#${open.id}>` });
        return true;
      }
      try {
        const ticket = await guild.channels.create({
          name: privateTicketName(kind, interaction.user.username),
          type: 0,
          parent: parentId,
          topic: wantedTopic,
          permissionOverwrites: privateTicketOverwrites(guild, interaction.client.user!.id, interaction.user.id, ticketConfig.staffReviewRoleId),
          reason: `Ticket ${kind} opened by ${interaction.user.id}`,
        });
        await interaction.editReply({ content: `🔒 Ticketul tău privat a fost creat: <#${ticket.id}>. Apasă butonul din el ca să începi.` });
      } catch (error) {
        logger.error({ error, guildId: interaction.guildId, userId: interaction.user.id, kind }, "Could not create private ticket");
        await interaction.editReply({ content: "❌ Ticketul privat nu a putut fi creat. Verifică permisiunile botului și configurația categoriei." });
      }
      return true;
    }
    const existingProgress = await getTicketProgress(interaction.channelId, interaction.user.id);
    if (existingProgress?.status) {
      await interaction.reply({
        content:
          existingProgress.status === "completed"
            ? "✅ Contractul este deja completat."
            : "❌ Contractul a fost deja respins.",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    if (existingProgress && existingProgress.currentStep > 0) {
      return rejectTicketAction(
        interaction,
        "⏳ Contractul tău este deja în desfășurare. Continuă de la pasul curent.",
      );
    }
    await persistTicketProgress(interaction.channelId, interaction.user.id, {
      currentStep: 0,
      panelMessageId: interaction.message.id,
      applicantUsername: interaction.user.globalName ?? interaction.user.username,
    });
    if (flow.mode === "custom") {
      const firstQuestion = ticketQuestions(interaction.guildId, kind)[0];
      if (!firstQuestion) return false;
      await interaction.showModal(ticketQuestionModal(kind, firstQuestion.key, interaction.guildId, interaction.channelId)!);
      return true;
    }
    if (kind === "staff" || kind === "partnership") {
      void interaction.message.edit(
          ticketPanelPayload(
          kind,
          ticketDeadlineForChannel(interaction.channel),
            interaction.guildId,
        ),
      ).catch(() => null);
      await interaction.showModal(ticketModal(kind));
      return true;
    }

    const firstQuestion = TICKET_QUESTIONS[kind][0];
    if (!firstQuestion) return false;
    await interaction.showModal(ticketQuestionModal(kind, firstQuestion.key, interaction.guildId, interaction.channelId)!);
    return true;
  }

  const nextMatch = interaction.customId.match(/^ticket_next_(staff|partnership|help_report|appeal)_(\d+)$/);
  if (nextMatch) {
    const kind = nextMatch[1] as OracleTicketKind;
    const questionIndex = Number(nextMatch[2]);
    const question = ticketQuestions(interaction.guildId, kind)[questionIndex - 1];
    const progressState = await getTicketProgress(interaction.channelId, interaction.user.id, true);
    if (progressState?.status) {
      await interaction.reply({
        content:
          progressState.status === "completed"
            ? "✅ Contractul este deja completat."
            : "❌ Contractul a fost deja respins.",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    const expectedIndex = (progressState?.currentStep ?? 0) + 1;
    if (
      !progressState ||
      !question ||
      questionIndex !== expectedIndex ||
      !actionMatchesResponseMessage(interaction, progressState.responseMessageId) ||
      !messageHasButton(interaction.message, interaction.customId)
    ) {
      await interaction.reply({
        content: `⏳ Continuă cu pasul ${expectedIndex}/${ticketQuestions(interaction.guildId, kind).length}.`,
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    await interaction.showModal(ticketQuestionModal(kind, question.key, interaction.guildId, interaction.channelId)!);
    return true;
  }

  if (interaction.customId === "ticket_staff_continue") {
    const state = await getTicketProgress(interaction.channelId, interaction.user.id);
    if (
      !state ||
      state.status ||
      state.currentStep !== 5 ||
      !actionMatchesResponseMessage(interaction, state.responseMessageId) ||
      !messageHasButton(interaction.message, interaction.customId)
    ) {
      return rejectTicketAction(
        interaction,
        "❌ Continuarea nu mai aparține primei pagini a contractului tău.",
      );
    }
    await interaction.showModal(staffDetailsModal());
    return true;
  }
  if (interaction.customId === "ticket_partnership_continue") {
    const state = await getTicketProgress(interaction.channelId, interaction.user.id);
    if (
      !state ||
      state.status ||
      state.currentStep !== 5 ||
      !actionMatchesResponseMessage(interaction, state.responseMessageId) ||
      !messageHasButton(interaction.message, interaction.customId)
    ) {
      return rejectTicketAction(
        interaction,
        "❌ Continuarea nu mai aparține primei pagini a contractului tău.",
      );
    }
    await interaction.showModal(partnershipDetailsModal());
    return true;
  }

  const match = interaction.customId.match(/^ticket_(start|requirements)_(staff|partnership|help_report|appeal)$/);
  if (!match) return false;
  const kind = match[2] as OracleTicketKind;

  if (match[1] === "requirements") {
    await interaction.reply({
      embeds: [ticketRequirementsEmbed(kind, interaction.guildId)],
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  await interaction.showModal(ticketModal(kind));
  return true;
}

export async function handleTicketQuestionModal(interaction: ModalSubmitInteraction): Promise<boolean> {
  const match = interaction.customId.match(/^ticket_answer_(staff|partnership|help_report|appeal)_(.+)$/);
  if (!match) return false;

  const kind = match[1] as OracleTicketKind;
  const question = ticketQuestion(kind, match[2]!, interaction.guildId);
  if (!question) return false;

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const answer = safeAnswer(
    fieldValue(interaction, "answer"),
    "—",
    isPartnerDescription(kind, question) ? PARTNER_DESCRIPTION.max : question.multiline
      ? DISCORD_PARAGRAPH_INPUT_MAX_LENGTH
      : DISCORD_SHORT_INPUT_MAX_LENGTH,
  );
  if (kind === "appeal" && question.key === "case_id") {
    const caseId = answer.trim();
    const validUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(caseId);
    const moderationCase = validUuid && interaction.guildId
      ? await moderationStore.getCase(interaction.guildId, caseId)
      : null;
    if (!moderationCase || moderationCase.subjectId !== interaction.user.id) {
      await interaction.editReply({
        content: "❌ Nu am găsit o sancțiune din acest server asociată contului tău. Verifică ID-ul cazului.",
      });
      return true;
    }
  }
  const questions = ticketQuestions(interaction.guildId, kind);
  const flow = ticketFlow(interaction.guildId, kind);
  const questionIndex = questions.findIndex((entry) => entry.key === question.key) + 1;
  const totalQuestions = questions.length;
  const isLastQuestion = questionIndex === totalQuestions;
  const progressState = await getTicketProgress(interaction.channelId, interaction.user.id);
  const expectedIndex = (progressState?.currentStep ?? 0) + 1;
  if (!progressState || progressState.status) {
    await interaction.editReply({
      content: progressState?.status === "completed"
        ? "✅ Contractul este deja completat."
        : progressState?.status === "rejected"
          ? "❌ Contractul a fost deja respins."
          : "❌ Sesiunea acestui contract nu mai este disponibilă. Pornește formularul din nou.",
    });
    return true;
  }
  if (questionIndex !== expectedIndex) {
    await interaction.editReply({
      content:
        `⏳ Acesta este pasul ${questionIndex}, dar contractul așteaptă ` +
        `pasul ${expectedIndex}/${totalQuestions}.`,
    });
    return true;
  }
  progressState.answers = {
    ...(progressState.answers ?? {}),
    [question.key]: answer,
  };
  if (flow.mode === "custom") {
    const complete = questionIndex === totalQuestions;
    if (!interaction.channel || !interaction.channel.isTextBased() || !("send" in interaction.channel)) {
      await interaction.editReply({ content: "❌ Răspunsul nu a putut fi publicat în acest ticket." });
      return true;
    }
    try {
      let appealCaseId: string | undefined;
      if (complete && kind === "appeal") {
        appealCaseId = progressState.answers?.case_id?.trim();
        const appealCase = appealCaseId && interaction.guildId
          ? await moderationStore.getCase(interaction.guildId, appealCaseId)
          : null;
        if (!appealCase || appealCase.subjectId !== interaction.user.id) {
          await interaction.editReply({ content: "❌ Formularul trebuie să includă un ID de caz valid, din acest server și asociat contului tău." });
          return true;
        }
        const reason = progressState.answers?.reason?.trim() || answer;
        const created = await moderationStore.createAppeal({
          guildId: interaction.guildId!,
          caseId: appealCaseId,
          appellantId: interaction.user.id,
          channelId: interaction.channelId!,
          reason,
        });
        if (!created) {
          await interaction.editReply({ content: "❌ Există deja o contestație în curs pentru acest caz." });
          return true;
        }
      }
      if (complete && kind === "partnership") {
        const partnershipAnswers = partnershipAnswersForCustomFlow(
          flow,
          progressState.answers ?? {},
        );
        const summaryEmbed = partnershipSummaryEmbed(
          interaction.user.globalName ?? interaction.user.username,
          partnershipAnswers,
          "COMPLET · așteaptă acordul staffului",
          false,
        );
        const summaryEmbeds = privateQuestionSummaryEmbeds(summaryEmbed, questions, progressState.answers);
        setTicketMedia(summaryEmbeds.at(-1)!, flow.staffNotificationImageUrl, flow.staffNotificationThumbnailUrl);
        const responseMessage = await sendPrivateSummary(interaction.channel, summaryEmbeds, {
          content: "⏳ Formular complet. Pregătim previzualizarea anunțului pentru staff.",
          components: [],
          allowedMentions: { parse: [] },
        });
        progressState.currentStep = questionIndex;
        progressState.status = "completed";
        progressState.answers = partnershipAnswers;
        const previousMessageId = progressState.responseMessageId;
        progressState.responseMessageId = responseMessage.id;
        await persistTicketProgress(interaction.channelId, interaction.user.id, progressState);
        await removePreviousContinuation(interaction, previousMessageId);
        await lockTicketPanel(interaction, kind, "completed");
        await showAllianceReview(interaction, responseMessage);
        const completionMediaEmbed =
          publicTicketImageUrl(flow.completionImageUrl) || publicTicketImageUrl(flow.completionThumbnailUrl)
            ? new EmbedBuilder().setColor(TICKET_COLORS[kind])
            : null;
        if (completionMediaEmbed) {
          setTicketMedia(completionMediaEmbed, flow.completionImageUrl, flow.completionThumbnailUrl);
        }
        if (completionMediaEmbed) await interaction.channel.send({ embeds: [completionMediaEmbed] });
        await dismissTicketSuccess(interaction);
        return true;
      }
      const flowEmbed = new EmbedBuilder()
        .setColor(TICKET_COLORS[kind])
        .setTitle(complete ? `${TICKET_ICONS[kind]} Formular complet` : `${TICKET_ICONS[kind]} Răspuns înregistrat`)
        .setDescription(complete ? flow.completionMessage : question.description)
        .setAuthor({ name: interaction.user.username, iconURL: interaction.user.displayAvatarURL() })
        .addFields(
          complete
            ? []
            : [
                { name: "✍️ Răspunsul tău", value: shortened(answer, 1_000), inline: false },
                ...(questions[questionIndex] ? [{ name: `➡️ Urmează: ${questions[questionIndex]!.label}`.slice(0, 256), value: `> ${questions[questionIndex]!.description.replace(/\s*\n\s*/g, "\n> ")}`.slice(0, 1_024), inline: false }] : []),
                { name: "📈 Progres", value: ticketProgressBar(questionIndex, totalQuestions), inline: false },
              ],
        )
        .setFooter({ text: complete ? "Formular complet · Regatul Cenușii" : "Răspunsul a fost salvat" })
        .setTimestamp();
      if (TICKET_SEAL) flowEmbed.setThumbnail(TICKET_SEAL);
      setTicketMedia(
        flowEmbed,
        complete ? flow.completionImageUrl : question.imageUrl,
        complete ? flow.completionThumbnailUrl : question.thumbnailUrl,
      );

      const roleId = getTicketConfig(interaction.guildId).staffReviewRoleId;
      const notifyStaff = complete && flow.completionAction === "notify_staff";
      const staffMediaEmbed = notifyStaff &&
        (publicTicketImageUrl(flow.staffNotificationImageUrl) || publicTicketImageUrl(flow.staffNotificationThumbnailUrl))
        ? new EmbedBuilder().setColor(TICKET_COLORS[kind])
        : null;
      if (staffMediaEmbed) {
        setTicketMedia(staffMediaEmbed, flow.staffNotificationImageUrl, flow.staffNotificationThumbnailUrl);
      }
      const summaryEmbeds = complete
        ? privateQuestionSummaryEmbeds(flowEmbed, questions, progressState.answers ?? {})
        : [flowEmbed];
      const nextComponents = !complete
        ? [new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder()
              .setCustomId(`ticket_next_${kind}_${questionIndex + 1}`)
              .setLabel(`➡️ Continuă · ${questionIndex + 1}/${totalQuestions}`)
              .setStyle(ButtonStyle.Primary),
          )]
        : complete && kind === "appeal" && appealCaseId
          ? [appealDecisionRow(appealCaseId)]
          : [];
      const responseMessage = await sendPrivateSummary(interaction.channel, summaryEmbeds, {
        content: notifyStaff ? `<@&${roleId}>\n${flow.staffNotificationMessage}` : undefined,
        components: nextComponents,
        allowedMentions: notifyStaff ? { parse: [], roles: [roleId] } : { parse: [] },
      });
      if (complete) addCard(responseMessage, () => verdictCard(interaction.channel, kind, interaction.user.id, "complete"));
      if (staffMediaEmbed) await interaction.channel.send({ embeds: [staffMediaEmbed] });
      progressState.currentStep = questionIndex;
      if (complete) progressState.status = "completed";
      const previousMessageId = progressState.responseMessageId;
      progressState.responseMessageId = responseMessage.id;
      await persistTicketProgress(interaction.channelId, interaction.user.id, progressState);
      await removePreviousContinuation(interaction, previousMessageId);
      if (complete) {
        await lockTicketPanel(interaction, kind, "completed");
      }
      if (complete && kind === "staff") await beginStaffTest(interaction, true);
      await dismissTicketSuccess(interaction);
    } catch (err) {
      logger.error({ err, guildId: interaction.guildId, channelId: interaction.channelId }, "Custom ticket answer could not be posted");
      await interaction.editReply({ content: "❌ Răspunsul nu a putut fi adăugat în ticket. Încearcă din nou." });
    }
    return true;
  }
  const partnershipAnswers = {
    ...(progressState.answers ?? {}),
    [question.key]: answer,
  };
  const rejectedForTag =
    kind === "staff" &&
    question.key === "server_tag" &&
    isStaffTagRefusal(answer);
  const answerEmbed = new EmbedBuilder()
    .setColor(rejectedForTag ? 0xc0392b : TICKET_COLORS[kind])
    .setTitle(
      rejectedForTag
        ? "❌ Aplicare respinsă"
        : isLastQuestion
        ? `${TICKET_ICONS[kind]} Formular complet`
        : `${TICKET_ICONS[kind]} Răspuns înregistrat`,
    )
    .setAuthor({
      name: interaction.user.username,
      iconURL: interaction.user.displayAvatarURL(),
    })
    .setDescription(
      rejectedForTag
        ? "Oracolul Cenușii a respins aplicația. Purtarea tag-ului serverului este o condiție obligatorie pentru staff."
        : isLastQuestion
        ? "Toate răspunsurile din formular au fost adăugate. Echipa poate începe evaluarea aplicației."
        : question.description,
    )
    .addFields(
      // La final rezumatul are toate răspunsurile, deci ultimul nu se mai repetă aici.
      ...(isLastQuestion && !rejectedForTag ? [] : [{ name: "✍️ Răspunsul tău", value: shortened(answer, 1_000), inline: false }]),
      {
        name: rejectedForTag ? "⚖️ Verdictul Oracolului" : "📈 Progres",
        value: rejectedForTag
          ? "RESPINS · Condiția obligatorie privind tag-ul nu a fost acceptată."
          : ticketProgressBar(questionIndex, totalQuestions),
        inline: false,
      },
    )
    .setFooter({
      text: rejectedForTag
        ? "Decizie automată · Contractul de staff nu poate continua"
        : isLastQuestion
        ? "Aplicația este pregătită pentru evaluarea staffului"
        : "Regatul Cenușii · Răspunsurile rămân în acest ticket",
    })
    .setTimestamp();
  if (TICKET_SEAL) answerEmbed.setThumbnail(TICKET_SEAL);

  if (
    !interaction.channel ||
    !interaction.channel.isTextBased() ||
    !("send" in interaction.channel)
  ) {
    await interaction.editReply({
      content: "❌ Răspunsul nu a putut fi publicat în acest ticket. Încearcă din nou.",
    });
    return true;
  }

  try {
    const finalPartnership = kind === "partnership" && isLastQuestion;
    const nextComponents = !rejectedForTag && !isLastQuestion
      ? [new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder()
            .setCustomId(`ticket_next_${kind}_${questionIndex + 1}`)
            .setLabel(`➡️ Continuă contractul · ${questionIndex + 1}/${totalQuestions}`)
            .setStyle(ButtonStyle.Primary),
        )]
      : [];
    const finalEmbeds = isLastQuestion && !finalPartnership
      ? privateQuestionSummaryEmbeds(answerEmbed, questions, partnershipAnswers)
      : [finalPartnership
          ? partnershipSummaryEmbed(
              interaction.user.globalName ?? interaction.user.username,
              partnershipAnswers,
              "COMPLET · așteaptă acordul staffului",
            )
          : answerEmbed];
    const responseMessage = await sendPrivateSummary(interaction.channel, finalEmbeds, {
      content: finalPartnership
        ? "⏳ Formular complet. Pregătim previzualizarea anunțului pentru staff."
        : undefined,
      components: finalPartnership
        ? []
        : isLastQuestion && !rejectedForTag && (kind === "staff" || kind === "help_report")
          ? [ticketDecisionRow(kind, interaction.user.id)]
          : nextComponents,
      allowedMentions: { parse: [] },
    });
    if (isLastQuestion && !finalPartnership) addCard(responseMessage, () => verdictCard(interaction.channel, kind, interaction.user.id, rejectedForTag ? "rejected" : "complete"));
    const previousMessageId = progressState.responseMessageId;
    progressState.responseMessageId = responseMessage.id;
    if (rejectedForTag || isLastQuestion) {
      progressState.currentStep = questionIndex;
      progressState.status = rejectedForTag ? "rejected" : "completed";
      await lockTicketPanel(
        interaction,
        kind,
        rejectedForTag ? "rejected" : "completed",
      );
    } else {
      progressState.currentStep = questionIndex;
    }
    await persistTicketProgress(interaction.channelId, interaction.user.id, progressState);
    await removePreviousContinuation(interaction, previousMessageId);
    if (finalPartnership) {
      await showAllianceReview(interaction, responseMessage);
    }
    if (kind === "staff" && isLastQuestion && !rejectedForTag) await beginStaffTest(interaction, false);
    await dismissTicketSuccess(interaction);
  } catch (err) {
    logger.error(
      { err, guildId: interaction.guildId, channelId: interaction.channelId, ticketKind: kind },
      "Ticket question answer could not be posted",
    );
    await interaction.editReply({
      content: "❌ Răspunsul nu a putut fi adăugat în ticket. Încearcă din nou.",
    });
  }
  return true;
}

export async function handleTicketModal(interaction: ModalSubmitInteraction): Promise<boolean> {
  if (await handleWebAppealModal(interaction)) return true;
  if (interaction.customId.startsWith("ticket_form_stest_")) {
    return handleStaffTestModal(interaction, {
      staffRoleId: getTicketConfig(interaction.guildId).staffReviewRoleId,
      decisionRow: (applicantId) => ticketDecisionRow("staff", applicantId),
    });
  }
  const ticketDecisionModal = interaction.customId.match(/^ticket_form_decide_(staff|help_report)_(\d{5,25})$/);
  if (ticketDecisionModal) {
    const kind = ticketDecisionModal[1] as DecidableTicketKind;
    const applicantId = ticketDecisionModal[2]!;
    if (!memberHasStaffReviewRole(interaction.member, getTicketConfig(interaction.guildId).staffReviewRoleId)) {
      await interaction.reply({ content: "🛡️ Doar staffului poate decide pe acest ticket.", flags: MessageFlags.Ephemeral });
      return true;
    }
    if (!messageHasButton(interaction.message ?? undefined, `ticket_decide_reject_${kind}_${applicantId}`)) {
      await interaction.reply({ content: "❌ Ticketul a primit deja o decizie.", flags: MessageFlags.Ephemeral });
      return true;
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await applyTicketDecision(interaction, kind, applicantId, false, fieldValue(interaction, "decision_reason"));
    return true;
  }

  const appealClarificationRequest = interaction.customId.match(
    /^ticket_form_appeal_ask_([0-9a-f-]{36})$/i,
  );
  if (appealClarificationRequest) {
    if (!memberHasStaffReviewRole(interaction.member, getTicketConfig(interaction.guildId).staffReviewRoleId)) {
      await interaction.reply({ content: "🛡️ Nu ai rolul configurat pentru analiza contestațiilor.", flags: MessageFlags.Ephemeral });
      return true;
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    if (!interaction.guildId || !interaction.channelId) {
      await interaction.editReply({ content: "❌ Clarificările pot fi cerute doar în ticketul privat al contestației." });
      return true;
    }
    const question = safeAnswer(
      fieldValue(interaction, "clarification_question"), "", DISCORD_PARAGRAPH_INPUT_MAX_LENGTH,
    ).trim();
    if (!question) {
      await interaction.editReply({ content: "❌ Scrie întrebarea pentru membru." });
      return true;
    }
    const channel = interaction.channel;
    if (!channel?.isTextBased() || !("send" in channel)) {
      await interaction.editReply({ content: "❌ Canalul ticketului nu permite trimiterea mesajelor." });
      return true;
    }

    const clarificationId = randomUUID();
    let requested: { appellantId: string } | null;
    try {
      requested = await moderationStore.requestAppealClarification({
        guildId: interaction.guildId,
        caseId: appealClarificationRequest[1]!,
        channelId: interaction.channelId,
        actorId: interaction.user.id,
        clarificationId,
        question,
      });
      if (!requested) {
        await interaction.editReply({
          content: "❌ Contestația nu mai este în analiză sau există deja o solicitare de clarificări fără răspuns.",
        });
        return true;
      }
    } catch (error) {
      logger.error(
        { error, guildId: interaction.guildId, channelId: interaction.channelId, caseId: appealClarificationRequest[1] },
        "Appeal clarification request could not be recorded",
      );
      await interaction.editReply({ content: "❌ Solicitarea de clarificări nu a putut fi înregistrată. Încearcă din nou." });
      return true;
    }

    try {
      await channel.send({
        content: `<@${requested.appellantId}>`,
        embeds: [
          new EmbedBuilder()
            .setColor(TICKET_COLORS.appeal)
            .setTitle("⚖️ Personalul solicită clarificări")
            .setDescription(question)
            .setFooter({ text: "Contestația rămâne în analiză până la o decizie ulterioară." })
            .setTimestamp(),
        ],
        components: [appealClarificationAnswerRow(appealClarificationRequest[1]!, clarificationId)],
        allowedMentions: { parse: [], users: [requested.appellantId] },
      });
    } catch (error) {
      logger.error(
        { error, guildId: interaction.guildId, channelId: interaction.channelId, caseId: appealClarificationRequest[1] },
        "Appeal clarification request could not be posted",
      );
      let cancelled = false;
      try {
        cancelled = await moderationStore.cancelAppealClarification({
          guildId: interaction.guildId,
          caseId: appealClarificationRequest[1]!,
          channelId: interaction.channelId,
          actorId: interaction.user.id,
          clarificationId,
        });
      } catch (cancelError) {
        logger.error(
          {
            error: cancelError,
            guildId: interaction.guildId,
            channelId: interaction.channelId,
            caseId: appealClarificationRequest[1],
            clarificationId,
          },
          "Failed to cancel an undelivered appeal clarification",
        );
      }
      if (cancelled) {
        await interaction.editReply({
          content: "❌ Solicitarea nu a putut fi publicată, dar a fost anulată. Poți cere din nou clarificări.",
        });
      } else {
        logger.error(
          {
            error,
            guildId: interaction.guildId,
            channelId: interaction.channelId,
            caseId: appealClarificationRequest[1],
            clarificationId,
          },
          "Undelivered appeal clarification may still be pending",
        );
        await interaction.editReply({
          content:
            "❌ Discord nu a publicat întrebarea, iar solicitarea nu a putut fi anulată. Poate bloca o altă clarificare. Apasă „Reîncearcă anularea”; după confirmare, poți trimite din nou. Dacă recuperarea eșuează sau butonul expiră, contactează un administrator pentru curățarea solicitării vechi.",
          components: [appealClarificationCleanupRow(appealClarificationRequest[1]!, clarificationId)],
        });
      }
      return true;
    }
    await interaction.editReply({
      content: "✅ Solicitarea a fost publicată în ticket și adăugată în istoricul cazului. Sancțiunea nu a fost modificată.",
    }).catch((error) => {
      logger.warn(
        { error, guildId: interaction.guildId, channelId: interaction.channelId, caseId: appealClarificationRequest[1] },
        "Appeal clarification was delivered but its ephemeral confirmation failed",
      );
    });
    return true;
  }

  const appealClarificationAnswer = interaction.customId.match(
    /^ticket_form_appeal_answer_([0-9a-f-]{36})_([0-9a-f-]{36})$/i,
  );
  if (appealClarificationAnswer) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    if (!interaction.guildId || !interaction.channelId) {
      await interaction.editReply({ content: "❌ Răspunsurile pot fi trimise doar în ticketul contestației." });
      return true;
    }
    const answer = safeAnswer(
      fieldValue(interaction, "clarification_answer"), "", DISCORD_PARAGRAPH_INPUT_MAX_LENGTH,
    ).trim();
    if (!answer) {
      await interaction.editReply({ content: "❌ Scrie răspunsul la solicitarea personalului." });
      return true;
    }
    const recorded = await moderationStore.respondAppealClarification({
      guildId: interaction.guildId,
      caseId: appealClarificationAnswer[1]!,
      channelId: interaction.channelId,
      appellantId: interaction.user.id,
      clarificationId: appealClarificationAnswer[2]!,
      answer,
    });
    if (!recorded) {
      await interaction.editReply({
        content: "❌ Solicitarea nu mai este activă sau răspunsul nu aparține membrului care a depus contestația.",
      });
      return true;
    }

    const roleId = getTicketConfig(interaction.guildId).staffReviewRoleId;
    const channel = interaction.channel;
    let answerPosted = false;
    if (channel?.isTextBased() && "send" in channel) {
      try {
        await channel.send({
          content: `<@&${roleId}>`,
          embeds: [
            new EmbedBuilder()
              .setColor(TICKET_COLORS.appeal)
              .setTitle("⚖️ Răspuns la solicitarea de clarificări")
              .setDescription(answer)
              .setFooter({ text: `Răspuns de la <@${interaction.user.id}>` })
              .setTimestamp(),
          ],
          allowedMentions: { parse: [], roles: roleId ? [roleId] : [] },
        });
        answerPosted = true;
      } catch (error) {
        logger.warn(
          { error, guildId: interaction.guildId, channelId: interaction.channelId },
          "Appeal clarification was recorded but could not be posted in its ticket",
        );
      }
    }
    await interaction.editReply({
      content: answerPosted
        ? "✅ Răspunsul a fost publicat în ticket și adăugat în istoricul cazului. Acesta nu schimbă automat sancțiunea."
        : "✅ Răspunsul este în istoricul cazului, dar botul nu l-a putut publica în ticket. Personalul îl poate consulta în dosar.",
    });
    return true;
  }

  const appealDecision = interaction.customId.match(/^ticket_form_appeal_decision_(accepted|rejected)_([0-9a-f-]{36})$/i);
  if (appealDecision) {
    if (!memberHasStaffReviewRole(interaction.member, getTicketConfig(interaction.guildId).staffReviewRoleId)) {
      await interaction.reply({ content: "🛡️ Nu ai rolul configurat pentru analiza contestațiilor.", flags: MessageFlags.Ephemeral });
      return true;
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    if (!interaction.guildId) {
      await interaction.editReply({ content: "❌ Deciziile pot fi înregistrate doar în serverul cazului." });
      return true;
    }
    if (!interaction.channelId) {
      await interaction.editReply({ content: "❌ Ticketul contestației nu mai este disponibil." });
      return true;
    }
    const note = safeAnswer(fieldValue(interaction, "decision_note"), "", DISCORD_PARAGRAPH_INPUT_MAX_LENGTH).trim();
    if (!note) {
      await interaction.editReply({ content: "❌ Adaugă o notă pentru decizie." });
      return true;
    }
    const decision = appealDecision[1] as "accepted" | "rejected";
    const recorded = await moderationStore.decideAppeal({
      guildId: interaction.guildId,
      caseId: appealDecision[2]!,
      channelId: interaction.channelId,
      actorId: interaction.user.id,
      decision,
      note,
    });
    if (!recorded) {
      await interaction.editReply({ content: "❌ Contestația a fost deja decisă sau nu mai este disponibilă." });
      return true;
    }
    const statusText = decision === "accepted" ? "acceptată" : "respinsă";
    const ticketState = await getTicketProgress(recorded.channelId, recorded.appellantId, true);
    if (ticketState?.responseMessageId && interaction.channel?.isTextBased() && "messages" in interaction.channel) {
      const response = await interaction.channel.messages.fetch(ticketState.responseMessageId).catch(() => null);
      if (response) {
        await response.edit({
          content: `<@${recorded.appellantId}> ⚖️ Contestația ta a fost **${statusText}** de <@${interaction.user.id}>. Notă: ${note}`,
          components: [],
          allowedMentions: { parse: [], users: [recorded.appellantId] },
        }).then(() => addCard(response, () => verdictCard(interaction.channel, "appeal", recorded.appellantId, decision), { replace: true }))
          .catch((error) => logger.warn({ error, channelId: recorded.channelId }, "Appeal decision was recorded but ticket message could not be updated"));
      }
    }
    await interaction.editReply({ content: `✅ Decizia (${statusText}) și nota au fost înregistrate în dosarul de moderare. Sancțiunea nu a fost modificată automat.` });
    return true;
  }

  const editAllianceMatch = interaction.customId.match(/^ticket_form_alliance_edit_submit_(\d+)$/);
  if (editAllianceMatch) {
    if (!memberHasStaffReviewRole(interaction.member, getTicketConfig(interaction.guildId).staffReviewRoleId)) {
      await interaction.reply({
        content: "🛡️ Doar membrii cu rolul de staff al alianțelor pot edita acest pact.",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const applicantId = editAllianceMatch[1]!;
    const state = await getTicketProgress(interaction.channelId, applicantId, true);
    if (!state?.answers || state.alliancePosted || state.alliancePublishing) {
      await interaction.editReply({ content: "❌ Acest draft nu mai poate fi editat." });
      return true;
    }

    const answers = {
      ...state.answers,
      server_name: safeAnswer(fieldValue(interaction, "alliance_server_name")),
      description: safeAnswer(fieldValue(interaction, "alliance_description"), "—", PARTNERSHIP_DESCRIPTION_MAX_LENGTH),
      invite: safeAnswer(fieldValue(interaction, "alliance_invite")),
      regat_description: safeAnswer(fieldValue(interaction, "alliance_regat_description")),
    };

    if (
      !interaction.channel ||
      !interaction.channel.isTextBased() ||
      !("messages" in interaction.channel) ||
      !state.responseMessageId
    ) {
      await interaction.editReply({
        content: "❌ Draftul nu mai este disponibil pentru editare în acest ticket.",
      });
      return true;
    }

    const responseMessage = await interaction.channel.messages
      .fetch(state.responseMessageId)
      .catch(() => null);
    if (!responseMessage) {
      await interaction.editReply({
        content: "❌ Mesajul draftului nu mai este disponibil.",
      });
      return true;
    }
    state.answers = answers;
    await responseMessage.edit((await allianceReviewPayload(interaction.client, interaction.guildId, interaction.channelId, applicantId, state, "Reprezentant")).payload);
    await persistTicketProgress(interaction.channelId, applicantId, state);
    await interaction.editReply({ content: "✅ Draftul alianței a fost actualizat." });
    return true;
  }

  if (interaction.customId === "ticket_form_partnership_details") {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const progressState = await getTicketProgress(interaction.channelId, interaction.user.id);
    if (
      !progressState ||
      progressState.status ||
      progressState.currentStep !== TICKET_QUESTIONS.partnership.length - 3
    ) {
      await interaction.editReply({
        content:
          "❌ Prima pagină a contractului nu este validă sau a fost deja folosită. " +
          "Reia contractul din panoul ticketului.",
      });
      return true;
    }

    const firstAnswers = progressState.answers ?? {};
    const finalAnswers = {
      ...firstAnswers,
      motivation: safeAnswer(fieldValue(interaction, "partnership_motivation")),
      offer: safeAnswer(fieldValue(interaction, "partnership_offer")),
      terms: safeAnswer(fieldValue(interaction, "partnership_terms")),
    };
    const finalEmbed = partnershipSummaryEmbed(
      interaction.user.globalName ?? interaction.user.username,
      finalAnswers,
      "COMPLET · așteaptă acordul staffului",
    );

    if (
      !interaction.channel ||
      !interaction.channel.isTextBased() ||
      !("send" in interaction.channel)
    ) {
      await interaction.editReply({
        content: "❌ Ultimele răspunsuri nu au putut fi publicate în ticket.",
      });
      return true;
    }

    try {
      let mergedIntoFirstResponse = false;
      let responseMessage: Message | null = null;
      if (progressState.responseMessageId && "messages" in interaction.channel) {
        const firstResponse = await interaction.channel.messages
          .fetch(progressState.responseMessageId)
          .catch(() => null);
        if (firstResponse) {
          responseMessage = await firstResponse.edit({
            content: "⏳ Formular complet. Pregătim previzualizarea anunțului pentru staff.",
            embeds: [finalEmbed],
            components: [],
            allowedMentions: { parse: [] },
          });
          mergedIntoFirstResponse = true;
        }
      }
      if (!mergedIntoFirstResponse) {
        responseMessage = await interaction.channel.send({
          content: "⏳ Formular complet. Pregătim previzualizarea anunțului pentru staff.",
          embeds: [finalEmbed],
          components: [],
          allowedMentions: { parse: [] },
        });
        progressState.responseMessageId = responseMessage.id;
      }
      progressState.answers = finalAnswers;
      progressState.currentStep = TICKET_QUESTIONS.partnership.length;
      progressState.status = "completed";
      await persistTicketProgress(interaction.channelId, interaction.user.id, progressState);
      await lockTicketPanel(interaction, "partnership", "completed");
      if (responseMessage) {
        await showAllianceReview(interaction, responseMessage);
      }
      await dismissTicketSuccess(interaction);
    } catch (err) {
      logger.error(
        { err, guildId: interaction.guildId, channelId: interaction.channelId },
        "Final partnership application step could not be posted",
      );
      await interaction.editReply({
        content: "❌ Ultimele răspunsuri nu au putut fi adăugate în ticket.",
      });
    }
    return true;
  }

  if (interaction.customId === "ticket_form_staff_details") {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const progressState = await getTicketProgress(interaction.channelId, interaction.user.id);
    if (
      !progressState ||
      progressState.status ||
      progressState.currentStep !== TICKET_QUESTIONS.staff.length - 3
    ) {
      await interaction.editReply({
        content:
          "❌ Prima pagină a contractului nu este validă sau a fost deja folosită. " +
          "Reia contractul din panoul ticketului.",
      });
      return true;
    }
    const tagAnswer = safeAnswer(
      fieldValue(interaction, "staff_tag"),
      "—",
      DISCORD_SHORT_INPUT_MAX_LENGTH,
    );
    const rejectedForTag = isStaffTagRefusal(tagAnswer);
    const firstAnswers = progressState.answers ?? {};
    const finalEmbed = new EmbedBuilder()
      .setColor(rejectedForTag ? 0x8f2d3d : GOLD)
      .setTitle(
        rejectedForTag
          ? "⛔ Contract Staff · Respins automat"
          : "📜 Contract Staff · Rezumat pentru evaluare",
      )
      .setAuthor({
        name: interaction.user.username,
        iconURL: interaction.user.displayAvatarURL(),
      })
      .setDescription(
        rejectedForTag
          ? "Contractul nu poate continua deoarece purtarea tag-ului serverului nu a fost acceptată."
          : "Cele opt răspunsuri sunt reunite într-un singur rezumat și așteaptă verificarea staffului.",
      )
      .addFields(
        {
          name: "👤 Nume",
          value: safeAnswer(firstAnswers.name, "—", DISCORD_SHORT_INPUT_MAX_LENGTH),
          inline: true,
        },
        {
          name: "🎂 Vârstă",
          value: safeAnswer(firstAnswers.age, "—", DISCORD_SHORT_INPUT_MAX_LENGTH),
          inline: true,
        },
        {
          name: "⚔️ Experiență în moderare",
          value: safeAnswer(firstAnswers.moderation),
          inline: false,
        },
        {
          name: "🕰️ Timp disponibil",
          value: safeAnswer(
            firstAnswers.availability,
            "—",
            DISCORD_SHORT_INPUT_MAX_LENGTH,
          ),
          inline: true,
        },
        {
          name: "🔥 Motivație",
          value: safeAnswer(firstAnswers.motivation),
          inline: false,
        },
        {
          name: "🛡️ Gestionarea unui conflict",
          value: safeAnswer(
            fieldValue(interaction, "staff_conflict"),
            "—",
            DISCORD_PARAGRAPH_INPUT_MAX_LENGTH,
          ),
          inline: false,
        },
        {
          name: "🏰 Îmbunătățiri propuse",
          value: safeAnswer(
            fieldValue(interaction, "staff_improvements"),
            "—",
            DISCORD_PARAGRAPH_INPUT_MAX_LENGTH,
          ),
          inline: false,
        },
        {
          name: "🏷️ Tag-ul serverului",
          value: tagAnswer,
          inline: true,
        },
      )
      .addFields({
        name: rejectedForTag ? "⚖️ Verdict" : "📊 Starea dosarului",
        value: rejectedForTag
          ? "RESPINS AUTOMAT · condiția tag-ului nu a fost acceptată."
          : `COMPLET · trimis către <@&${getTicketConfig(interaction.guildId).staffReviewRoleId}> pentru decizia finală.`,
        inline: false,
      })
      .setFooter({
        text: rejectedForTag
          ? "Decizie automată · Contractul de staff nu poate continua"
          : "Aplicație completă · Așteaptă evaluarea staffului",
      })
      .setTimestamp();

    if (
      !interaction.channel ||
      !interaction.channel.isTextBased() ||
      !("send" in interaction.channel)
    ) {
      await interaction.editReply({
        content: "❌ Ultimele răspunsuri nu au putut fi publicate. Încearcă din nou în ticket.",
      });
      return true;
    }

    try {
      let mergedIntoFirstResponse = false;
      if (progressState?.responseMessageId && "messages" in interaction.channel) {
        const firstResponse = await interaction.channel.messages
          .fetch(progressState.responseMessageId)
          .catch(() => null);
        if (firstResponse) {
          await firstResponse.edit({
            embeds: [finalEmbed],
            components: [],
            allowedMentions: { parse: [] },
          });
          mergedIntoFirstResponse = true;
        }
      }
      if (!mergedIntoFirstResponse) {
        await interaction.channel.send({
          embeds: [finalEmbed],
          allowedMentions: { parse: [] },
        });
      }
      if (progressState) {
        progressState.currentStep = TICKET_QUESTIONS.staff.length;
        progressState.status = rejectedForTag ? "rejected" : "completed";
        await persistTicketProgress(interaction.channelId, interaction.user.id, progressState);
      }
      await lockTicketPanel(
        interaction,
        "staff",
        rejectedForTag ? "rejected" : "completed",
      );
      if (!rejectedForTag) {
        const review = await interaction.channel.send(staffOracleReviewPayload(
          interaction.user.username,
          getTicketConfig(interaction.guildId).staffReviewRoleId,
        ));
        addCard(review, () => verdictCard(interaction.channel, "staff", interaction.user.id, "complete"));
        await beginStaffTest(interaction, true);
      }
      await dismissTicketSuccess(interaction);
    } catch (err) {
      logger.error(
        { err, guildId: interaction.guildId, channelId: interaction.channelId },
        "Final staff application step could not be posted",
      );
      await interaction.editReply({
        content: "❌ Ultimele răspunsuri nu au putut fi adăugate în ticket. Încearcă din nou.",
      });
    }
    return true;
  }

  const match = interaction.customId.match(/^ticket_form_(staff|partnership|help_report|appeal)$/);
  if (!match) return false;
  const kind = match[1] as OracleTicketKind;

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const initialState = await getTicketProgress(interaction.channelId, interaction.user.id);
  if (
    !initialState ||
    initialState.status ||
    initialState.currentStep !== 0
  ) {
    await interaction.editReply({
      content: initialState?.status === "completed"
        ? "✅ Contractul este deja completat."
        : initialState?.status === "rejected"
          ? "❌ Contractul a fost deja respins."
          : "❌ Sesiunea contractului nu este validă. Pornește formularul din panoul ticketului.",
    });
    return true;
  }
  const color = TICKET_COLORS[kind];
  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(`${TICKET_ICONS[kind]} ${TICKET_LABELS[kind]} · Pagina 1/2`)
    .setAuthor({
      name: interaction.user.username,
      iconURL: interaction.user.displayAvatarURL(),
    })
    .setDescription(
      kind === "help_report"
        ? "Prima declarație a fost trimisă în acest ticket și poate fi verificată de staff."
        : "Prima pagină a contractului a fost trimisă. Continuă cu ultimele întrebări.",
    )
    .setFooter({ text: "Nu închide ticketul până când stafful nu revine" })
    .setTimestamp();

  if (kind === "staff") {
    embed.addFields(
       { name: "👤 Nume", value: safeAnswer(fieldValue(interaction, "staff_name"), "—", DISCORD_SHORT_INPUT_MAX_LENGTH), inline: true },
       { name: "🎂 Vârstă", value: safeAnswer(fieldValue(interaction, "staff_age"), "—", DISCORD_SHORT_INPUT_MAX_LENGTH), inline: true },
       { name: "⚔️ Experiență", value: safeAnswer(fieldValue(interaction, "staff_experience"), "—", DISCORD_PARAGRAPH_INPUT_MAX_LENGTH), inline: false },
       { name: "🕰️ Disponibilitate", value: safeAnswer(fieldValue(interaction, "staff_availability"), "—", DISCORD_SHORT_INPUT_MAX_LENGTH), inline: true },
       { name: "🔥 Motivație", value: safeAnswer(fieldValue(interaction, "staff_motivation"), "—", DISCORD_PARAGRAPH_INPUT_MAX_LENGTH), inline: false },
      {
         name: "🧭 Următorul pas",
         value: "Apasă **Continuă aplicația** pentru conflicte, îmbunătățiri și acceptarea tag-ului.",
        inline: false,
      },
    );
  } else if (kind === "partnership") {
    embed.addFields(
       { name: "🏰 Server", value: safeAnswer(fieldValue(interaction, "partnership_name"), "—", DISCORD_SHORT_INPUT_MAX_LENGTH), inline: true },
      {
         name: "👤 Reprezentant",
         value: safeAnswer(fieldValue(interaction, "partnership_representative"), "—", DISCORD_SHORT_INPUT_MAX_LENGTH),
        inline: true,
      },
       { name: "👥 Membri și activitate", value: safeAnswer(fieldValue(interaction, "partnership_members"), "—", DISCORD_SHORT_INPUT_MAX_LENGTH), inline: true },
       { name: "📝 Descrierea serverului", value: shortened(safeAnswer(fieldValue(interaction, "partnership_description"), "—", PARTNER_DESCRIPTION.max), 1_000), inline: false },
       { name: "🔗 Invitație / link", value: safeAnswer(fieldValue(interaction, "partnership_invite"), "—", DISCORD_SHORT_INPUT_MAX_LENGTH), inline: false },
      {
         name: "🧭 Următorul pas",
         value: "Apasă **Continuă propunerea** pentru motivul alianței, ofertă și regulile pactului.",
        inline: false,
      },
    );
  } else {
    embed.addFields(
       { name: "🕯️ Tipul solicitării", value: safeAnswer(fieldValue(interaction, "help_type"), "—", DISCORD_SHORT_INPUT_MAX_LENGTH), inline: true },
       { name: "👤 Membru raportat", value: safeAnswer(fieldValue(interaction, "help_target"), "—", DISCORD_SHORT_INPUT_MAX_LENGTH), inline: true },
       { name: "📝 Descriere", value: safeAnswer(fieldValue(interaction, "help_description"), "—", DISCORD_PARAGRAPH_INPUT_MAX_LENGTH), inline: false },
       { name: "🕰️ Moment", value: safeAnswer(fieldValue(interaction, "help_when"), "—", DISCORD_SHORT_INPUT_MAX_LENGTH), inline: true },
       { name: "🔎 Dovezi", value: safeAnswer(fieldValue(interaction, "help_evidence"), "—", DISCORD_PARAGRAPH_INPUT_MAX_LENGTH), inline: false },
    );
  }

  if (
    !interaction.channel ||
    !interaction.channel.isTextBased() ||
    !("send" in interaction.channel)
  ) {
    await interaction.editReply({
      content: "❌ Formularul nu a putut fi publicat în acest canal. Încearcă din nou în ticket.",
    });
    return true;
  }

  try {
    const components =
      kind === "staff"
        ? [
            new ActionRowBuilder<ButtonBuilder>().addComponents(
              new ButtonBuilder()
                .setCustomId("ticket_staff_continue")
                .setLabel("⚔️ Continuă aplicația")
                .setStyle(ButtonStyle.Primary),
            ),
          ]
        : kind === "partnership"
          ? [
              new ActionRowBuilder<ButtonBuilder>().addComponents(
                new ButtonBuilder()
                  .setCustomId("ticket_partnership_continue")
                   .setLabel("🤝 Continuă contractul")
                  .setStyle(ButtonStyle.Primary),
              ),
            ]
        : [];
    const responseMessage = await interaction.channel.send({
      embeds: [embed],
      components,
      allowedMentions: { parse: [] },
    });
    if (kind === "staff" || kind === "partnership") {
      const progressState = await getTicketProgress(interaction.channelId, interaction.user.id);
      if (progressState) {
        progressState.currentStep = 5;
        progressState.responseMessageId = responseMessage.id;
        progressState.answers =
          kind === "staff"
            ? {
                name: safeAnswer(fieldValue(interaction, "staff_name"), "—", DISCORD_SHORT_INPUT_MAX_LENGTH),
                age: safeAnswer(fieldValue(interaction, "staff_age"), "—", DISCORD_SHORT_INPUT_MAX_LENGTH),
                moderation: safeAnswer(fieldValue(interaction, "staff_experience"), "—", DISCORD_PARAGRAPH_INPUT_MAX_LENGTH),
                availability: safeAnswer(fieldValue(interaction, "staff_availability"), "—", DISCORD_SHORT_INPUT_MAX_LENGTH),
                motivation: safeAnswer(fieldValue(interaction, "staff_motivation"), "—", DISCORD_PARAGRAPH_INPUT_MAX_LENGTH),
              }
            : {
                server_name: safeAnswer(fieldValue(interaction, "partnership_name"), "—", DISCORD_SHORT_INPUT_MAX_LENGTH),
                representative: safeAnswer(
                  fieldValue(interaction, "partnership_representative"),
                  "—",
                  DISCORD_SHORT_INPUT_MAX_LENGTH,
                ),
                invite: safeAnswer(fieldValue(interaction, "partnership_invite"), "—", DISCORD_SHORT_INPUT_MAX_LENGTH),
                members: safeAnswer(fieldValue(interaction, "partnership_members"), "—", DISCORD_SHORT_INPUT_MAX_LENGTH),
                description: safeAnswer(
                  fieldValue(interaction, "partnership_description"),
                  "—",
                  PARTNER_DESCRIPTION.max,
                ),
              };
        await persistTicketProgress(interaction.channelId, interaction.user.id, progressState);
      }
    } else {
      initialState.answers = {
        type: safeAnswer(fieldValue(interaction, "help_type"), "—", DISCORD_SHORT_INPUT_MAX_LENGTH),
        target: safeAnswer(fieldValue(interaction, "help_target"), "—", DISCORD_SHORT_INPUT_MAX_LENGTH),
        description: safeAnswer(fieldValue(interaction, "help_description"), "—", DISCORD_PARAGRAPH_INPUT_MAX_LENGTH),
        when: safeAnswer(fieldValue(interaction, "help_when"), "—", DISCORD_SHORT_INPUT_MAX_LENGTH),
        evidence: safeAnswer(fieldValue(interaction, "help_evidence"), "—", DISCORD_PARAGRAPH_INPUT_MAX_LENGTH),
      };
      initialState.currentStep = TICKET_QUESTIONS.help_report.length;
      initialState.status = "completed";
      await persistTicketProgress(interaction.channelId, interaction.user.id, initialState);
      await lockTicketPanel(interaction, "help_report", "completed");
    }
  } catch (err) {
    logger.error(
      { err, guildId: interaction.guildId, channelId: interaction.channelId, ticketKind: kind },
      "Interactive ticket form could not be posted",
    );
    await interaction.editReply({
      content: "❌ Răspunsurile nu au putut fi adăugate în ticket. Încearcă din nou.",
    });
    return true;
  }

  await dismissTicketSuccess(interaction);
  return true;
}

async function getTicketProgress(
  channelId: string | null,
  applicantId: string,
  refresh = false,
): Promise<TicketProgressState | null> {
  if (!channelId) return null;
  const key = ticketProgressKey(channelId, applicantId);
  const cached = ticketProgress.get(key);
  if (cached && !refresh) return cached;
  const persisted = await loadTicketProgress(channelId, applicantId);
  if (persisted) ticketProgress.set(key, persisted);
  else if (refresh) ticketProgress.delete(key);
  return persisted;
}

async function persistTicketProgress(
  channelId: string | null,
  applicantId: string,
  state: TicketProgressState,
): Promise<void> {
  if (!channelId) throw new Error("Ticket progress cannot be persisted without a channel");
  ticketProgress.set(ticketProgressKey(channelId, applicantId), state);
  await saveTicketProgress(channelId, applicantId, state);
}
