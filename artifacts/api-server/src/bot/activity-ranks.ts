import { PermissionFlagsBits, type GuildMember, type Role } from "discord.js";
import { pool } from "@workspace/db";
import { ensureBotStateTable } from "./db";
import { logger } from "../lib/logger";
import { serializeBotOperation } from "./operation-lock";
import {
  ACTIVITY_CHAT_XP,
  ACTIVITY_EVENT_XP,
  ACTIVITY_MAX_LEVEL,
  ACTIVITY_MAX_LEVEL_ROLE,
  ACTIVITY_ROLE_MILESTONES,
  ACTIVITY_VOICE_XP,
  DEFAULT_ACTIVITY_RANK_CONFIG,
  getUtcActivityPeriods,
  normalizeActivityRankConfig,
  type ActivityRankConfig,
} from "./activity-ranks-core";

export type { ActivityRankConfig } from "./activity-ranks-core";
export { DEFAULT_ACTIVITY_RANK_CONFIG, normalizeActivityRankConfig } from "./activity-ranks-core";

export interface ActivityRankRecord {
  totalXp: number;
}

export interface ActivityLeaderboardEntry extends ActivityRankRecord {
  discordId: string;
  monthlyXp: number;
}

export interface ActivityXpAward {
  totalXp: number;
  previousXp: number;
}

const ACTIVITY_RANKS_CONFIG_KEY = "activity_ranks_config";
const ACTIVITY_RANK_ROLES_KEY = "activity_ranks_role_ids";
const CONFIG_CACHE_TTL_MS = 15_000;

let activityRanksTableReady: Promise<void> | null = null;
const configCache = new Map<string, { config: ActivityRankConfig; expiresAt: number }>();
const pendingConfigLoads = new Map<string, Promise<ActivityRankConfig>>();

