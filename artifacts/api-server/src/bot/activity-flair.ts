/**
 * Upgrade-ul pentru anunțul de nivel nou și pentru /rank: rolul următor, locul
 * lunii, streak-ul Daily XP și cardul animat cu foc (același ca la Daily XP).
 */
import { getActivityMonthlyPlace } from "./activity-ranks";
import {
  ACTIVITY_MAX_LEVEL,
  ACTIVITY_MAX_LEVEL_ROLE,
  ACTIVITY_ROLE_MILESTONES,
  getActivityLevelProgress,
  getUtcActivityPeriods,
  type ActivityRankConfig,
} from "./activity-ranks-core";
import { renderDailyXpCard } from "./daily-xp-card";
import { streakDaysLabel, streakIntensity, streakSlots } from "./daily-xp-core";
import { dailyStreaksFor, loadDailyXpConfig } from "./daily-xp";

const fmt = (n: number) => n.toLocaleString("ro-RO");

export interface ActivityRoleStep {
  level: number;
  /** Rolul ales în site; null = rolul automat, după nume. */
  roleId: string | null;
  roleName: string;
}

const autoName = (level: number) => (level === ACTIVITY_MAX_LEVEL ? ACTIVITY_MAX_LEVEL_ROLE : `Oracolul · Rang Activitate ${level}`);

function steps(config: Pick<ActivityRankConfig, "roleRewards">): ActivityRoleStep[] {
  return config.roleRewards === null
    ? ACTIVITY_ROLE_MILESTONES.map((level) => ({ level, roleId: null, roleName: autoName(level) }))
    : config.roleRewards.map((r) => ({ level: r.level, roleId: r.roleId, roleName: `nivelul ${r.level}` }));
}

/** Rolul primit exact la acest nivel (dacă există). */
export function activityRoleAt(config: Pick<ActivityRankConfig, "roleRewards">, level: number): ActivityRoleStep | null {
  return steps(config).find((s) => s.level === level) ?? null;
}

/** Următorul rol de câștigat după nivelul dat (null dacă nu mai e niciunul). */
export function nextActivityRole(config: Pick<ActivityRankConfig, "roleRewards">, level: number): ActivityRoleStep | null {
  return steps(config).filter((s) => s.level > level).sort((a, b) => a.level - b.level)[0] ?? null;
}

/** Cum se scrie un rol în embed: mențiune (fără ping, allowedMentions e gol) sau numele lui. */
export const roleText = (step: ActivityRoleStep) => (step.roleId ? `<@&${step.roleId}>` : `**${step.roleName}**`);

export interface ActivityExtras {
  place: number | null;
  monthlyXp: number;
  streak: number;
  bestStreak: number;
  streakMaxDays: number;
}

export async function loadActivityExtras(guildId: string, userId: string, now = new Date()): Promise<ActivityExtras> {
  const [month, daily] = await Promise.all([
    getActivityMonthlyPlace(guildId, userId, getUtcActivityPeriods(now).monthKey).catch(() => ({ monthlyXp: 0, place: null })),
    loadDailyXpConfig(guildId).catch(() => null),
  ]);
  const streak = daily ? (await dailyStreaksFor(guildId, [userId], daily, now).catch(() => new Map())).get(userId) : undefined;
  return {
    place: month.place,
    monthlyXp: month.monthlyXp,
    streak: streak?.streak ?? 0,
    bestStreak: streak?.bestStreak ?? 0,
    streakMaxDays: daily?.streakMaxDays ?? 0,
  };
}

/** Rândurile în plus din /rank și din anunțul de nivel nou. */
export function extrasLines(config: Pick<ActivityRankConfig, "roleRewards">, level: number, extras: ActivityExtras): string[] {
  const next = nextActivityRole(config, level);
  return [
    extras.place ? `🏆 **Locul #${extras.place}** luna asta · ${fmt(extras.monthlyXp)} XP` : null,
    extras.streak ? `🔥 Daily XP: **${streakDaysLabel(extras.streak)}**${extras.bestStreak > extras.streak ? ` · record ${extras.bestStreak}` : ""}` : null,
    next ? `🎯 Următorul rol: ${roleText(next)} la nivelul **${next.level}**` : level >= ACTIVITY_MAX_LEVEL ? "👑 Toate rolurile de nivel sunt câștigate." : null,
  ].filter((line): line is string => Boolean(line));
}

/** Cardul animat de nivel nou: numele, „Nivel N!”, bara noului nivel și focul (mai mare la sărbătoare). */
export function renderLevelUpCard(name: string, level: number, totalXp: number, extras: ActivityExtras): Promise<Buffer | null> {
  const p = getActivityLevelProgress(totalXp);
  const max = p.level === ACTIVITY_MAX_LEVEL;
  const slots = streakSlots(extras.streakMaxDays);
  return renderDailyXpCard({
    headline: name.replace(/[\r\n\t]+/g, " ").slice(0, 80),
    reward: 0,
    intensity: Math.max(0.6, streakIntensity(extras.streak, extras.streakMaxDays)),
    days: extras.streak,
    badge: { kind: "ready", text: `Nivel ${level}!` },
    level: p.level,
    progress: max ? 1 : p.requiredXp ? p.progressXp / p.requiredXp : 0,
    xp_text: max ? `${fmt(totalXp)} XP` : `${fmt(p.progressXp)} / ${fmt(p.requiredXp)} XP`,
    streak: Math.min(extras.streak, slots),
    slots,
    streak_text: extras.streak ? streakDaysLabel(extras.streak) : "nivel nou",
  });
}
