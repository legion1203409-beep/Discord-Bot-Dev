/**
 * Profilurile de pe site (/profil): ce vede un membru despre el și, dacă e pe
 * Regatul Cenușii, despre ceilalți membri. Doar citire: nivelul, locul lunii,
 * mesajele și timpul pe voice, streak-ul zilnic, invitațiile aduse și rolurile.
 * Nu dă acces la nimic din panou.
 */
import type { Client, Guild } from "discord.js";
import { pool } from "@workspace/db";
import { getActivityLeaderboard, getActivityMonthlyPlace, getActivityRank } from "../bot/activity-ranks";
import { ACTIVITY_MAX_LEVEL, getActivityLevelProgress, getUtcActivityPeriods } from "../bot/activity-ranks-core";
import { getDailyXpStatus, dailyStreaksFor, loadDailyXpConfig } from "../bot/daily-xp";
import { ensureDailyStatsTables, statsDay } from "../bot/daily-stats";
import { getRecruitmentVerifiedCount } from "../bot/invite-recruitment";
import { memberSuggestions } from "../bot/suggestions";
import { memberThanks } from "../bot/thanks";
import { listMemberAchievements } from "../bot/achievements-store";
import { ACHIEVEMENTS, SECRET_LOCKED_BADGE, achievementImagePath, achievementTier } from "../bot/achievements-core";
import { moderationStore } from "./store";
import type { ProfileIdentity } from "./profile-auth";
import {
  profileRoles, summarizeChatActivity,
  type ChatActivity, type GuildMemberSnapshot, type MemberProfileView, type ProfileBadge, type ProfileListEntry,
} from "./member-profile-core";

export type { ChatActivity, GuildMemberSnapshot, MemberProfileView, ProfileBadge, ProfileListEntry, ProfileRole } from "./member-profile-core";
export { profileRoles, summarizeChatActivity } from "./member-profile-core";

function guildFrom(client: Client | null, guildId: string): Guild | null {
  try {
    return client?.guilds?.cache?.get(guildId) ?? null;
  } catch {
    return null;
  }
}

/** Ce știe botul despre membru pe server, fără să arunce dacă nu e acolo. */
export async function snapshotGuildMember(client: Client | null, guildId: string, userId: string): Promise<GuildMemberSnapshot> {
  const empty: GuildMemberSnapshot = { guildName: null, guildIcon: null, inGuild: false, displayName: null, joinedAt: null, boostingSince: null, roles: [] };
  const guild = guildFrom(client, guildId);
  if (!guild) return empty;
  const base = { ...empty, guildName: guild.name ?? null, guildIcon: guild.iconURL?.({ size: 128 }) ?? null };
  const member = guild.members.cache.get(userId) ?? await guild.members.fetch(userId).catch(() => null);
  if (!member) return base;
  return {
    ...base,
    inGuild: true,
    isBot: Boolean(member.user?.bot),
    username: member.user?.username ?? null,
    avatar: member.user?.avatar ?? null,
    displayName: member.displayName ?? null,
    joinedAt: member.joinedAt ?? null,
    boostingSince: member.premiumSince ?? null,
    roles: [...member.roles.cache.values()].map((role) => ({ id: role.id, name: role.name, color: role.color, position: role.position })),
  };
}

