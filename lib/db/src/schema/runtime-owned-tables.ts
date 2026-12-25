import { sql } from "drizzle-orm";
import {
  bigserial,
  boolean,
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// These tables are also initialized by idempotent SQL in the bot. Keeping
// their production definitions in Drizzle prevents Publish from treating
// them as removed just because the development bot has not initialized them.
export const activityRanksTable = pgTable(
  "activity_ranks",
  {
    guildId: text("guild_id").notNull(),
    discordId: text("discord_id").notNull(),
    totalXp: integer("total_xp").notNull().default(0),
    dailyKey: text("daily_key").notNull(),
    dailyXp: integer("daily_xp").notNull().default(0),
    dailyChatXp: integer("daily_chat_xp").notNull().default(0),
    dailyVoiceXp: integer("daily_voice_xp").notNull().default(0),
    monthKey: text("month_key").notNull(),
    monthlyXp: integer("monthly_xp").notNull().default(0),
    lastChatAwardAt: timestamp("last_chat_award_at", { withTimezone: true }),
    lastVoiceAwardAt: timestamp("last_voice_award_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ name: "activity_ranks_pkey", columns: [table.guildId, table.discordId] }),
    check("activity_ranks_total_xp_check", sql`${table.totalXp} >= 0`),
    index("activity_ranks_monthly_idx").on(
      table.guildId,
      table.monthKey,
      table.monthlyXp.desc().nullsFirst(),
    ),
  ],
);

export const discordInviteLinksTable = pgTable(
  "discord_invite_links",
  {
    guildId: text("guild_id").notNull(),
    inviteCode: text("invite_code").notNull(),
    channelId: text("channel_id"),
    inviterId: text("inviter_id"),
    inviterName: text("inviter_name"),
    label: text("label"),
    isPartner: boolean("is_partner").notNull().default(false),
    discordUses: integer("discord_uses").notNull().default(0),
    maxUses: integer("max_uses"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    active: boolean("active").notNull().default(true),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ name: "discord_invite_links_pkey", columns: [table.guildId, table.inviteCode] }),
  ],
);

/** Pe ce link a intrat fiecare membru și când a plecat (bot/invite-sources.ts). */
export const discordInviteJoinsTable = pgTable(
  "discord_invite_joins",
  {
    guildId: text("guild_id").notNull(),
    userId: text("user_id").notNull(),
    inviteCode: text("invite_code"),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull(),
    leftAt: timestamp("left_at", { withTimezone: true }),
    userName: text("user_name"),
  },
  (table) => [
    primaryKey({ name: "discord_invite_joins_pkey", columns: [table.guildId, table.userId, table.joinedAt] }),
    index("discord_invite_joins_guild_joined_idx").on(table.guildId, table.joinedAt),
  ],
);

export const discordInviteDailyTable = pgTable(
  "discord_invite_daily",
  {
    guildId: text("guild_id").notNull(),
    day: text("day").notNull(),
    inviteCode: text("invite_code").notNull().default(""),
    joinCount: integer("join_count").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ name: "discord_invite_daily_pkey", columns: [table.guildId, table.day, table.inviteCode] }),
    index("discord_invite_daily_guild_day_idx").on(table.guildId, table.day),
  ],
);

export const discordInviteReportsTable = pgTable(
  "discord_invite_reports",
  {
    guildId: text("guild_id").notNull(),
    reportKey: text("report_key").notNull(),
    claimToken: text("claim_token"),
    claimExpiresAt: timestamp("claim_expires_at", { withTimezone: true }),
    messageId: text("message_id"),
    reportedAt: timestamp("reported_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ name: "discord_invite_reports_pkey", columns: [table.guildId, table.reportKey] }),
  ],
);

export const discordRecruitmentInviteCreationsTable = pgTable(
  "discord_recruitment_invite_creations",
  {
    id: bigserial("id", { mode: "number" }).notNull(),
    guildId: text("guild_id").notNull(),
    recruiterId: text("recruiter_id").notNull(),
    recruiterDisplayName: text("recruiter_display_name").notNull(),
    inviteCode: text("invite_code"),
    channelId: text("channel_id").notNull(),
    maxUses: integer("max_uses").notNull(),
    maxAgeSeconds: integer("max_age_seconds").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    status: text("status").notNull().default("creating"),
  },
  (table) => [
    primaryKey({ name: "discord_recruitment_invite_creations_pkey", columns: [table.id] }),
    uniqueIndex("discord_recruitment_invite_code_uq")
      .on(table.guildId, table.inviteCode)
      .where(sql`${table.inviteCode} IS NOT NULL`),
    index("discord_recruitment_invite_created_idx").on(table.guildId, table.recruiterId, table.createdAt),
  ],
);

export const discordRecruitmentReferralsTable = pgTable(
  "discord_recruitment_referrals",
  {
    guildId: text("guild_id").notNull(),
    inviteeId: text("invitee_id").notNull(),
    inviterId: text("inviter_id").notNull(),
    inviterDisplayName: text("inviter_display_name").notNull(),
    inviteeDisplayName: text("invitee_display_name").notNull(),
    inviteCode: text("invite_code").notNull(),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    status: text("status").notNull().default("pending"),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    pointsAwarded: integer("points_awarded").notNull().default(0),
  },
  (table) => [
    primaryKey({ name: "discord_recruitment_referrals_pkey", columns: [table.guildId, table.inviteeId] }),
    index("discord_recruitment_referrals_inviter_idx").on(
      table.guildId,
      table.inviterId,
      table.status,
      table.verifiedAt,
    ),
  ],
);

export const discordRecruitmentScoresTable = pgTable(
  "discord_recruitment_scores",
  {
    guildId: text("guild_id").notNull(),
    recruiterId: text("recruiter_id").notNull(),
    recruiterDisplayName: text("recruiter_display_name").notNull(),
    verifiedInvites: integer("verified_invites").notNull().default(0),
    points: integer("points").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ name: "discord_recruitment_scores_pkey", columns: [table.guildId, table.recruiterId] }),
  ],
);

