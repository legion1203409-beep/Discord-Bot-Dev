/**
 * Panoul Daily XP: un singur mesaj permanent pe server, în canalul ales pe site,
 * cu butonul „Claim Reward”. Fiecare revendicare primește un răspuns vizibil
 * doar celui care a apăsat (nivel, XP, streak, confetti), deci canalul nu se
 * umple de mesaje.
 */
import path from "node:path";
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  type ButtonInteraction,
  type Client,
  type GuildTextBasedChannel,
} from "discord.js";
import { logger } from "../lib/logger";
import { getActivityLevelProgress, ACTIVITY_MAX_LEVEL } from "./activity-ranks-core";
import type { ActivityXpAward } from "./activity-ranks";
import { serializeBotOperation } from "./operation-lock";
import {
  DAILY_XP_CLAIM_BUTTON_ID,
  dailyXpReward,
  formatDailyXpWait,
  progressBar,
  streakRow,
  type DailyXpConfig,
  type DailyXpStatus,
} from "./daily-xp-core";
import { claimDailyXp, getDailyXpStatus, loadDailyXpConfig, saveDailyXpConfig } from "./daily-xp";

const ASSETS = path.join(import.meta.dirname, "..", "assets");
const PANEL_IMAGE = "daily-xp-panel.png";
const CLAIM_IMAGE = "daily-xp-claim.gif";
const SUCCESS = 0x3ba55d;
const fmt = (n: number) => n.toLocaleString("ro-RO");

const REQUIRED_PERMISSIONS = [
  [PermissionFlagsBits.ViewChannel, "View Channel"],
  [PermissionFlagsBits.SendMessages, "Send Messages"],
  [PermissionFlagsBits.EmbedLinks, "Embed Links"],
  [PermissionFlagsBits.AttachFiles, "Attach Files"],
  [PermissionFlagsBits.ReadMessageHistory, "Read Message History"],
] as const;

export type DailyXpChannelCheck =
  | { ok: true; channel: GuildTextBasedChannel }
  | { ok: false; error: string; code: "bot_offline" | "guild" | "channel_missing" | "not_text" | "permissions" };

/** Canalul trebuie să existe în serverul ales, să fie de text și botul să poată scrie în el. Nu alege niciodată alt canal. */
export async function checkDailyXpChannel(client: Client | null, guildId: string, channelId: string): Promise<DailyXpChannelCheck> {
  if (!client?.isReady()) return { ok: false, code: "bot_offline", error: "Botul nu e online acum. Încearcă din nou în câteva momente." };
  if (!channelId) return { ok: false, code: "channel_missing", error: "Alege canalul în care apare panoul Daily XP." };
  const guild = await client.guilds.fetch(guildId).catch(() => null);
  if (!guild) return { ok: false, code: "guild", error: "Botul nu este în serverul selectat." };
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (!channel || channel.guildId !== guildId) {
    return { ok: false, code: "channel_missing", error: `Canalul ${channelId} nu există în acest server (sau botul nu îl vede).` };
  }
  if (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement) {
    return { ok: false, code: "not_text", error: `#${channel.name} nu e un canal de text. Alege un canal de text sau de anunțuri.` };
  }
  const me = guild.members.me ?? await guild.members.fetchMe().catch(() => null);
  const perms = me ? channel.permissionsFor(me) : null;
  const missing = REQUIRED_PERMISSIONS.filter(([flag]) => !perms?.has(flag)).map(([, name]) => name);
  if (missing.length) {
    return { ok: false, code: "permissions", error: `Botului îi lipsesc în #${channel.name}: ${missing.join(", ")}.` };
  }
  return { ok: true, channel };
}