/** Mesajele și minutele pe voice ale membrului, pe zile, plus locul lui pe server la fiecare. */
export async function getChatActivity(guildId: string, userId: string, now = Date.now()): Promise<ChatActivity> {
  await ensureDailyStatsTables();
  const rows = await pool.query<{ day: string; messages: number; minutes: number }>(
    `SELECT COALESCE(m.day, v.day) AS day,
            COALESCE(m.message_count, 0)::int AS messages,
            COALESCE(v.minutes, 0)::int AS minutes
     FROM (SELECT day, message_count FROM discord_daily_users WHERE guild_id = $1 AND user_id = $2) m
     FULL OUTER JOIN (SELECT day, minutes FROM discord_daily_voice WHERE guild_id = $1 AND user_id = $2) v
       ON m.day = v.day`,
    [guildId, userId],
  );
  const base = summarizeChatActivity(rows.rows, statsDay(now));
  const [messageRank, voiceRank] = await Promise.all([
    base.messages > 0
      ? pool.query<{ place: number }>(
        `SELECT COUNT(*)::int + 1 AS place FROM (
           SELECT SUM(message_count) AS total FROM discord_daily_users WHERE guild_id = $1 GROUP BY user_id
         ) t WHERE t.total > $2`,
        [guildId, base.messages],
      ).then((r) => r.rows[0]?.place ?? null)
      : Promise.resolve(null),
    base.voiceMinutes > 0
      ? pool.query<{ place: number }>(
        `SELECT COUNT(*)::int + 1 AS place FROM (
           SELECT SUM(minutes) AS total FROM discord_daily_voice WHERE guild_id = $1 GROUP BY user_id
         ) t WHERE t.total > $2`,
        [guildId, base.voiceMinutes],
      ).then((r) => r.rows[0]?.place ?? null)
      : Promise.resolve(null),
  ]);
  return { ...base, messageRank, voiceRank };
}

async function buildFrom(
  guildId: string,
  identity: ProfileIdentity,
  snapshot: GuildMemberSnapshot,
  self: boolean,
  now: Date,
  client: Client | null,
): Promise<MemberProfileView> {
  const userId = identity.userId;
  const [rank, month, dailyConfig, invites, chat, earned, images, thanks, suggestions] = await Promise.all([
    getActivityRank(guildId, userId),
    getActivityMonthlyPlace(guildId, userId, getUtcActivityPeriods(now).monthKey),
    loadDailyXpConfig(guildId),
    getRecruitmentVerifiedCount(guildId, userId).catch(() => 0),
    getChatActivity(guildId, userId, now.getTime()),
    listMemberAchievements(guildId, userId).catch(() => []),
    moderationStore.getConfig(guildId).then(({ config }) => config.achievements.images).catch(() => ({} as Record<string, string>)),
    memberThanks(guildId, userId, self ? 3 : 0).catch(() => ({ total: 0, rows: [] })),
    memberSuggestions(guildId, userId, !self).catch(() => ({ total: 0, items: [] })),
  ]);
  const earnedAt = new Map(earned.map((row) => [row.id, row.earnedAt.toISOString()]));
  const badges: ProfileBadge[] = ACHIEVEMENTS.map((achievement) => {
    const at = earnedAt.get(achievement.id) ?? null;
    // Un secret neluat nu-și arată numele, poza sau ce trebuie făcut: doar indiciul.
    if (achievement.secret && !at) {
      return {
        id: achievement.id, name: "Secret", emoji: "❓", description: achievement.hint ?? "Încă nedescoperită.",
        group: achievement.group, earnedAt: null, image: SECRET_LOCKED_BADGE, tier: achievementTier(achievement.id), secret: true,
      };
    }
    return {
      id: achievement.id,
      name: achievement.name,
      emoji: achievement.emoji,
      description: achievement.description,
      group: achievement.group,
      earnedAt: at,
      image: achievementImagePath(achievement.id, images),
      tier: achievementTier(achievement.id),
      ...(achievement.secret ? { secret: true } : {}),
    };
  });
  const [dailyStatus, streaks] = await Promise.all([
    getDailyXpStatus(guildId, userId, dailyConfig, now),
    dailyStreaksFor(guildId, [userId], dailyConfig, now),
  ]);
  const progress = getActivityLevelProgress(rank.totalXp);
  const guild = guildFrom(client, guildId);
  const names = new Map(await Promise.all(thanks.rows.map(async ({ fromId }) => {
    const from = guild?.members.cache.get(fromId) ?? await guild?.members.fetch(fromId).catch(() => null);
    return [fromId, from?.displayName ?? "Un membru"] as const;
  })));
  return {
    self,
    user: { id: userId, name: identity.name, username: identity.username, avatar: identity.avatar },
    guild: { id: guildId, name: snapshot.guildName, icon: snapshot.guildIcon },
    member: {
      inGuild: snapshot.inGuild,
      displayName: snapshot.displayName ?? identity.name,
      joinedAt: snapshot.joinedAt?.toISOString() ?? null,
      boostingSince: snapshot.boostingSince?.toISOString() ?? null,
      roles: profileRoles(guildId, snapshot.roles),
    },
    activity: {
      level: progress.level,
      maxLevel: progress.level === ACTIVITY_MAX_LEVEL,
      totalXp: rank.totalXp,
      progressXp: progress.progressXp,
      requiredXp: progress.requiredXp,
      monthlyXp: month.monthlyXp,
      monthlyPlace: month.place,
    },
    daily: {
      streak: dailyStatus.streak,
      bestStreak: streaks.get(userId)?.bestStreak ?? 0,
      canClaim: self ? dailyStatus.canClaim : null,
      nextAt: self ? dailyStatus.nextAt?.toISOString() ?? null : null,
    },
    invites: { verified: invites },
    thanks: { total: thanks.total, latest: thanks.rows.map((row) => ({ from: names.get(row.fromId) ?? "Un membru", reason: row.reason, at: row.at.toISOString() })) },
    suggestions,
    chat,
    badges,
  };
}

