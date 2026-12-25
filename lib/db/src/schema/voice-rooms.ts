import { jsonb, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";

// Camerele vocale proprii. Tabelele sunt create și de API la pornire (SQL idempotent, bot/voice-rooms-store.ts).
export const voiceRoomsTable = pgTable("voice_rooms", {
  channelId: text("channel_id").primaryKey(),
  guildId: text("guild_id").notNull(),
  data: jsonb("data").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const voiceRoomPrefsTable = pgTable("voice_room_prefs", {
  guildId: text("guild_id").notNull(),
  userId: text("user_id").notNull(),
  data: jsonb("data").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [primaryKey({ name: "voice_room_prefs_pkey", columns: [table.guildId, table.userId] })]);
