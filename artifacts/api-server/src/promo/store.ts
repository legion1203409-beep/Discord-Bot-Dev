/**
 * Postările de promovare, în baza de date: setările canalului și câte un rând
 * pentru fiecare mesaj din canal.
 *
 * Tabelele se creează la prima folosire (CREATE TABLE IF NOT EXISTS), ca la
 * statisticile invitațiilor, fără să atingă schema Drizzle a jocului.
 *
 * Pe site un server apare o singură dată, cu cea mai nouă postare a lui
 * (DISTINCT ON serverul promovat). Dacă postarea aceea se șterge, apare
 * cea dinainte. „Ascunde” lucrează pe server, nu pe postare: altfel o postare
 * mai veche ar ieși la suprafață chiar după ce staff-ul a ascuns serverul.
 */
import { pool } from "@workspace/db";

/**
 * valid: invitația merge. invalid: a expirat sau a fost ștearsă. blocked: serverul
 * e marcat de Discord pentru adulți și nu se arată pe site. unknown: Discord nu
 * a răspuns încă (se verifică din nou).
 */
export type InviteStatus = "valid" | "invalid" | "blocked" | "unknown";

export interface PromoConfig {
  enabled: boolean;
  /** Canalele din care se iau postările (cel mult 5). */
  channelIds: string[];
  /** Pe site ajung doar postările cu o invitație Discord. */
  requireInvite: boolean;
  /** Botul răspunde la postare cu butonul „Vezi pe site”. */
  replyWithSiteLink: boolean;
  /** Alte canale în care butonul „Șterge invitațiile moarte” curăță mesajele (fără să le pună pe site). */
  sweepChannelIds: string[];
}

export const PROMO_MAX_CHANNELS = 5;
export const PROMO_MAX_SWEEP_CHANNELS = 25;

export const DEFAULT_PROMO_CONFIG: PromoConfig = {
  enabled: false,
  channelIds: [],
  requireInvite: true,
  replyWithSiteLink: true,
  sweepChannelIds: [],
};

const SNOWFLAKE = /^\d{5,25}$/;

export function normalizePromoConfig(value: unknown): PromoConfig {
  const input = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const channelIds = Array.isArray(input.channelIds)
    ? [...new Set(input.channelIds.filter((id): id is string => typeof id === "string" && SNOWFLAKE.test(id.trim())).map((id) => id.trim()))]
        .slice(0, PROMO_MAX_CHANNELS)
    : [];
  const sweepChannelIds = Array.isArray(input.sweepChannelIds)
    ? [...new Set(input.sweepChannelIds.filter((id): id is string => typeof id === "string" && SNOWFLAKE.test(id.trim())).map((id) => id.trim()))]
        .slice(0, PROMO_MAX_SWEEP_CHANNELS)
    : [];
  const flag = (raw: unknown, fallback: boolean) => (typeof raw === "boolean" ? raw : fallback);
  return {
    enabled: flag(input.enabled, DEFAULT_PROMO_CONFIG.enabled) && channelIds.length > 0,
    channelIds,
    requireInvite: flag(input.requireInvite, DEFAULT_PROMO_CONFIG.requireInvite),
    replyWithSiteLink: flag(input.replyWithSiteLink, DEFAULT_PROMO_CONFIG.replyWithSiteLink),
    sweepChannelIds,
  };
}

export interface PromoListing {
  id: number;
  guildId: string;
  channelId: string;
  messageId: string;
  authorName: string;
  title: string;
  description: string;
  images: string[];
  imagesExpireAt: Date | null;
  inviteCode: string | null;
  targetGuildId: string | null;
  targetGuildName: string | null;
  targetGuildIcon: string | null;
  memberCount: number | null;
  onlineCount: number | null;
  inviteStatus: InviteStatus;
  inviteCheckedAt: Date | null;
  hidden: boolean;
  postedAt: Date;
  editedAt: Date | null;
}

/** Ce scrie botul când vede o postare. */
export type PromoListingInput = Omit<PromoListing, "id" | "hidden" | "inviteCheckedAt"> & { inviteChecked: boolean };

export interface InviteInfoUpdate {
  status: InviteStatus;
  targetGuildId?: string | null;
  targetGuildName?: string | null;
  targetGuildIcon?: string | null;
  memberCount?: number | null;
  onlineCount?: number | null;
}