export const discordVerificationLinksTable = pgTable(
  "discord_verification_links",
  {
    tokenHash: text("token_hash").notNull(),
    guildId: text("guild_id").notNull(),
    userId: text("user_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
  },
  (table) => [
    primaryKey({ name: "discord_verification_links_pkey", columns: [table.tokenHash] }),
    index("discord_verification_links_user_idx").on(table.guildId, table.userId, table.expiresAt),
  ],
);

export const moderationAppealsTable = pgTable(
  "moderation_appeals",
  {
    id: uuid("id").notNull(),
    guildId: text("guild_id").notNull(),
    caseId: uuid("case_id").notNull(),
    appellantId: text("appellant_id").notNull(),
    channelId: text("channel_id").notNull(),
    status: text("status").notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decidedBy: text("decided_by"),
    decisionNote: text("decision_note"),
    pendingClarificationId: uuid("pending_clarification_id"),
    pendingClarificationQuestion: text("pending_clarification_question"),
    pendingClarificationBy: text("pending_clarification_by"),
    source: text("source").notNull().default("ticket"),
    body: text("body"),
    staffChannelId: text("staff_channel_id"),
    staffMessageId: text("staff_message_id"),
  },
  (table) => [
    primaryKey({ name: "moderation_appeals_pkey", columns: [table.id] }),
    unique("moderation_appeals_guild_id_channel_id_key").on(table.guildId, table.channelId),
    uniqueIndex("moderation_appeals_one_pending_idx")
      .on(table.guildId, table.caseId)
      .where(sql`${table.status} = 'pending'`),
  ],
);

export const moderationBanFingerprintsTable = pgTable(
  "moderation_ban_fingerprints",
  {
    guildId: text("guild_id").notNull(),
    userId: text("user_id").notNull(),
    username: text("username").notNull().default(""),
    globalName: text("global_name"),
    avatarHash: text("avatar_hash"),
    accountCreatedAt: timestamp("account_created_at", { withTimezone: true }),
    bannedAt: timestamp("banned_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ name: "moderation_ban_fingerprints_pkey", columns: [table.guildId, table.userId] }),
    index("moderation_ban_fingerprints_recent_idx").on(
      table.guildId,
      table.bannedAt.desc().nullsFirst(),
    ),
  ],
);

export const moderationMemberJoinStateTable = pgTable(
  "moderation_member_join_state",
  {
    guildId: text("guild_id").notNull(),
    userId: text("user_id").notNull(),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ name: "moderation_member_join_state_pkey", columns: [table.guildId, table.userId] }),
  ],
);

export const botLicenseCodesTable = pgTable(
  "bot_license_codes",
  {
    code: text("code").primaryKey(),
    note: text("note").notNull().default(""),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    guildId: text("guild_id"),
    guildName: text("guild_name"),
    usedBy: text("used_by"),
    usedAt: timestamp("used_at", { withTimezone: true }),
  },
  (table) => [unique("bot_license_codes_guild_id_key").on(table.guildId)],
);

export const staffBoardMembersTable = pgTable(
  "staff_board_members",
  {
    guildId: text("guild_id").notNull(),
    userId: text("user_id").notNull(),
    displayName: text("display_name").notNull().default(""),
    roleId: text("role_id").notNull().default(""),
    roleCategory: text("role_category").notNull().default(""),
    status: text("status").notNull().default("unknown"),
    lastOnlineAt: timestamp("last_online_at", { withTimezone: true }),
    lastOfflineAt: timestamp("last_offline_at", { withTimezone: true }),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    lastActivity: text("last_activity").notNull().default(""),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ name: "staff_board_members_pkey", columns: [table.guildId, table.userId] }),
  ],
);

export const dailyXpClaimsTable = pgTable(
  "daily_xp_claims",
  {
    guildId: text("guild_id").notNull(),
    discordId: text("discord_id").notNull(),
    lastClaimAt: timestamp("last_claim_at", { withTimezone: true }).notNull(),
    streak: integer("streak").notNull().default(1),
    bestStreak: integer("best_streak").notNull().default(1),
    totalClaims: integer("total_claims").notNull().default(1),
    totalXp: integer("total_xp").notNull().default(0),
  },
  (table) => [
    primaryKey({ name: "daily_xp_claims_pkey", columns: [table.guildId, table.discordId] }),
    check("daily_xp_claims_streak_check", sql`${table.streak} >= 1`),
  ],
);

export const dailyXpProgressTable = pgTable(
  "daily_xp_progress",
  {
    guildId: text("guild_id").notNull(),
    discordId: text("discord_id").notNull(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    messages: integer("messages").notNull().default(0),
    lastCountedAt: timestamp("last_counted_at", { withTimezone: true }).notNull(),
    notified: boolean("notified").notNull().default(false),
  },
  (table) => [
    primaryKey({ name: "daily_xp_progress_pkey", columns: [table.guildId, table.discordId] }),
  ],
);
