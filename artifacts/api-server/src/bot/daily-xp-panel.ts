/**
 * Panoul Daily XP: un singur mesaj permanent pe server, în canalul ales pe site,
 * cu butonul „Claim Reward”. Fiecare revendicare primește un răspuns vizibil
 * doar celui care a apăsat (nivel, XP, streak, confetti), deci canalul nu se
 * umple de mesaje.
 */
import { CRIMSON } from "./brand";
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
import { getActivityRankConfig } from "./activity-ranks";
import {
  DAILY_XP_CLAIM_BUTTON_ID,
  dailyXpReward,
  formatDailyXpWait,
  DAILY_XP_TOP_BUTTON_ID,
  DAILY_XP_ME_PREFIX,
  isStreakMilestone,
  streakDaysLabel,
  countWord,
  fireTier,
  isFireTierStart,
  streakIntensity,
  streakSlots,
  progressBar,
  type DailyXpConfig,
  type DailyXpStatus,
} from "./daily-xp-core";
import { renderDailyXpCard } from "./daily-xp-card";
import { claimDailyXp, getDailyXpStatus, loadDailyXpConfig, saveDailyXpConfig, topDailyStreaks } from "./daily-xp";
import { isGuildLicensed } from "./license-state";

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

const CARD = "daily-xp.gif";

/** Culoarea embed-ului după culoarea focului. */
const TIER_COLORS: Record<string, number> = { portocaliu: 0xff6b3d, auriu: 0xffc83c, albastru: 0x3c8cff, violet: 0x9650ff, smarald: 0x28c882, legendar: 0xfff0c8 };

const needLine = (config: DailyXpConfig) =>
  config.messagesRequired > 0 ? `\n\n📨 Recompensa se deblochează după **${countWord(config.messagesRequired, "mesaj", "mesaje")}** în ${config.cooldownHours} h. Fără ele, focul se stinge.` : "";

function cardAttachment(card: Buffer | null) {
  return card ? [new AttachmentBuilder(card, { name: CARD })] : [];
}

/** Panoul comun: titlu, mesaj scurt și cardul (recompensa, status, bonusul de streak), apoi butonul. */
export async function buildDailyXpPanel(config: DailyXpConfig) {
  const streakOn = config.streakEnabled && config.streakBonusXp > 0;
  const limit = config.streakMaxDays > 0 ? `până la +${fmt(dailyXpReward(config, config.streakMaxDays))} XP` : "fără limită";
  const card = await renderDailyXpCard({
    reward: config.baseXp,
    intensity: 1,
    days: 0,
    badge: config.enabled ? { kind: "ready", text: "Ready to claim" } : { kind: "off", text: "Oprit" },
    level: null,
    subtitle: streakOn ? `+${fmt(config.streakBonusXp)} XP în plus pe fiecare zi la rând` : `o dată la ${config.cooldownHours} h`,
    streak: streakOn ? streakSlots(config.streakMaxDays) : 0,
    slots: streakSlots(config.streakMaxDays),
    streak_text: streakOn ? `streak ${limit}` : "fără streak",
  });
  const embed = new EmbedBuilder()
    .setColor(Number.parseInt(config.color.slice(1), 16))
    .setTitle(config.title)
    .setDescription(card ? config.description + needLine(config) : `${config.description}\n\n**+${fmt(config.baseXp)} XP** o dată la ${config.cooldownHours} h${streakOn ? ` · +${fmt(config.streakBonusXp)} XP pe fiecare zi la rând 🔥 (${limit})` : ""}`);
  if (card) embed.setImage(`attachment://${CARD}`);
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(DAILY_XP_CLAIM_BUTTON_ID)
      .setStyle(config.enabled ? ButtonStyle.Success : ButtonStyle.Secondary)
      .setEmoji("🎁")
      .setLabel(config.enabled ? "Claim Reward" : "Daily XP oprit")
      .setDisabled(!config.enabled),
    new ButtonBuilder()
      .setCustomId(DAILY_XP_TOP_BUTTON_ID)
      .setStyle(ButtonStyle.Secondary)
      .setEmoji("🏆")
      .setLabel("Top streak")
      .setDisabled(!config.enabled || !config.streakEnabled),
  );
  return { embeds: [embed], components: [row], files: cardAttachment(card), allowedMentions: { parse: [] as never[] } };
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
      await ours.edit({ ...(await buildDailyXpPanel(config)), attachments: [] });
      return { ok: true, config, action: "edited" };
    }
    if (!config.enabled) return { ok: true, config, action: "unchanged" };
    const sent = await channel.send(await buildDailyXpPanel(config));
    const saved = await saveDailyXpConfig(guildId, { ...config, messageId: sent.id });
    return { ok: true, config: saved, action: "created" };
  });
}

