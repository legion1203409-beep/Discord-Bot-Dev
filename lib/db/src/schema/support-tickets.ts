import { createInsertSchema } from "drizzle-zod";
import { sql } from "drizzle-orm";
import { index, integer, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";
import { z } from "zod/v4";

export const supportTicketsTable = pgTable(
  "support_tickets",
  {
    id: serial("id").primaryKey(),
    guildId: text("guild_id").notNull(),
    channelId: text("channel_id").notNull().unique(),
    openerId: text("opener_id").notNull(),
    categoryId: text("category_id").notNull(),
    categoryLabel: text("category_label").notNull(),
    reason: text("reason"),
    status: text("status").notNull().default("open"),
    claimedBy: text("claimed_by"),
    openedAt: timestamp("opened_at", { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    closedBy: text("closed_by"),
    rating: integer("rating"),
    ratingComment: text("rating_comment"),
    ratedStaffId: text("rated_staff_id"),
    ratedAt: timestamp("rated_at", { withTimezone: true }),
  },
  (table) => [
    index("support_tickets_open_idx")
      .on(table.guildId, table.openerId)
      .where(sql`${table.status} = 'open'`),
    index("support_tickets_rated_idx")
      .on(table.guildId, table.ratedStaffId)
      .where(sql`${table.rating} IS NOT NULL`),
  ],
);

export const insertSupportTicketSchema = createInsertSchema(supportTicketsTable).omit({
  id: true,
  openedAt: true,
});
export type InsertSupportTicket = z.infer<typeof insertSupportTicketSchema>;
export type SupportTicket = typeof supportTicketsTable.$inferSelect;
