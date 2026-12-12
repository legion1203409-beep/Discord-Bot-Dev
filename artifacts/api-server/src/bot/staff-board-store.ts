/**
 * Staff Status Board — baza de date. Setările stau în `bot_state`
 * (cheia `<guild>:staff_board_config`), statusurile în `staff_board_members`.
 * Nu salvăm mesaje, conținut privat sau locații: doar numele afișat, rolul,
 * statusul și momentele în care botul l-a văzut prezent sau plecat.
 */
// Baza de date se încarcă abia la prima folosire, ca modulele care doar construiesc panoul să nu ceară DATABASE_URL.
const db = async () => (await import("@workspace/db")).pool;
const ensureBotStateTable = async () => (await import("./db")).ensureBotStateTable();
import { normalizeStaffBoardConfig, type PresenceStatus, type StaffBoardConfig, type StaffPresenceRow } from "./staff-board-core";

const KEY_SUFFIX = ":staff_board_config";
const configKey = (guildId: string) => `${guildId}${KEY_SUFFIX}`;

export interface StaffBoardStore {
  loadConfig(guildId: string): Promise<StaffBoardConfig>;
  saveConfig(guildId: string, value: StaffBoardConfig): Promise<StaffBoardConfig>;
  enabledGuilds(): Promise<string[]>;
  loadRows(guildId: string): Promise<StaffPresenceRow[]>;
  saveRow(row: StaffPresenceRow): Promise<void>;
  deleteRow(guildId: string, userId: string): Promise<void>;
}

let tableReady: Promise<void> | null = null;
export function ensureStaffBoardTable(): Promise<void> {
  if (!tableReady) {
    tableReady = db().then((pool) => pool.query(`
      CREATE TABLE IF NOT EXISTS staff_board_members (
        guild_id text NOT NULL,
        user_id text NOT NULL,
        display_name text NOT NULL DEFAULT '',
        role_id text NOT NULL DEFAULT '',
        role_category text NOT NULL DEFAULT '',
        status text NOT NULL DEFAULT 'unknown',
        last_online_at timestamptz,
        last_offline_at timestamptz,
        last_seen_at timestamptz,
        last_activity text NOT NULL DEFAULT '',
        updated_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (guild_id, user_id)
      )
    `)).then(() => undefined).catch((error: unknown) => { tableReady = null; throw error; });
  }
  return tableReady;
}

const date = (value: unknown) => (value ? new Date(value as string) : null);
const STATUSES = new Set<PresenceStatus>(["online", "idle", "dnd", "offline", "unknown"]);

export const staffBoardStore: StaffBoardStore = {
  async loadConfig(guildId) {
    await ensureBotStateTable();
    const pool = await db();
    const result = await pool.query<{ value: string }>("SELECT value FROM bot_state WHERE key = $1", [configKey(guildId)]);
    try {
      return normalizeStaffBoardConfig(result.rows[0] ? JSON.parse(result.rows[0].value) : undefined);
    } catch {
      return normalizeStaffBoardConfig(undefined);
    }
  },
  async saveConfig(guildId, value) {
    const config = normalizeStaffBoardConfig(value);
    await ensureBotStateTable();
    const pool = await db();
    await pool.query(
      `INSERT INTO bot_state (key, value, updated_at) VALUES ($1, $2, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [configKey(guildId), JSON.stringify(config)],
    );
    return config;
  },
  async enabledGuilds() {
    await ensureBotStateTable();
    const pool = await db();
    const result = await pool.query<{ key: string; value: string }>("SELECT key, value FROM bot_state WHERE key LIKE $1", [`%${KEY_SUFFIX}`]);
    return result.rows.flatMap((row) => {
      try {
        return JSON.parse(row.value)?.enabled === true ? [row.key.slice(0, -KEY_SUFFIX.length)] : [];
      } catch {
        return [];
      }
    });
  },
  async loadRows(guildId) {
    await ensureStaffBoardTable();
    const pool = await db();
    const result = await pool.query("SELECT * FROM staff_board_members WHERE guild_id = $1", [guildId]);
    return result.rows.map((row) => ({
      guildId: row.guild_id,
      userId: row.user_id,
      displayName: row.display_name,
      roleId: row.role_id,
      roleCategory: row.role_category,
      status: STATUSES.has(row.status) ? row.status : "unknown",
      lastOnlineAt: date(row.last_online_at),
      lastOfflineAt: date(row.last_offline_at),
      lastSeenAt: date(row.last_seen_at),
      lastActivity: row.last_activity ?? "",
      updatedAt: date(row.updated_at) ?? new Date(),
    }));
  },
  async saveRow(row) {
    await ensureStaffBoardTable();
    const pool = await db();
    await pool.query(
      `INSERT INTO staff_board_members (guild_id, user_id, display_name, role_id, role_category, status, last_online_at, last_offline_at, last_seen_at, last_activity, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (guild_id, user_id) DO UPDATE SET
         display_name = EXCLUDED.display_name, role_id = EXCLUDED.role_id, role_category = EXCLUDED.role_category,
         status = EXCLUDED.status, last_online_at = EXCLUDED.last_online_at, last_offline_at = EXCLUDED.last_offline_at,
         last_seen_at = EXCLUDED.last_seen_at, last_activity = EXCLUDED.last_activity, updated_at = EXCLUDED.updated_at`,
      [row.guildId, row.userId, row.displayName.slice(0, 100), row.roleId, row.roleCategory, row.status,
        row.lastOnlineAt, row.lastOfflineAt, row.lastSeenAt, row.lastActivity.slice(0, 128), row.updatedAt],
    );
  },
  async deleteRow(guildId, userId) {
    await ensureStaffBoardTable();
    const pool = await db();
    await pool.query("DELETE FROM staff_board_members WHERE guild_id = $1 AND user_id = $2", [guildId, userId]);
  },
};