function claimedButton(label: string) {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`${DAILY_XP_CLAIM_BUTTON_ID}_done`).setStyle(ButtonStyle.Secondary).setEmoji("✅").setLabel(label).setDisabled(true),
  );
}

function levelCard(totalXp: number) {
  const p = getActivityLevelProgress(totalXp);
  const max = p.level === ACTIVITY_MAX_LEVEL;
  return {
    level: p.level,
    progress: max ? 1 : p.requiredXp > 0 ? p.progressXp / p.requiredXp : 0,
    xp_text: max ? `${fmt(totalXp)} XP` : `${fmt(p.progressXp)} / ${fmt(p.requiredXp)} XP`,
  };
}

function levelLines(totalXp: number): string {
  const p = getActivityLevelProgress(totalXp);
  if (p.level === ACTIVITY_MAX_LEVEL) return `**Nivel ${p.level}** · rang maxim`;
  return `**Nivel ${p.level}** · ${fmt(p.progressXp)} / ${fmt(p.requiredXp)} XP\n${progressBar(p.progressXp, p.requiredXp)}`;
}

function nextLine(status: DailyXpStatus): string {
  if (!status.nextAt) return "Poți revendica acum.";
  const unix = Math.floor(status.nextAt.getTime() / 1000);
  return `Următoarea: <t:${unix}:R> · **+${fmt(status.nextReward)} XP** dacă revii la timp.`;
}

const streakLabel = streakDaysLabel;

export async function buildClaimSuccess(config: DailyXpConfig, result: { reward: number; streak: number; award: ActivityXpAward; status: DailyXpStatus }) {
  const card = await renderDailyXpCard({
    reward: result.reward,
    badge: { kind: "claimed", text: "Revendicat" },
    ...levelCard(result.award.totalXp),
    intensity: streakIntensity(result.streak, config.streakMaxDays),
    days: result.streak,
    streak: result.streak,
    slots: streakSlots(config.streakMaxDays),
    streak_text: streakLabel(result.streak),
  });
  const embed = new EmbedBuilder()
    .setColor(SUCCESS)
    .setDescription(card ? nextLine(result.status) : `🎉 **+${fmt(result.reward)} XP** · 🔥 ${streakLabel(result.streak)}\n${levelLines(result.award.totalXp)}\n${nextLine(result.status)}`);
  if (card) embed.setImage(`attachment://${CARD}`);
  return { embeds: [embed], components: [claimedButton("Revendicat")], files: cardAttachment(card) };
}

export async function buildClaimWait(config: DailyXpConfig, status: DailyXpStatus, totalXp: number, now: Date) {
  const wait = status.nextAt ? formatDailyXpWait(status.nextAt.getTime() - now.getTime()) : "";
  const card = await renderDailyXpCard({
    reward: status.nextReward,
    badge: { kind: "wait", text: `în ${wait}` },
    ...levelCard(totalXp),
    intensity: streakIntensity(status.streak, config.streakMaxDays),
    days: status.streak,
    streak: status.streak,
    slots: streakSlots(config.streakMaxDays),
    streak_text: streakLabel(status.streak),
  });
  const embed = new EmbedBuilder()
    .setColor(Number.parseInt(config.color.slice(1), 16))
    .setDescription(card ? `Ai revendicat deja. ${nextLine(status)}` : `Ai revendicat deja. ${nextLine(status)}\n${levelLines(totalXp)}`);
  if (card) embed.setImage(`attachment://${CARD}`);
  return { embeds: [embed], components: [claimedButton("Deja revendicat")], files: cardAttachment(card) };
}

