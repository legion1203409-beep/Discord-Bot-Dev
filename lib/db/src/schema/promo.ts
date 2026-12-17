import { sql } from "drizzle-orm";
import {
  bigserial,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";

export const promoSettingsTable = pgTable("promo_settings", {
  guildId: text("guild_id").primaryKey(),
  config: jsonb("config").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const promoListingsTable = pgTable(
  "promo_listings",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    guildId: text("guild_id").notNull(),
    channelId: text("channel_id").notNull(),
    messageId: text("message_id").notNull(),
    authorName: text("author_name").notNull().default(""),
    title: text("title").notNull().default(""),
    description: text("description").notNull().default(""),
    images: jsonb("images").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    imagesExpireAt: timestamp("images_expire_at", { withTimezone: true }),
    inviteCode: text("invite_code"),
    targetGuildId: text("target_guild_id"),
    targetGuildName: text("target_guild_name"),
    targetGuildIcon: text("target_guild_icon"),
    memberCount: integer("member_count"),
    onlineCount: integer("online_count"),
    inviteStatus: text("invite_status").notNull().default("unknown"),
    inviteCheckedAt: timestamp("invite_checked_at", { withTimezone: true }),
    hidden: boolean("hidden").notNull().default(false),
    postedAt: timestamp("posted_at", { withTimezone: true }).notNull(),
    editedAt: timestamp("edited_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("promo_listings_guild_id_message_id_key").on(table.guildId, table.messageId),
    index("promo_listings_recent_idx").on(table.guildId, table.postedAt.desc()),
    index("promo_listings_target_idx").on(table.guildId, table.targetGuildId),
  ],
);
