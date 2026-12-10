/**
 * Directorul de servere în baza de date: categorii editabile și serverele
 * trimise de vizitatori, care ajung pe site doar după aprobarea staff-ului.
 *
 * Tabelele se creează la prima folosire (CREATE TABLE IF NOT EXISTS), ca la
 * promovare, fără să atingă schema Drizzle a jocului.
 */
import { createHash } from "node:crypto";
import { pool } from "@workspace/db";

export type DirStatus = "pending" | "approved" | "rejected";
export type DirInviteStatus = "valid" | "invalid" | "unknown";

export interface DirCategory { slug: string; name: string; position: number; count: number }

export interface DirServer {
  submittedBy?: string | null;
  id: number;
  guildId: string;
  inviteCode: string;
  name: string;
  iconUrl: string | null;
  description: string;
  categorySlug: string | null;
  tags: string[];
  website: string | null;
  memberCount: number | null;
  onlineCount: number | null;
  status: DirStatus;
  rejectReason: string | null;
  featured: boolean;
  inviteStatus: DirInviteStatus;
  submittedAt: string;
  publishedAt: string | null;
  reviewedAt: string | null;
}

export interface DirServerInput {
  guildId: string;
  inviteCode: string;
  name: string;
  iconUrl: string | null;
  description: string;
  categorySlug: string;
  tags: string[];
  website: string | null;
  memberCount: number | null;
  onlineCount: number | null;
  submittedBy: string;
}

export interface PublicQuery { q?: string; category?: string; tag?: string; sort: "recent" | "members" | "featured"; page: number; pageSize: number }
export interface AdminQuery { status: DirStatus | "all"; q?: string; page: number; pageSize: number }
export interface ServerPatch { description?: string; categorySlug?: string | null; tags?: string[]; website?: string | null; featured?: boolean }

export type ReportReason = "invalid_link" | "inactive" | "inappropriate" | "spam" | "scam" | "misleading";
export const REPORT_REASONS: readonly ReportReason[] = ["invalid_link", "inactive", "inappropriate", "spam", "scam", "misleading"];
export type ReportStatus = "open" | "resolved" | "dismissed";
export interface DirReport {
  id: number; serverId: number; serverName: string; reason: ReportReason; details: string | null;
  status: ReportStatus; createdAt: string; resolvedAt: string | null;
}

export interface DirReview {
  id: number; serverId: number; userId: string; userName: string; userAvatar: string | null;
  stars: number; body: string | null; hidden: boolean; reportCount: number; createdAt: string; updatedAt: string;
}
export interface RatingSummary { average: number; count: number; distribution: [number, number, number, number, number] }
export interface ReviewAuthor { userId: string; name: string; avatar: string | null }

export interface DirNotification { id: number; kind: "approved" | "rejected" | "review" | "promotion" | "removed"; title: string; text: string; serverId: number | null; read: boolean; createdAt: string }

export type PromoPlan = "premium" | "featured";
export interface DirPromotion {
  id: number; serverId: number; serverName: string; plan: PromoPlan; startsAt: string; endsAt: string;
  note: string | null; grantedBy: string; cancelledAt: string | null; active: boolean;
}

