/**
 * Realizările membrilor: le ține minte, dă rolul legat de fiecare și le anunță.
 * Cifrele vin din ce numără deja botul (XP, mesaje, voice, zile la rând,
 * invitații). Setările (pornit/oprit, canal, roluri) sunt în panou.
 */
import type { Guild, GuildMember } from "discord.js";
import { pool } from "@workspace/db";
import { logger } from "../lib/logger";
import type { ModerationConfig } from "../moderation/config";
import { getConfig } from "./moderation/engine";
import { getActivityRank } from "./activity-ranks";
import { getActivityLevelProgress, getUtcActivityPeriods } from "./activity-ranks-core";
import { dailyStreaksFor, loadDailyXpConfig } from "./daily-xp";
import { ensureDailyStatsTables, statsDay } from "./daily-stats";
import { getRecruitmentVerifiedCount } from "./invite-recruitment";
import {
  ACHIEVEMENTS, EMPTY_STATS, achievementImagePath, announcementContent, earnedAchievements, headlineAchievement, newAchievements, publicImageUrl,
  type Achievement, type AchievementStats, type AnnouncementInput,
} from "./achievements-core";
import { countAchievementHolders, ensureAchievementsTable, listMemberAchievements, saveAchievements } from "./achievements-store";

export { ensureAchievementsTable, listMemberAchievements, type EarnedRow } from "./achievements-store";

const DAY_MS = 86_400_000;
/** Câți membri verifică o trecere automată, ca să nu încarce baza de date. */
const SWEEP_LIMIT = 200;
const SWEEP_EVERY_MS = 60 * 60 * 1_000;

/** Cifrele membrului, dintr-o singură întrebare pusă bazei de date, plus streak-ul. */
export async function loadAchievementStats(guild: Guild, member: GuildMember, now = new Date()): Promise<AchievementStats> {
  await ensureDailyStatsTables();
  const monthKey = getUtcActivityPeriods(now).monthKey;
  const [totals, rank, invites, streaks] = await Promise.all([
    pool.query<{
      messages: string; minutes: string; monthly_xp: string | null; place: string | null;
      active_days: string; best_messages: string; best_minutes: string;
    }>(
      `SELECT
         (SELECT COALESCE(SUM(message_count), 0) FROM discord_daily_users WHERE guild_id = $1 AND user_id = $2) AS messages,
         (SELECT COALESCE(SUM(minutes), 0) FROM discord_daily_voice WHERE guild_id = $1 AND user_id = $2) AS minutes,
         (SELECT COALESCE(MAX(message_count), 0) FROM discord_daily_users WHERE guild_id = $1 AND user_id = $2) AS best_messages,
         (SELECT COALESCE(MAX(minutes), 0) FROM discord_daily_voice WHERE guild_id = $1 AND user_id = $2) AS best_minutes,
         (SELECT COUNT(*) FROM (
            SELECT day FROM discord_daily_users WHERE guild_id = $1 AND user_id = $2
            UNION
            SELECT day FROM discord_daily_voice WHERE guild_id = $1 AND user_id = $2
         ) d) AS active_days,
         (SELECT monthly_xp FROM activity_ranks WHERE guild_id = $1 AND discord_id = $2 AND month_key = $3) AS monthly_xp,
         (SELECT COUNT(*) + 1 FROM activity_ranks
           WHERE guild_id = $1 AND month_key = $3
             AND monthly_xp > COALESCE((SELECT monthly_xp FROM activity_ranks WHERE guild_id = $1 AND discord_id = $2 AND month_key = $3), 0)
         ) AS place`,
      [guild.id, member.id, monthKey],
    ),
    getActivityRank(guild.id, member.id),
    getRecruitmentVerifiedCount(guild.id, member.id).catch(() => 0),
    loadDailyXpConfig(guild.id).then((config) => dailyStreaksFor(guild.id, [member.id], config, now)).catch(() => new Map()),
  ]);
  const row = totals.rows[0];
  const monthlyXp = Number(row?.monthly_xp ?? 0);
  const streak = streaks.get(member.id);
  return {
    ...EMPTY_STATS,
    level: getActivityLevelProgress(rank.totalXp).level,
    messages: Number(row?.messages ?? 0),
    voiceMinutes: Number(row?.minutes ?? 0),
    streak: Math.max(streak?.streak ?? 0, streak?.bestStreak ?? 0),
    invites,
    days: member.joinedAt ? Math.max(0, Math.floor((now.getTime() - member.joinedAt.getTime()) / DAY_MS)) : 0,
    boosting: Boolean(member.premiumSince),
    monthlyPlace: monthlyXp > 0 ? Number(row?.place ?? 0) || null : null,
    activeDays: Number(row?.active_days ?? 0),
    bestDayMessages: Number(row?.best_messages ?? 0),
    bestDayVoice: Number(row?.best_minutes ?? 0),
  };
}

async function announceEmbed(member: GuildMember, input: AnnouncementInput, images: Record<string, string | undefined>) {
  // Importat la folosire: așa, fișierul nu cere discord.js doar ca să fie încărcat.
  const { EmbedBuilder } = await import("discord.js");
  const content = announcementContent(input);
  const embed = new EmbedBuilder()
    .setAuthor({ name: content.author, iconURL: member.displayAvatarURL({ size: 64 }) })
    .setTitle(content.title)
    .setDescription(content.description)
    .addFields(content.fields)
    .setColor(0xe0bc7f)
    .setThumbnail(member.displayAvatarURL({ size: 256 }))
    .setFooter({ text: content.footer })
    .setTimestamp();
  const headline = headlineAchievement(input.fresh);
  const image = headline ? publicImageUrl(achievementImagePath(headline.id, images)) : null;
  if (image) embed.setImage(image);
  return embed;
}

