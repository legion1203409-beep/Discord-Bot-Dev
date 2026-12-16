/** `/realizari` — ce a câștigat un membru și cât mai are până la următoarea. */
import { EmbedBuilder, MessageFlags, type ChatInputCommandInteraction } from "discord.js";
import { logger } from "../lib/logger";
import { getConfig } from "./moderation/engine";
import { listMemberAchievements, loadAchievementStats, syncMemberAchievements } from "./achievements";
import {
  ACHIEVEMENTS, ACHIEVEMENT_GROUP_LABELS, achievementProgress, nextAchievement,
  type AchievementGroup, type AchievementStats,
} from "./achievements-core";

const fmt = (value: number) => value.toLocaleString("ro-RO");
const GROUPS = Object.keys(ACHIEVEMENT_GROUP_LABELS) as AchievementGroup[];

/** Rândurile dintr-o grupă: bifat, sau cât mai are. */
export function groupLines(group: AchievementGroup, stats: AchievementStats, earned: ReadonlySet<string>): string[] {
  return ACHIEVEMENTS.filter((item) => item.group === group).map((item) => {
    const progress = achievementProgress(item, stats);
    if (earned.has(item.id) || progress.earned) return `✅ ${item.emoji} **${item.name}**`;
    if (progress.goal <= 1) return `▫️ ${item.emoji} ${item.name} — ${item.description}`;
    return `▫️ ${item.emoji} ${item.name} — ${fmt(Math.min(progress.value, progress.goal))}/${fmt(progress.goal)}`;
  });
}

/** Bara de progres din descriere: ▰▰▰▱▱ */
export function progressBar(done: number, total: number, width = 10): string {
  if (total <= 0) return "";
  const filled = Math.max(0, Math.min(width, Math.round((done / total) * width)));
  return `${"▰".repeat(filled)}${"▱".repeat(width - filled)}`;
}

export function buildAchievementsEmbed(input: {
  name: string; avatarUrl: string | null; stats: AchievementStats; earnedIds: readonly string[];
}): EmbedBuilder {
  const earned = new Set(input.earnedIds);
  const total = ACHIEVEMENTS.length;
  const done = ACHIEVEMENTS.filter((item) => earned.has(item.id) || achievementProgress(item, input.stats).earned).length;
  const next = nextAchievement(input.stats);
  const embed = new EmbedBuilder()
    .setTitle(`🏆 Realizări · ${input.name}`)
    .setColor(0xe0bc7f)
    .setDescription(`${progressBar(done, total)}  **${done}** din ${total}`)
    .addFields(GROUPS.map((group) => ({
      name: ACHIEVEMENT_GROUP_LABELS[group],
      value: groupLines(group, input.stats, earned).join("\n").slice(0, 1_024),
      inline: false,
    })))
    .setTimestamp();
  if (input.avatarUrl) embed.setThumbnail(input.avatarUrl);
  if (next) {
    embed.setFooter({
      text: next.goal > 1
        ? `Urmează ${next.achievement.name}: ${fmt(next.value)} din ${fmt(next.goal)}`
        : `Urmează ${next.achievement.name}`,
    });
  } else if (done === total) {
    embed.setFooter({ text: "Le-ai luat pe toate. Legendă a Cenușii." });
  }
  return embed;
}

export async function handleAchievementsCommand(interaction: ChatInputCommandInteraction): Promise<boolean> {
  if (interaction.commandName !== "realizari") return false;
  if (!interaction.inGuild() || !interaction.guild) {
    await interaction.reply({ content: "Comanda merge doar pe server.", flags: MessageFlags.Ephemeral });
    return true;
  }
  const guild = interaction.guild;
  const target = interaction.options.getUser("membru") ?? interaction.user;
  if (target.bot) {
    await interaction.reply({ content: "🤖 Boții n-au realizări.", flags: MessageFlags.Ephemeral });
    return true;
  }
  await interaction.deferReply();
  try {
    const member = await guild.members.fetch(target.id).catch(() => null);
    if (!member) {
      await interaction.editReply("❌ Membrul nu e pe server.");
      return true;
    }
    const config = await getConfig(guild.id);
    if (!config.achievements.enabled) {
      await interaction.editReply("🏆 Realizările nu sunt pornite pe acest server. Le pornești din panou, la „Realizări”.");
      return true;
    }
    // Le verificăm acum, ca lista să fie la zi chiar dacă trecerea automată n-a ajuns încă la el.
    await syncMemberAchievements(guild, member, { config }).catch(() => undefined);
    const [stats, earned] = await Promise.all([
      loadAchievementStats(guild, member),
      listMemberAchievements(guild.id, member.id),
    ]);
    await interaction.editReply({
      embeds: [buildAchievementsEmbed({
        name: member.displayName,
        avatarUrl: member.displayAvatarURL({ size: 128 }),
        stats,
        earnedIds: earned.map((row) => row.id),
      })],
      allowedMentions: { parse: [] },
    });
  } catch (error) {
    logger.error({ error, guildId: guild.id, userId: target.id }, "Achievements command failed");
    await interaction.editReply("❌ Nu am putut citi realizările. Încearcă din nou peste un minut.").catch(() => undefined);
  }
  return true;
}