export interface DirectoryStore {
  grantPromotion(input: { serverId: number; plan: PromoPlan; days: number; note: string | null; grantedBy: string }): Promise<DirPromotion | null>;
  cancelPromotion(id: number): Promise<DirPromotion | null>;
  listPromotions(): Promise<DirPromotion[]>;
  activePlans(serverIds: number[]): Promise<Map<number, { plan: PromoPlan; endsAt: string }>>;
  /** Promoțiile expirate despre care nu s-a anunțat încă; le marchează și le întoarce. */
  takeExpiredPromotions(): Promise<Array<{ id: number; serverId: number; serverName: string; plan: PromoPlan; submittedBy: string | null }>>;
  addNotification(input: { userId: string; kind: DirNotification["kind"]; title: string; text: string; serverId: number | null }): Promise<void>;
  listNotifications(userId: string): Promise<{ items: DirNotification[]; unread: number }>;
  markNotificationsRead(userId: string): Promise<void>;
  /** null: serverul nu e aprobat. */
  upsertReview(serverId: number, author: ReviewAuthor, stars: number, body: string | null): Promise<DirReview | null>;
  deleteReview(serverId: number, userId: string): Promise<boolean>;
  listReviews(serverId: number, page: number, pageSize: number): Promise<{ summary: RatingSummary; items: DirReview[]; total: number }>;
  myReview(serverId: number, userId: string): Promise<DirReview | null>;
  ratingsFor(serverIds: number[]): Promise<Map<number, { average: number; count: number }>>;
  /** created=false: ai raportat deja. null: recenzia nu există. */
  reportReview(reviewId: number, userId: string): Promise<{ created: boolean } | null>;
  listReportedReviews(): Promise<Array<DirReview & { serverName: string }>>;
  setReviewHidden(reviewId: number, hidden: boolean): Promise<(DirReview & { serverName: string }) | null>;
  isOwnServer(serverId: number, userId: string): Promise<boolean>;
  listByUser(userId: string): Promise<DirServer[]>;
  /** null: serverul nu e aprobat. */
  setFavorite(userId: string, serverId: number, on: boolean): Promise<{ favorite: boolean } | null>;
  listFavorites(userId: string): Promise<DirServer[]>;
  favoriteIds(userId: string): Promise<number[]>;
  /** created=false: același vizitator a raportat deja serverul pentru motivul ăsta și raportul e încă deschis. */
  addReport(input: { serverId: number; reason: ReportReason; details: string | null; reporterKey: string }): Promise<{ created: boolean } | null>;
  listReports(query: { status: ReportStatus | "all"; page: number; pageSize: number }): Promise<{ total: number; open: number; items: DirReport[] }>;
  resolveReport(id: number, status: "resolved" | "dismissed", reviewer: string): Promise<DirReport | null>;
  listCategories(options?: { withCounts?: boolean }): Promise<DirCategory[]>;
  saveCategory(input: { slug: string; name: string; position?: number }): Promise<void>;
  deleteCategory(slug: string): Promise<boolean>;
  categorySlugs(): Promise<Set<string>>;
  /** created=false: serverul era deja în listă (în așteptare sau aprobat). */
  submit(input: DirServerInput): Promise<{ created: boolean; status: DirStatus }>;
  listPublic(query: PublicQuery): Promise<{ total: number; items: DirServer[] }>;
  getPublic(id: number): Promise<DirServer | null>;
  listAdmin(query: AdminQuery): Promise<{ total: number; items: DirServer[]; counts: Record<DirStatus, number> }>;
  getById(id: number): Promise<DirServer | null>;
  review(id: number, status: DirStatus, reviewer: string, reason: string | null): Promise<DirServer | null>;
  patch(id: number, patch: ServerPatch): Promise<DirServer | null>;
  setInviteStatus(id: number, status: DirInviteStatus, counts?: { memberCount: number | null; onlineCount: number | null }): Promise<void>;
  dueForRevalidation(limit: number, olderThanMs: number): Promise<Array<{ id: number; inviteCode: string }>>;
  /** Șterge definitiv un server cu invitația moartă; întoarce numele și cine l-a trimis. */
  removeDead(id: number): Promise<{ name: string; submittedBy: string | null } | null>;
}

