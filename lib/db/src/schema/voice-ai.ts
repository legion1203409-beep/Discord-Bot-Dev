import { sql } from "drizzle-orm";
import {
  bigserial,
  bigint,
  foreignKey,
  index,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

export const voiceAiSettingsTable = pgTable("voice_ai_settings", {
  guildId: text("guild_id").primaryKey(),
  config: jsonb("config").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const voiceAiSessionsTable = pgTable(
  "voice_ai_sessions",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    guildId: text("guild_id").notNull(),
    voiceChannelId: text("voice_channel_id").notNull(),
    textChannelId: text("text_channel_id").notNull().default(""),
    startedBy: text("started_by").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    state: text("state").notNull().default("joined"),
    endReason: text("end_reason").notNull().default(""),
  },
  (table) => [index("voice_ai_sessions_guild").on(table.guildId, table.startedAt.desc().nullsFirst())],
);

export const voiceAiParticipantsTable = pgTable(
  "voice_ai_participants",
  {
    sessionId: bigint("session_id", { mode: "number" }).notNull(),
    guildId: text("guild_id").notNull(),
    userId: text("user_id").notNull(),
    displayName: text("display_name").notNull().default(""),
    consentedAt: timestamp("consented_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (table) => [
    primaryKey({ name: "voice_ai_participants_pkey", columns: [table.sessionId, table.userId] }),
    foreignKey({
      name: "voice_ai_participants_session_id_fkey",
      columns: [table.sessionId],
      foreignColumns: [voiceAiSessionsTable.id],
    }).onDelete("cascade"),
  ],
);

export const voiceAiTranscriptsTable = pgTable(
  "voice_ai_transcripts",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    sessionId: bigint("session_id", { mode: "number" }).notNull(),
    guildId: text("guild_id").notNull(),
    userId: text("user_id").notNull(),
    displayName: text("display_name").notNull().default(""),
    text: text("text").notNull(),
    confidence: real("confidence"),
    at: timestamp("at", { withTimezone: true }).notNull(),
  },
  (table) => [
    foreignKey({
      name: "voice_ai_transcripts_session_id_fkey",
      columns: [table.sessionId],
      foreignColumns: [voiceAiSessionsTable.id],
    }).onDelete("cascade"),
    index("voice_ai_transcripts_session").on(table.sessionId, table.at),
  ],
);

export const voiceAiNotesTable = pgTable(
  "voice_ai_notes",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    sessionId: bigint("session_id", { mode: "number" }).notNull(),
    guildId: text("guild_id").notNull(),
    channelId: text("channel_id").notNull(),
    authorId: text("author_id").notNull(),
    authorName: text("author_name").notNull().default(""),
    text: text("text").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: "voice_ai_notes_session_id_fkey",
      columns: [table.sessionId],
      foreignColumns: [voiceAiSessionsTable.id],
    }).onDelete("cascade"),
  ],
);

export const voiceAiSummariesTable = pgTable(
  "voice_ai_summaries",
  {
    sessionId: bigint("session_id", { mode: "number" }).primaryKey(),
    guildId: text("guild_id").notNull(),
    body: jsonb("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: "voice_ai_summaries_session_id_fkey",
      columns: [table.sessionId],
      foreignColumns: [voiceAiSessionsTable.id],
    }).onDelete("cascade"),
  ],
);

export const voiceAiIncidentsTable = pgTable(
  "voice_ai_incidents",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    sessionId: bigint("session_id", { mode: "number" }).notNull(),
    guildId: text("guild_id").notNull(),
    kind: text("kind").notNull(),
    severity: text("severity").notNull(),
    userIds: text("user_ids").array().notNull().default(sql`'{}'::text[]`),
    detail: text("detail").notNull().default(""),
    at: timestamp("at", { withTimezone: true }).notNull(),
  },
  (table) => [
    foreignKey({
      name: "voice_ai_incidents_session_id_fkey",
      columns: [table.sessionId],
      foreignColumns: [voiceAiSessionsTable.id],
    }).onDelete("cascade"),
  ],
);