/** Profilul tău. */
export async function buildMemberProfile(
  client: Client | null,
  guildId: string,
  identity: ProfileIdentity,
  now = new Date(),
): Promise<MemberProfileView> {
  const snapshot = await snapshotGuildMember(client, guildId, identity.userId);
  return buildFrom(guildId, identity, snapshot, true, now, client);
}

/** Profilul altui membru: doar dacă e acum pe server și nu e bot. Altfel null. */
export async function buildOtherMemberProfile(
  client: Client | null,
  guildId: string,
  userId: string,
  now = new Date(),
): Promise<MemberProfileView | null> {
  const snapshot = await snapshotGuildMember(client, guildId, userId);
  if (!snapshot.inGuild || snapshot.isBot) return null;
  const identity: ProfileIdentity = {
    userId,
    name: snapshot.displayName ?? snapshot.username ?? userId,
    username: snapshot.username ?? "",
    avatar: snapshot.avatar ?? null,
  };
  return buildFrom(guildId, identity, snapshot, false, now, client);
}

/** Doar membrii serverului văd profilurile altora. */
export async function isGuildMember(client: Client | null, guildId: string, userId: string): Promise<boolean> {
  return (await snapshotGuildMember(client, guildId, userId)).inGuild;
}

function listEntry(member: { id: string; displayName?: string | null; user: { username: string; avatar: string | null; bot?: boolean } }): ProfileListEntry {
  return { id: member.id, name: member.displayName || member.user.username, username: member.user.username, avatar: member.user.avatar ?? null };
}

/** Caută membri după nume (maxim 10, fără boți). */
export async function searchProfiles(client: Client | null, guildId: string, query: string): Promise<ProfileListEntry[]> {
  const guild = guildFrom(client, guildId);
  const clean = query.trim().slice(0, 32);
  if (!guild || clean.length < 2) return [];
  const found = await guild.members.search({ query: clean, limit: 12 }).catch(() => null);
  if (!found) return [];
  return [...found.values()].filter((member) => !member.user.bot).slice(0, 10).map(listEntry);
}

/** Cei mai activi luna asta, ca să ai pe cine apăsa fără să cauți. */
export async function topProfiles(client: Client | null, guildId: string, now = new Date(), limit = 8): Promise<ProfileListEntry[]> {
  const guild = guildFrom(client, guildId);
  if (!guild) return [];
  const leaders = await getActivityLeaderboard(guildId, getUtcActivityPeriods(now).monthKey, limit + 4);
  const out: ProfileListEntry[] = [];
  for (const leader of leaders) {
    const member = guild.members.cache.get(leader.discordId) ?? await guild.members.fetch(leader.discordId).catch(() => null);
    if (!member || member.user.bot) continue;
    out.push({ ...listEntry(member), monthlyXp: leader.monthlyXp });
    if (out.length >= limit) break;
  }
  return out;
}
