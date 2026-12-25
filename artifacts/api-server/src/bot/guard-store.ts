/** Tabelele gărzii: incidente, oameni în carantină, copii de siguranță, cereri de aprobare. */
import { pool } from "@workspace/db";
import { ensureBotStateTable } from "./db";
import type { GuardEvent, Snapshot } from "./guard-core";

let ready: Promise<void> | null = null;
export function ensureGuardTables(): Promise<void> {
  ready ??= ensureBotStateTable().then(() => pool.query(`
    CREATE TABLE IF NOT EXISTS guard_incidents (
      id bigserial PRIMARY KEY,
      guild_id text NOT NULL,
      actor_id text NOT NULL,
      actor_name text NOT NULL,
      reason text NOT NULL,
      outcome text NOT NULL DEFAULT '',
      status text NOT NULL DEFAULT 'open',
      events jsonb NOT NULL DEFAULT '[]'::jsonb,
      summary text,
      decided_by text,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS guard_incidents_guild_idx ON guard_incidents (guild_id, created_at);
    CREATE TABLE IF NOT EXISTS guard_quarantine (
      guild_id text NOT NULL,
      user_id text NOT NULL,
      user_name text NOT NULL,
      role_ids jsonb NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT guard_quarantine_pkey PRIMARY KEY (guild_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS guard_backups (
      id bigserial PRIMARY KEY,
      guild_id text NOT NULL,
      kind text NOT NULL,
      data jsonb NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS guard_backups_guild_idx ON guard_backups (guild_id, created_at);
    CREATE TABLE IF NOT EXISTS guard_approvals (
      id bigserial PRIMARY KEY,
      guild_id text NOT NULL,
      requester_id text NOT NULL,
      target_id text NOT NULL,
      input jsonb NOT NULL,
      status text NOT NULL DEFAULT 'pending',
      decided_by text,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS guard_approvals_guild_idx ON guard_approvals (guild_id, status);
  `)).then(() => undefined).catch((error: unknown) => { ready = null; throw error; });
  return ready;
}

export type Incident = {
  id: string; actorId: string; actorName: string; reason: string; outcome: string; status: string;
  events: GuardEvent[]; summary: string | null; createdAt: string;
};

export async function createIncident(guildId: string, actorId: string, actorName: string, reason: string, events: readonly GuardEvent[]): Promise<string> {
  await ensureGuardTables();
  const { rows } = await pool.query<{ id: string }>(
    "INSERT INTO guard_incidents (guild_id, actor_id, actor_name, reason, events) VALUES ($1, $2, $3, $4, $5::jsonb) RETURNING id",
    [guildId, actorId, actorName, reason, JSON.stringify(events)]);
  return String(rows[0]!.id);
}

export async function appendIncident(guildId: string, id: string, event: GuardEvent): Promise<void> {
  await pool.query(
    "UPDATE guard_incidents SET events = events || $3::jsonb WHERE guild_id = $1 AND id = $2 AND jsonb_array_length(events) < 300",
    [guildId, id, JSON.stringify([event])]);
}

export async function updateIncident(guildId: string, id: string, patch: { outcome?: string; status?: string; summary?: string; decidedBy?: string }): Promise<void> {
  await pool.query(
    `UPDATE guard_incidents SET outcome = COALESCE($3, outcome), status = COALESCE($4, status), summary = COALESCE($5, summary), decided_by = COALESCE($6, decided_by)
     WHERE guild_id = $1 AND id = $2`,
    [guildId, id, patch.outcome ?? null, patch.status ?? null, patch.summary ?? null, patch.decidedBy ?? null]);
}

export async function closeIncidentsOf(guildId: string, actorId: string, status: string, decidedBy: string): Promise<void> {
  await pool.query("UPDATE guard_incidents SET status = $3, decided_by = $4 WHERE guild_id = $1 AND actor_id = $2 AND status = 'open'", [guildId, actorId, status, decidedBy]);
}