export type PromoAdminFilter = "all" | "visible" | "hidden" | "dead";
export type PromoSort = "recent" | "members";

export interface PromoCounts {
  /** Toate postările păstrate. */
  total: number;
  /** Serverele care se văd acum pe site (câte unul, cu cea mai nouă postare). */
  servers: number;
  hidden: number;
  /** Cu invitația expirată sau ștearsă, sau cu server pentru adulți. */
  dead: number;
}

export interface PromoStore {
  ensureSchema(): Promise<void>;
  loadConfig(guildId: string): Promise<PromoConfig>;
  saveConfig(guildId: string, config: PromoConfig): Promise<PromoConfig>;
  upsertListing(input: PromoListingInput): Promise<{ listing: PromoListing; created: boolean }>;
  getByMessage(guildId: string, messageId: string): Promise<PromoListing | null>;
  deleteByMessage(guildId: string, messageId: string): Promise<number>;
  deleteById(id: number): Promise<void>;
  listMessageIds(guildId: string, channelId: string, since?: Date): Promise<string[]>;
  listPublic(guildId: string, options: { channelIds: string[]; search?: string; sort?: PromoSort; limit: number; offset: number }): Promise<{ items: PromoListing[]; total: number }>;
  getPublic(guildId: string, channelIds: string[], id: number): Promise<PromoListing | null>;
  listAdmin(guildId: string, options: { filter: PromoAdminFilter; search?: string; limit: number; offset: number }): Promise<{ items: PromoListing[]; total: number }>;
  setHidden(guildId: string, id: number, hidden: boolean): Promise<PromoListing | null>;
  counts(guildId: string, channelIds: string[]): Promise<PromoCounts>;
  dueForRevalidation(limit: number, liveBefore: Date, deadBefore: Date): Promise<PromoListing[]>;
  /** Toate postările unui server care au invitație (pentru curățenia la cerere). */
  listWithInvites(guildId: string): Promise<PromoListing[]>;
  updateInviteInfo(id: number, info: InviteInfoUpdate): Promise<void>;
  dueForImageRefresh(limit: number, expiringBefore: Date): Promise<PromoListing[]>;
  updateImages(id: number, images: string[], expiresAt: Date | null): Promise<void>;
}

const SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS promo_settings (
    guild_id text PRIMARY KEY,
    config jsonb NOT NULL DEFAULT '{}'::jsonb,
    updated_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE TABLE IF NOT EXISTS promo_listings (
    id bigserial PRIMARY KEY,
    guild_id text NOT NULL,
    channel_id text NOT NULL,
    message_id text NOT NULL,
    author_name text NOT NULL DEFAULT '',
    title text NOT NULL DEFAULT '',
    description text NOT NULL DEFAULT '',
    images jsonb NOT NULL DEFAULT '[]'::jsonb,
    images_expire_at timestamptz,
    invite_code text,
    target_guild_id text,
    target_guild_name text,
    target_guild_icon text,
    member_count integer,
    online_count integer,
    invite_status text NOT NULL DEFAULT 'unknown',
    invite_checked_at timestamptz,
    hidden boolean NOT NULL DEFAULT false,
    posted_at timestamptz NOT NULL,
    edited_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (guild_id, message_id)
  );
  CREATE INDEX IF NOT EXISTS promo_listings_recent_idx ON promo_listings (guild_id, posted_at DESC);
  CREATE INDEX IF NOT EXISTS promo_listings_target_idx ON promo_listings (guild_id, target_guild_id);
`;

type Row = Record<string, any>;

function toListing(row: Row): PromoListing {
  const count = (value: unknown) => (value == null ? null : Number(value));
  return {
    id: Number(row.id),
    guildId: row.guild_id,
    channelId: row.channel_id,
    messageId: row.message_id,
    authorName: row.author_name ?? "",
    title: row.title ?? "",
    description: row.description ?? "",
    images: Array.isArray(row.images) ? row.images.filter((url: unknown): url is string => typeof url === "string") : [],
    imagesExpireAt: row.images_expire_at ?? null,
    inviteCode: row.invite_code ?? null,
    targetGuildId: row.target_guild_id ?? null,
    targetGuildName: row.target_guild_name ?? null,
    targetGuildIcon: row.target_guild_icon ?? null,
    memberCount: count(row.member_count),
    onlineCount: count(row.online_count),
    inviteStatus: row.invite_status === "valid" || row.invite_status === "invalid" || row.invite_status === "blocked" ? row.invite_status : "unknown",
    inviteCheckedAt: row.invite_checked_at ?? null,
    hidden: Boolean(row.hidden),
    postedAt: row.posted_at,
    editedAt: row.edited_at ?? null,
  };
}

/** Același server promovat de mai multe postări = o singură intrare pe site. */
const SERVER_KEY = "COALESCE(target_guild_id, 'm:' || message_id)";
const LIVE_STATUSES = "invite_status IN ('valid', 'unknown')";
const DEAD_STATUSES = "invite_status IN ('invalid', 'blocked')";
const VISIBLE = `hidden = false AND ${LIVE_STATUSES}`;
const SEARCH_TEXT = "concat_ws(' ', title, description, target_guild_name)";

export class PostgresPromoStore implements PromoStore {
  private schema: Promise<void> | null = null;

  ensureSchema(): Promise<void> {
    if (!this.schema) {
      this.schema = pool.query(SCHEMA_SQL).then(() => undefined).catch((error) => {
        this.schema = null;
        throw error;
      });
    }
    return this.schema;
  }

  async loadConfig(guildId: string): Promise<PromoConfig> {
    await this.ensureSchema();
    const result = await pool.query("SELECT config FROM promo_settings WHERE guild_id = $1", [guildId]);
    return normalizePromoConfig(result.rows[0]?.config);
  }

  async saveConfig(guildId: string, config: PromoConfig): Promise<PromoConfig> {
    await this.ensureSchema();
    const clean = normalizePromoConfig(config);
    await pool.query(
      `INSERT INTO promo_settings (guild_id, config) VALUES ($1, $2::jsonb)
       ON CONFLICT (guild_id) DO UPDATE SET config = EXCLUDED.config, updated_at = now()`,
      [guildId, JSON.stringify(clean)],
    );
    return clean;
  }

  async upsertListing(input: PromoListingInput): Promise<{ listing: PromoListing; created: boolean }> {
    await this.ensureSchema();
    const result = await pool.query(
      `INSERT INTO promo_listings (
         guild_id, channel_id, message_id, author_name, title, description, images, images_expire_at,
         invite_code, target_guild_id, target_guild_name, target_guild_icon, member_count, online_count,
         invite_status, invite_checked_at, hidden, posted_at, edited_at
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7::jsonb, $8,
         $9, $10, $11, $12, $13, $14,
         $15, CASE WHEN $16::boolean THEN now() END,
         COALESCE((SELECT bool_or(hidden) FROM promo_listings WHERE guild_id = $1 AND target_guild_id = $10), false),
         $17, $18
       )
       ON CONFLICT (guild_id, message_id) DO UPDATE SET
         channel_id = EXCLUDED.channel_id,
         author_name = EXCLUDED.author_name,
         title = EXCLUDED.title,
         description = EXCLUDED.description,
         images = EXCLUDED.images,
         images_expire_at = EXCLUDED.images_expire_at,
         invite_code = EXCLUDED.invite_code,
         target_guild_id = EXCLUDED.target_guild_id,
         target_guild_name = EXCLUDED.target_guild_name,
         target_guild_icon = EXCLUDED.target_guild_icon,
         member_count = EXCLUDED.member_count,
         online_count = EXCLUDED.online_count,
         invite_status = EXCLUDED.invite_status,
         invite_checked_at = COALESCE(EXCLUDED.invite_checked_at, promo_listings.invite_checked_at),
         posted_at = EXCLUDED.posted_at,
         edited_at = EXCLUDED.edited_at
       RETURNING *, (xmax = 0) AS created`,
      [
        input.guildId, input.channelId, input.messageId, input.authorName, input.title, input.description,
        JSON.stringify(input.images), input.imagesExpireAt,
        input.inviteCode, input.targetGuildId, input.targetGuildName, input.targetGuildIcon, input.memberCount, input.onlineCount,
        input.inviteStatus, input.inviteChecked, input.postedAt, input.editedAt,
      ],
    );
    const row = result.rows[0] as Row;
    return { listing: toListing(row), created: Boolean(row.created) };
  }

  async getByMessage(guildId: string, messageId: string): Promise<PromoListing | null> {
    await this.ensureSchema();
    const result = await pool.query("SELECT * FROM promo_listings WHERE guild_id = $1 AND message_id = $2", [guildId, messageId]);
    return result.rows[0] ? toListing(result.rows[0]) : null;
  }

  async deleteByMessage(guildId: string, messageId: string): Promise<number> {
    await this.ensureSchema();
    const result = await pool.query("DELETE FROM promo_listings WHERE guild_id = $1 AND message_id = $2", [guildId, messageId]);
    return result.rowCount ?? 0;
  }

  async deleteById(id: number): Promise<void> {
    await this.ensureSchema();
    await pool.query("DELETE FROM promo_listings WHERE id = $1", [id]);
  }

  async listMessageIds(guildId: string, channelId: string, since?: Date): Promise<string[]> {
    await this.ensureSchema();
    const result = await pool.query(
      "SELECT message_id FROM promo_listings WHERE guild_id = $1 AND channel_id = $2 AND ($3::timestamptz IS NULL OR posted_at >= $3)",
      [guildId, channelId, since ?? null],
    );
    return result.rows.map((row: Row) => String(row.message_id));
  }

  async listPublic(
    guildId: string,
    options: { channelIds: string[]; search?: string; sort?: PromoSort; limit: number; offset: number },
  ): Promise<{ items: PromoListing[]; total: number }> {
    if (!options.channelIds.length) return { items: [], total: 0 };
    await this.ensureSchema();
    const search = options.search?.trim() ? options.search.trim() : null;
    const order = options.sort === "members" ? "member_count DESC NULLS LAST, posted_at DESC, id DESC" : "posted_at DESC, id DESC";
    const latestPerServer = `
      SELECT DISTINCT ON (${SERVER_KEY}) *
      FROM promo_listings
      WHERE guild_id = $1 AND channel_id = ANY($2::text[]) AND ${VISIBLE}
        AND ($3::text IS NULL OR position(lower($3) in lower(${SEARCH_TEXT})) > 0)
      ORDER BY ${SERVER_KEY}, posted_at DESC, id DESC`;
    const [page, count] = await Promise.all([
      pool.query(`WITH latest AS (${latestPerServer}) SELECT * FROM latest ORDER BY ${order} LIMIT $4 OFFSET $5`, [guildId, options.channelIds, search, options.limit, options.offset]),
      pool.query(`WITH latest AS (${latestPerServer}) SELECT count(*) AS total FROM latest`, [guildId, options.channelIds, search]),
    ]);
    return { items: page.rows.map(toListing), total: Number(count.rows[0]?.total ?? 0) };
  }

  async getPublic(guildId: string, channelIds: string[], id: number): Promise<PromoListing | null> {
    if (!channelIds.length) return null;
    await this.ensureSchema();
    const result = await pool.query(
      `SELECT * FROM promo_listings WHERE id = $1 AND guild_id = $2 AND channel_id = ANY($3::text[]) AND ${VISIBLE}`,
      [id, guildId, channelIds],
    );
    return result.rows[0] ? toListing(result.rows[0]) : null;
  }

  async listAdmin(
    guildId: string,
    options: { filter: PromoAdminFilter; search?: string; limit: number; offset: number },
  ): Promise<{ items: PromoListing[]; total: number }> {
    await this.ensureSchema();
    const search = options.search?.trim() ? options.search.trim() : null;
    const filters: Record<PromoAdminFilter, string> = {
      all: "true",
      visible: VISIBLE,
      hidden: "hidden = true",
      dead: `hidden = false AND ${DEAD_STATUSES}`,
    };
    const where = `guild_id = $1 AND ${filters[options.filter]}
      AND ($2::text IS NULL OR position(lower($2) in lower(concat_ws(' ', ${SEARCH_TEXT}, author_name))) > 0)`;
    const [page, count] = await Promise.all([
      pool.query(`SELECT * FROM promo_listings WHERE ${where} ORDER BY posted_at DESC, id DESC LIMIT $3 OFFSET $4`, [guildId, search, options.limit, options.offset]),
      pool.query(`SELECT count(*) AS total FROM promo_listings WHERE ${where}`, [guildId, search]),
    ]);
    return { items: page.rows.map(toListing), total: Number(count.rows[0]?.total ?? 0) };
  }

  async setHidden(guildId: string, id: number, hidden: boolean): Promise<PromoListing | null> {
    await this.ensureSchema();
    const found = await pool.query("SELECT * FROM promo_listings WHERE id = $1 AND guild_id = $2", [id, guildId]);
    const row = found.rows[0] as Row | undefined;
    if (!row) return null;
    // Ascunderea ține de server: toate postările lui, ca să nu iasă la suprafață una mai veche.
    if (row.target_guild_id) {
      await pool.query("UPDATE promo_listings SET hidden = $3 WHERE guild_id = $1 AND target_guild_id = $2", [guildId, row.target_guild_id, hidden]);
    } else {
      await pool.query("UPDATE promo_listings SET hidden = $2 WHERE id = $1", [id, hidden]);
    }
    return { ...toListing(row), hidden };
  }

  async counts(guildId: string, channelIds: string[]): Promise<PromoCounts> {
    await this.ensureSchema();
    const result = await pool.query(
      `SELECT count(*) AS total,
              count(DISTINCT ${SERVER_KEY}) FILTER (WHERE ${VISIBLE} AND channel_id = ANY($2::text[])) AS servers,
              count(*) FILTER (WHERE hidden = true) AS hidden,
              count(*) FILTER (WHERE hidden = false AND ${DEAD_STATUSES}) AS dead
       FROM promo_listings WHERE guild_id = $1`,
      [guildId, channelIds],
    );
    const row = result.rows[0] ?? {};
    return { total: Number(row.total ?? 0), servers: Number(row.servers ?? 0), hidden: Number(row.hidden ?? 0), dead: Number(row.dead ?? 0) };
  }

  async dueForRevalidation(limit: number, liveBefore: Date, deadBefore: Date): Promise<PromoListing[]> {
    await this.ensureSchema();
    const result = await pool.query(
      `SELECT * FROM promo_listings
       WHERE invite_code IS NOT NULL AND hidden = false
         AND ((${LIVE_STATUSES} AND (invite_checked_at IS NULL OR invite_checked_at < $1))
           OR (${DEAD_STATUSES} AND (invite_checked_at IS NULL OR invite_checked_at < $2)))
       ORDER BY invite_checked_at ASC NULLS FIRST, id ASC
       LIMIT $3`,
      [liveBefore, deadBefore, limit],
    );
    return result.rows.map(toListing);
  }

  async listWithInvites(guildId: string): Promise<PromoListing[]> {
    await this.ensureSchema();
    const result = await pool.query(
      "SELECT * FROM promo_listings WHERE guild_id = $1 AND invite_code IS NOT NULL ORDER BY id ASC LIMIT 5000",
      [guildId],
    );
    return result.rows.map(toListing);
  }

  async updateInviteInfo(id: number, info: InviteInfoUpdate): Promise<void> {
    await this.ensureSchema();
    // Un răspuns „necunoscut” (Discord n-a răspuns) nu șterge ce știam despre server.
    const known = info.status === "valid";
    await pool.query(
      `UPDATE promo_listings SET
         invite_status = $2,
         invite_checked_at = now(),
         target_guild_id = CASE WHEN $3::boolean THEN $4 ELSE target_guild_id END,
         target_guild_name = CASE WHEN $3::boolean THEN $5 ELSE target_guild_name END,
         target_guild_icon = CASE WHEN $3::boolean THEN $6 ELSE target_guild_icon END,
         member_count = CASE WHEN $3::boolean THEN $7 ELSE member_count END,
         online_count = CASE WHEN $3::boolean THEN $8 ELSE online_count END
       WHERE id = $1`,
      [
        id, info.status, known,
        info.targetGuildId ?? null, info.targetGuildName ?? null, info.targetGuildIcon ?? null,
        info.memberCount ?? null, info.onlineCount ?? null,
      ],
    );
  }

  async dueForImageRefresh(limit: number, expiringBefore: Date): Promise<PromoListing[]> {
    await this.ensureSchema();
    const result = await pool.query(
      `SELECT * FROM promo_listings
       WHERE ${VISIBLE} AND images_expire_at IS NOT NULL AND images_expire_at < $1 AND jsonb_array_length(images) > 0
       ORDER BY images_expire_at ASC
       LIMIT $2`,
      [expiringBefore, limit],
    );
    return result.rows.map(toListing);
  }

  async updateImages(id: number, images: string[], expiresAt: Date | null): Promise<void> {
    await this.ensureSchema();
    await pool.query("UPDATE promo_listings SET images = $2::jsonb, images_expire_at = $3 WHERE id = $1", [id, JSON.stringify(images), expiresAt]);
  }
}

export const promoStore: PromoStore = new PostgresPromoStore();
