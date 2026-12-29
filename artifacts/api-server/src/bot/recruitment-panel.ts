/**
 * Panoul de recrutare: un mesaj al botului, într-un canal ales pe site, cu sala
 * 3D a castelului și două butoane. „Generează invitația mea” face exact ce face
 * /invita, iar „Cum stau?” arată prietenii aduși și topul; amândouă răspund
 * doar celui care a apăsat.
 */
import { BRAND_HEX, brandColor } from "./brand";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  PermissionFlagsBits,
  type ButtonInteraction,
  type Client,
  type TextChannel,
} from "discord.js";
import { logger } from "../lib/logger";
import { hallColor } from "./card-theme";
import { ensureAttach, renderCard, steadyCard } from "./cards";
import { loadInviteTrackingConfig, loadRecruitmentPanelSetting, saveRecruitmentPanelSetting, type InviteRecruitmentConfig } from "./db";
import { getRecruitmentDashboardData } from "./invite-recruitment";
import { editPanel, panelView } from "./panel-view";
import { RECRUITMENT_COLOR, RECRUITMENT_FOOT, RECRUITMENT_HALL, RECRUITMENT_STATUS_LABEL, RECRUITMENT_TEXTS, friends, points, recruitmentBlocks } from "./recruitment-text";

/** Toate butoanele panoului încep așa (index.ts). */
export const RECRUITMENT_BUTTON_PREFIX = "recrutare_";
export const RECRUITMENT_PANEL_BUTTON_ID = "recrutare_invita";
export const RECRUITMENT_STATUS_BUTTON_ID = "recrutare_status";

export interface RecruitmentPanelConfig {
  channelId: string;
  title: string;
  description: string;
  buttonLabel: string;
  color: string;
  imageUrl: string;
  messageId: string;
}

export const DEFAULT_RECRUITMENT_PANEL: RecruitmentPanelConfig = {
  channelId: "",
  ...RECRUITMENT_TEXTS,
  color: BRAND_HEX,
  imageUrl: "",
  messageId: "",
};

export const RECRUITMENT_PANEL_LIMITS = { title: 256, description: 2_000, buttonLabel: 80 } as const;

/** Textele din start de dinainte: cine le-a păstrat le primește singur pe cele noi. */
const OLD_TEXTS = new Set([
  "🔗 Adu-ți prietenii în regat",
  "Apasă butonul de mai jos și botul îți face o **invitație personală**. Doar tu o vezi.\nTrimite-o prietenilor: pentru fiecare care intră și se verifică primești puncte de recrutare și, la praguri, roluri.",
]);
const text = (value: unknown, fallback: string, max: number) =>
  typeof value === "string" && value.trim() && !OLD_TEXTS.has(value.trim()) ? value.trim().slice(0, max) : fallback;

export function normalizeRecruitmentPanel(value: unknown): RecruitmentPanelConfig {
  const input = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const id = (raw: unknown) => (typeof raw === "string" && /^\d{5,25}$/.test(raw.trim()) ? raw.trim() : "");
  const image = typeof input.imageUrl === "string" && /^https:\/\/\S+$/i.test(input.imageUrl.trim()) ? input.imageUrl.trim() : "";
  return {
    channelId: id(input.channelId),
    title: text(input.title, DEFAULT_RECRUITMENT_PANEL.title, RECRUITMENT_PANEL_LIMITS.title),
    description: text(input.description, DEFAULT_RECRUITMENT_PANEL.description, RECRUITMENT_PANEL_LIMITS.description),
    buttonLabel: text(input.buttonLabel, DEFAULT_RECRUITMENT_PANEL.buttonLabel, RECRUITMENT_PANEL_LIMITS.buttonLabel),
    color: typeof input.color === "string" && /^#[0-9a-f]{6}$/i.test(input.color) ? brandColor(input.color) : DEFAULT_RECRUITMENT_PANEL.color,
    imageUrl: image,
    messageId: id(input.messageId),
  };
}

export async function loadRecruitmentPanel(guildId: string): Promise<RecruitmentPanelConfig> {
  return normalizeRecruitmentPanel(await loadRecruitmentPanelSetting(guildId));
}

export async function saveRecruitmentPanel(guildId: string, value: unknown): Promise<RecruitmentPanelConfig> {
  const config = normalizeRecruitmentPanel(value);
  await saveRecruitmentPanelSetting(guildId, config);
  return config;
}

/** Panoul; `hall` = sala 3D, când serverul nu a pus o poză a lui. */
export function buildRecruitmentPanel(config: RecruitmentPanelConfig, recruitment: InviteRecruitmentConfig, { hall = null, color = null }: { hall?: string | null; color?: string | null } = {}) {
  const chosen = config.color.toLowerCase() === BRAND_HEX ? color ?? RECRUITMENT_COLOR : config.color;
  return panelView({
    color: Number.parseInt(chosen.slice(1), 16), image: config.imageUrl || hall, alt: RECRUITMENT_HALL.title,
    title: config.title, body: config.description, blocks: recruitmentBlocks(recruitment), foot: RECRUITMENT_FOOT,
    actions: new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(RECRUITMENT_PANEL_BUTTON_ID).setStyle(ButtonStyle.Success).setEmoji("🔗").setLabel(config.buttonLabel.slice(0, 80)),
      new ButtonBuilder().setCustomId(RECRUITMENT_STATUS_BUTTON_ID).setStyle(ButtonStyle.Secondary).setEmoji("🏆").setLabel(RECRUITMENT_STATUS_LABEL),
    ),
  });
}