export function buildDailyXpPanel(config: DailyXpConfig) {
  const maxReward = dailyXpReward(config, config.streakMaxDays);
  const streakText = config.streakEnabled && config.streakBonusXp > 0
    ? `+${fmt(config.streakBonusXp)} XP pentru fiecare zi la rând, până la **+${fmt(maxReward)} XP** din ziua ${config.streakMaxDays}.\n${streakRow(config.streakMaxDays, config.streakMaxDays)}`
    : "Fără bonus de streak.";
  const embed = new EmbedBuilder()
    .setColor(Number.parseInt(config.color.slice(1), 16))
    .setTitle(`🎁 ${config.title}`)
    .setDescription(config.description)
    .addFields(
      { name: "Recompensă", value: `**+${fmt(config.baseXp)} XP**`, inline: true },
      { name: "Se reîncarcă", value: `la ${config.cooldownHours} h`, inline: true },
      { name: "Status", value: config.enabled ? "🟢 Ready to claim" : "⚫ Oprit momentan", inline: true },
      { name: "🔥 Streak", value: streakText },
    )
    .setThumbnail(`attachment://${PANEL_IMAGE}`)
    .setFooter({ text: "XP-ul intră în rangul de activitate (/rank) · răspunsul îl vezi doar tu" });
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(DAILY_XP_CLAIM_BUTTON_ID)
      .setStyle(config.enabled ? ButtonStyle.Success : ButtonStyle.Secondary)
      .setEmoji("🎁")
      .setLabel(config.enabled ? "Claim Reward" : "Daily XP oprit")
      .setDisabled(!config.enabled),
  );
  return {
    embeds: [embed],
    components: [row],
    files: [new AttachmentBuilder(path.join(ASSETS, PANEL_IMAGE), { name: PANEL_IMAGE })],
    allowedMentions: { parse: [] as never[] },
  };
}

export type DailyXpPublishResult =
  | { ok: true; config: DailyXpConfig; action: "edited" | "created" | "unchanged" }
  | { ok: false; error: string };

/**
 * Editează panoul existent sau îl creează dacă lipsește. Serializat pe server,
 * ca publicarea din site și verificarea periodică să nu creeze două panouri.
 * `onlyIfMissing`: nu atinge un panou care există deja (pentru verificarea periodică).
 */
export function publishDailyXpPanel(
  client: Client | null,
  guildId: string,
  options: { onlyIfMissing?: boolean } = {},
): Promise<DailyXpPublishResult> {
  return serializeBotOperation(`daily-xp-panel:${guildId}`, async () => {
    const config = await loadDailyXpConfig(guildId);
    const check = await checkDailyXpChannel(client, guildId, config.channelId);
    if (!check.ok) return { ok: false, error: check.error };
    const channel = check.channel;
    const existing = config.messageId ? await channel.messages.fetch(config.messageId).catch(() => null) : null;
    const ours = existing && existing.author.id === client!.user?.id ? existing : null;
    if (ours) {
      if (options.onlyIfMissing) return { ok: true, config, action: "unchanged" };
      await ours.edit({ ...buildDailyXpPanel(config), attachments: [] });
      return { ok: true, config, action: "edited" };
    }
    if (!config.enabled) return { ok: true, config, action: "unchanged" };
    const sent = await channel.send(buildDailyXpPanel(config));
    const saved = await saveDailyXpConfig(guildId, { ...config, messageId: sent.id });
    return { ok: true, config: saved, action: "created" };
  });
}

function claimedButton(label: string) {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`${DAILY_XP_CLAIM_BUTTON_ID}_done`).setStyle(ButtonStyle.Secondary).setEmoji("✅").setLabel(label).setDisabled(true),
  );
}

function levelLines(totalXp: number): string {
  const p = getActivityLevelProgress(totalXp);
  if (p.level === ACTIVITY_MAX_LEVEL) return `**Nivel ${p.level}** · rang maxim\n${progressBar(1, 1)} ${fmt(totalXp)} XP`;
  return `**Nivel ${p.level}** · ${fmt(p.progressXp)} / ${fmt(p.requiredXp)} XP\n${progressBar(p.progressXp, p.requiredXp)} → nivel ${p.level + 1}`;
}

function waitLine(status: DailyXpStatus, now: Date): string {
  if (!status.nextAt) return "🟢 Ready to claim";
  const unix = Math.floor(status.nextAt.getTime() / 1000);
  return `⏳ Următoarea recompensă în **${formatDailyXpWait(status.nextAt.getTime() - now.getTime())}** (<t:${unix}:t>, <t:${unix}:R>)`;
}

