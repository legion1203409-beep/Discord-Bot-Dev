import { pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";

export const activeTopReportsTable = pgTable(
  "discord_active_top_reports",
  {
    guildId: text("guild_id").notNull(),
    endDay: text("end_day").notNull(),
    messageId: text("message_id"),
    claimedAt: timestamp("claimed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.guildId, table.endDay] }),
  ],
);

export type ActiveTopReportRow = typeof activeTopReportsTable.$inferSelect;
