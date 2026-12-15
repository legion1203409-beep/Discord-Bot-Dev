/**
 * „Profilul meu” de pe site: ce vede un membru logat despre el pe Regatul Cenușii.
 * Doar citire: nivelul de activitate, locul lunii, streak-ul zilnic, invitațiile
 * aduse și rolurile. Nu dă acces la nimic din panou.
 */
import type { Client } from "discord.js";
import { getActivityMonthlyPlace, getActivityRank } from "../bot/activity-ranks";
import { ACTIVITY_MAX_LEVEL, getActivityLevelProgress, getUtcActivityPeriods } from "../bot/activity-ranks-core";
import { getDailyXpStatus, dailyStreaksFor, loadDailyXpConfig } from "../bot/daily-xp";
import { getRecruitmentVerifiedCount } from "../bot/invite-recruitment";
import type { ProfileIdentity } from "./profile-auth";

import { profileRoles, type GuildMemberSnapshot, type MemberProfileView } from "./member-profile-core";

export type { GuildMemberSnapshot, MemberProfileView, ProfileRole } from "./member-profile-core";
export { profileRoles } from "./member-profile-core";

/** Ce știe botul despre membru pe server, fără să arunce dacă nu e acolo. */
export async function snapshotGuildMember(client: Client | null, guildId: string, userId: string): Promise<GuildMemberSnapshot> {
  const empty: GuildMemberSnapshot = { guildName: null, guildIcon: null, inGuild: false, displayName: null, joinedAt: null, boostingSince: null, roles: [] };
  let guild;
  try {
    guild = client?.guilds?.cache?.get(guildId) ?? null;
  } catch {
    guild = null;
  }
  if (!guild) return empty;
  const base = { ...empty, guildName: guild.name ?? null, guildIcon: guild.iconURL?.({ size: 128 }) ?? null };
  const member = guild.members.cache.get(userId) ?? await guild.members.fetch(userId).catch(() => null);
  if (!member) return base;
  return {
    ...base,
    inGuild: true,
    displayName: member.displayName ?? null,
    joinedAt: member.joinedAt ?? null,
    boostingSince: member.premiumSince ?? null,
    roles: [...member.roles.cache.values()].map((role) => ({ id: role.id, name: role.name, color: role.color, position: role.position })),
  };
}

export async function buildMemberProfile(
  client: Client | null,
  guildId: string,
  identity: ProfileIdentity,
  now = new Date(),
): Promise<MemberProfileView> {
  const userId = identity.userId;
  const [snapshot, rank, month, dailyConfig, invites] = await Promise.all([
    snapshotGuildMember(client, guildId, userId),
    getActivityRank(guildId, userId),
    getActivityMonthlyPlace(guildId, userId, getUtcActivityPeriods(now).monthKey),
    loadDailyXpConfig(guildId),
    getRecruitmentVerifiedCount(guildId, userId).catch(() => 0),
  ]);
  const [dailyStatus, streaks] = await Promise.all([
    getDailyXpStatus(guildId, userId, dailyConfig, now),
    dailyStreaksFor(guildId, [userId], dailyConfig, now),
  ]);
  const progress = getActivityLevelProgress(rank.totalXp);
  return {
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
      canClaim: dailyStatus.canClaim,
      nextAt: dailyStatus.nextAt?.toISOString() ?? null,
    },
    invites: { verified: invites },
  };
}