export function buildClaimSuccess(config: DailyXpConfig, result: { reward: number; streak: number; award: ActivityXpAward; status: DailyXpStatus }, now: Date) {
  const embed = new EmbedBuilder()
    .setColor(SUCCESS)
    .setTitle(`🎉 +${fmt(result.reward)} XP revendicat!`)
    .setDescription(levelLines(result.award.totalXp))
    .addFields(
      { name: `🔥 ${result.streak} ${result.streak === 1 ? "zi" : "zile"} la rând`, value: streakRow(result.streak, config.streakMaxDays) },
      { name: "Următoarea", value: `${waitLine(result.status, now)}\nVei primi **+${fmt(result.status.nextReward)} XP** dacă revii la timp.` },
    )
    .setImage(`attachment://${CLAIM_IMAGE}`);
  return {
    embeds: [embed],
    components: [claimedButton("Revendicat")],
    files: [new AttachmentBuilder(path.join(ASSETS, CLAIM_IMAGE), { name: CLAIM_IMAGE })],
  };
}

export function buildClaimWait(config: DailyXpConfig, status: DailyXpStatus, totalXp: number, now: Date) {
  const embed = new EmbedBuilder()
    .setColor(Number.parseInt(config.color.slice(1), 16))
    .setTitle("Ai revendicat deja recompensa")
    .setDescription(`${waitLine(status, now)}\n\n${levelLines(totalXp)}`)
    .addFields({ name: `🔥 Streak: ${status.streak}`, value: streakRow(status.streak, config.streakMaxDays) });
  return { embeds: [embed], components: [claimedButton("Deja revendicat")] };
}

/** Ce se întâmplă după ce XP-ul a intrat (nivel nou, roluri, anunț): îl dă bot/index.ts, ca să fie același flux ca la mesaje și voce. */
export type DailyXpAfterAward = (award: ActivityXpAward) => Promise<void>;

export async function handleDailyXpButton(
  interaction: ButtonInteraction,
  deps: { afterAward: DailyXpAfterAward; totalXp: (guildId: string, userId: string) => Promise<number> },
): Promise<void> {
  const guildId = interaction.guildId;
  if (!guildId || !interaction.inGuild()) {
    await interaction.reply({ content: "Daily XP merge doar într-un server.", flags: MessageFlags.Ephemeral });
    return;
  }
  const config = await loadDailyXpConfig(guildId);
  if (!config.enabled) {
    await interaction.reply({ content: "Daily XP este oprit pe acest server.", flags: MessageFlags.Ephemeral });
    return;
  }
  if (interaction.message.id !== config.messageId) {
    const where = config.channelId ? ` Folosește panoul din <#${config.channelId}>.` : "";
    await interaction.reply({ content: `Acest panou Daily XP este vechi și nu mai dă recompense.${where}`, flags: MessageFlags.Ephemeral });
    return;
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const now = new Date();
  const result = await claimDailyXp(guildId, interaction.user.id, config, now);
  if (!result.ok) {
    await interaction.editReply(buildClaimWait(config, result.status, await deps.totalXp(guildId, interaction.user.id), now));
    return;
  }
  await deps.afterAward(result.award).catch((err) =>
    logger.warn({ err, guildId, userId: interaction.user.id }, "Daily XP level-up follow-up failed"),
  );
  await interaction.editReply(buildClaimSuccess(config, result, now));
}

/** Statusul unui membru, pentru /api (fără Discord). */
export { getDailyXpStatus };

let timers: { first: ReturnType<typeof setTimeout>; every: ReturnType<typeof setInterval> } | null = null;

export function stopDailyXpMaintenance(): void {
  if (!timers) return;
  clearTimeout(timers.first);
  clearInterval(timers.every);
  timers = null;
}

/** La fiecare 15 minute: recreează panoul șters pe serverele unde Daily XP e pornit. Nu creează duplicate. */
export function startDailyXpMaintenance(client: Client): void {
  stopDailyXpMaintenance();
  let running = false;
  const tick = async () => {
    if (running || !client.isReady()) return;
    running = true;
    try {
      for (const guildId of client.guilds.cache.keys()) {
        const config = await loadDailyXpConfig(guildId).catch(() => null);
        if (!config?.enabled || !config.channelId) continue;
        const result = await publishDailyXpPanel(client, guildId, { onlyIfMissing: true }).catch((err: unknown) => ({ ok: false as const, error: String(err) }));
        if (!result.ok) logger.warn({ guildId, error: result.error }, "Daily XP panel check failed");
        else if (result.action === "created") logger.info({ guildId, messageId: result.config.messageId }, "Daily XP panel recreated");
      }
    } finally {
      running = false;
    }
  };
  timers = { first: setTimeout(() => void tick(), 60_000), every: setInterval(() => void tick(), 15 * 60_000) };
  timers.first.unref?.();
  timers.every.unref?.();
}
