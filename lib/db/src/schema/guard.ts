import { sql } from "drizzle-orm";
import { bigserial, index, jsonb, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";

// Garda Regatului. Tabelele sunt create și de API la pornire (SQL idempotent, bot/guard-store.ts).
export const guardIncidentsTable = pgTable("guard_incidents", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  guildId: text("guild_id").notNull(),
  actorId: text("actor_id").notNull(),
  actorName: text("actor_name").notNull(),
  reason: text("reason").notNull(),
  outcome: text("outcome").notNull().default(""),
  status: text("status").notNull().default("open"),
  events: jsonb("events").notNull().default(sql`'[]'::jsonb`),
  summary: text("summary"),
  decidedBy: text("decided_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("guard_incidents_guild_idx").on(table.guildId, table.createdAt)]);

export const guardQuarantineTable = pgTable("guard_quarantine", {
  guildId: text("guild_id").notNull(),
  userId: text("user_id").notNull(),
  userName: text("user_name").notNull(),
  roleIds: jsonb("role_ids").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [primaryKey({ name: "guard_quarantine_pkey", columns: [table.guildId, table.userId] })]);

export const guardBackupsTable = pgTable("guard_backups", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  guildId: text("guild_id").notNull(),
  kind: text("kind").notNull(),
  data: jsonb("data").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("guard_backups_guild_idx").on(table.guildId, table.createdAt)]);

export const guardApprovalsTable = pgTable("guard_approvals", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  guildId: text("guild_id").notNull(),
  requesterId: text("requester_id").notNull(),
  targetId: text("target_id").notNull(),
  input: jsonb("input").notNull(),
  status: text("status").notNull().default("pending"),
  decidedBy: text("decided_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("guard_approvals_guild_idx").on(table.guildId, table.status)]);