export function ensureActivityRanksTable(): Promise<void> {
  if (!activityRanksTableReady) {
    activityRanksTableReady = (async () => {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS activity_ranks (
          guild_id text NOT NULL,
          discord_id text NOT NULL,
          total_xp integer NOT NULL DEFAULT 0 CHECK (total_xp >= 0),
          daily_key text NOT NULL,
          daily_xp integer NOT NULL DEFAULT 0,
          daily_chat_xp integer NOT NULL DEFAULT 0,
          daily_voice_xp integer NOT NULL DEFAULT 0,
          month_key text NOT NULL,
          monthly_xp integer NOT NULL DEFAULT 0,
          last_chat_award_at timestamptz,
          last_voice_award_at timestamptz,
          updated_at timestamptz NOT NULL DEFAULT now(),
          PRIMARY KEY (guild_id, discord_id)
        )
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS activity_ranks_monthly_idx
        ON activity_ranks (guild_id, month_key, monthly_xp DESC)
      `);
    })().catch((error: unknown) => {
      activityRanksTableReady = null;
      throw error;
    });
  }
  return activityRanksTableReady;
}

/** Serverul principal: aici nivelurile au fost pornite de la început. */
const ACTIVITY_DEFAULT_ON_GUILD_ID = "1382035307607883816";

function activityConfigKey(guildId: string): string {
  return `${guildId}:${ACTIVITY_RANKS_CONFIG_KEY}`;
}

export async function getActivityRankConfig(guildId: string): Promise<ActivityRankConfig> {
  const cached = configCache.get(guildId);
  if (cached && cached.expiresAt > Date.now()) return { ...cached.config };

  const pending = pendingConfigLoads.get(guildId);
  if (pending) return pending;

  const load = (async () => {
    await ensureBotStateTable();
    const result = await pool.query<{ value: string }>(
      "SELECT value FROM bot_state WHERE key = $1",
      [activityConfigKey(guildId)],
    );
    // Un server care n-a salvat niciodată setările de niveluri le are oprite.
    // Doar serverul principal, unde nivelurile au mers mereu, le păstrează pornite.
    let config = result.rows[0]?.value
      ? DEFAULT_ACTIVITY_RANK_CONFIG
      : { ...DEFAULT_ACTIVITY_RANK_CONFIG, enabled: guildId === ACTIVITY_DEFAULT_ON_GUILD_ID };
    try {
      if (result.rows[0]?.value) config = normalizeActivityRankConfig(JSON.parse(result.rows[0].value));
    } catch {
      config = DEFAULT_ACTIVITY_RANK_CONFIG;
    }
    configCache.set(guildId, { config, expiresAt: Date.now() + CONFIG_CACHE_TTL_MS });
    return { ...config };
  })();
  pendingConfigLoads.set(guildId, load);
  try {
    return await load;
  } finally {
    if (pendingConfigLoads.get(guildId) === load) pendingConfigLoads.delete(guildId);
  }
}

export async function saveActivityRankConfig(guildId: string, value: unknown): Promise<ActivityRankConfig> {
  const config = normalizeActivityRankConfig(value);
  await ensureBotStateTable();
  await pool.query(
    `INSERT INTO bot_state (key, value, updated_at)
     VALUES ($1, $2, now())
     ON CONFLICT (key) DO UPDATE
     SET value = EXCLUDED.value, updated_at = now()`,
    [activityConfigKey(guildId), JSON.stringify(config)],
  );
  configCache.set(guildId, { config, expiresAt: Date.now() + CONFIG_CACHE_TTL_MS });
  return { ...config };
}

/** Ce poate rula o interogare: pool-ul sau un client dintr-o tranzacție. */
export interface ActivityQueryable {
  query: <R = Record<string, unknown>>(sql: string, values?: unknown[]) => Promise<{ rows: R[] }>;
}

export async function awardActivityXp(
  guildId: string,
  discordId: string,
  source: "chat" | "voice" | "event" | "daily",
  now = new Date(),
  /** `daily`: XP-ul calculat de Daily XP și, opțional, clientul tranzacției în care se revendică. */
  options: { amount?: number; db?: ActivityQueryable } = {},
): Promise<ActivityXpAward | null> {
  await ensureActivityRanksTable();
  const { dayKey, monthKey } = getUtcActivityPeriods(now);
  const xp = source === "chat"
    ? ACTIVITY_CHAT_XP
    : source === "voice" ? ACTIVITY_VOICE_XP
    : source === "daily" ? Math.max(0, Math.floor(options.amount ?? 0)) : ACTIVITY_EVENT_XP;
  const db: ActivityQueryable = options.db ?? (pool as unknown as ActivityQueryable);
  const lastAwardColumn = source === "chat"
    ? "last_chat_award_at"
    : source === "voice" ? "last_voice_award_at" : null;
  const cooldown = source === "chat" ? "30 seconds" : "50 seconds";
  const cooldownGuard = lastAwardColumn
    ? `activity_ranks.${lastAwardColumn} IS NULL
        OR activity_ranks.${lastAwardColumn} <= $7::timestamptz - interval '${cooldown}'`
    : "TRUE";

  const result = await db.query<{ total_xp: number }>(
    `INSERT INTO activity_ranks (
       guild_id, discord_id, total_xp, daily_key, daily_xp,
       daily_chat_xp, daily_voice_xp, month_key, monthly_xp,
       last_chat_award_at, last_voice_award_at, updated_at
     )
     VALUES (
       $1, $2, $3, $4, $3,
       CASE WHEN $6 = 'chat' THEN $3 ELSE 0 END,
       CASE WHEN $6 = 'voice' THEN $3 ELSE 0 END,
       $5, $3,
        CASE WHEN $6 = 'chat' THEN $7::timestamptz ELSE NULL END,
        CASE WHEN $6 = 'voice' THEN $7::timestamptz ELSE NULL END,
        $7
     )
     ON CONFLICT (guild_id, discord_id) DO UPDATE
     SET total_xp = activity_ranks.total_xp + $3,
         daily_key = $4,
         daily_xp = CASE
           WHEN activity_ranks.daily_key = $4 THEN activity_ranks.daily_xp + $3
           ELSE $3
         END,
         daily_chat_xp = CASE
           WHEN activity_ranks.daily_key = $4 THEN
             activity_ranks.daily_chat_xp + CASE WHEN $6 = 'chat' THEN $3 ELSE 0 END
           ELSE CASE WHEN $6 = 'chat' THEN $3 ELSE 0 END
         END,
         daily_voice_xp = CASE
           WHEN activity_ranks.daily_key = $4 THEN
             activity_ranks.daily_voice_xp + CASE WHEN $6 = 'voice' THEN $3 ELSE 0 END
           ELSE CASE WHEN $6 = 'voice' THEN $3 ELSE 0 END
         END,
         month_key = $5,
         monthly_xp = CASE
           WHEN activity_ranks.month_key = $5 THEN activity_ranks.monthly_xp + $3
           ELSE $3
         END,
         last_chat_award_at = CASE WHEN $6 = 'chat' THEN $7 ELSE activity_ranks.last_chat_award_at END,
         last_voice_award_at = CASE WHEN $6 = 'voice' THEN $7 ELSE activity_ranks.last_voice_award_at END,
         updated_at = now()
      WHERE (${cooldownGuard})
     RETURNING total_xp`,
    [
      guildId,
      discordId,
      xp,
      dayKey,
      monthKey,
      source,
      now,
    ],
  );
  const totalXp = result.rows[0]?.total_xp;
  if (typeof totalXp !== "number") return null;
  return { totalXp, previousXp: totalXp - xp };
}

export async function getActivityRank(guildId: string, discordId: string): Promise<ActivityRankRecord> {
  await ensureActivityRanksTable();
  const result = await pool.query<{ total_xp: number }>(
    "SELECT total_xp FROM activity_ranks WHERE guild_id = $1 AND discord_id = $2",
    [guildId, discordId],
  );
  return { totalXp: result.rows[0]?.total_xp ?? 0 };
}

export async function getActivityLeaderboard(
  guildId: string,
  monthKey: string,
  limit = 10,
): Promise<ActivityLeaderboardEntry[]> {
  await ensureActivityRanksTable();
  const result = await pool.query<{ discord_id: string; total_xp: number; monthly_xp: number }>(
    `SELECT discord_id, total_xp, monthly_xp
     FROM activity_ranks
     WHERE guild_id = $1 AND month_key = $2 AND monthly_xp > 0
     ORDER BY monthly_xp DESC, total_xp DESC, discord_id ASC
     LIMIT $3`,
    [guildId, monthKey, Math.min(25, Math.max(1, Math.floor(limit)))],
  );
  return result.rows.map((row) => ({
    discordId: row.discord_id,
    totalXp: row.total_xp,
    monthlyXp: row.monthly_xp,
  }));
}

type StoredActivityRoleIds = Record<string, string | undefined>;

function activityRoleKey(guildId: string): string {
  return `${guildId}:${ACTIVITY_RANK_ROLES_KEY}`;
}

async function loadActivityRoleIds(guildId: string): Promise<StoredActivityRoleIds> {
  await ensureBotStateTable();
  const result = await pool.query<{ value: string }>(
    "SELECT value FROM bot_state WHERE key = $1",
    [activityRoleKey(guildId)],
  );
  try {
    const value = JSON.parse(result.rows[0]?.value ?? "{}") as Record<string, unknown>;
    return Object.fromEntries(Object.entries(value).filter(([key, id]) =>
      (/^(?:[1-9]\d?|100)$/.test(key) || /^history:(?:[1-9]\d?|100):[^:]+$/.test(key)) && typeof id === "string",
    )) as StoredActivityRoleIds;
  } catch {
    return {};
  }
}

async function saveActivityRoleIds(guildId: string, roleIds: StoredActivityRoleIds): Promise<void> {
  await ensureBotStateTable();
  await pool.query(
    `INSERT INTO bot_state (key, value, updated_at)
     VALUES ($1, $2, now())
     ON CONFLICT (key) DO UPDATE
     SET value = EXCLUDED.value, updated_at = now()`,
    [activityRoleKey(guildId), JSON.stringify(roleIds)],
  );
}

export async function syncActivityMilestoneRole(member: GuildMember, level: number): Promise<void> {
  return serializeBotOperation(`activity-role:${member.guild.id}`, () => syncActivityMilestoneRoleLocked(member, level));
}

export function isSafeActivityRewardRole(role: Role): boolean {
  return !role.managed && Boolean(role.permissions) && !role.permissions.has([
    PermissionFlagsBits.Administrator, PermissionFlagsBits.ManageGuild,
    PermissionFlagsBits.ManageRoles, PermissionFlagsBits.ManageChannels,
    PermissionFlagsBits.KickMembers, PermissionFlagsBits.BanMembers,
    PermissionFlagsBits.ModerateMembers, PermissionFlagsBits.ManageMessages,
    PermissionFlagsBits.ManageWebhooks,
  ], false);
}

async function syncActivityMilestoneRoleLocked(member: GuildMember, level: number): Promise<void> {
  const config = await getActivityRankConfig(member.guild.id);
  if (!config.enabled) return;
  const rewards = config.roleRewards;
  const thresholds = rewards === null ? [...ACTIVITY_ROLE_MILESTONES] : rewards.map((reward) => reward.level);
  const milestone = thresholds.filter((candidate) => level >= candidate).sort((a, b) => b - a)[0];
  if (!milestone) return;

  const botMember = member.guild.members.me;
  if (!botMember?.permissions.has(PermissionFlagsBits.ManageRoles)) {
    logger.warn({ guildId: member.guild.id, userId: member.id }, "Activity milestone role skipped: bot lacks Manage Roles");
    return;
  }

  const roleIds = await loadActivityRoleIds(member.guild.id);
  // An older queued promotion must never replace a role from a higher milestone.
  if (thresholds.some((threshold) => threshold > milestone &&
    (Object.entries(roleIds).some(([key, id]) =>
      (key === String(threshold) || key.startsWith(`history:${threshold}:`)) && id && member.roles.cache.has(id)) ||
      member.roles.cache.has(rewards?.find((reward) => reward.level === threshold)?.roleId ?? "")))) return;
  const roleName = milestone === ACTIVITY_MAX_LEVEL
    ? ACTIVITY_MAX_LEVEL_ROLE
    : `Oracolul · Rang Activitate ${milestone}`;
  let role: Role | undefined;
  const savedRoleId = rewards === null ? roleIds[String(milestone)] :
    rewards.find((reward) => reward.level === milestone)?.roleId;
  if (savedRoleId) {
    role = member.guild.roles.cache.get(savedRoleId);
    if (!role) role = (await member.guild.roles.fetch(savedRoleId).catch(() => null)) ?? undefined;
  }

  if (!role && rewards === null) {
    role = member.guild.roles.cache.find((candidate) => candidate.name === roleName);
  }
  if (!role && rewards !== null) {
    logger.warn({ guildId: member.guild.id, roleId: savedRoleId }, "Configured activity reward role is unavailable; no replacement created");
    return;
  }
  if (!role) {
    const colors: Record<number, number> = {
      5: 0xb87443,
      10: 0x8b5cf6,
      20: 0xd6a84f,
      [ACTIVITY_MAX_LEVEL]: 0xf0c75e,
    };
    role = await member.guild.roles.create({
      name: roleName,
      color: colors[milestone],
      hoist: false,
      mentionable: false,
      reason: "Rol decorativ pentru pragul de rang de activitate",
    });
  }

  if (role.id === member.guild.id || !isSafeActivityRewardRole(role) || role.position >= botMember.roles.highest.position) {
    logger.warn(
      { guildId: member.guild.id, roleId: role.id, userId: member.id },
      "Activity milestone role skipped: role is above the bot's highest role",
    );
    return;
  }

  if (roleIds[String(milestone)] !== role.id) {
    const previousId = roleIds[String(milestone)];
    if (previousId) roleIds[`history:${milestone}:${previousId}`] = previousId;
    roleIds[String(milestone)] = role.id;
    // Persist ownership before Discord writes; keep previous IDs for inactive members too.
    await saveActivityRoleIds(member.guild.id, roleIds);
  }
  // Grant first: a failed assignment must not strip the previous level reward.
  if (!member.roles.cache.has(role.id)) {
    await member.roles.add(role, "Prag decorativ de rang de activitate atins");
  }
  const managedRoleIds = [...Object.values(roleIds), ...(rewards ?? []).map((reward) => reward.roleId)];
  const oldRoleIds = [...new Set(managedRoleIds)].filter((id): id is string =>
    Boolean(id) && id !== role!.id && member.roles.cache.has(id!));
  // Do not remove a role that has since gained staff powers or become unmanageable.
  const removableRoleIds = oldRoleIds.filter((id) => {
    const previous = member.guild.roles.cache.get(id);
    return previous && previous.id !== member.guild.id && isSafeActivityRewardRole(previous) &&
      previous.position < botMember.roles.highest.position;
  });
  if (removableRoleIds.length) {
    await member.roles.remove(removableRoleIds, "Rol de rang de activitate înlocuit de un prag superior");
  }
}

/** XP-ul lunii și locul în clasamentul lunar (null dacă membrul n-are XP luna asta). */
export async function getActivityMonthlyPlace(
  guildId: string,
  discordId: string,
  monthKey: string,
): Promise<{ monthlyXp: number; place: number | null }> {
  await ensureActivityRanksTable();
  const result = await pool.query<{ monthly_xp: number; place: string | null }>(
    `SELECT me.monthly_xp,
            CASE WHEN me.monthly_xp > 0 THEN (
              SELECT count(*) + 1 FROM activity_ranks o
              WHERE o.guild_id = me.guild_id AND o.month_key = me.month_key
                AND (o.monthly_xp > me.monthly_xp OR (o.monthly_xp = me.monthly_xp AND o.total_xp > me.total_xp))
            )::text END AS place
     FROM activity_ranks me
     WHERE me.guild_id = $1 AND me.discord_id = $2 AND me.month_key = $3`,
    [guildId, discordId, monthKey],
  );
  const row = result.rows[0];
  return { monthlyXp: row?.monthly_xp ?? 0, place: row?.place ? Number(row.place) : null };
}
