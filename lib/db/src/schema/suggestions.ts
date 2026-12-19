import { bigint, bigserial, index, pgTable, primaryKey, smallint, text, timestamp } from "drizzle-orm/pg-core";

// Cutia cu sugestii. Tabelele sunt create și de API la pornire (SQL idempotent);
// definițiile de aici țin Publish-ul să nu le considere șterse.
export const suggestionsTable = pgTable(
  "suggestions",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    guildId: text("guild_id").notNull(),
    channelId: text("channel_id").notNull(),
    messageId: text("message_id"),
    authorId: text("author_id").notNull(),
    body: text("body").notNull(),
    status: text("status").notNull().default("open"),
    decidedBy: text("decided_by"),
    reason: text("reason"),
    forwardedAt: timestamp("forwarded_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (table) => [index("suggestions_guild_created_idx").on(table.guildId, table.createdAt)],
);

export const suggestionVotesTable = pgTable(
  "suggestion_votes",
  {
    suggestionId: bigint("suggestion_id", { mode: "number" }).notNull(),
    userId: text("user_id").notNull(),
    vote: smallint("vote").notNull(),
  },
  (table) => [primaryKey({ name: "suggestion_votes_pkey", columns: [table.suggestionId, table.userId] })],
);
