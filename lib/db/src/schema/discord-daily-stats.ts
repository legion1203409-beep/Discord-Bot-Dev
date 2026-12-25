import { index, integer, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";

export const discordDailyStatsTable = pgTable(
  "discord_daily_stats",
  {
    guildId: text("guild_id").notNull(),
    day: text("day").notNull(),
    messageCount: integer("message_count").notNull().default(0),
    joins: integer("joins").notNull().default(0),
    leaves: integer("leaves").notNull().default(0),
    boosts: integer("boosts").notNull().default(0),
    peakVoice: integer("peak_voice").notNull().default(0),
    reportMessageId: text("report_message_id"),
    reportedAt: timestamp("reported_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.guildId, table.day] }),
    index("discord_daily_stats_guild_day_idx").on(table.guildId, table.day),
  ],
);

export const discordDailyChannelsTable = pgTable(
  "discord_daily_channels",
  {
    guildId: text("guild_id").notNull(),
    day: text("day").notNull(),
    channelId: text("channel_id").notNull(),
    channelName: text("channel_name").notNull(),
    messageCount: integer("message_count").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.guildId, table.day, table.channelId] }),
    index("discord_daily_channels_guild_day_idx").on(table.guildId, table.day),
  ],
);

export const discordDailyUsersTable = pgTable(
  "discord_daily_users",
  {
    guildId: text("guild_id").notNull(),
    day: text("day").notNull(),
    userId: text("user_id").notNull(),
    messageCount: integer("message_count").notNull().default(0),
  },
  (table) => [
    primaryKey({ columns: [table.guildId, table.day, table.userId] }),
  ],
);

export const discordDailyVoiceTable = pgTable(
  "discord_daily_voice",
  {
    guildId: text("guild_id").notNull(),
    day: text("day").notNull(),
    userId: text("user_id").notNull(),
    minutes: integer("minutes").notNull().default(0),
  },
  (table) => [
    primaryKey({ columns: [table.guildId, table.day, table.userId] }),
  ],
);

export type DiscordDailyStatsRow = typeof discordDailyStatsTable.$inferSelect;
export type DiscordDailyChannelRow = typeof discordDailyChannelsTable.$inferSelect;
export type DiscordDailyVoiceRow = typeof discordDailyVoiceTable.$inferSelect;
/** Messages per hour of the day (server time zone), for the "peak hours" chart on the public page. */
export const discordHourlyMessagesTable = pgTable(
  "discord_hourly_messages",
  {
    guildId: text("guild_id").notNull(),
    day: text("day").notNull(),
    hour: integer("hour").notNull(),
    messageCount: integer("message_count").notNull().default(0),
  },
  (table) => [
    primaryKey({ columns: [table.guildId, table.day, table.hour] }),
  ],
);

/** When each member last wrote and was last counted in voice, for the staff activity page. */
export const discordMemberActivityTable = pgTable(
  "discord_member_activity",
  {
    guildId: text("guild_id").notNull(),
    userId: text("user_id").notNull(),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }),
    lastMessageChannelId: text("last_message_channel_id"),
    lastMessageId: text("last_message_id"),
    lastVoiceAt: timestamp("last_voice_at", { withTimezone: true }),
  },
  (table) => [
    primaryKey({ columns: [table.guildId, table.userId] }),
  ],
);
