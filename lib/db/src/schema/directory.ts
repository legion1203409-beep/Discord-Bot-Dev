import { sql } from "drizzle-orm";
import {
  bigserial,
  bigint,
  boolean,
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const directoryCategoriesTable = pgTable("dir_categories", {
  slug: text("slug").primaryKey(),
  name: text("name").notNull(),
  position: integer("position").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const directoryServersTable = pgTable(
  "dir_servers",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    guildId: text("guild_id").notNull().unique(),
    inviteCode: text("invite_code").notNull(),
    name: text("name").notNull(),
    iconUrl: text("icon_url"),
    description: text("description").notNull(),
    categorySlug: text("category_slug"),
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    website: text("website"),
    memberCount: integer("member_count"),
    onlineCount: integer("online_count"),
    status: text("status").notNull().default("pending"),
    rejectReason: text("reject_reason"),
    featured: boolean("featured").notNull().default(false),
    inviteStatus: text("invite_status").notNull().default("valid"),
    inviteCheckedAt: timestamp("invite_checked_at", { withTimezone: true }),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewedBy: text("reviewed_by"),
    submittedBy: text("submitted_by"),
  },
  (table) => [
    check("dir_servers_status_check", sql`${table.status} IN ('pending', 'approved', 'rejected')`),
    check("dir_servers_invite_status_check", sql`${table.inviteStatus} IN ('valid', 'invalid', 'unknown')`),
    index("dir_servers_status_idx").on(table.status, table.publishedAt.desc()),
    index("dir_servers_category_idx").on(table.categorySlug).where(sql`${table.status} = 'approved'`),
    index("dir_servers_user_idx").on(table.submittedBy),
  ],
);

export const directoryReportsTable = pgTable(
  "dir_reports",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    serverId: bigint("server_id", { mode: "number" }).notNull().references(() => directoryServersTable.id, { onDelete: "cascade" }),
    reason: text("reason").notNull(),
    details: text("details"),
    reporterHash: text("reporter_hash").notNull(),
    status: text("status").notNull().default("open"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolvedBy: text("resolved_by"),
  },
  (table) => [
    check("dir_reports_reason_check", sql`${table.reason} IN ('invalid_link', 'inactive', 'inappropriate', 'spam', 'scam', 'misleading')`),
    check("dir_reports_status_check", sql`${table.status} IN ('open', 'resolved', 'dismissed')`),
    uniqueIndex("dir_reports_once_idx")
      .on(table.serverId, table.reporterHash, table.reason)
      .where(sql`${table.status} = 'open'`),
    index("dir_reports_status_idx").on(table.status, table.createdAt.desc()),
  ],
);

export const directoryFavoritesTable = pgTable(
  "dir_favorites",
  {
    userId: text("user_id").notNull(),
    serverId: bigint("server_id", { mode: "number" }).notNull().references(() => directoryServersTable.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.serverId] }),
    index("dir_favorites_recent_idx").on(table.userId, table.createdAt.desc()),
  ],
);

export const directoryNotificationsTable = pgTable(
  "dir_notifications",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    userId: text("user_id").notNull(),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    serverId: bigint("server_id", { mode: "number" }),
    isRead: boolean("is_read").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("dir_notifications_user_idx").on(table.userId, table.createdAt.desc())],
);