const MEDALS = ["🥇", "🥈", "🥉", "🏅", "🏅"];
const plainName = (value: string) => value.replace(/[`*_~|<>\[\]()#\r\n]/g, "").trim().slice(0, 40) || "Un membru";

/** Ce vede cine apasă „Cum stau?”: prietenii aduși, cât mai are până la următorul rol și topul. */
export function recruitmentStatusView(data: Awaited<ReturnType<typeof getRecruitmentDashboardData>>, recruitment: Pick<InviteRecruitmentConfig, "milestones">) {
  const { viewer, leaderboard } = data, count = viewer.verifiedInviteCount;
  const place = count ? leaderboard.find((row) => row.displayName === viewer.displayName && row.verifiedInviteCount === count && row.points === viewer.points)?.rank : undefined;
  const next = recruitment.milestones.filter((milestone) => milestone.roleId && milestone.requiredInvites > count).sort((a, b) => a.requiredInvites - b.requiredInvites)[0];
  const latest = viewer.invitees.slice(0, 5).map((friend) => plainName(friend.displayName)), more = viewer.invitees.length - latest.length;
  return panelView({
    color: Number.parseInt(RECRUITMENT_COLOR.slice(1), 16), image: null, title: "🏆 Cum stai la invitații",
    body: count
      ? `Ai adus **${friends(count)}** și ai **${points(viewer.points)}**.${place ? ` Ești pe **locul ${place}** în regat!` : ""}`
      : "Încă nu ai adus pe nimeni. Fă-ți invitația din **butonul verde** și trimite-o primului prieten.",
    blocks: [
      [next ? `> 🎯 Mai ai **${friends(next.requiredInvites - count)}** până la <@&${next.roleId}>` : "", latest.length ? `> 👥 Aduși de tine: ${latest.join(", ")}${more > 0 ? ` și încă ${more}` : ""}` : ""].filter(Boolean).join("\n"),
      leaderboard.length ? `### 👑 Topul regatului\n${leaderboard.slice(0, 5).map((row, index) => `> ${MEDALS[index]} **${plainName(row.displayName)}** · ${friends(row.verifiedInviteCount)} · ${points(row.points)}`).join("\n")}` : "",
    ],
    foot: "🔒 Doar tu vezi asta. Se numără prietenii care s-au verificat.",
  });
}

export async function handleRecruitmentStatus(interaction: ButtonInteraction): Promise<void> {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const { guildId } = interaction, member = interaction.member;
  if (!guildId) return void await interaction.editReply("Butonul merge doar pe server.");
  try {
    const name = member && "displayName" in member ? member.displayName : interaction.user.globalName ?? interaction.user.username;
    const [data, { recruitment }] = await Promise.all([getRecruitmentDashboardData(guildId, interaction.user.id, name), loadInviteTrackingConfig(guildId)]);
    await interaction.editReply(recruitmentStatusView(data, recruitment));
  } catch (err) {
    logger.warn({ err, guildId }, "Recruitment status could not be shown");
    await interaction.editReply("Nu am putut citi topul acum. Încearcă din nou în câteva momente.");
  }
}

export type PublishRecruitmentResult = { ok: true; config: RecruitmentPanelConfig; edited: boolean } | { ok: false; error: string };

/** Edits the panel already in the channel, or posts a new one; remembers the message. */
export async function publishRecruitmentPanel(client: Client, guildId: string, recruitment: InviteRecruitmentConfig): Promise<PublishRecruitmentResult> {
  const config = await loadRecruitmentPanel(guildId);
  if (!recruitment.enabled) return { ok: false, error: "Pornește întâi programul de recrutare." };
  if (!config.channelId) return { ok: false, error: "Alege canalul în care apare panoul." };
  const guild = await client.guilds.fetch(guildId).catch(() => null);
  const channel = guild ? await guild.channels.fetch(config.channelId).catch(() => null) : null;
  if (!channel || !channel.isTextBased() || channel.isDMBased()) return { ok: false, error: "Canalul panoului nu mai există sau nu e un canal de text." };
  const me = guild!.members.me ?? await guild!.members.fetchMe().catch(() => null);
  const perms = me ? (channel as TextChannel).permissionsFor(me) : null;
  if (!perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
    return { ok: false, error: "Botul nu poate scrie în canalul ales (îi trebuie View Channel, Send Messages și Embed Links)." };
  }
  const text = channel as TextChannel;
  const card = !config.imageUrl && await ensureAttach(text) ? await steadyCard(() => renderCard({ kind: "hall", ...RECRUITMENT_HALL }, guildId), [1_000]) : null;
  const payload = { ...buildRecruitmentPanel(config, recruitment, { hall: card ? `attachment://${card.name}` : null, color: await hallColor(guildId, RECRUITMENT_HALL.scene) }), files: card ? [card] : [] };
  if (config.messageId) {
    const existing = await text.messages.fetch(config.messageId).catch(() => null);
    if (existing && existing.author.id === client.user?.id) {
      const messageId = await editPanel(existing, payload);
      return { ok: true, config: messageId === config.messageId ? config : await saveRecruitmentPanel(guildId, { ...config, messageId }), edited: true };
    }
  }
  const sent = await text.send(payload);
  const saved = await saveRecruitmentPanel(guildId, { ...config, messageId: sent.id });
  return { ok: true, config: saved, edited: false };
}