export const DEFAULT_CATEGORIES: ReadonlyArray<readonly [string, string]> = [
  ["gaming", "Gaming"], ["roleplay", "Roleplay"], ["social", "Social"], ["anime", "Anime"],
  ["comunitati-romanesti", "Comunități românești"], ["minecraft", "Minecraft"], ["gta", "GTA"],
  ["valorant", "Valorant"], ["counter-strike", "Counter-Strike"], ["music", "Music"],
  ["technology", "Technology"], ["education", "Education"], ["entertainment", "Entertainment"],
];

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS dir_categories (
  slug TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS dir_servers (
  id BIGSERIAL PRIMARY KEY,
  guild_id TEXT NOT NULL UNIQUE,
  invite_code TEXT NOT NULL,
  name TEXT NOT NULL,
  icon_url TEXT,
  description TEXT NOT NULL,
  category_slug TEXT,
  tags TEXT[] NOT NULL DEFAULT '{}',
  website TEXT,
  member_count INTEGER,
  online_count INTEGER,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  reject_reason TEXT,
  featured BOOLEAN NOT NULL DEFAULT false,
  invite_status TEXT NOT NULL DEFAULT 'valid' CHECK (invite_status IN ('valid','invalid','unknown')),
  invite_checked_at TIMESTAMPTZ,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ,
  reviewed_at TIMESTAMPTZ,
  reviewed_by TEXT
);
CREATE TABLE IF NOT EXISTS dir_reports (
  id BIGSERIAL PRIMARY KEY,
  server_id BIGINT NOT NULL REFERENCES dir_servers(id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (reason IN ('invalid_link','inactive','inappropriate','spam','scam','misleading')),
  details TEXT,
  reporter_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','dismissed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ,
  resolved_by TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS dir_reports_once_idx ON dir_reports (server_id, reporter_hash, reason) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS dir_reports_status_idx ON dir_reports (status, created_at DESC);
ALTER TABLE dir_servers ADD COLUMN IF NOT EXISTS submitted_by TEXT;
CREATE INDEX IF NOT EXISTS dir_servers_user_idx ON dir_servers (submitted_by);
CREATE TABLE IF NOT EXISTS dir_favorites (
  user_id TEXT NOT NULL,
  server_id BIGINT NOT NULL REFERENCES dir_servers(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, server_id)
);
CREATE TABLE IF NOT EXISTS dir_reviews (
  id BIGSERIAL PRIMARY KEY,
  server_id BIGINT NOT NULL REFERENCES dir_servers(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  user_name TEXT NOT NULL,
  user_avatar TEXT,
  stars SMALLINT NOT NULL CHECK (stars BETWEEN 1 AND 5),
  body TEXT,
  hidden BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (server_id, user_id)
);
CREATE TABLE IF NOT EXISTS dir_review_reports (
  review_id BIGINT NOT NULL REFERENCES dir_reviews(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (review_id, user_id)
);
CREATE TABLE IF NOT EXISTS dir_notifications (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  server_id BIGINT,
  is_read BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS dir_notifications_user_idx ON dir_notifications (user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS dir_promotions (
  id BIGSERIAL PRIMARY KEY,
  server_id BIGINT NOT NULL REFERENCES dir_servers(id) ON DELETE CASCADE,
  plan TEXT NOT NULL CHECK (plan IN ('premium','featured')),
  starts_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ends_at TIMESTAMPTZ NOT NULL,
  note TEXT,
  granted_by TEXT NOT NULL,
  cancelled_at TIMESTAMPTZ,
  expiry_notified BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS dir_promotions_active_idx ON dir_promotions (server_id, ends_at) WHERE cancelled_at IS NULL;
CREATE INDEX IF NOT EXISTS dir_servers_status_idx ON dir_servers (status, published_at DESC);
CREATE INDEX IF NOT EXISTS dir_servers_category_idx ON dir_servers (category_slug) WHERE status = 'approved';
`;

const COLUMNS = `id, submitted_by, guild_id, invite_code, name, icon_url, description, category_slug, tags, website, member_count, online_count,
  status, reject_reason, featured, invite_status, submitted_at, published_at, reviewed_at`;

type Row = Record<string, unknown>;
const iso = (value: unknown) => (value instanceof Date ? value.toISOString() : typeof value === "string" ? new Date(value).toISOString() : null);
const num = (value: unknown) => (value == null ? null : Number(value));

function toServer(row: Row): DirServer {
  return {
    id: Number(row.id), submittedBy: (row.submitted_by as string | null) ?? null, guildId: String(row.guild_id), inviteCode: String(row.invite_code), name: String(row.name),
    iconUrl: (row.icon_url as string | null) ?? null, description: String(row.description),
    categorySlug: (row.category_slug as string | null) ?? null, tags: (row.tags as string[]) ?? [],
    website: (row.website as string | null) ?? null, memberCount: num(row.member_count), onlineCount: num(row.online_count),
    status: row.status as DirStatus, rejectReason: (row.reject_reason as string | null) ?? null, featured: row.featured === true,
    inviteStatus: row.invite_status as DirInviteStatus, submittedAt: iso(row.submitted_at)!, publishedAt: iso(row.published_at), reviewedAt: iso(row.reviewed_at),
  };
}

const PROMO_SELECT = `p.id, p.server_id, s.name AS server_name, p.plan, p.starts_at, p.ends_at, p.note, p.granted_by, p.cancelled_at,
  (p.cancelled_at IS NULL AND p.ends_at > now() AND p.starts_at <= now()) AS active`;
function toPromotion(row: Row): DirPromotion {
  return {
    id: Number(row.id), serverId: Number(row.server_id), serverName: String(row.server_name), plan: row.plan as PromoPlan,
    startsAt: iso(row.starts_at)!, endsAt: iso(row.ends_at)!, note: (row.note as string | null) ?? null, grantedBy: String(row.granted_by),
    cancelledAt: iso(row.cancelled_at), active: row.active === true,
  };
}

function toReview(row: Row): DirReview {
  return {
    id: Number(row.id), serverId: Number(row.server_id), userId: String(row.user_id), userName: String(row.user_name), userAvatar: (row.user_avatar as string | null) ?? null,
    stars: Number(row.stars), body: (row.body as string | null) ?? null, hidden: Boolean(row.hidden), reportCount: Number(row.report_count ?? 0),
    createdAt: iso(row.created_at)!, updatedAt: iso(row.updated_at)!,
  };
}
const REVIEW_SELECT = `r.id, r.server_id, r.user_id, r.user_name, r.user_avatar, r.stars, r.body, r.hidden, r.created_at, r.updated_at,
  (SELECT count(*) FROM dir_review_reports x WHERE x.review_id = r.id) AS report_count`;

function toReport(row: Row): DirReport {
  return {
    id: Number(row.id), serverId: Number(row.server_id), serverName: String(row.server_name), reason: row.reason as ReportReason,
    details: (row.details as string | null) ?? null, status: row.status as ReportStatus, createdAt: iso(row.created_at)!, resolvedAt: iso(row.resolved_at),
  };
}

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (char) => `\\${char}`);

export class PostgresDirectoryStore implements DirectoryStore {
  private schema: Promise<void> | null = null;

  ensureSchema(): Promise<void> {
    if (!this.schema) {
      this.schema = (async () => {
        await pool.query(SCHEMA_SQL);
        const values = DEFAULT_CATEGORIES.map((_, index) => `($${index * 2 + 1}, $${index * 2 + 2}, ${index})`).join(", ");
        // Categoriile de pornire se pun o singură dată, doar într-un tabel gol: ce șterge staff-ul nu revine.
        await pool.query(
          `INSERT INTO dir_categories (slug, name, position) SELECT * FROM (VALUES ${values}) AS v(slug, name, position)
           WHERE NOT EXISTS (SELECT 1 FROM dir_categories) ON CONFLICT DO NOTHING`,
          DEFAULT_CATEGORIES.flat(),
        );
      })().catch((error) => { this.schema = null; throw error; });
    }
    return this.schema;
  }

  async addReport(input: { serverId: number; reason: ReportReason; details: string | null; reporterKey: string }) {
    await this.ensureSchema();
    const hash = createHash("sha256").update(input.reporterKey).digest("hex");
    const { rows } = await pool.query(
      `INSERT INTO dir_reports (server_id, reason, details, reporter_hash)
       SELECT id, $2, $3, $4 FROM dir_servers WHERE id = $1 AND status = 'approved'
       ON CONFLICT DO NOTHING RETURNING id`,
      [input.serverId, input.reason, input.details, hash],
    );
    if (rows.length) return { created: true };
    const exists = await pool.query(`SELECT 1 FROM dir_servers WHERE id = $1 AND status = 'approved'`, [input.serverId]);
    return exists.rows.length ? { created: false } : null;
  }

  async listReports(query: { status: ReportStatus | "all"; page: number; pageSize: number }) {
    await this.ensureSchema();
    const where = query.status === "all" ? "" : "WHERE r.status = $1";
    const params = query.status === "all" ? [] : [query.status];
    const total = await pool.query(`SELECT count(*)::int AS n FROM dir_reports r ${where}`, params);
    const open = await pool.query(`SELECT count(*)::int AS n FROM dir_reports WHERE status = 'open'`);
    const { rows } = await pool.query(
      `SELECT r.id, r.server_id, s.name AS server_name, r.reason, r.details, r.status, r.created_at, r.resolved_at
       FROM dir_reports r JOIN dir_servers s ON s.id = r.server_id ${where}
       ORDER BY r.created_at DESC LIMIT ${Number(query.pageSize)} OFFSET ${(Number(query.page) - 1) * Number(query.pageSize)}`,
      params,
    );
    return { total: Number(total.rows[0].n), open: Number(open.rows[0].n), items: rows.map(toReport) };
  }

  async resolveReport(id: number, status: "resolved" | "dismissed", reviewer: string) {
    await this.ensureSchema();
    const { rows } = await pool.query(
      `WITH u AS (UPDATE dir_reports SET status = $2, resolved_at = now(), resolved_by = $3 WHERE id = $1 RETURNING *)
       SELECT u.id, u.server_id, s.name AS server_name, u.reason, u.details, u.status, u.created_at, u.resolved_at
       FROM u JOIN dir_servers s ON s.id = u.server_id`,
      [id, status, reviewer],
    );
    return rows[0] ? toReport(rows[0]) : null;
  }

  async listByUser(userId: string) {
    await this.ensureSchema();
    const { rows } = await pool.query(`SELECT ${COLUMNS} FROM dir_servers WHERE submitted_by = $1 ORDER BY submitted_at DESC LIMIT 50`, [userId]);
    return rows.map(toServer);
  }

  async setFavorite(userId: string, serverId: number, on: boolean) {
    await this.ensureSchema();
    const exists = await pool.query(`SELECT 1 FROM dir_servers WHERE id = $1 AND status = 'approved'`, [serverId]);
    if (!exists.rows.length) return null;
    if (on) await pool.query(`INSERT INTO dir_favorites (user_id, server_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [userId, serverId]);
    else await pool.query(`DELETE FROM dir_favorites WHERE user_id = $1 AND server_id = $2`, [userId, serverId]);
    return { favorite: on };
  }

  async listFavorites(userId: string) {
    await this.ensureSchema();
    const { rows } = await pool.query(
      `SELECT ${COLUMNS.split(",").map((c) => `s.${c.trim()}`).join(", ")} FROM dir_favorites f JOIN dir_servers s ON s.id = f.server_id
       WHERE f.user_id = $1 AND s.status = 'approved' AND s.invite_status <> 'invalid' ORDER BY f.created_at DESC LIMIT 200`,
      [userId],
    );
    return rows.map(toServer);
  }

  async favoriteIds(userId: string) {
    await this.ensureSchema();
    const { rows } = await pool.query(`SELECT server_id FROM dir_favorites WHERE user_id = $1`, [userId]);
    return rows.map((row) => Number(row.server_id));
  }

  async addNotification(input: { userId: string; kind: DirNotification["kind"]; title: string; text: string; serverId: number | null }) {
    await this.ensureSchema();
    await pool.query(`INSERT INTO dir_notifications (user_id, kind, title, body, server_id) VALUES ($1,$2,$3,$4,$5)`, [input.userId, input.kind, input.title, input.text, input.serverId]);
    await pool.query(`DELETE FROM dir_notifications WHERE user_id = $1 AND id NOT IN (SELECT id FROM dir_notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50)`, [input.userId]);
  }

  async listNotifications(userId: string) {
    await this.ensureSchema();
    const { rows } = await pool.query(`SELECT id, kind, title, body, server_id, is_read, created_at FROM dir_notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`, [userId]);
    const items = rows.map((row): DirNotification => ({ id: Number(row.id), kind: row.kind as DirNotification["kind"], title: String(row.title), text: String(row.body), serverId: row.server_id == null ? null : Number(row.server_id), read: Boolean(row.is_read), createdAt: iso(row.created_at)! }));
    return { items, unread: items.filter((item) => !item.read).length };
  }

  async markNotificationsRead(userId: string) {
    await this.ensureSchema();
    await pool.query(`UPDATE dir_notifications SET is_read = true WHERE user_id = $1 AND NOT is_read`, [userId]);
  }

  async grantPromotion(input: { serverId: number; plan: PromoPlan; days: number; note: string | null; grantedBy: string }) {
    await this.ensureSchema();
    const { rows } = await pool.query(
      `WITH ins AS (
         INSERT INTO dir_promotions (server_id, plan, ends_at, note, granted_by)
         SELECT id, $2, now() + ($3 || ' days')::interval, $4, $5 FROM dir_servers WHERE id = $1 AND status = 'approved'
         RETURNING *)
       SELECT ${PROMO_SELECT} FROM ins p JOIN dir_servers s ON s.id = p.server_id`,
      [input.serverId, input.plan, String(input.days), input.note, input.grantedBy],
    );
    return rows[0] ? toPromotion(rows[0]) : null;
  }

  async cancelPromotion(id: number) {
    await this.ensureSchema();
    const { rows } = await pool.query(
      `WITH u AS (UPDATE dir_promotions SET cancelled_at = now() WHERE id = $1 AND cancelled_at IS NULL RETURNING *)
       SELECT ${PROMO_SELECT} FROM u p JOIN dir_servers s ON s.id = p.server_id`,
      [id],
    );
    return rows[0] ? toPromotion(rows[0]) : null;
  }

  async listPromotions() {
    await this.ensureSchema();
    const { rows } = await pool.query(`SELECT ${PROMO_SELECT} FROM dir_promotions p JOIN dir_servers s ON s.id = p.server_id ORDER BY active DESC, p.created_at DESC LIMIT 200`);
    return rows.map(toPromotion);
  }

  async activePlans(serverIds: number[]) {
    await this.ensureSchema();
    const out = new Map<number, { plan: PromoPlan; endsAt: string }>();
    if (!serverIds.length) return out;
    const { rows } = await pool.query(
      `SELECT DISTINCT ON (server_id) server_id, plan, ends_at FROM dir_promotions
       WHERE server_id = ANY($1::bigint[]) AND cancelled_at IS NULL AND starts_at <= now() AND ends_at > now()
       ORDER BY server_id, (plan = 'featured') DESC, ends_at DESC`,
      [serverIds],
    );
    for (const row of rows) out.set(Number(row.server_id), { plan: row.plan as PromoPlan, endsAt: iso(row.ends_at)! });
    return out;
  }

  async takeExpiredPromotions() {
    await this.ensureSchema();
    const { rows } = await pool.query(
      `WITH u AS (UPDATE dir_promotions SET expiry_notified = true WHERE NOT expiry_notified AND cancelled_at IS NULL AND ends_at <= now() RETURNING id, server_id, plan)
       SELECT u.id, u.server_id, u.plan, s.name, s.submitted_by FROM u JOIN dir_servers s ON s.id = u.server_id`,
    );
    return rows.map((row) => ({ id: Number(row.id), serverId: Number(row.server_id), serverName: String(row.name), plan: row.plan as PromoPlan, submittedBy: (row.submitted_by as string | null) ?? null }));
  }

  async isOwnServer(serverId: number, userId: string) {
    await this.ensureSchema();
    const { rows } = await pool.query(`SELECT 1 FROM dir_servers WHERE id = $1 AND submitted_by = $2`, [serverId, userId]);
    return rows.length > 0;
  }

  async upsertReview(serverId: number, author: ReviewAuthor, stars: number, body: string | null) {
    await this.ensureSchema();
    const { rows } = await pool.query(
      `WITH up AS (
         INSERT INTO dir_reviews (server_id, user_id, user_name, user_avatar, stars, body)
         SELECT id, $2, $3, $4, $5, $6 FROM dir_servers WHERE id = $1 AND status = 'approved'
         ON CONFLICT (server_id, user_id) DO UPDATE SET user_name = EXCLUDED.user_name, user_avatar = EXCLUDED.user_avatar,
           stars = EXCLUDED.stars, body = EXCLUDED.body, updated_at = now()
         RETURNING *)
       SELECT ${REVIEW_SELECT} FROM up r`,
      [serverId, author.userId, author.name, author.avatar, stars, body],
    );
    return rows[0] ? toReview(rows[0]) : null;
  }

  async deleteReview(serverId: number, userId: string) {
    await this.ensureSchema();
    const { rowCount } = await pool.query(`DELETE FROM dir_reviews WHERE server_id = $1 AND user_id = $2`, [serverId, userId]);
    return (rowCount ?? 0) > 0;
  }

  async myReview(serverId: number, userId: string) {
    await this.ensureSchema();
    const { rows } = await pool.query(`SELECT ${REVIEW_SELECT} FROM dir_reviews r WHERE r.server_id = $1 AND r.user_id = $2`, [serverId, userId]);
    return rows[0] ? toReview(rows[0]) : null;
  }

  async listReviews(serverId: number, page: number, pageSize: number) {
    await this.ensureSchema();
    const dist = await pool.query(`SELECT stars, count(*)::int AS n FROM dir_reviews WHERE server_id = $1 AND NOT hidden GROUP BY stars`, [serverId]);
    const distribution: [number, number, number, number, number] = [0, 0, 0, 0, 0];
    let sum = 0; let count = 0;
    for (const row of dist.rows) { distribution[Number(row.stars) - 1] = Number(row.n); sum += Number(row.stars) * Number(row.n); count += Number(row.n); }
    const { rows } = await pool.query(
      `SELECT ${REVIEW_SELECT} FROM dir_reviews r WHERE r.server_id = $1 AND NOT r.hidden AND r.body IS NOT NULL
       ORDER BY r.updated_at DESC LIMIT ${Number(pageSize)} OFFSET ${(Number(page) - 1) * Number(pageSize)}`,
      [serverId],
    );
    return { summary: { average: count ? Math.round((sum / count) * 10) / 10 : 0, count, distribution }, items: rows.map(toReview), total: count };
  }

  async ratingsFor(serverIds: number[]) {
    await this.ensureSchema();
    const out = new Map<number, { average: number; count: number }>();
    if (!serverIds.length) return out;
    const { rows } = await pool.query(
      `SELECT server_id, round(avg(stars)::numeric, 1) AS avg, count(*)::int AS n FROM dir_reviews WHERE server_id = ANY($1::bigint[]) AND NOT hidden GROUP BY server_id`,
      [serverIds],
    );
    for (const row of rows) out.set(Number(row.server_id), { average: Number(row.avg), count: Number(row.n) });
    return out;
  }

  async reportReview(reviewId: number, userId: string) {
    await this.ensureSchema();
    const exists = await pool.query(`SELECT user_id FROM dir_reviews WHERE id = $1 AND NOT hidden`, [reviewId]);
    if (!exists.rows.length) return null;
    if (exists.rows[0].user_id === userId) return { created: false };
    const { rowCount } = await pool.query(`INSERT INTO dir_review_reports (review_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [reviewId, userId]);
    return { created: (rowCount ?? 0) > 0 };
  }

  async listReportedReviews() {
    await this.ensureSchema();
    const { rows } = await pool.query(
      `SELECT ${REVIEW_SELECT}, s.name AS server_name FROM dir_reviews r JOIN dir_servers s ON s.id = r.server_id
       WHERE EXISTS (SELECT 1 FROM dir_review_reports x WHERE x.review_id = r.id) ORDER BY r.hidden ASC, r.updated_at DESC LIMIT 100`,
    );
    return rows.map((row) => ({ ...toReview(row), serverName: String(row.server_name) }));
  }

  async setReviewHidden(reviewId: number, hidden: boolean) {
    await this.ensureSchema();
    const { rows } = await pool.query(
      `WITH u AS (UPDATE dir_reviews SET hidden = $2 WHERE id = $1 RETURNING *)
       SELECT ${REVIEW_SELECT}, s.name AS server_name FROM u r JOIN dir_servers s ON s.id = r.server_id`,
      [reviewId, hidden],
    );
    return rows[0] ? { ...toReview(rows[0]), serverName: String(rows[0].server_name) } : null;
  }

  async listCategories(options?: { withCounts?: boolean }): Promise<DirCategory[]> {
    await this.ensureSchema();
    const { rows } = await pool.query(
      `SELECT c.slug, c.name, c.position,
              ${options?.withCounts ? "COALESCE(n.count, 0)" : "0"} AS count
         FROM dir_categories c
         ${options?.withCounts ? `LEFT JOIN (SELECT category_slug, COUNT(*)::int AS count FROM dir_servers
            WHERE status = 'approved' AND invite_status <> 'invalid' GROUP BY category_slug) n ON n.category_slug = c.slug` : ""}
        ORDER BY c.position, c.name`,
    );
    return rows.map((row) => ({ slug: row.slug, name: row.name, position: Number(row.position), count: Number(row.count) }));
  }

  async saveCategory(input: { slug: string; name: string; position?: number }): Promise<void> {
    await this.ensureSchema();
    await pool.query(
      `INSERT INTO dir_categories (slug, name, position)
       VALUES ($1, $2, COALESCE($3, (SELECT COALESCE(MAX(position), -1) + 1 FROM dir_categories)))
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, position = COALESCE($3, dir_categories.position)`,
      [input.slug, input.name, input.position ?? null],
    );
  }

  async deleteCategory(slug: string): Promise<boolean> {
    await this.ensureSchema();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("UPDATE dir_servers SET category_slug = NULL WHERE category_slug = $1", [slug]);
      const { rowCount } = await client.query("DELETE FROM dir_categories WHERE slug = $1", [slug]);
      await client.query("COMMIT");
      return (rowCount ?? 0) > 0;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async categorySlugs(): Promise<Set<string>> {
    return new Set((await this.listCategories()).map((category) => category.slug));
  }

  async submit(input: DirServerInput): Promise<{ created: boolean; status: DirStatus }> {
    await this.ensureSchema();
    const { rows } = await pool.query(
      `WITH prev AS (SELECT status FROM dir_servers WHERE guild_id = $1)
       INSERT INTO dir_servers (guild_id, invite_code, name, icon_url, description, category_slug, tags, website, member_count, online_count, submitted_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (guild_id) DO UPDATE SET
         -- un server respins poate fi retrimis; unul în așteptare sau aprobat rămâne cum e
         invite_code = CASE WHEN dir_servers.status = 'rejected' THEN EXCLUDED.invite_code ELSE dir_servers.invite_code END,
         name = CASE WHEN dir_servers.status = 'rejected' THEN EXCLUDED.name ELSE dir_servers.name END,
         icon_url = CASE WHEN dir_servers.status = 'rejected' THEN EXCLUDED.icon_url ELSE dir_servers.icon_url END,
         description = CASE WHEN dir_servers.status = 'rejected' THEN EXCLUDED.description ELSE dir_servers.description END,
         category_slug = CASE WHEN dir_servers.status = 'rejected' THEN EXCLUDED.category_slug ELSE dir_servers.category_slug END,
         tags = CASE WHEN dir_servers.status = 'rejected' THEN EXCLUDED.tags ELSE dir_servers.tags END,
         website = CASE WHEN dir_servers.status = 'rejected' THEN EXCLUDED.website ELSE dir_servers.website END,
         member_count = EXCLUDED.member_count, online_count = EXCLUDED.online_count,
         status = CASE WHEN dir_servers.status = 'rejected' THEN 'pending' ELSE dir_servers.status END,
         reject_reason = CASE WHEN dir_servers.status = 'rejected' THEN NULL ELSE dir_servers.reject_reason END,
         submitted_by = CASE WHEN dir_servers.status = 'rejected' THEN EXCLUDED.submitted_by ELSE dir_servers.submitted_by END,
         submitted_at = CASE WHEN dir_servers.status = 'rejected' THEN now() ELSE dir_servers.submitted_at END
       RETURNING status, (SELECT status FROM prev) AS prev_status`,
      [input.guildId, input.inviteCode, input.name, input.iconUrl, input.description, input.categorySlug, input.tags, input.website, input.memberCount, input.onlineCount, input.submittedBy],
    );
    const row = rows[0]!;
    // Nou sau retrimis după respingere = o cerere nouă pentru staff; în așteptare sau aprobat = deja în listă.
    return { created: row.prev_status == null || row.prev_status === "rejected", status: row.status as DirStatus };
  }

  async listPublic(query: PublicQuery): Promise<{ total: number; items: DirServer[] }> {
    await this.ensureSchema();
    const where = ["status = 'approved'", "invite_status <> 'invalid'"];
    const params: unknown[] = [];
    if (query.q) { params.push(`%${escapeLike(query.q)}%`); where.push(`(name ILIKE $${params.length} OR description ILIKE $${params.length} OR EXISTS (SELECT 1 FROM unnest(tags) t WHERE t ILIKE $${params.length}))`); }
    if (query.category) { params.push(query.category); where.push(`category_slug = $${params.length}`); }
    if (query.tag) { params.push(query.tag); where.push(`$${params.length} = ANY(tags)`); }
    const order = query.sort === "members" ? "member_count DESC NULLS LAST, id DESC"
      : query.sort === "featured" ? "featured DESC, EXISTS (SELECT 1 FROM dir_promotions p WHERE p.server_id = dir_servers.id AND p.cancelled_at IS NULL AND p.starts_at <= now() AND p.ends_at > now()) DESC, published_at DESC, id DESC" : "published_at DESC, id DESC";
    const clause = where.join(" AND ");
    const total = Number((await pool.query(`SELECT COUNT(*) FROM dir_servers WHERE ${clause}`, params)).rows[0]!.count);
    params.push(query.pageSize, (query.page - 1) * query.pageSize);
    const { rows } = await pool.query(
      `SELECT ${COLUMNS} FROM dir_servers WHERE ${clause} ORDER BY ${order} LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
    return { total, items: rows.map(toServer) };
  }

  async getPublic(id: number): Promise<DirServer | null> {
    await this.ensureSchema();
    const { rows } = await pool.query(`SELECT ${COLUMNS} FROM dir_servers WHERE id = $1 AND status = 'approved' AND invite_status <> 'invalid'`, [id]);
    return rows[0] ? toServer(rows[0]) : null;
  }

  async listAdmin(query: AdminQuery) {
    await this.ensureSchema();
    const where: string[] = [];
    const params: unknown[] = [];
    if (query.status !== "all") { params.push(query.status); where.push(`status = $${params.length}`); }
    if (query.q) { params.push(`%${escapeLike(query.q)}%`); where.push(`(name ILIKE $${params.length} OR description ILIKE $${params.length})`); }
    const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const total = Number((await pool.query(`SELECT COUNT(*) FROM dir_servers ${clause}`, params)).rows[0]!.count);
    const countRows = (await pool.query("SELECT status, COUNT(*)::int AS n FROM dir_servers GROUP BY status")).rows;
    const counts: Record<DirStatus, number> = { pending: 0, approved: 0, rejected: 0 };
    for (const row of countRows) counts[row.status as DirStatus] = Number(row.n);
    params.push(query.pageSize, (query.page - 1) * query.pageSize);
    const { rows } = await pool.query(
      `SELECT ${COLUMNS} FROM dir_servers ${clause} ORDER BY (status = 'pending') DESC, submitted_at DESC, id DESC LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
    return { total, items: rows.map(toServer), counts };
  }

  async getById(id: number): Promise<DirServer | null> {
    await this.ensureSchema();
    const { rows } = await pool.query(`SELECT ${COLUMNS} FROM dir_servers WHERE id = $1`, [id]);
    return rows[0] ? toServer(rows[0]) : null;
  }

  async review(id: number, status: DirStatus, reviewer: string, reason: string | null): Promise<DirServer | null> {
    await this.ensureSchema();
    const { rows } = await pool.query(
      `UPDATE dir_servers SET status = $2, reviewed_at = now(), reviewed_by = $3,
         reject_reason = CASE WHEN $2 = 'rejected' THEN $4 ELSE NULL END,
         published_at = CASE WHEN $2 = 'approved' THEN COALESCE(published_at, now()) ELSE published_at END,
         featured = CASE WHEN $2 = 'approved' THEN featured ELSE false END
       WHERE id = $1 RETURNING ${COLUMNS}`, [id, status, reviewer, reason]);
    return rows[0] ? toServer(rows[0]) : null;
  }

  async patch(id: number, patch: ServerPatch): Promise<DirServer | null> {
    await this.ensureSchema();
    const sets: string[] = [];
    const params: unknown[] = [id];
    const add = (column: string, value: unknown) => { params.push(value); sets.push(`${column} = $${params.length}`); };
    if (patch.description !== undefined) add("description", patch.description);
    if (patch.categorySlug !== undefined) add("category_slug", patch.categorySlug);
    if (patch.tags !== undefined) add("tags", patch.tags);
    if (patch.website !== undefined) add("website", patch.website);
    // „Recomandat” are sens doar pentru un server aprobat.
    if (patch.featured !== undefined) { params.push(patch.featured); sets.push(`featured = ($${params.length} AND status = 'approved')`); }
    if (!sets.length) return this.getById(id);
    const { rows } = await pool.query(`UPDATE dir_servers SET ${sets.join(", ")} WHERE id = $1 RETURNING ${COLUMNS}`, params);
    return rows[0] ? toServer(rows[0]) : null;
  }

  async setInviteStatus(id: number, status: DirInviteStatus, counts?: { memberCount: number | null; onlineCount: number | null }): Promise<void> {
    await this.ensureSchema();
    await pool.query(
      `UPDATE dir_servers SET invite_status = $2, invite_checked_at = now(),
         member_count = COALESCE($3, member_count), online_count = COALESCE($4, online_count) WHERE id = $1`,
      [id, status, counts?.memberCount ?? null, counts?.onlineCount ?? null]);
  }

  async removeDead(id: number) {
    await this.ensureSchema();
    const { rows } = await pool.query(`DELETE FROM dir_servers WHERE id = $1 RETURNING name, submitted_by`, [id]);
    return rows[0] ? { name: String(rows[0].name), submittedBy: rows[0].submitted_by == null ? null : String(rows[0].submitted_by) } : null;
  }

  async dueForRevalidation(limit: number, olderThanMs: number) {
    await this.ensureSchema();
    const { rows } = await pool.query(
      `SELECT id, invite_code FROM dir_servers WHERE status = 'approved'
         AND (invite_checked_at IS NULL OR invite_checked_at < now() - ($2 || ' milliseconds')::interval)
       ORDER BY invite_checked_at NULLS FIRST LIMIT $1`, [limit, String(olderThanMs)]);
    return rows.map((row) => ({ id: Number(row.id), inviteCode: String(row.invite_code) }));
  }
}

export const directoryStore: DirectoryStore & { ensureSchema(): Promise<void> } = new PostgresDirectoryStore();
