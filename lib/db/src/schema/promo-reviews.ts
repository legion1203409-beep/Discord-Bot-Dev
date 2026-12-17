import { sql } from "drizzle-orm";
import {
  bigint,
  bigserial,
  boolean,
  check,
  foreignKey,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";

/**
 * These tables are initialized by the promo review store at runtime.
 * Keep them in the schema source too so Publish preserves existing production
 * reviews instead of interpreting them as removed tables.
 */
export const promoReviewsTable = pgTable(
  "promo_reviews",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    serverKey: text("server_key").notNull(),
    userId: text("user_id").notNull(),
    userName: text("user_name").notNull(),
    userAvatar: text("user_avatar"),
    stars: smallint("stars").notNull(),
    body: text("body"),
    hidden: boolean("hidden").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("promo_reviews_server_key_user_id_key").on(table.serverKey, table.userId),
    check("promo_reviews_stars_check", sql`${table.stars} BETWEEN 1 AND 5`),
  ],
);

export const promoReviewReportsTable = pgTable(
  "promo_review_reports",
  {
    reviewId: bigint("review_id", { mode: "number" }).notNull(),
    userId: text("user_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ name: "promo_review_reports_pkey", columns: [table.reviewId, table.userId] }),
    foreignKey({
      name: "promo_review_reports_review_id_fkey",
      columns: [table.reviewId],
      foreignColumns: [promoReviewsTable.id],
    }).onDelete("cascade"),
  ],
);
