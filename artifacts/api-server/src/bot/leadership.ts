import { pool } from "@workspace/db";

// Use the existing marker and DB clock: no schema migration or local-clock races.
const KEY = "bot_instance";
export async function acquireLeadership(id: string): Promise<boolean> {
  const result = await pool.query(
    `INSERT INTO bot_state (key, value, updated_at) VALUES ($1, $2, clock_timestamp())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = clock_timestamp()
     WHERE bot_state.updated_at < clock_timestamp() - interval '120 seconds'
     RETURNING value`, [KEY, id],
  );
  return result.rows.length === 1;
}

export async function renewLeadership(id: string): Promise<boolean> {
  const result = await pool.query(
    `UPDATE bot_state SET updated_at = clock_timestamp()
     WHERE key = $1 AND value = $2
       AND updated_at >= clock_timestamp() - interval '120 seconds'
     RETURNING value`, [KEY, id],
  );
  return result.rows.length === 1;
}

export async function releaseLeadership(id: string): Promise<void> {
  await pool.query("DELETE FROM bot_state WHERE key = $1 AND value = $2", [KEY, id]);
}
