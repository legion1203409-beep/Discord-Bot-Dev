import { bigserial, index, pgTable, text, timestamp } from "drizzle-orm/pg-core";

// Mulțumirile date cu /multumesc. Tabelul e creat și de API la pornire (SQL idempotent).
export const memberThanksTable = pgTable(
  "member_thanks",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    guildId: text("guild_id").notNull(),
    fromId: text("from_id").notNull(),
    toId: text("to_id").notNull(),
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("member_thanks_to_idx").on(table.guildId, table.toId, table.createdAt),
    index("member_thanks_from_idx").on(table.guildId, table.fromId, table.createdAt),
  ],
);
