/**
 * Voice Assistant database storage. Raw audio is never persisted. Transcript
 * rows are retained only when explicitly enabled in server settings.
 */
import { normalizeVoiceSettings, type SessionSummary, type TranscriptLine, type VoiceAiSettings } from "./voice-ai-core";
const db = async () => (await import("@workspace/db")).pool;

export type VoiceSessionState = "joined" | "listening" | "paused" | "ended";
export type VoiceSessionRow = {
  id: number; guildId: string; voiceChannelId: string; textChannelId: string; startedBy: string;
  startedAt: Date; endedAt: Date | null; state: VoiceSessionState; endReason: string;
  participants: number; hasSummary: boolean; transcriptLines: number;
};
export type VoiceNote = { id: number; sessionId: number; channelId: string; authorId: string; authorName: string; text: string; at: Date };
export type VoiceIncident = { id: number; sessionId: number; kind: string; severity: "scăzută" | "medie" | "ridicată"; userIds: string[]; detail: string; at: Date };
export interface VoiceAiStore {
  loadSettings(guildId: string): Promise<VoiceAiSettings>;
  saveSettings(guildId: string, settings: VoiceAiSettings): Promise<VoiceAiSettings>;
  createSession(input: { guildId: string; voiceChannelId: string; textChannelId: string; startedBy: string }): Promise<number>;
  setSessionState(id: number, state: VoiceSessionState, endReason?: string): Promise<void>;
  closeInterrupted(reason: string): Promise<number>;
  addConsent(sessionId: number, guildId: string, userId: string, displayName: string, consent: boolean): Promise<void>;
  addTranscript(sessionId: number, guildId: string, line: TranscriptLine): Promise<void>;
  loadTranscript(sessionId: number): Promise<TranscriptLine[]>;
  deleteTranscript(sessionId: number): Promise<void>;
  deleteUserTranscript(sessionId: number, userId: string): Promise<number>;
  addNote(note: Omit<VoiceNote, "id"> & { guildId: string }): Promise<VoiceNote>;
  loadNotes(sessionId: number): Promise<VoiceNote[]>;
  addIncident(incident: Omit<VoiceIncident, "id"> & { guildId: string }): Promise<void>;
  loadIncidents(sessionId: number): Promise<VoiceIncident[]>;
  saveSummary(sessionId: number, guildId: string, summary: SessionSummary & { durationMs: number; participants: string[]; transcriptErrors: number }): Promise<void>;
  loadSummary(sessionId: number): Promise<(SessionSummary & { durationMs: number; participants: string[]; transcriptErrors: number }) | null>;
  listSessions(guildId: string, limit: number): Promise<VoiceSessionRow[]>;
  getSession(guildId: string, id: number): Promise<VoiceSessionRow | null>;
  deleteSession(guildId: string, id: number): Promise<boolean>;
  forgetUser(guildId: string, userId: string): Promise<number>;
  purgeExpired(guildId: string, before: Date): Promise<number>;
  guildsWithSettings(): Promise<string[]>;
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS voice_ai_settings (guild_id text PRIMARY KEY, config jsonb NOT NULL DEFAULT '{}'::jsonb, updated_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE IF NOT EXISTS voice_ai_sessions (
    id bigserial PRIMARY KEY, guild_id text NOT NULL, voice_channel_id text NOT NULL, text_channel_id text NOT NULL DEFAULT '',
    started_by text NOT NULL, started_at timestamptz NOT NULL DEFAULT now(), ended_at timestamptz,
    state text NOT NULL DEFAULT 'joined', end_reason text NOT NULL DEFAULT ''
  );
  CREATE INDEX IF NOT EXISTS voice_ai_sessions_guild ON voice_ai_sessions (guild_id, started_at DESC);
  CREATE TABLE IF NOT EXISTS voice_ai_participants (
    session_id bigint NOT NULL REFERENCES voice_ai_sessions(id) ON DELETE CASCADE, guild_id text NOT NULL, user_id text NOT NULL,
    display_name text NOT NULL DEFAULT '', consented_at timestamptz, revoked_at timestamptz, PRIMARY KEY (session_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS voice_ai_transcripts (
    id bigserial PRIMARY KEY, session_id bigint NOT NULL REFERENCES voice_ai_sessions(id) ON DELETE CASCADE, guild_id text NOT NULL,
    user_id text NOT NULL, display_name text NOT NULL DEFAULT '', text text NOT NULL, confidence real, at timestamptz NOT NULL
  );
  CREATE INDEX IF NOT EXISTS voice_ai_transcripts_session ON voice_ai_transcripts (session_id, at);
  CREATE TABLE IF NOT EXISTS voice_ai_notes (
    id bigserial PRIMARY KEY, session_id bigint NOT NULL REFERENCES voice_ai_sessions(id) ON DELETE CASCADE, guild_id text NOT NULL,
    channel_id text NOT NULL, author_id text NOT NULL, author_name text NOT NULL DEFAULT '', text text NOT NULL, at timestamptz NOT NULL DEFAULT now()
  );
  CREATE TABLE IF NOT EXISTS voice_ai_summaries (
    session_id bigint PRIMARY KEY REFERENCES voice_ai_sessions(id) ON DELETE CASCADE, guild_id text NOT NULL, body jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE TABLE IF NOT EXISTS voice_ai_incidents (
    id bigserial PRIMARY KEY, session_id bigint NOT NULL REFERENCES voice_ai_sessions(id) ON DELETE CASCADE, guild_id text NOT NULL,
    kind text NOT NULL, severity text NOT NULL, user_ids text[] NOT NULL DEFAULT '{}', detail text NOT NULL DEFAULT '', at timestamptz NOT NULL
  );
`;
let ready: Promise<void> | null = null;
export function ensureVoiceAiSchema(): Promise<void> {
  if (!ready) ready = db().then((pool) => pool.query(SCHEMA)).then(() => undefined).catch((error: unknown) => { ready = null; throw error; });
  return ready;
}
async function q<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  await ensureVoiceAiSchema();
  const pool = await db();
  return (await pool.query(sql, params)).rows as T[];
}
const toSession = (row: Record<string, unknown>): VoiceSessionRow => ({
  id: Number(row.id), guildId: String(row.guild_id), voiceChannelId: String(row.voice_channel_id), textChannelId: String(row.text_channel_id ?? ""),
  startedBy: String(row.started_by), startedAt: new Date(row.started_at as string), endedAt: row.ended_at ? new Date(row.ended_at as string) : null,
  state: row.state as VoiceSessionState, endReason: String(row.end_reason ?? ""), participants: Number(row.participants ?? 0),
  hasSummary: Boolean(row.has_summary), transcriptLines: Number(row.transcript_lines ?? 0),
});
const SESSION_SELECT = `SELECT s.*,
  (SELECT count(*) FROM voice_ai_participants p WHERE p.session_id = s.id AND p.consented_at IS NOT NULL AND p.revoked_at IS NULL) AS participants,
  EXISTS (SELECT 1 FROM voice_ai_summaries m WHERE m.session_id = s.id) AS has_summary,
  (SELECT count(*) FROM voice_ai_transcripts t WHERE t.session_id = s.id) AS transcript_lines
  FROM voice_ai_sessions s`;

export const voiceAiStore: VoiceAiStore = {
  async loadSettings(guildId) { const rows = await q<{ config: unknown }>("SELECT config FROM voice_ai_settings WHERE guild_id = $1", [guildId]); return normalizeVoiceSettings(rows[0]?.config); },
  async saveSettings(guildId, settings) {
    const clean = normalizeVoiceSettings(settings);
    await q(`INSERT INTO voice_ai_settings (guild_id, config, updated_at) VALUES ($1, $2, now())
      ON CONFLICT (guild_id) DO UPDATE SET config = EXCLUDED.config, updated_at = now()`, [guildId, JSON.stringify(clean)]);
    return clean;
  },
  async createSession(input) {
    const rows = await q<{ id: string }>("INSERT INTO voice_ai_sessions (guild_id, voice_channel_id, text_channel_id, started_by) VALUES ($1, $2, $3, $4) RETURNING id", [input.guildId, input.voiceChannelId, input.textChannelId, input.startedBy]);
    return Number(rows[0]!.id);
  },
  async setSessionState(id, state, endReason = "") {
    await q(`UPDATE voice_ai_sessions SET state = $2, end_reason = CASE WHEN $3 = '' THEN end_reason ELSE $3 END,
      ended_at = CASE WHEN $2 = 'ended' THEN now() ELSE ended_at END WHERE id = $1`, [id, state, endReason]);
  },
  async closeInterrupted(reason) { return (await q("UPDATE voice_ai_sessions SET state = 'ended', ended_at = now(), end_reason = $1 WHERE state <> 'ended' RETURNING id", [reason])).length; },
  async addConsent(sessionId, guildId, userId, displayName, consent) {
    await q(`INSERT INTO voice_ai_participants (session_id, guild_id, user_id, display_name, consented_at, revoked_at)
      VALUES ($1, $2, $3, $4, CASE WHEN $5 THEN now() END, CASE WHEN $5 THEN NULL ELSE now() END)
      ON CONFLICT (session_id, user_id) DO UPDATE SET display_name = EXCLUDED.display_name,
      consented_at = CASE WHEN $5 THEN now() ELSE voice_ai_participants.consented_at END,
      revoked_at = CASE WHEN $5 THEN NULL ELSE now() END`, [sessionId, guildId, userId, displayName.slice(0, 100), consent]);
  },
  async addTranscript(sessionId, guildId, line) {
    await q("INSERT INTO voice_ai_transcripts (session_id, guild_id, user_id, display_name, text, confidence, at) VALUES ($1, $2, $3, $4, $5, $6, $7)",
      [sessionId, guildId, line.userId, line.displayName.slice(0, 100), line.text.slice(0, 2000), line.confidence, line.at]);
  },
  async loadTranscript(sessionId) {
    const rows = await q<Record<string, unknown>>("SELECT * FROM voice_ai_transcripts WHERE session_id = $1 ORDER BY at, id", [sessionId]);
    return rows.map((r) => ({ at: new Date(r.at as string), userId: String(r.user_id), displayName: String(r.display_name), text: String(r.text), confidence: r.confidence == null ? null : Number(r.confidence) }));
  },
  async deleteTranscript(sessionId) { await q("DELETE FROM voice_ai_transcripts WHERE session_id = $1", [sessionId]); },
  async deleteUserTranscript(sessionId, userId) {
    return (await q("DELETE FROM voice_ai_transcripts WHERE session_id = $1 AND user_id = $2 RETURNING id", [sessionId, userId])).length;
  },
  async addNote(note) {
    const rows = await q<Record<string, unknown>>("INSERT INTO voice_ai_notes (session_id, guild_id, channel_id, author_id, author_name, text, at) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id",
      [note.sessionId, note.guildId, note.channelId, note.authorId, note.authorName.slice(0, 100), note.text.slice(0, 1000), note.at]);
    return { ...note, id: Number(rows[0]!.id) };
  },
  async loadNotes(sessionId) {
    const rows = await q<Record<string, unknown>>("SELECT * FROM voice_ai_notes WHERE session_id = $1 ORDER BY at, id", [sessionId]);
    return rows.map((r) => ({ id: Number(r.id), sessionId, channelId: String(r.channel_id), authorId: String(r.author_id), authorName: String(r.author_name), text: String(r.text), at: new Date(r.at as string) }));
  },
  async addIncident(incident) {
    await q("INSERT INTO voice_ai_incidents (session_id, guild_id, kind, severity, user_ids, detail, at) VALUES ($1, $2, $3, $4, $5, $6, $7)",
      [incident.sessionId, incident.guildId, incident.kind, incident.severity, incident.userIds, incident.detail.slice(0, 500), incident.at]);
  },
  async loadIncidents(sessionId) {
    const rows = await q<Record<string, unknown>>("SELECT * FROM voice_ai_incidents WHERE session_id = $1 ORDER BY at", [sessionId]);
    return rows.map((r) => ({ id: Number(r.id), sessionId, kind: String(r.kind), severity: r.severity as VoiceIncident["severity"], userIds: (r.user_ids as string[]) ?? [], detail: String(r.detail), at: new Date(r.at as string) }));
  },
  async saveSummary(sessionId, guildId, summary) {
    await q(`INSERT INTO voice_ai_summaries (session_id, guild_id, body) VALUES ($1, $2, $3)
      ON CONFLICT (session_id) DO UPDATE SET body = EXCLUDED.body, created_at = now()`, [sessionId, guildId, JSON.stringify(summary)]);
  },
  async loadSummary(sessionId) { const rows = await q<{ body: unknown }>("SELECT body FROM voice_ai_summaries WHERE session_id = $1", [sessionId]); return (rows[0]?.body as never) ?? null; },
  async listSessions(guildId, limit) { return (await q<Record<string, unknown>>(`${SESSION_SELECT} WHERE s.guild_id = $1 ORDER BY s.started_at DESC LIMIT $2`, [guildId, limit])).map(toSession); },
  async getSession(guildId, id) {
    const rows = await q<Record<string, unknown>>(`${SESSION_SELECT} WHERE s.guild_id = $1 AND s.id = $2`, [guildId, id]);
    return rows[0] ? toSession(rows[0]) : null;
  },
  async deleteSession(guildId, id) { return (await q("DELETE FROM voice_ai_sessions WHERE guild_id = $1 AND id = $2 AND state = 'ended' RETURNING id", [guildId, id])).length > 0; },
  async forgetUser(guildId, userId) {
    const pool = await db();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const transcriptCount = await client.query("DELETE FROM voice_ai_transcripts WHERE guild_id = $1 AND user_id = $2 RETURNING id", [guildId, userId]);
      // Summary prose can quote a member without retaining their user ID. Remove
      // affected session summaries instead of leaving their words in JSON.
      await client.query(`DELETE FROM voice_ai_summaries WHERE guild_id = $1 AND session_id IN
        (SELECT session_id FROM voice_ai_participants WHERE guild_id = $1 AND user_id = $2)`, [guildId, userId]);
      await client.query("DELETE FROM voice_ai_incidents WHERE guild_id = $1 AND $2 = ANY(user_ids)", [guildId, userId]);
      await client.query("DELETE FROM voice_ai_participants WHERE guild_id = $1 AND user_id = $2", [guildId, userId]);
      await client.query("COMMIT");
      return transcriptCount.rowCount ?? 0;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally { client.release(); }
  },
  async purgeExpired(guildId, before) {
    return (await q("DELETE FROM voice_ai_sessions WHERE guild_id = $1 AND state = 'ended' AND started_at < $2 RETURNING id", [guildId, before])).length;
  },
  async guildsWithSettings() { return (await q<{ guild_id: string }>("SELECT guild_id FROM voice_ai_settings")).map((r) => r.guild_id); },
};