/** Încă n-a strâns mesajele: cât mai are și până când (altfel pierde focul). */
export async function buildNeedMessages(config: DailyXpConfig, status: DailyXpStatus, messages: number, totalXp: number, now: Date) {
  const left = Math.max(0, config.messagesRequired - messages);
  const card = await renderDailyXpCard({
    reward: status.nextReward,
    intensity: streakIntensity(status.streak, config.streakMaxDays),
    days: status.streak,
    badge: { kind: "wait", text: `${messages} / ${config.messagesRequired} mesaje` },
    ...levelCard(totalXp),
    streak: Math.min(status.streak, streakSlots(config.streakMaxDays)),
    slots: streakSlots(config.streakMaxDays),
    streak_text: streakLabel(status.streak),
  });
  const warn = status.streakEndsAt
    ? ` Dacă nu le strângi <t:${Math.floor(status.streakEndsAt.getTime() / 1000)}:R>, focul de **${streakLabel(status.streak)}** se stinge.`
    : "";
  const embed = new EmbedBuilder()
    .setColor(Number.parseInt(config.color.slice(1), 16))
    .setDescription(`📨 Mai scrie **${countWord(left, "mesaj", "mesaje")}** pe server ca să deblochezi **+${fmt(status.nextReward)} XP**.${warn}`);
  if (card) embed.setImage(`attachment://${CARD}`);
  return { embeds: [embed], components: [claimedButton("Încă blocat")], files: cardAttachment(card) };
}

const PROMPT_TTL_MS = 15 * 60_000;

/** La mesajul care atinge pragul: un răspuns scurt cu butonul personal, care dispare singur după 15 minute. */
export async function sendDailyXpPrompt(
  message: { id: string; author: { id: string }; reply: (options: Parameters<GuildTextBasedChannel["send"]>[0]) => Promise<{ delete: () => Promise<unknown> }> },
  config: DailyXpConfig,
  nextReward: number,
): Promise<void> {
  const embed = new EmbedBuilder()
    .setColor(0x3ba55d)
    .setDescription(`🔥 Ai scris **${countWord(config.messagesRequired, "mesaj", "mesaje")}**! Recompensa ta **Daily XP** e gata: **+${fmt(nextReward)} XP**.`);
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`${DAILY_XP_ME_PREFIX}${message.author.id}`).setStyle(ButtonStyle.Success).setEmoji("🎁").setLabel("Claim Reward"),
  );
  const sent = await message.reply({ embeds: [embed], components: [row], allowedMentions: { parse: [], repliedUser: true } });
  setTimeout(() => void sent.delete().catch(() => undefined), PROMPT_TTL_MS).unref?.();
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
  const personal = interaction.customId.startsWith(DAILY_XP_ME_PREFIX);
  if (personal && interaction.customId.slice(DAILY_XP_ME_PREFIX.length) !== interaction.user.id) {
    await interaction.reply({ content: "Butonul ăsta e al altcuiva. Strânge-ți mesajele și primești și tu unul! 🔥", flags: MessageFlags.Ephemeral });
    return;
  }
  if (!personal && interaction.message.id !== config.messageId) {
    const where = config.channelId ? ` Folosește panoul din <#${config.channelId}>.` : "";
    await interaction.reply({ content: `Acest panou Daily XP este vechi și nu mai dă recompense.${where}`, flags: MessageFlags.Ephemeral });
    return;
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const now = new Date();
  const result = await claimDailyXp(guildId, interaction.user.id, config, now);
  if (!result.ok) {
    const total = await deps.totalXp(guildId, interaction.user.id);
    await interaction.editReply(result.reason === "messages"
      ? await buildNeedMessages(config, result.status, result.messages, total, now)
      : await buildClaimWait(config, result.status, total, now));
    return;
  }
  // Butonul personal și-a făcut treaba: mesajul lui dispare.
  if (personal) await interaction.message.delete().catch(() => undefined);
  await deps.afterAward(result.award).catch((err) =>
    logger.warn({ err, guildId, userId: interaction.user.id }, "Daily XP level-up follow-up failed"),
  );
  await interaction.editReply(await buildClaimSuccess(config, result));
  if (config.streakEnabled && config.announceStreaks && isStreakMilestone(result.streak)) {
    const name = interaction.member && "displayName" in interaction.member ? String(interaction.member.displayName) : interaction.user.globalName ?? interaction.user.username;
    await announceStreak(interaction.client, guildId, config, interaction.user.id, name, result.streak).catch((err) =>
      logger.warn({ err, guildId, userId: interaction.user.id }, "Daily XP streak announcement failed"),
    );
  }
}

