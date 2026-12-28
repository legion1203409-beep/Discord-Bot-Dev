/**
 * /card: cardul animat al unui membru, în același stil cu Daily XP: nivelul
 * de activitate, locul lunii, streak-ul și focul care crește cu zilele la rând.
 */
import { CRIMSON } from "./brand";
import { AttachmentBuilder, EmbedBuilder, type ChatInputCommandInteraction } from "discord.js";
import { getActivityMonthlyPlace, getActivityRank } from "./activity-ranks";
import { ACTIVITY_MAX_LEVEL, getActivityLevelProgress, getUtcActivityPeriods } from "./activity-ranks-core";
import { renderDailyXpCard } from "./daily-xp-card";
import { streakDaysLabel, streakIntensity, streakSlots } from "./daily-xp-core";
import { dailyStreaksFor, loadDailyXpConfig } from "./daily-xp";

const fmt = (n: number) => n.toLocaleString("ro-RO");

export async function handleProfile(interaction: ChatInputCommandInteraction): Promise<void> {
  await interaction.deferReply();
  const guildId = interaction.guildId!;
  const target = interaction.options.getUser("utilizator") ?? interaction.user;
  const member = interaction.guild?.members.cache.get(target.id) ?? await interaction.guild?.members.fetch(target.id).catch(() => null) ?? null;
  const name = member?.displayName ?? target.globalName ?? target.username;
  const now = new Date();
  const [rank, month, config] = await Promise.all([
    getActivityRank(guildId, target.id),
    getActivityMonthlyPlace(guildId, target.id, getUtcActivityPeriods(now).monthKey),
    loadDailyXpConfig(guildId),
  ]);
  const streak = (await dailyStreaksFor(guildId, [target.id], config, now)).get(target.id);
  const p = getActivityLevelProgress(rank.totalXp);
  const max = p.level === ACTIVITY_MAX_LEVEL;
  const days = streak?.streak ?? 0;
  const card = await renderDailyXpCard({
    headline: name.replace(/[\r\n\t]+/g, " ").slice(0, 80),
    reward: 0,
    intensity: streakIntensity(days, config.streakMaxDays),
    days,
    badge: month.place ? { kind: month.place <= 3 ? "ready" : "claimed", text: `Locul #${month.place} luna asta` } : { kind: "wait", text: "fără XP luna asta" },
    level: p.level,
    progress: max ? 1 : p.requiredXp ? p.progressXp / p.requiredXp : 0,
    xp_text: max ? `${fmt(rank.totalXp)} XP` : `${fmt(p.progressXp)} / ${fmt(p.requiredXp)} XP`,
    streak: Math.min(days, streakSlots(config.streakMaxDays)),
    slots: streakSlots(config.streakMaxDays),
    streak_text: streakDaysLabel(days),
  });
  const facts = [
    `**${fmt(rank.totalXp)} XP** în total`,
    `**${fmt(month.monthlyXp)} XP** luna asta`,
    streak?.bestStreak ? `record streak **${streak.bestStreak}**` : null,
  ].filter(Boolean).join(" · ");
  const embed = new EmbedBuilder().setColor(CRIMSON).setDescription(card ? facts : `**${name}** · Nivel ${p.level}\n${facts}\n🔥 ${streakDaysLabel(days)}`);
  if (card) embed.setImage("attachment://profil.gif");
  else embed.setThumbnail(target.displayAvatarURL({ size: 128 }));
  await interaction.editReply({ embeds: [embed], files: card ? [new AttachmentBuilder(card, { name: "profil.gif" })] : [], allowedMentions: { parse: [] } });
}
