/**
 * Realizările salvate: tabelul și citirea lor. Fără discord.js, ca să poată fi
 * folosit și de site, nu doar de bot.
 */
import { pool } from "@workspace/db";
import { achievementById } from "./achievements-core";

let tableReady: Promise<void> | null = null;
export function ensureAchievementsTable(): Promise<void> {
  tableReady ??= pool.query(`
    CREATE TABLE IF NOT EXISTS member_achievements (
      guild_id text NOT NULL,
      user_id text NOT NULL,
      achievement_id text NOT NULL,
      earned_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (guild_id, user_id, achievement_id)
    );
    CREATE INDEX IF NOT EXISTS member_achievements_member_idx ON member_achievements (guild_id, user_id);
  `).then(() => undefined).catch((error) => {
    tableReady = null;
    throw error;
  });
  return tableReady;
}

export type EarnedRow = { id: string; earnedAt: Date };

export async function listMemberAchievements(guildId: string, userId: string): Promise<EarnedRow[]> {
  await ensureAchievementsTable();
  const rows = await pool.query<{ achievement_id: string; earned_at: Date }>(
    "SELECT achievement_id, earned_at FROM member_achievements WHERE guild_id = $1 AND user_id = $2 ORDER BY earned_at ASC",
    [guildId, userId],
  );
  return rows.rows
    .filter((row) => achievementById(row.achievement_id))
    .map((row) => ({ id: row.achievement_id, earnedAt: row.earned_at }));
}

export async function saveAchievements(guildId: string, userId: string, ids: readonly string[]): Promise<void> {
  if (!ids.length) return;
  await pool.query(
    `INSERT INTO member_achievements (guild_id, user_id, achievement_id)
     SELECT $1, $2, id FROM unnest($3::text[]) AS id
     ON CONFLICT DO NOTHING`,
    [guildId, userId, [...ids]],
  );
}


/** Câți membri au fiecare dintre realizările date. */
export async function countAchievementHolders(guildId: string, ids: readonly string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!ids.length) return out;
  await ensureAchievementsTable();
  const rows = await pool.query<{ achievement_id: string; holders: string }>(
    `SELECT achievement_id, COUNT(*) AS holders FROM member_achievements
     WHERE guild_id = $1 AND achievement_id = ANY($2::text[]) GROUP BY achievement_id`,
    [guildId, [...ids]],
  );
  for (const row of rows.rows) out.set(row.achievement_id, Number(row.holders));
  return out;
}