export async function listIncidents(guildId: string, limit = 20): Promise<Incident[]> {
  await ensureGuardTables();
  const { rows } = await pool.query<{ id: string; actor_id: string; actor_name: string; reason: string; outcome: string; status: string; events: GuardEvent[]; summary: string | null; created_at: Date }>(
    "SELECT * FROM guard_incidents WHERE guild_id = $1 ORDER BY id DESC LIMIT $2", [guildId, limit]);
  return rows.map((row) => ({
    id: String(row.id), actorId: row.actor_id, actorName: row.actor_name, reason: row.reason, outcome: row.outcome, status: row.status,
    events: row.events, summary: row.summary, createdAt: row.created_at.toISOString(),
  }));
}

export type Quarantined = { userId: string; name: string; roleIds: string[]; createdAt: string };

/** Rolurile se salvează o singură dată: a doua carantină n-are voie să le scrie peste cu „niciunul”. */
export async function saveQuarantine(guildId: string, userId: string, name: string, roleIds: readonly string[]): Promise<void> {
  await ensureGuardTables();
  await pool.query(
    "INSERT INTO guard_quarantine (guild_id, user_id, user_name, role_ids) VALUES ($1, $2, $3, $4::jsonb) ON CONFLICT (guild_id, user_id) DO NOTHING",
    [guildId, userId, name, JSON.stringify(roleIds)]);
}

export async function listQuarantined(guildId: string): Promise<Quarantined[]> {
  await ensureGuardTables();
  const { rows } = await pool.query<{ user_id: string; user_name: string; role_ids: string[]; created_at: Date }>(
    "SELECT * FROM guard_quarantine WHERE guild_id = $1 ORDER BY created_at DESC", [guildId]);
  return rows.map((row) => ({ userId: row.user_id, name: row.user_name, roleIds: row.role_ids, createdAt: row.created_at.toISOString() }));
}

export async function dropQuarantine(guildId: string, userId: string): Promise<void> {
  await pool.query("DELETE FROM guard_quarantine WHERE guild_id = $1 AND user_id = $2", [guildId, userId]);
}

export type BackupInfo = { id: string; kind: string; createdAt: string; roles: number; channels: number };
const KEEP_BACKUPS = 14;

export async function saveBackup(guildId: string, kind: "zilnic" | "manual" | "înainte de refacere", data: Snapshot): Promise<string> {
  await ensureGuardTables();
  const { rows } = await pool.query<{ id: string }>("INSERT INTO guard_backups (guild_id, kind, data) VALUES ($1, $2, $3::jsonb) RETURNING id", [guildId, kind, JSON.stringify(data)]);
  await pool.query(
    `DELETE FROM guard_backups WHERE guild_id = $1 AND kind = $2 AND id NOT IN (
       SELECT id FROM guard_backups WHERE guild_id = $1 AND kind = $2 ORDER BY id DESC LIMIT ${KEEP_BACKUPS})`, [guildId, kind]);
  return String(rows[0]!.id);
}

export async function listBackups(guildId: string): Promise<BackupInfo[]> {
  await ensureGuardTables();
  const { rows } = await pool.query<{ id: string; kind: string; created_at: Date; roles: number; channels: number }>(
    `SELECT id, kind, created_at, jsonb_array_length(data->'roles') AS roles, jsonb_array_length(data->'channels') AS channels
     FROM guard_backups WHERE guild_id = $1 ORDER BY id DESC`, [guildId]);
  return rows.map((row) => ({ id: String(row.id), kind: row.kind, createdAt: row.created_at.toISOString(), roles: row.roles, channels: row.channels }));
}

export async function loadBackup(guildId: string, id: string): Promise<Snapshot | null> {
  await ensureGuardTables();
  const { rows } = await pool.query<{ data: Snapshot }>("SELECT data FROM guard_backups WHERE guild_id = $1 AND id = $2", [guildId, id]);
  return rows[0]?.data ?? null;
}

export async function guardState<T>(key: string): Promise<T | null> {
  await ensureGuardTables();
  const { rows } = await pool.query<{ value: string }>("SELECT value FROM bot_state WHERE key = $1", [key]);
  try { return rows[0] ? JSON.parse(rows[0].value) as T : null; } catch { return null; }
}

export async function setGuardState(key: string, value: unknown): Promise<void> {
  await ensureGuardTables();
  await pool.query(
    "INSERT INTO bot_state (key, value, updated_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()", [key, JSON.stringify(value)]);
}
