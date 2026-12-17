import { pool } from "@workspace/db";

export type PromoReviewAuthor = { userId: string; name: string; avatar: string | null };
export type PromoRatingSummary = { average: number; count: number; distribution: [number, number, number, number, number] };

export interface PromoReview {
  id: number;
  serverKey: string;
  userId: string;
  userName: string;
  userAvatar: string | null;
  stars: number;
  body: string | null;
  hidden: boolean;
  reportCount: number;
  updatedAt: string;
}

export interface PromoReviewStore {
  ensureSchema(): Promise<void>;
  upsertReview(serverKey: string, author: PromoReviewAuthor, stars: number, body: string | null): Promise<PromoReview | null>;
  deleteReview(serverKey: string, userId: string): Promise<boolean>;
  listReviews(serverKey: string, page: number, pageSize: number): Promise<{ summary: PromoRatingSummary; items: PromoReview[] }>;
  myReview(serverKey: string, userId: string): Promise<PromoReview | null>;
  ratingsFor(listingIds: number[]): Promise<Map<number, { average: number; count: number }>>;
  reportReview(reviewId: number, userId: string): Promise<{ created: boolean } | null>;
  listReportedReviews(): Promise<Array<PromoReview & { serverName: string }>>;
  setReviewHidden(reviewId: number, hidden: boolean): Promise<(PromoReview & { serverName: string }) | null>;
}

type Row = Record<string, unknown>;