/** Anunțul public la un prag de streak: în canalul ales, altfel în cel de nivel nou, altfel în al panoului. */
export async function announceStreak(client: Client, guildId: string, config: DailyXpConfig, userId: string, name: string, streak: number): Promise<boolean> {
  // Implicit: canalul anunțurilor de nivel nou (ca un level up normal); fără el, canalul panoului.
  const levelChannel = (await getActivityRankConfig(guildId).catch(() => null))?.notificationChannelId ?? "";
  const channelId = config.announceChannelId || levelChannel || config.channelId;
  const check = await checkDailyXpChannel(client, guildId, channelId);
  if (!check.ok) {
    logger.warn({ guildId, channelId, error: check.error }, "Daily XP streak announcement skipped");
    return false;
  }
  const safeName = name.replace(/[\r\n\t]+/g, " ").replace(/@/g, "@\u200b").slice(0, 80) || "Un membru";
  const card = await renderDailyXpCard({
    headline: safeName,
    reward: 0,
    intensity: streakIntensity(streak, config.streakMaxDays),
    days: streak,
    badge: { kind: "claimed", text: `${streak} zile` },
    level: null,
    subtitle: `următoarea zi: +${fmt(dailyXpReward(config, streak + 1))} XP`,
    streak: streakSlots(config.streakMaxDays),
    slots: streakSlots(config.streakMaxDays),
    streak_text: streakDaysLabel(streak),
  });
  const embed = new EmbedBuilder()
    .setColor(TIER_COLORS[fireTier(streak).name] ?? 0xff6b3d)
    .setDescription(
      isFireTierStart(streak)
        ? `🔥 <@${userId}> are **${streakDaysLabel(streak)}** la Daily XP! Focul a devenit **${fireTier(streak).name}** ${fireTier(streak).emoji}`
        : `🔥 <@${userId}> are **${streakDaysLabel(streak)}** la Daily XP! Focul arde tot mai tare.`,
    );
  if (card) embed.setImage(`attachment://${CARD}`);
  await check.channel.send({ embeds: [embed], files: cardAttachment(card), allowedMentions: { parse: [], users: [] } });
  return true;
}

/** Butonul „Top streak”: cele mai lungi streak-uri active, văzute doar de cel care a apăsat. */
export async function handleDailyXpTopButton(interaction: ButtonInteraction): Promise<void> {
  const guildId = interaction.guildId;
  if (!guildId) return;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const config = await loadDailyXpConfig(guildId);
  const rows = await topDailyStreaks(guildId, config, new Date(), 10);
  const medals = ["🥇", "🥈", "🥉"];
  const lines = rows.map((row, i) => `${medals[i] ?? `**${i + 1}.**`} <@${row.discordId}> · 🔥 ${streakDaysLabel(row.streak)}${row.bestStreak > row.streak ? ` · record ${row.bestStreak}` : ""}`);
  const embed = new EmbedBuilder()
    .setColor(CRIMSON)
    .setTitle("🏆 Cele mai lungi streak-uri")
    .setDescription(lines.join("\n") || "Încă nimeni nu are un streak activ. Fii primul care apasă **Claim Reward**!");
  await interaction.editReply({ embeds: [embed], allowedMentions: { parse: [] } });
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
        if (!isGuildLicensed(guildId)) continue;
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