/** Poate botul să dea rolul ăsta? (rol existent, sub el în listă, nu de integrare) */
function canGiveRole(guild: Guild, roleId: string): boolean {
  const role = guild.roles.cache.get(roleId);
  const me = guild.members.me;
  if (!role || !me) return false;
  if (role.managed || role.id === guild.id) return false;
  if (!me.permissions.has("ManageRoles")) return false;
  return me.roles.highest.comparePositionTo(role) > 0;
}

export type SyncResult = { earned: Achievement[]; rolesGiven: string[]; all: Achievement[] };

/**
 * Verifică un membru, salvează realizările noi, îi dă rolurile și anunță.
 * `silent` sare peste anunț (la trecerea automată peste membrii vechi).
 */
export async function syncMemberAchievements(
  guild: Guild,
  member: GuildMember,
  options: { config?: ModerationConfig; silent?: boolean; now?: Date } = {},
): Promise<SyncResult> {
  const now = options.now ?? new Date();
  const config = options.config ?? await getConfig(guild.id);
  const settings = config.achievements;
  if (!settings.enabled || member.user.bot) return { earned: [], rolesGiven: [], all: [] };

  await ensureAchievementsTable();
  const [stats, already] = await Promise.all([
    loadAchievementStats(guild, member, now),
    listMemberAchievements(guild.id, member.id),
  ]);
  const fresh = newAchievements(stats, already.map((row) => row.id));
  const all = earnedAchievements(stats);
  if (fresh.length) await saveAchievements(guild.id, member.id, fresh.map((item) => item.id));

  // Rolurile se dau pentru tot ce are, nu doar pentru ce tocmai a luat: așa
  // intră la loc și rolurile pierdute sau legate mai târziu de o realizare.
  const rolesGiven: string[] = [];
  for (const achievement of all) {
    const roleId = settings.roles[achievement.id];
    if (!roleId || member.roles.cache.has(roleId) || !canGiveRole(guild, roleId)) continue;
    try {
      await member.roles.add(roleId, `Realizare: ${achievement.name}`);
      rolesGiven.push(roleId);
    } catch (error) {
      logger.warn({ error, guildId: guild.id, userId: member.id, roleId }, "Achievement role could not be given");
    }
  }

  // Prima verificare a unui membru vechi îi dă dintr-odată tot ce i se cuvine.
  // Atunci primește rolurile, dar fără anunț, ca să nu umple canalul.
  const catchUp = already.length === 0 && fresh.length > 2;
  if (fresh.length && !options.silent && !catchUp) {
    const holders = await countAchievementHolders(guild.id, fresh.map((item) => item.id)).catch(() => new Map<string, number>());
    const input: AnnouncementInput = {
      memberId: member.id,
      memberName: member.displayName,
      guildName: guild.name,
      fresh,
      totalEarned: all.length,
      stats,
      roles: settings.roles,
      holders,
    };
    const channelId = settings.announceChannelId;
    if (channelId) {
      const channel = guild.channels.cache.get(channelId) ?? await guild.channels.fetch(channelId).catch(() => null);
      if (channel?.isTextBased() && "send" in channel) {
        await channel.send({
          content: `<@${member.id}>`,
          embeds: [await announceEmbed(member, input, settings.images)],
          allowedMentions: { parse: [], users: [member.id] },
        }).catch((error: unknown) => logger.warn({ error, guildId: guild.id, channelId }, "Achievement announcement could not be sent"));
      }
    }
    if (settings.dmMember) {
      await member.send({ embeds: [await announceEmbed(member, { ...input, direct: true }, settings.images)] }).catch(() => undefined);
    }
  }
  return { earned: fresh, rolesGiven, all };
}

/** Membrii care au scris sau au stat pe voice azi: doar ei pot avea ceva nou. */
export async function activeMemberIdsToday(guildId: string, now = new Date()): Promise<string[]> {
  await ensureDailyStatsTables();
  const day = statsDay(now.getTime());
  const rows = await pool.query<{ user_id: string }>(
    `SELECT user_id FROM discord_daily_users WHERE guild_id = $1 AND day = $2
     UNION
     SELECT user_id FROM discord_daily_voice WHERE guild_id = $1 AND day = $2
     LIMIT $3`,
    [guildId, day, SWEEP_LIMIT],
  );
  return rows.rows.map((row) => row.user_id);
}

const sweepTimers = new Map<string, ReturnType<typeof setInterval>>();

export async function sweepAchievements(guild: Guild, now = new Date()): Promise<number> {
  const config = await getConfig(guild.id).catch(() => null);
  if (!config?.achievements.enabled) return 0;
  const ids = await activeMemberIdsToday(guild.id, now).catch(() => [] as string[]);
  let checked = 0;
  for (const id of ids) {
    const member = guild.members.cache.get(id) ?? await guild.members.fetch(id).catch(() => null);
    if (!member || member.user.bot) continue;
    await syncMemberAchievements(guild, member, { config, now }).catch((error: unknown) => {
      logger.warn({ error, guildId: guild.id, userId: id }, "Achievement check failed for member");
    });
    checked += 1;
  }
  return checked;
}

export function startAchievementsSweep(guild: Guild): void {
  stopAchievementsSweep(guild.id);
  const timer = setInterval(() => {
    void sweepAchievements(guild).catch(() => undefined);
  }, SWEEP_EVERY_MS);
  timer.unref?.();
  sweepTimers.set(guild.id, timer);
}

export function stopAchievementsSweep(guildId: string): void {
  const timer = sweepTimers.get(guildId);
  if (timer) clearInterval(timer);
  sweepTimers.delete(guildId);
}

export { ACHIEVEMENTS };