const REVIEW_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS promo_reviews (
  id BIGSERIAL PRIMARY KEY,
  server_key TEXT NOT NULL,
  user_id TEXT NOT NULL,
  user_name TEXT NOT NULL,
  user_avatar TEXT,
  stars SMALLINT NOT NULL CHECK (stars BETWEEN 1 AND 5),
  body TEXT,
  hidden BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (server_key, user_id)
);
CREATE TABLE IF NOT EXISTS promo_review_reports (
  review_id BIGINT NOT NULL REFERENCES promo_reviews(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (review_id, user_id)
);
`;

const iso = (value: unknown) =>
  value instanceof Date ? value.toISOString() : typeof value === "string" ? new Date(value).toISOString() : null;

function toReview(row: Row): PromoReview {
  return {
    id: Number(row.id),
    serverKey: String(row.server_key),
    userId: String(row.user_id),
    userName: String(row.user_name),
    userAvatar: typeof row.user_avatar === "string" ? row.user_avatar : null,
    stars: Number(row.stars),
    body: typeof row.body === "string" ? row.body : null,
    hidden: Boolean(row.hidden),
    reportCount: Number(row.report_count ?? 0),
    updatedAt: iso(row.updated_at)!,
  };
}

const REVIEW_SELECT = `r.id, r.server_key, r.user_id, r.user_name, r.user_avatar, r.stars, r.body, r.hidden, r.updated_at,
  (SELECT count(*) FROM promo_review_reports x WHERE x.review_id = r.id) AS report_count`;
const promoServerKeySql = (alias: string) =>
  `${alias}.guild_id || ':' || CASE
     WHEN ${alias}.target_guild_id IS NOT NULL THEN 'g:' || ${alias}.target_guild_id
     WHEN ${alias}.invite_code IS NOT NULL THEN 'i:' || lower(${alias}.invite_code)
     ELSE 'm:' || ${alias}.message_id
   END`;

export class PostgresPromoReviewStore implements PromoReviewStore {
  private schemaPromise: Promise<void> | null = null;

  async ensureSchema(): Promise<void> {
    this.schemaPromise ??= pool.query(REVIEW_SCHEMA_SQL).then(() => undefined).catch((error) => {
      this.schemaPromise = null;
      throw error;
    });
    await this.schemaPromise;
  }

  async upsertReview(serverKey: string, author: PromoReviewAuthor, stars: number, body: string | null) {
    await this.ensureSchema();
    const { rows } = await pool.query(
      `WITH up AS (
         INSERT INTO promo_reviews (server_key, user_id, user_name, user_avatar, stars, body)
         SELECT $1, $2, $3, $4, $5, $6
          WHERE EXISTS (
            SELECT 1 FROM promo_listings p
             WHERE ${promoServerKeySql("p")} = $1
               AND p.hidden = false AND p.invite_status IN ('valid', 'unknown')
          )
         ON CONFLICT (server_key, user_id) DO UPDATE
           SET user_name = EXCLUDED.user_name, user_avatar = EXCLUDED.user_avatar,
               stars = EXCLUDED.stars, body = EXCLUDED.body, updated_at = now()
         RETURNING *)
       SELECT ${REVIEW_SELECT} FROM up r`,
      [serverKey, author.userId, author.name, author.avatar, stars, body],
    );
    return rows[0] ? toReview(rows[0]) : null;
  }

  async deleteReview(serverKey: string, userId: string) {
    await this.ensureSchema();
    const { rowCount } = await pool.query(
      "DELETE FROM promo_reviews WHERE server_key = $1 AND user_id = $2",
      [serverKey, userId],
    );
    return (rowCount ?? 0) > 0;
  }

  async listReviews(serverKey: string, page: number, pageSize: number) {
    await this.ensureSchema();
    const dist = await pool.query(
      `SELECT stars, count(*)::int AS n FROM promo_reviews
        WHERE server_key = $1 AND NOT hidden GROUP BY stars`,
      [serverKey],
    );
    const distribution: [number, number, number, number, number] = [0, 0, 0, 0, 0];
    let sum = 0;
    let count = 0;
    for (const row of dist.rows) {
      distribution[Number(row.stars) - 1] = Number(row.n);
      sum += Number(row.stars) * Number(row.n);
      count += Number(row.n);
    }
    const { rows } = await pool.query(
      `SELECT ${REVIEW_SELECT} FROM promo_reviews r
        WHERE r.server_key = $1 AND NOT r.hidden AND r.body IS NOT NULL
        ORDER BY r.updated_at DESC LIMIT $2 OFFSET $3`,
      [serverKey, pageSize, (page - 1) * pageSize],
    );
    return {
      summary: { average: count ? Math.round((sum / count) * 10) / 10 : 0, count, distribution },
      items: rows.map(toReview),
    };
  }

  async myReview(serverKey: string, userId: string) {
    await this.ensureSchema();
    const { rows } = await pool.query(
      `SELECT ${REVIEW_SELECT} FROM promo_reviews r
        WHERE r.server_key = $1 AND r.user_id = $2`,
      [serverKey, userId],
    );
    return rows[0] ? toReview(rows[0]) : null;
  }

  async ratingsFor(listingIds: number[]) {
    await this.ensureSchema();
    const out = new Map<number, { average: number; count: number }>();
    if (!listingIds.length) return out;
    const { rows } = await pool.query(
      `WITH requested AS (
         SELECT p.id, ${promoServerKeySql("p")} AS server_key
           FROM promo_listings p WHERE p.id = ANY($1::bigint[])
       ), totals AS (
         SELECT server_key, round(avg(stars)::numeric, 1) AS avg, count(*)::int AS n
           FROM promo_reviews
          WHERE server_key IN (SELECT server_key FROM requested) AND NOT hidden
          GROUP BY server_key
       )
       SELECT requested.id, totals.avg, totals.n
         FROM requested LEFT JOIN totals USING (server_key)`,
      [listingIds],
    );
    for (const row of rows) {
      if (row.n != null) out.set(Number(row.id), { average: Number(row.avg), count: Number(row.n) });
    }
    return out;
  }

  async reportReview(reviewId: number, userId: string) {
    await this.ensureSchema();
    const exists = await pool.query(
      "SELECT user_id FROM promo_reviews WHERE id = $1 AND NOT hidden",
      [reviewId],
    );
    if (!exists.rows.length) return null;
    if (exists.rows[0].user_id === userId) return { created: false };
    const { rowCount } = await pool.query(
      "INSERT INTO promo_review_reports (review_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
      [reviewId, userId],
    );
    return { created: (rowCount ?? 0) > 0 };
  }

  async listReportedReviews() {
    await this.ensureSchema();
    const { rows } = await pool.query(
      `SELECT ${REVIEW_SELECT}, COALESCE(p.target_guild_name, p.title, 'Server indisponibil') AS server_name
         FROM promo_reviews r
         LEFT JOIN LATERAL (
           SELECT target_guild_name, title FROM promo_listings p
            WHERE r.server_key = ${promoServerKeySql("p")}
            ORDER BY p.posted_at DESC, p.id DESC LIMIT 1
         ) p ON true
        WHERE EXISTS (SELECT 1 FROM promo_review_reports x WHERE x.review_id = r.id)
        ORDER BY r.hidden ASC, r.updated_at DESC
        LIMIT 100`,
    );
    return rows.map((row) => ({ ...toReview(row), serverName: String(row.server_name) }));
  }

  async setReviewHidden(reviewId: number, hidden: boolean) {
    await this.ensureSchema();
    const { rows } = await pool.query(
      `WITH u AS (UPDATE promo_reviews SET hidden = $2 WHERE id = $1 RETURNING *)
       SELECT ${REVIEW_SELECT}, COALESCE(p.target_guild_name, p.title, 'Server indisponibil') AS server_name
         FROM u r
         LEFT JOIN LATERAL (
           SELECT target_guild_name, title FROM promo_listings p
            WHERE r.server_key = ${promoServerKeySql("p")}
            ORDER BY p.posted_at DESC, p.id DESC LIMIT 1
         ) p ON true`,
      [reviewId, hidden],
    );
    return rows[0] ? { ...toReview(rows[0]), serverName: String(rows[0].server_name) } : null;
  }
}

export const promoReviewStore: PromoReviewStore = new PostgresPromoReviewStore();
