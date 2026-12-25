/** Camerele deschise și preferințele fiecărui membru pentru camera lui. */
import { pool } from "@workspace/db";

export type RoomAd = { channelId: string; messageId: string; game: string; details: string; total: number; expiresAt: number };
export type VoiceRoom = {
  channelId: string; guildId: string; ownerId: string; locked: boolean; hidden: boolean;
  guests: string[]; blocked: string[]; panelMessageId: string | null; lfg: RoomAd | null;
};
export type VoicePrefs = { name: string | null; userLimit: number | null; locked: boolean; hidden: boolean; friends: string[]; blocked: string[] };

let ready: Promise<void> | null = null;
export function ensureVoiceRoomTables(): Promise<void> {
  ready ??= pool.query(`
    CREATE TABLE IF NOT EXISTS voice_rooms (
      channel_id text PRIMARY KEY,
      guild_id text NOT NULL,
      data jsonb NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS voice_room_prefs (
      guild_id text NOT NULL,
      user_id text NOT NULL,
      data jsonb NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT voice_room_prefs_pkey PRIMARY KEY (guild_id, user_id)
    );
  `).then(() => undefined).catch((error: unknown) => { ready = null; throw error; });
  return ready;
}

export async function loadRooms(): Promise<VoiceRoom[]> {
  await ensureVoiceRoomTables();
  const { rows } = await pool.query<{ data: VoiceRoom }>("SELECT data FROM voice_rooms");
  return rows.map((row) => row.data);
}

export async function saveRoom(room: VoiceRoom): Promise<void> {
  await ensureVoiceRoomTables();
  await pool.query(
    "INSERT INTO voice_rooms (channel_id, guild_id, data) VALUES ($1, $2, $3) ON CONFLICT (channel_id) DO UPDATE SET data = EXCLUDED.data",
    [room.channelId, room.guildId, JSON.stringify(room)],
  );
}

export async function deleteRoom(channelId: string): Promise<void> {
  await ensureVoiceRoomTables();
  await pool.query("DELETE FROM voice_rooms WHERE channel_id = $1", [channelId]);
}

const EMPTY: VoicePrefs = { name: null, userLimit: null, locked: false, hidden: false, friends: [], blocked: [] };

export async function loadPrefs(guildId: string, userId: string): Promise<VoicePrefs | null> {
  await ensureVoiceRoomTables();
  const { rows } = await pool.query<{ data: Partial<VoicePrefs> }>("SELECT data FROM voice_room_prefs WHERE guild_id = $1 AND user_id = $2", [guildId, userId]);
  return rows[0] ? { ...EMPTY, ...rows[0].data } : null;
}

/** Schimbă doar ce primește; restul preferințelor rămân. */
export async function savePrefs(guildId: string, userId: string, change: Partial<VoicePrefs>): Promise<void> {
  await ensureVoiceRoomTables();
  await pool.query(
    `INSERT INTO voice_room_prefs (guild_id, user_id, data) VALUES ($1, $2, $3)
     ON CONFLICT (guild_id, user_id) DO UPDATE SET data = voice_room_prefs.data || EXCLUDED.data, updated_at = now()`,
    [guildId, userId, JSON.stringify(change)],
  );
}
