import { randomUUID } from "node:crypto";
import { pool } from "@workspace/db";
import { logger } from "../lib/logger";
import {
  defaultModerationConfig,
  EvidenceSchema,
  parseModerationConfig,
  type ModerationConfig,
} from "./config";
import { ModerationRevisionConflictError } from "./errors";

export type CaseStatus = "open" | "closed";
export type AppealStatus = "pending" | "accepted" | "rejected";

export interface CaseListFilters {
  status?: CaseStatus;
  userId?: string;
  actionType?: string;
  limit: number;
  offset: number;
}

/** The latest appeal against a case. */
export interface ModerationCaseAppeal {
  id: string;
  status: AppealStatus;
  appellantId: string;
  /** The appeal ticket's channel, or "web:<id>" for an appeal made on the website. */
  channelId: string;
  /** Where it was made: a ticket on the server, or the website (after a ban). */
  source: "ticket" | "web";
  /** What the member wrote, for appeals made on the website. */
  body: string | null;
  createdAt: Date;
  decidedAt: Date | null;
  decidedBy: string | null;
  decisionNote: string | null;
  /** A question from staff still waiting for the member's answer. */
  clarification: { id: string; question: string } | null;
}

/** A website appeal with what the bot needs to judge it. */
export type BanFingerprint = {
  guildId: string; userId: string; username: string; globalName: string | null; avatarHash: string | null;
  accountCreatedAt: Date | null; bannedAt: Date;
};

export interface ModerationWebAppeal extends ModerationCaseAppeal {
  guildId: string;
  caseId: string;
  staffChannelId: string | null;
  staffMessageId: string | null;
}

/** The channel ID that stands for a website appeal in the appeals table. */
export function webAppealChannelId(appealId: string): string {
  return `web:${appealId}`;
}

/** Where an appeal was made, for case notes: the ticket, or the website. */
function appealPlace(channelId: string): string {
  return channelId.startsWith("web:") ? "de pe site" : `din ticketul <#${channelId}>`;
}

export interface ModerationCase {
  id: string;
  guildId: string;
  subjectId: string;
  actorId: string | null;
  actionType: string;
  reason: string | null;
  evidence: unknown[];
  status: CaseStatus;
  metadata: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
  closedAt: Date | null;
  closedBy: string | null;
  /** The latest appeal's state, in case lists. */
  appealStatus?: AppealStatus | null;
}

export interface ModerationCaseNote {
  id: string;
  caseId: string;
  guildId: string;
  authorId: string;
  body: string;
  createdAt: Date;
}

export interface ModerationAuditLog {
  id: string;
  guildId: string;
  actorId: string | null;
  eventType: string;
  targetType: string | null;
  targetId: string | null;
  detail: Record<string, unknown>;
  createdAt: Date;
}

export type ModerationAuditCategory =
  | "all"
  | "messages"
  | "members"
  | "channels"
  | "roles"
  | "voice"
  | "moderation"
  | "security"
  | "invites"
  | "other";

export interface ModerationAuditFilters {
  search: string;
  category: ModerationAuditCategory;
  start?: Date;
  end?: Date;
  limit: number;
  offset: number;
}

export interface ModerationAuditPage {
  items: ModerationAuditLog[];
  total: number;
}

export interface ModerationSession {
  id: string;
  userId: string;
  tokenHash: string;
  csrfToken: string;
  expiresAt: Date;
  revokedAt: Date | null;
}
export interface ModerationActionLedger {
  id: string; guildId: string; idempotencyKey: string; actorId: string; actionType: string;
  status: "pending" | "uncertain" | "applied" | "failed"; input: Record<string, unknown>;
  result: Record<string, unknown> | null; error: string | null; createdAt: Date; updatedAt: Date;
}

export interface ModerationStore {
  ensureSchema(): Promise<void>;
  getConfig(guildId: string): Promise<{ config: ModerationConfig; version: number; updatedAt: Date | null }>;
  putConfig(guildId: string, config: ModerationConfig, updatedBy: string, expectedVersion: number): Promise<{ config: ModerationConfig; version: number }>;
  putProtectionToggle(
    guildId: string,
    key: ProtectionToggleKey,
    enabled: boolean,
    updatedBy: string,
  ): Promise<{ config: ModerationConfig; previousConfig: ModerationConfig; version: number }>;
  createLoginCode(input: { guildId: string; userId: string; codeHash: string; expiresAt: Date }): Promise<void>;
  consumeLoginCode(codeHash: string): Promise<{ guildId: string; userId: string } | null>;
  createSession(input: Omit<ModerationSession, "revokedAt">): Promise<void>;
  getSession(tokenHash: string): Promise<ModerationSession | null>;
  revokeSession(tokenHash: string): Promise<void>;
  listCases(guildId: string, filters: CaseListFilters): Promise<ModerationCase[]>;
  /** Open and closed cases matching the member and action filters. */
  countCases?(guildId: string, filters: Pick<CaseListFilters, "userId" | "actionType">): Promise<{ open: number; closed: number }>;
  getLatestAppeal?(guildId: string, caseId: string): Promise<ModerationCaseAppeal | null>;
  /** An appeal made on the website after a ban; null when the case has another one waiting. */
  createWebAppeal?(input: { guildId: string; caseId: string; appellantId: string; body: string }): Promise<ModerationWebAppeal | null>;
  getWebAppeal?(guildId: string, appealId: string): Promise<ModerationWebAppeal | null>;
  setAppealStaffMessage?(input: { guildId: string; appealId: string; channelId: string; messageId: string }): Promise<void>;
  getCase(guildId: string, caseId: string): Promise<ModerationCase | null>;
  createCase(input: {
    guildId: string; subjectId: string; actorId: string | null; actionType: string;
    reason?: string; evidence?: unknown[]; metadata?: Record<string, unknown>;
  }): Promise<ModerationCase>;
  updateCase(input: { guildId: string; caseId: string; status?: CaseStatus; reason?: string; evidence?: unknown[]; actorId: string }): Promise<ModerationCase | null>;
  addCaseNote(input: { guildId: string; caseId: string; authorId: string; body: string }): Promise<ModerationCaseNote | null>;
  createAppeal(input: { guildId: string; caseId: string; appellantId: string; channelId: string; reason: string }): Promise<boolean>;
  getPendingAppealClarification(input: { guildId: string; caseId: string; channelId: string; clarificationId: string }): Promise<{ appellantId: string; question: string } | null>;
  requestAppealClarification(input: { guildId: string; caseId: string; channelId: string; actorId: string; clarificationId: string; question: string }): Promise<{ appellantId: string } | null>;
  cancelAppealClarification(input: { guildId: string; caseId: string; channelId: string; actorId: string; clarificationId: string }): Promise<boolean>;
  respondAppealClarification(input: { guildId: string; caseId: string; channelId: string; appellantId: string; clarificationId: string; answer: string }): Promise<{ staffId: string; question: string } | null>;
  decideAppeal(input: { guildId: string; caseId: string; channelId: string; actorId: string; decision: "accepted" | "rejected"; note: string }): Promise<{ appellantId: string; channelId: string } | null>;
  listCaseNotes(guildId: string, caseId: string): Promise<ModerationCaseNote[]>;
  pruneCases(guildId: string, retentionDays: number): Promise<number>;
  listAudit(guildId: string, filters: ModerationAuditFilters): Promise<ModerationAuditPage>;
  listModerationLogs(guildId: string, limit: number, offset: number): Promise<ModerationAuditLog[]>;
  writeAudit(input: Omit<ModerationAuditLog, "id" | "createdAt">): Promise<void>;
  recordMemberJoin(input: { guildId: string; userId: string; joinedAt: Date }): Promise<void>;
  getMemberPresenceHistory(guildId: string, userId: string): Promise<{ joins: number; leaves: number; lastLeftAt: Date | null; firstJoinAt: Date | null }>;
  /** What a banned account looked like, to recognise it on a new account (bot/moderation/ban-evasion.ts). */
  recordBanFingerprint?(input: BanFingerprint): Promise<void>;
  removeBanFingerprint?(guildId: string, userId: string): Promise<void>;
  listRecentBanFingerprints?(guildId: string, since: Date, limit: number): Promise<BanFingerprint[]>;
  getMemberJoinAt(guildId: string, userId: string): Promise<Date | null>;
  clearMemberJoinAt(guildId: string, userId: string, joinedAt: Date): Promise<void>;
  beginAction(input: { guildId: string; idempotencyKey: string; actorId: string; actionType: string; input: Record<string, unknown> }): Promise<{ created: boolean; action: ModerationActionLedger }>;
  getAction(guildId: string, idempotencyKey: string): Promise<ModerationActionLedger | null>;
  listActions(guildId: string, status: "pending" | "uncertain" | "applied" | "failed" | undefined, limit: number, offset: number): Promise<ModerationActionLedger[]>;
  completeAction(id: string, status: "applied" | "failed" | "uncertain", result?: Record<string, unknown>, error?: string): Promise<void>;
  reconcileAction(input: { guildId: string; actionId: string; actorId: string; status: "applied" | "failed" | "uncertain"; note: string; confirmedOffense?: { userId: string; resetAfterDays: number } }): Promise<ModerationActionLedger | null>;
  finalizeAction(input: { guildId: string; actionId: string; actorId: string; status: "applied" | "failed" | "uncertain"; caseId?: string; outcome: string; result?: Record<string, unknown>; error?: string; confirmedOffense?: { userId: string; resetAfterDays: number } }): Promise<{ offenseCount?: number }>;
  recordConfirmedOffense(input: { guildId: string; userId: string; resetAfterDays: number }): Promise<number>;
}

export type ProtectionToggleKey =
  | "protection" | "autoMod" | "wordFilter" | "linkBlock"
  | "antiRaid" | "antiSpam" | "antiFlood" | "suspiciousBehavior" | "ai"
  | "manualTools" | "cases" | "audit" | "escalation" | "embeds";

let schemaPromise: Promise<void> | undefined;

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

const APPEAL_STATUSES: readonly AppealStatus[] = ["pending", "accepted", "rejected"];

function appealFromRow(row: Record<string, unknown>): ModerationCaseAppeal {
  return {
    id: String(row.id),
    status: APPEAL_STATUSES.includes(row.status as AppealStatus) ? row.status as AppealStatus : "pending",
    appellantId: String(row.appellant_id),
    channelId: String(row.channel_id),
    source: row.source === "web" ? "web" : "ticket",
    body: row.body ? String(row.body) : null,
    createdAt: row.created_at as Date,
    decidedAt: (row.decided_at as Date | null) ?? null,
    decidedBy: row.decided_by ? String(row.decided_by) : null,
    decisionNote: row.decision_note ? String(row.decision_note) : null,
    clarification: row.pending_clarification_id && row.pending_clarification_question
      ? { id: String(row.pending_clarification_id), question: String(row.pending_clarification_question) }
      : null,
  };
}

function webAppealFromRow(row: Record<string, unknown>): ModerationWebAppeal {
  return {
    ...appealFromRow(row),
    guildId: String(row.guild_id),
    caseId: String(row.case_id),
    staffChannelId: row.staff_channel_id ? String(row.staff_channel_id) : null,
    staffMessageId: row.staff_message_id ? String(row.staff_message_id) : null,
  };
}

function caseFromRow(row: Record<string, unknown>): ModerationCase {
  const appeal = "appeal_status" in row
    ? { appealStatus: APPEAL_STATUSES.includes(row.appeal_status as AppealStatus) ? row.appeal_status as AppealStatus : null }
    : {};
  return {
    ...appeal,
    id: String(row.id), guildId: String(row.guild_id), subjectId: String(row.subject_id),
    actorId: row.actor_id ? String(row.actor_id) : null, actionType: String(row.action_type),
    reason: row.reason ? String(row.reason) : null,
    evidence: Array.isArray(row.evidence) ? row.evidence : [],
    status: row.status === "closed" ? "closed" : "open",
    metadata: asObject(row.metadata), createdAt: row.created_at as Date,
    updatedAt: row.updated_at as Date, closedAt: (row.closed_at as Date | null) ?? null,
    closedBy: row.closed_by ? String(row.closed_by) : null,
  };
}

function auditFromRow(row: Record<string, unknown>): ModerationAuditLog {
  return {
    id: String(row.id), guildId: String(row.guild_id),
    actorId: row.actor_id ? String(row.actor_id) : null, eventType: String(row.event_type),
    targetType: row.target_type ? String(row.target_type) : null,
    targetId: row.target_id ? String(row.target_id) : null,
    detail: asObject(row.detail), createdAt: row.created_at as Date,
  };
}

function ledgerFromRow(row: Record<string, unknown>): ModerationActionLedger {
  const status = row.status;
  return {
    id: String(row.id), guildId: String(row.guild_id), idempotencyKey: String(row.idempotency_key),
    actorId: String(row.actor_id), actionType: String(row.action_type),
    status: status === "applied" || status === "failed" || status === "uncertain" ? status : "pending",
    input: asObject(row.input), result: row.result ? asObject(row.result) : null,
    error: row.error ? String(row.error) : null, createdAt: row.created_at as Date,
    updatedAt: row.updated_at as Date,
  };
}

export class PostgresModerationStore implements ModerationStore {
  async ensureSchema(): Promise<void> {
    schemaPromise ??= (async () => {
      // Additive, idempotent bootstrap. This deliberately does not invoke
      // drizzle-kit push, which can attempt unrelated destructive changes.
      await pool.query(`
        CREATE TABLE IF NOT EXISTS moderation_configs (
          guild_id text PRIMARY KEY, config jsonb NOT NULL, version integer NOT NULL DEFAULT 1,
          updated_by text, updated_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE TABLE IF NOT EXISTS moderation_login_codes (
          id uuid PRIMARY KEY, guild_id text NOT NULL, user_id text NOT NULL,
          code_hash text NOT NULL UNIQUE, expires_at timestamptz NOT NULL,
          used_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE TABLE IF NOT EXISTS moderation_sessions (
          id uuid PRIMARY KEY, user_id text NOT NULL, token_hash text NOT NULL UNIQUE,
          csrf_token text NOT NULL, expires_at timestamptz NOT NULL, revoked_at timestamptz,
          created_at timestamptz NOT NULL DEFAULT now(), last_seen_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE TABLE IF NOT EXISTS moderation_cases (
          id uuid PRIMARY KEY, guild_id text NOT NULL, subject_id text NOT NULL, actor_id text,
          action_type text NOT NULL, reason text, evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
          status text NOT NULL DEFAULT 'open', metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
          created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
          closed_at timestamptz, closed_by text
        );
        CREATE TABLE IF NOT EXISTS moderation_case_notes (
          id uuid PRIMARY KEY, case_id uuid NOT NULL, guild_id text NOT NULL, author_id text NOT NULL,
          body text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE TABLE IF NOT EXISTS moderation_appeals (
          id uuid PRIMARY KEY, guild_id text NOT NULL, case_id uuid NOT NULL, appellant_id text NOT NULL,
          channel_id text NOT NULL, status text NOT NULL DEFAULT 'pending', created_at timestamptz NOT NULL DEFAULT now(),
          decided_at timestamptz, decided_by text, decision_note text,
          UNIQUE (guild_id, channel_id)
        );
        CREATE TABLE IF NOT EXISTS moderation_audit_logs (
          id uuid PRIMARY KEY, guild_id text NOT NULL, actor_id text, event_type text NOT NULL,
          target_type text, target_id text, detail jsonb NOT NULL DEFAULT '{}'::jsonb,
          created_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE TABLE IF NOT EXISTS moderation_ban_fingerprints (
          guild_id text NOT NULL, user_id text NOT NULL, username text NOT NULL DEFAULT '',
          global_name text, avatar_hash text, account_created_at timestamptz,
          banned_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (guild_id, user_id)
        );
        CREATE INDEX IF NOT EXISTS moderation_ban_fingerprints_recent_idx ON moderation_ban_fingerprints (guild_id, banned_at DESC);
        CREATE TABLE IF NOT EXISTS moderation_member_join_state (
          guild_id text NOT NULL, user_id text NOT NULL, joined_at timestamptz NOT NULL,
          updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (guild_id, user_id)
        );
        CREATE TABLE IF NOT EXISTS moderation_lockdowns (
          guild_id text NOT NULL, channel_id text NOT NULL, overwrites jsonb NOT NULL,
          created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (guild_id, channel_id)
        );
        CREATE TABLE IF NOT EXISTS moderation_offenses (
          guild_id text NOT NULL, user_id text NOT NULL, count integer NOT NULL DEFAULT 0,
          last_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (guild_id, user_id)
        );
        CREATE TABLE IF NOT EXISTS moderation_action_ledger (
          id uuid PRIMARY KEY, guild_id text NOT NULL, idempotency_key text NOT NULL, actor_id text NOT NULL,
          action_type text NOT NULL, status text NOT NULL, input jsonb NOT NULL, result jsonb, error text,
          created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
          UNIQUE (guild_id, idempotency_key)
        );
        CREATE INDEX IF NOT EXISTS moderation_login_codes_hash_idx ON moderation_login_codes (code_hash);
        CREATE INDEX IF NOT EXISTS moderation_sessions_token_idx ON moderation_sessions (token_hash);
        CREATE INDEX IF NOT EXISTS moderation_cases_guild_created_idx ON moderation_cases (guild_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS moderation_cases_guild_subject_idx ON moderation_cases (guild_id, subject_id);
        CREATE INDEX IF NOT EXISTS moderation_case_notes_case_idx ON moderation_case_notes (case_id, created_at);
        CREATE UNIQUE INDEX IF NOT EXISTS moderation_appeals_one_pending_idx ON moderation_appeals (guild_id, case_id) WHERE status = 'pending';
        CREATE INDEX IF NOT EXISTS moderation_audit_guild_created_idx ON moderation_audit_logs (guild_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS moderation_action_ledger_guild_created_idx ON moderation_action_ledger (guild_id, created_at DESC);
      `);
      await pool.query(`
        ALTER TABLE moderation_appeals
          ADD COLUMN IF NOT EXISTS pending_clarification_id uuid,
          ADD COLUMN IF NOT EXISTS pending_clarification_question text,
          ADD COLUMN IF NOT EXISTS pending_clarification_by text,
          ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'ticket',
          ADD COLUMN IF NOT EXISTS body text,
          ADD COLUMN IF NOT EXISTS staff_channel_id text,
          ADD COLUMN IF NOT EXISTS staff_message_id text;
      `);
    })();
    return schemaPromise;
  }

  async getConfig(guildId: string) {
    await this.ensureSchema();
    const { rows } = await pool.query<{ config: unknown; version: number; updated_at: Date }>(
      "SELECT config, version, updated_at FROM moderation_configs WHERE guild_id = $1",
      [guildId],
    );
    const row = rows[0];
    return row
      ? { config: parseModerationConfig(row.config), version: row.version, updatedAt: row.updated_at }
      : { config: defaultModerationConfig, version: 0, updatedAt: null };
  }

  async putConfig(guildId: string, config: ModerationConfig, updatedBy: string, expectedVersion: number) {
    await this.ensureSchema();
    const client = await pool.connect();
    let version: number;
    try {
      await client.query("BEGIN");
      // INSERT ... SELECT WHERE expectedVersion = 0 cannot reach ON CONFLICT
      // for any subsequent save: the SELECT produces no row at all. Use a
      // version-guarded UPDATE for existing rows and a guarded INSERT for the
      // first write. Both return no row on a stale revision.
      const { rows } = expectedVersion === 0
        ? await client.query<{ version: number }>(
          `INSERT INTO moderation_configs (guild_id, config, version, updated_by, updated_at)
           VALUES ($1, $2::jsonb, 1, $3, now())
           ON CONFLICT (guild_id) DO NOTHING RETURNING version`,
          [guildId, JSON.stringify(config), updatedBy],
        )
        : await client.query<{ version: number }>(
          `UPDATE moderation_configs SET config = $2::jsonb, updated_by = $3,
             updated_at = now(), version = version + 1
           WHERE guild_id = $1 AND version = $4 RETURNING version`,
          [guildId, JSON.stringify(config), updatedBy, expectedVersion],
        );
      if (!rows[0]) throw new ModerationRevisionConflictError();
      await this.insertAudit(client, {
        guildId, actorId: updatedBy, eventType: "config.updated", targetType: "config",
        targetId: guildId, detail: { version: rows[0].version },
      });
      await client.query("COMMIT");
      version = rows[0].version;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    // Retention is best-effort housekeeping after the config and audit commit.
    // It must not turn a committed write into a reported failure.
    try {
      await this.pruneCases(guildId, config.cases.retentionDays);
    } catch (error) {
      logger.warn({ error, guildId }, "Moderation case retention failed after config save");
    }
    return { config, version };
  }

  async putProtectionToggle(
    guildId: string,
    key: ProtectionToggleKey,
    enabled: boolean,
    updatedBy: string,
  ) {
    await this.ensureSchema();
    const client = await pool.connect();
    let saved: { config: ModerationConfig; previousConfig: ModerationConfig; version: number };
    try {
      await client.query("BEGIN");
      // Serialize first-write toggles too. FOR UPDATE cannot lock a row that
      // does not exist yet, so an advisory transaction lock closes that gap.
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [guildId]);
      const { rows } = await client.query<{ config: unknown; version: number }>(
        "SELECT config, version FROM moderation_configs WHERE guild_id = $1 FOR UPDATE",
        [guildId],
      );
      const current = rows[0]
        ? { config: parseModerationConfig(rows[0].config), version: rows[0].version }
        : { config: defaultModerationConfig, version: 0 };
      const nextConfig: ModerationConfig = { ...current.config };

      if (key === "protection") {
        nextConfig.protection = { ...current.config.protection, enabled };
      } else if (key === "autoMod") {
        nextConfig.autoMod = { ...current.config.autoMod, enabled };
      } else if (key === "wordFilter" || key === "linkBlock") {
        nextConfig.autoMod = {
          ...current.config.autoMod,
          // Turning on a child rule must also turn on its AutoMod parent.
          enabled: enabled ? true : current.config.autoMod.enabled,
          [key]: { ...current.config.autoMod[key], enabled },
        };
      } else if (key === "antiRaid") {
        nextConfig.antiRaid = { ...current.config.antiRaid, enabled };
      } else if (key === "antiSpam") {
        nextConfig.antiSpam = { ...current.config.antiSpam, enabled };
      } else if (key === "antiFlood") {
        nextConfig.antiFlood = { ...current.config.antiFlood, enabled };
      } else if (key === "suspiciousBehavior") {
        nextConfig.suspiciousBehavior = { ...current.config.suspiciousBehavior, enabled };
      } else if (key === "ai") {
        nextConfig.ai = { ...current.config.ai, enabled };
      } else if (key === "manualTools") {
        nextConfig.manualTools = { ...current.config.manualTools, enabled };
      } else if (key === "cases") {
        nextConfig.cases = { ...current.config.cases, enabled };
      } else if (key === "audit") {
        nextConfig.audit = { ...current.config.audit, enabled };
      } else if (key === "escalation") {
        nextConfig.escalation = { ...current.config.escalation, enabled };
      } else {
        nextConfig.embeds = { ...current.config.embeds, enabled };
      }

      const nextVersion = current.version + 1;
      await client.query(
        `INSERT INTO moderation_configs (guild_id, config, version, updated_by, updated_at)
         VALUES ($1, $2::jsonb, $3, $4, now())
         ON CONFLICT (guild_id) DO UPDATE SET config = EXCLUDED.config,
           version = EXCLUDED.version, updated_by = EXCLUDED.updated_by, updated_at = now()`,
        [guildId, JSON.stringify(nextConfig), nextVersion, updatedBy],
      );
      await this.insertAudit(client, {
        guildId,
        actorId: updatedBy,
        eventType: "config.updated",
        targetType: "config",
        targetId: guildId,
        detail: { version: nextVersion, protectionToggle: key, enabled },
      });
      await client.query("COMMIT");
      saved = { config: nextConfig, previousConfig: current.config, version: nextVersion };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    try {
      await this.pruneCases(guildId, saved.config.cases.retentionDays);
    } catch (error) {
      logger.warn({ error, guildId }, "Moderation case retention failed after protection toggle");
    }
    return saved;
  }

  async createLoginCode(input: { guildId: string; userId: string; codeHash: string; expiresAt: Date }) {
    await this.ensureSchema();
    await pool.query(
      "INSERT INTO moderation_login_codes (id, guild_id, user_id, code_hash, expires_at) VALUES ($1, $2, $3, $4, $5)",
      [randomUUID(), input.guildId, input.userId, input.codeHash, input.expiresAt],
    );
  }

  async consumeLoginCode(codeHash: string) {
    await this.ensureSchema();
    const { rows } = await pool.query<{ guild_id: string; user_id: string }>(
      `UPDATE moderation_login_codes SET used_at = now()
       WHERE id = (SELECT id FROM moderation_login_codes
         WHERE code_hash = $1 AND used_at IS NULL AND expires_at > now()
         ORDER BY created_at DESC LIMIT 1 FOR UPDATE SKIP LOCKED)
       RETURNING guild_id, user_id`,
      [codeHash],
    );
    return rows[0] ? { guildId: rows[0].guild_id, userId: rows[0].user_id } : null;
  }

  async createSession(input: Omit<ModerationSession, "revokedAt">) {
    await this.ensureSchema();
    await pool.query(
      "INSERT INTO moderation_sessions (id, user_id, token_hash, csrf_token, expires_at) VALUES ($1, $2, $3, $4, $5)",
      [input.id, input.userId, input.tokenHash, input.csrfToken, input.expiresAt],
    );
  }

  async getSession(tokenHash: string): Promise<ModerationSession | null> {
    await this.ensureSchema();
    const { rows } = await pool.query<ModerationSession>(
      `UPDATE moderation_sessions SET last_seen_at = now()
       WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > now()
       RETURNING id, user_id AS "userId", token_hash AS "tokenHash", csrf_token AS "csrfToken",
         expires_at AS "expiresAt", revoked_at AS "revokedAt"`,
      [tokenHash],
    );
    return rows[0] ?? null;
  }

  async revokeSession(tokenHash: string) {
    await this.ensureSchema();
    await pool.query("UPDATE moderation_sessions SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL", [tokenHash]);
  }

  async listCases(guildId: string, filters: CaseListFilters) {
    await this.ensureSchema();
    const params: unknown[] = [guildId];
    const clauses = ["c.guild_id = $1"];
    if (filters.status) { params.push(filters.status); clauses.push(`c.status = $${params.length}`); }
    if (filters.userId) { params.push(filters.userId); clauses.push(`c.subject_id = $${params.length}`); }
    if (filters.actionType) { params.push(filters.actionType); clauses.push(`c.action_type = $${params.length}`); }
    params.push(filters.limit, filters.offset);
    const { rows } = await pool.query<Record<string, unknown>>(
      `SELECT c.*,
         (SELECT a.status FROM moderation_appeals a
          WHERE a.guild_id = c.guild_id AND a.case_id = c.id
          ORDER BY a.created_at DESC LIMIT 1) AS appeal_status
       FROM moderation_cases c WHERE ${clauses.join(" AND ")}
       ORDER BY c.created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    return rows.map(caseFromRow);
  }

  async countCases(guildId: string, filters: Pick<CaseListFilters, "userId" | "actionType">) {
    await this.ensureSchema();
    const params: unknown[] = [guildId];
    const clauses = ["guild_id = $1"];
    if (filters.userId) { params.push(filters.userId); clauses.push(`subject_id = $${params.length}`); }
    if (filters.actionType) { params.push(filters.actionType); clauses.push(`action_type = $${params.length}`); }
    const { rows } = await pool.query<{ status: string; count: string }>(
      `SELECT status, COUNT(*)::text AS count FROM moderation_cases WHERE ${clauses.join(" AND ")} GROUP BY status`,
      params,
    );
    const count = (status: CaseStatus) => Number(rows.find((row) => row.status === status)?.count ?? 0);
    return { open: count("open"), closed: count("closed") };
  }

  async getLatestAppeal(guildId: string, caseId: string): Promise<ModerationCaseAppeal | null> {
    await this.ensureSchema();
    const { rows } = await pool.query<Record<string, unknown>>(
      `SELECT * FROM moderation_appeals WHERE guild_id = $1 AND case_id = $2
       ORDER BY created_at DESC LIMIT 1`,
      [guildId, caseId],
    );
    return rows[0] ? appealFromRow(rows[0]) : null;
  }

  async createWebAppeal(input: { guildId: string; caseId: string; appellantId: string; body: string }): Promise<ModerationWebAppeal | null> {
    await this.ensureSchema();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const caseResult = await client.query<{ subject_id: string; action_type: string }>(
        "SELECT subject_id, action_type FROM moderation_cases WHERE guild_id = $1 AND id = $2 FOR UPDATE",
        [input.guildId, input.caseId],
      );
      const found = caseResult.rows[0];
      if (found?.subject_id !== input.appellantId || found.action_type !== "ban") {
        await client.query("ROLLBACK");
        return null;
      }
      const id = randomUUID();
      // At most one waiting appeal per case (moderation_appeals_one_pending_idx).
      const inserted = await client.query<Record<string, unknown>>(
        `INSERT INTO moderation_appeals (id, guild_id, case_id, appellant_id, channel_id, source, body)
         VALUES ($1, $2, $3, $4, $5, 'web', $6) ON CONFLICT DO NOTHING RETURNING *`,
        [id, input.guildId, input.caseId, input.appellantId, webAppealChannelId(id), input.body],
      );
      if (!inserted.rowCount) {
        await client.query("ROLLBACK");
        return null;
      }
      await client.query(
        `INSERT INTO moderation_case_notes (id, case_id, guild_id, author_id, body)
         VALUES ($1, $2, $3, $4, $5)`,
        [randomUUID(), input.caseId, input.guildId, input.appellantId, `Contestație depusă pe site:\n${input.body}`],
      );
      await this.insertAudit(client, {
        guildId: input.guildId, actorId: input.appellantId, eventType: "case.appeal_submitted",
        targetType: "case", targetId: input.caseId, detail: { source: "web", appealId: id },
      });
      await client.query("COMMIT");
      return webAppealFromRow(inserted.rows[0]!);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async getWebAppeal(guildId: string, appealId: string): Promise<ModerationWebAppeal | null> {
    await this.ensureSchema();
    const { rows } = await pool.query<Record<string, unknown>>(
      "SELECT * FROM moderation_appeals WHERE guild_id = $1 AND id = $2 AND source = 'web'",
      [guildId, appealId],
    );
    return rows[0] ? webAppealFromRow(rows[0]) : null;
  }

  async setAppealStaffMessage(input: { guildId: string; appealId: string; channelId: string; messageId: string }): Promise<void> {
    await this.ensureSchema();
    await pool.query(
      "UPDATE moderation_appeals SET staff_channel_id = $3, staff_message_id = $4 WHERE guild_id = $1 AND id = $2",
      [input.guildId, input.appealId, input.channelId, input.messageId],
    );
  }

  async getCase(guildId: string, caseId: string) {
    await this.ensureSchema();
    const { rows } = await pool.query<Record<string, unknown>>(
      "SELECT * FROM moderation_cases WHERE guild_id = $1 AND id = $2", [guildId, caseId],
    );
    return rows[0] ? caseFromRow(rows[0]) : null;
  }

  async createCase(input: {
    guildId: string; subjectId: string; actorId: string | null; actionType: string;
    reason?: string; evidence?: unknown[]; metadata?: Record<string, unknown>;
  }) {
    const evidence = EvidenceSchema.parse(input.evidence ?? []);
    await this.ensureSchema();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query<Record<string, unknown>>(
        `INSERT INTO moderation_cases (id, guild_id, subject_id, actor_id, action_type, reason, evidence, metadata)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb) RETURNING *`,
        [randomUUID(), input.guildId, input.subjectId, input.actorId, input.actionType,
          input.reason ?? null, JSON.stringify(evidence), JSON.stringify(input.metadata ?? {})],
      );
      await this.insertAudit(client, {
        guildId: input.guildId, actorId: input.actorId, eventType: "case.created",
        targetType: "case", targetId: String(rows[0].id), detail: { actionType: input.actionType },
      });
      await client.query("COMMIT");
      return caseFromRow(rows[0]);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async updateCase(input: { guildId: string; caseId: string; status?: CaseStatus; reason?: string; evidence?: unknown[]; actorId: string }) {
    await this.ensureSchema();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query<Record<string, unknown>>(
        `UPDATE moderation_cases SET status = COALESCE($3, status), reason = COALESCE($4, reason),
          evidence = COALESCE($5::jsonb, evidence),
          updated_at = now(), closed_at = CASE WHEN $3 = 'closed' THEN now() ELSE closed_at END,
          closed_by = CASE WHEN $3 = 'closed' THEN $6 ELSE closed_by END
         WHERE guild_id = $1 AND id = $2 RETURNING *`,
        [input.guildId, input.caseId, input.status ?? null, input.reason ?? null,
          input.evidence === undefined ? null : JSON.stringify(EvidenceSchema.parse(input.evidence)), input.actorId],
      );
      if (!rows[0]) { await client.query("ROLLBACK"); return null; }
      await this.insertAudit(client, {
        guildId: input.guildId, actorId: input.actorId, eventType: "case.updated",
        targetType: "case", targetId: input.caseId, detail: { status: input.status, reasonChanged: input.reason !== undefined, evidenceChanged: input.evidence !== undefined },
      });
      await client.query("COMMIT");
      return caseFromRow(rows[0]);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async addCaseNote(input: { guildId: string; caseId: string; authorId: string; body: string }) {
    await this.ensureSchema();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const exists = await client.query("SELECT 1 FROM moderation_cases WHERE guild_id = $1 AND id = $2", [input.guildId, input.caseId]);
      if (!exists.rowCount) { await client.query("ROLLBACK"); return null; }
      const id = randomUUID();
      const { rows } = await client.query<ModerationCaseNote>(
        `INSERT INTO moderation_case_notes (id, case_id, guild_id, author_id, body)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, case_id AS "caseId", guild_id AS "guildId", author_id AS "authorId", body, created_at AS "createdAt"`,
        [id, input.caseId, input.guildId, input.authorId, input.body],
      );
      await this.insertAudit(client, {
        guildId: input.guildId, actorId: input.authorId, eventType: "case.note_added",
        targetType: "case", targetId: input.caseId, detail: {},
      });
      await client.query("COMMIT");
      return rows[0];
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async listCaseNotes(guildId: string, caseId: string) {
    await this.ensureSchema();
    const { rows } = await pool.query<ModerationCaseNote>(
      `SELECT id, case_id AS "caseId", guild_id AS "guildId", author_id AS "authorId", body, created_at AS "createdAt"
       FROM moderation_case_notes WHERE guild_id = $1 AND case_id = $2 ORDER BY created_at ASC`,
      [guildId, caseId],
    );
    return rows;
  }

  async createAppeal(input: { guildId: string; caseId: string; appellantId: string; channelId: string; reason: string }) {
    await this.ensureSchema();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const caseResult = await client.query<{ subject_id: string }>(
        "SELECT subject_id FROM moderation_cases WHERE guild_id = $1 AND id = $2 FOR UPDATE",
        [input.guildId, input.caseId],
      );
      if (caseResult.rows[0]?.subject_id !== input.appellantId) {
        await client.query("ROLLBACK");
        return false;
      }
      const inserted = await client.query(
        `INSERT INTO moderation_appeals (id, guild_id, case_id, appellant_id, channel_id)
         VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING RETURNING id`,
        [randomUUID(), input.guildId, input.caseId, input.appellantId, input.channelId],
      );
      if (!inserted.rowCount) {
        await client.query("ROLLBACK");
        return false;
      }
      await client.query(
        `INSERT INTO moderation_case_notes (id, case_id, guild_id, author_id, body)
         VALUES ($1, $2, $3, $4, $5)`,
        [randomUUID(), input.caseId, input.guildId, input.appellantId, `Contestație depusă în ticketul <#${input.channelId}>. Motiv: ${input.reason}`],
      );
      await this.insertAudit(client, {
        guildId: input.guildId, actorId: input.appellantId, eventType: "case.appeal_submitted",
        targetType: "case", targetId: input.caseId, detail: { channelId: input.channelId },
      });
      await client.query("COMMIT");
      return true;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async getPendingAppealClarification(input: {
    guildId: string; caseId: string; channelId: string; clarificationId: string;
  }) {
    await this.ensureSchema();
    const client = await pool.connect();
    try {
      const { rows } = await client.query<{ appellant_id: string; pending_clarification_question: string }>(
        `SELECT appellant_id, pending_clarification_question
         FROM moderation_appeals
         WHERE guild_id = $1 AND case_id = $2 AND channel_id = $3
           AND status = 'pending' AND pending_clarification_id = $4`,
        [input.guildId, input.caseId, input.channelId, input.clarificationId],
      );
      const row = rows[0];
      return row?.pending_clarification_question
        ? { appellantId: row.appellant_id, question: row.pending_clarification_question }
        : null;
    } finally {
      client.release();
    }
  }

  async requestAppealClarification(input: {
    guildId: string; caseId: string; channelId: string; actorId: string;
    clarificationId: string; question: string;
  }) {
    await this.ensureSchema();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const updated = await client.query<{ appellant_id: string }>(
        `UPDATE moderation_appeals
         SET pending_clarification_id = $4,
             pending_clarification_question = $5,
             pending_clarification_by = $6
         WHERE guild_id = $1 AND case_id = $2 AND channel_id = $3
           AND status = 'pending' AND pending_clarification_id IS NULL
         RETURNING appellant_id`,
        [input.guildId, input.caseId, input.channelId, input.clarificationId, input.question, input.actorId],
      );
      if (!updated.rowCount) {
        await client.query("ROLLBACK");
        return null;
      }
      await client.query(
        `INSERT INTO moderation_case_notes (id, case_id, guild_id, author_id, body)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          randomUUID(), input.caseId, input.guildId, input.actorId,
          `Personalul <@${input.actorId}> a solicitat clarificări pentru contestația ${appealPlace(input.channelId)}:\n${input.question}`,
        ],
      );
      await this.insertAudit(client, {
        guildId: input.guildId, actorId: input.actorId,
        eventType: "case.appeal_clarification_requested",
        targetType: "case", targetId: input.caseId,
        detail: { channelId: input.channelId, clarificationId: input.clarificationId },
      });
      await client.query("COMMIT");
      return { appellantId: updated.rows[0]!.appellant_id };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async cancelAppealClarification(input: {
    guildId: string; caseId: string; channelId: string; actorId: string; clarificationId: string;
  }) {
    await this.ensureSchema();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const cancelled = await client.query(
        `UPDATE moderation_appeals
         SET pending_clarification_id = NULL,
             pending_clarification_question = NULL,
             pending_clarification_by = NULL
         WHERE guild_id = $1 AND case_id = $2 AND channel_id = $3
           AND pending_clarification_id = $4 AND status = 'pending'
         RETURNING id`,
        [input.guildId, input.caseId, input.channelId, input.clarificationId],
      );
      if (!cancelled.rowCount) {
        await client.query("ROLLBACK");
        return false;
      }
      await client.query(
        `INSERT INTO moderation_case_notes (id, case_id, guild_id, author_id, body)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          randomUUID(), input.caseId, input.guildId, input.actorId,
          `Solicitarea de clarificări nu a putut fi publicată ${input.channelId.startsWith("web:") ? "pe site" : `în ticketul <#${input.channelId}>`} și a fost anulată.`,
        ],
      );
      await this.insertAudit(client, {
        guildId: input.guildId, actorId: input.actorId,
        eventType: "case.appeal_clarification_delivery_failed",
        targetType: "case", targetId: input.caseId,
        detail: { channelId: input.channelId, clarificationId: input.clarificationId },
      });
      await client.query("COMMIT");
      return true;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async respondAppealClarification(input: {
    guildId: string; caseId: string; channelId: string; appellantId: string;
    clarificationId: string; answer: string;
  }) {
    await this.ensureSchema();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const pending = await client.query<{
        pending_clarification_question: string; pending_clarification_by: string;
      }>(
        `SELECT pending_clarification_question, pending_clarification_by
         FROM moderation_appeals
         WHERE guild_id = $1 AND case_id = $2 AND channel_id = $3
           AND appellant_id = $4 AND pending_clarification_id = $5 AND status = 'pending'
         FOR UPDATE`,
        [input.guildId, input.caseId, input.channelId, input.appellantId, input.clarificationId],
      );
      const row = pending.rows[0];
      if (!row) {
        await client.query("ROLLBACK");
        return null;
      }
      await client.query(
        `UPDATE moderation_appeals
         SET pending_clarification_id = NULL,
             pending_clarification_question = NULL,
             pending_clarification_by = NULL
         WHERE guild_id = $1 AND case_id = $2 AND channel_id = $3
           AND appellant_id = $4 AND pending_clarification_id = $5 AND status = 'pending'`,
        [input.guildId, input.caseId, input.channelId, input.appellantId, input.clarificationId],
      );
      await client.query(
        `INSERT INTO moderation_case_notes (id, case_id, guild_id, author_id, body)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          randomUUID(), input.caseId, input.guildId, input.appellantId,
          `Răspuns la solicitarea de clarificări a personalului <@${row.pending_clarification_by}>:\n${input.answer}`,
        ],
      );
      await this.insertAudit(client, {
        guildId: input.guildId, actorId: input.appellantId,
        eventType: "case.appeal_clarification_answered",
        targetType: "case", targetId: input.caseId,
        detail: { channelId: input.channelId, clarificationId: input.clarificationId },
      });
      await client.query("COMMIT");
      return { staffId: row.pending_clarification_by, question: row.pending_clarification_question };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async decideAppeal(input: { guildId: string; caseId: string; channelId: string; actorId: string; decision: "accepted" | "rejected"; note: string }) {
    await this.ensureSchema();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const updated = await client.query<{ appellant_id: string; channel_id: string }>(
        `UPDATE moderation_appeals SET status = $3, decided_at = now(), decided_by = $4, decision_note = $5
         WHERE guild_id = $1 AND case_id = $2 AND channel_id = $6 AND status = 'pending' RETURNING appellant_id, channel_id`,
        [input.guildId, input.caseId, input.decision, input.actorId, input.note, input.channelId],
      );
      if (!updated.rowCount) {
        await client.query("ROLLBACK");
        return null;
      }
      const label = input.decision === "accepted" ? "acceptată" : "respinsă";
      await client.query(
        `INSERT INTO moderation_case_notes (id, case_id, guild_id, author_id, body)
         VALUES ($1, $2, $3, $4, $5)`,
        [randomUUID(), input.caseId, input.guildId, input.actorId, `Contestație ${label} de <@${input.actorId}>. Notă staff: ${input.note}`],
      );
      await this.insertAudit(client, {
        guildId: input.guildId, actorId: input.actorId, eventType: `case.appeal_${input.decision}`,
        targetType: "case", targetId: input.caseId, detail: { appellantId: updated.rows[0]!.appellant_id },
      });
      await client.query("COMMIT");
      return { appellantId: updated.rows[0]!.appellant_id, channelId: updated.rows[0]!.channel_id };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async pruneCases(guildId: string, retentionDays: number): Promise<number> {
    await this.ensureSchema();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query<{ id: string }>(
        `DELETE FROM moderation_cases
         WHERE guild_id = $1 AND created_at < now() - ($2::integer * interval '1 day')
         RETURNING id`,
        [guildId, retentionDays],
      );
      if (rows.length) {
        await client.query(
          "DELETE FROM moderation_appeals WHERE guild_id = $1 AND case_id = ANY($2::uuid[])",
          [guildId, rows.map((row) => row.id)],
        );
        await client.query(
          "DELETE FROM moderation_case_notes WHERE guild_id = $1 AND case_id = ANY($2::uuid[])",
          [guildId, rows.map((row) => row.id)],
        );
        await this.insertAudit(client, {
          guildId, actorId: null, eventType: "cases.pruned", targetType: "case",
          targetId: null, detail: { count: rows.length, retentionDays },
        });
      }
      await client.query("COMMIT");
      return rows.length;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async listAudit(guildId: string, filters: ModerationAuditFilters): Promise<ModerationAuditPage> {
    await this.ensureSchema();
    const values: unknown[] = [guildId];
    const conditions = ["guild_id = $1"];
    const addValue = (value: unknown) => {
      values.push(value);
      return `$${values.length}`;
    };

    if (filters.start) conditions.push(`created_at >= ${addValue(filters.start)}`);
    if (filters.end) conditions.push(`created_at <= ${addValue(filters.end)}`);
    if (filters.category !== "all") {
      const categoryParam = addValue(filters.category);
      conditions.push(`(
        CASE
          WHEN lower(event_type) LIKE 'discord.message%' THEN 'messages'
          WHEN lower(event_type) LIKE 'discord.member%' THEN 'members'
          WHEN lower(event_type) LIKE 'discord.channel%' THEN 'channels'
          WHEN lower(event_type) LIKE 'discord.guild_role%' OR lower(event_type) LIKE 'discord.guildrole%' THEN 'roles'
          WHEN lower(event_type) LIKE 'discord.voice%' THEN 'voice'
          WHEN lower(event_type) LIKE 'discord.invite%' THEN 'invites'
          WHEN lower(event_type) LIKE 'discord.thread%' OR lower(event_type) LIKE 'discord.emoji%'
            OR lower(event_type) = 'discord.guild_update' THEN 'channels'
          WHEN lower(event_type) LIKE 'discord.guild_ban%' THEN 'moderation'
          WHEN lower(event_type) LIKE 'config.%' OR lower(event_type) LIKE 'case.%'
            OR lower(event_type) LIKE 'cases.%' OR lower(event_type) LIKE 'action.%' THEN 'moderation'
          WHEN lower(event_type) LIKE 'raid.%' OR lower(event_type) LIKE 'suspicious.%'
            OR lower(event_type) LIKE 'spam.%' OR lower(event_type) LIKE 'automod.%'
            OR lower(event_type) LIKE 'ai.%' OR lower(event_type) LIKE 'event.%' THEN 'security'
          ELSE 'other'
        END
      ) = ${categoryParam}`);
    }
    if (filters.search) {
      const searchParam = addValue(filters.search);
      conditions.push(`position(lower(${searchParam}) in lower(concat_ws(
        ' ', event_type, actor_id, target_type, target_id, detail::text
      ))) > 0`);
    }

    const where = conditions.join(" AND ");
    const countValues = [...values];
    const pageLimit = addValue(filters.limit);
    const pageOffset = addValue(filters.offset);
    const [countResult, pageResult] = await Promise.all([
      pool.query<{ total: string | number }>(
        `SELECT COUNT(*) AS total FROM moderation_audit_logs WHERE ${where}`,
        countValues,
      ),
      pool.query<Record<string, unknown>>(
        `SELECT * FROM moderation_audit_logs
         WHERE ${where}
         ORDER BY created_at DESC, id DESC
         LIMIT ${pageLimit} OFFSET ${pageOffset}`,
        values,
      ),
    ]);
    return {
      items: pageResult.rows.map(auditFromRow),
      total: Number(countResult.rows[0]?.total ?? 0),
    };
  }

  async listModerationLogs(guildId: string, limit: number, offset: number) {
    await this.ensureSchema();
    // This staff-facing feed intentionally excludes owner-only configuration
    // and case-management audit events. It contains actual enforcement output.
    const { rows } = await pool.query<Record<string, unknown>>(
      `SELECT * FROM moderation_audit_logs
       WHERE guild_id = $1 AND (
         event_type LIKE 'action.%' OR event_type LIKE 'automod.%' OR
         event_type LIKE 'ai.%' OR event_type LIKE 'raid.%'
       )
       ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
      [guildId, limit, offset],
    );
    return rows.map(auditFromRow);
  }

  async writeAudit(input: Omit<ModerationAuditLog, "id" | "createdAt">) {
    await this.ensureSchema();
    await this.insertAudit(pool, input);
  }

  async recordBanFingerprint(input: BanFingerprint): Promise<void> {
    await this.ensureSchema();
    await pool.query(
      `INSERT INTO moderation_ban_fingerprints (guild_id, user_id, username, global_name, avatar_hash, account_created_at, banned_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (guild_id, user_id) DO UPDATE SET username = EXCLUDED.username, global_name = EXCLUDED.global_name,
         avatar_hash = EXCLUDED.avatar_hash, account_created_at = EXCLUDED.account_created_at, banned_at = EXCLUDED.banned_at`,
      [input.guildId, input.userId, input.username.slice(0, 64), input.globalName?.slice(0, 64) ?? null, input.avatarHash, input.accountCreatedAt, input.bannedAt],
    );
  }

  async removeBanFingerprint(guildId: string, userId: string): Promise<void> {
    await this.ensureSchema();
    await pool.query("DELETE FROM moderation_ban_fingerprints WHERE guild_id = $1 AND user_id = $2", [guildId, userId]);
  }

  async listRecentBanFingerprints(guildId: string, since: Date, limit: number): Promise<BanFingerprint[]> {
    await this.ensureSchema();
    const { rows } = await pool.query<Record<string, unknown>>(
      `SELECT * FROM moderation_ban_fingerprints WHERE guild_id = $1 AND banned_at >= $2 ORDER BY banned_at DESC LIMIT $3`,
      [guildId, since, limit],
    );
    return rows.map((row) => ({
      guildId: String(row.guild_id), userId: String(row.user_id), username: String(row.username ?? ""),
      globalName: row.global_name == null ? null : String(row.global_name), avatarHash: row.avatar_hash == null ? null : String(row.avatar_hash),
      accountCreatedAt: row.account_created_at ? new Date(String(row.account_created_at)) : null, bannedAt: new Date(String(row.banned_at)),
    }));
  }

  async recordMemberJoin(input: { guildId: string; userId: string; joinedAt: Date }): Promise<void> {
    await this.ensureSchema();
    await pool.query(
      `INSERT INTO moderation_member_join_state (guild_id, user_id, joined_at)
       VALUES ($1, $2, $3)
       ON CONFLICT (guild_id, user_id) DO UPDATE
       SET joined_at = EXCLUDED.joined_at, updated_at = now()`,
      [input.guildId, input.userId, input.joinedAt],
    );
  }

  /** De câte ori a intrat și a ieșit un membru, după jurnalul serverului (fără evenimentul de acum). */
  async getMemberPresenceHistory(guildId: string, userId: string): Promise<{ joins: number; leaves: number; lastLeftAt: Date | null; firstJoinAt: Date | null }> {
    await this.ensureSchema();
    const { rows } = await pool.query<{ event_type: string; total: string; first_at: Date; last_at: Date }>(
      `SELECT event_type, COUNT(*) AS total, MIN(created_at) AS first_at, MAX(created_at) AS last_at
       FROM moderation_audit_logs
       WHERE guild_id = $1 AND target_id = $2 AND event_type IN ('discord.member_join', 'discord.member_leave')
       GROUP BY event_type`,
      [guildId, userId],
    );
    const join = rows.find((row) => row.event_type === "discord.member_join");
    const leave = rows.find((row) => row.event_type === "discord.member_leave");
    return {
      joins: Number(join?.total ?? 0),
      leaves: Number(leave?.total ?? 0),
      lastLeftAt: leave?.last_at ? new Date(leave.last_at) : null,
      firstJoinAt: join?.first_at ? new Date(join.first_at) : null,
    };
  }

  async getMemberJoinAt(guildId: string, userId: string): Promise<Date | null> {
    await this.ensureSchema();
    const { rows } = await pool.query<{ joined_at: Date }>(
      "SELECT joined_at FROM moderation_member_join_state WHERE guild_id = $1 AND user_id = $2",
      [guildId, userId],
    );
    return rows[0]?.joined_at ? new Date(rows[0].joined_at) : null;
  }

  async clearMemberJoinAt(guildId: string, userId: string, joinedAt: Date): Promise<void> {
    await this.ensureSchema();
    await pool.query(
      `DELETE FROM moderation_member_join_state
       WHERE guild_id = $1 AND user_id = $2 AND joined_at = $3`,
      [guildId, userId, joinedAt],
    );
  }

  async beginAction(input: { guildId: string; idempotencyKey: string; actorId: string; actionType: string; input: Record<string, unknown> }) {
    await this.ensureSchema();
    const id = randomUUID();
    const { rows } = await pool.query<Record<string, unknown>>(
      `INSERT INTO moderation_action_ledger (id, guild_id, idempotency_key, actor_id, action_type, status, input)
       VALUES ($1, $2, $3, $4, $5, 'pending', $6::jsonb)
       ON CONFLICT (guild_id, idempotency_key) DO NOTHING RETURNING *`,
      [id, input.guildId, input.idempotencyKey, input.actorId, input.actionType, JSON.stringify(input.input)],
    );
    if (rows[0]) return { created: true, action: ledgerFromRow(rows[0]) };
    const existing = await pool.query<Record<string, unknown>>(
      "SELECT * FROM moderation_action_ledger WHERE guild_id = $1 AND idempotency_key = $2",
      [input.guildId, input.idempotencyKey],
    );
    if (!existing.rows[0]) throw new Error("Action ledger conflict could not be resolved");
    return { created: false, action: ledgerFromRow(existing.rows[0]) };
  }

  async getAction(guildId: string, idempotencyKey: string) {
    await this.ensureSchema();
    const { rows } = await pool.query<Record<string, unknown>>(
      "SELECT * FROM moderation_action_ledger WHERE guild_id = $1 AND idempotency_key = $2",
      [guildId, idempotencyKey],
    );
    return rows[0] ? ledgerFromRow(rows[0]) : null;
  }

  async listActions(guildId: string, status: "pending" | "uncertain" | "applied" | "failed" | undefined, limit: number, offset: number) {
    await this.ensureSchema();
    const params: unknown[] = [guildId, limit, offset];
    const where = status ? "guild_id = $1 AND status = $4" : "guild_id = $1";
    if (status) params.push(status);
    const { rows } = await pool.query<Record<string, unknown>>(
      `SELECT * FROM moderation_action_ledger WHERE ${where} ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
      params,
    );
    return rows.map(ledgerFromRow);
  }

  async completeAction(id: string, status: "applied" | "failed" | "uncertain", result?: Record<string, unknown>, error?: string) {
    await this.ensureSchema();
    await pool.query(
      `UPDATE moderation_action_ledger SET status = $2, result = $3::jsonb, error = $4, updated_at = now()
       WHERE id = $1 AND status = 'pending'`,
      [id, status, result ? JSON.stringify(result) : null, error?.slice(0, 500) ?? null],
    );
  }

  async reconcileAction(input: { guildId: string; actionId: string; actorId: string; status: "applied" | "failed" | "uncertain"; note: string; confirmedOffense?: { userId: string; resetAfterDays: number } }) {
    await this.ensureSchema();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query<Record<string, unknown>>(
        `UPDATE moderation_action_ledger SET status = $3, error = $4, updated_at = now()
         WHERE guild_id = $1 AND id = $2 AND status IN ('pending', 'uncertain') RETURNING *`,
        [input.guildId, input.actionId, input.status, input.note],
      );
      if (!rows[0]) { await client.query("ROLLBACK"); return null; }
      await client.query(
        `UPDATE moderation_cases SET metadata = metadata || $3::jsonb, updated_at = now()
         WHERE guild_id = $1 AND metadata->>'ledgerActionId' = $2`,
        [input.guildId, input.actionId, JSON.stringify({ outcome: input.status, reconciled: true, reconciliationNote: input.note })],
      );
      if (input.status === "applied" && input.confirmedOffense) {
        const resetAt = new Date(Date.now() - input.confirmedOffense.resetAfterDays * 86_400_000);
        await client.query(
          `INSERT INTO moderation_offenses (guild_id, user_id, count, last_at) VALUES ($1, $2, 1, now())
           ON CONFLICT (guild_id, user_id) DO UPDATE SET count = CASE WHEN moderation_offenses.last_at < $3 THEN 1 ELSE moderation_offenses.count + 1 END, last_at = now()`,
          [input.guildId, input.confirmedOffense.userId, resetAt],
        );
      }
      await this.insertAudit(client, {
        guildId: input.guildId, actorId: input.actorId, eventType: "action.reconciled",
        targetType: "action_ledger", targetId: input.actionId, detail: { status: input.status, note: input.note },
      });
      await client.query("COMMIT");
      return ledgerFromRow(rows[0]);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async finalizeAction(input: { guildId: string; actionId: string; actorId: string; status: "applied" | "failed" | "uncertain"; caseId?: string; outcome: string; result?: Record<string, unknown>; error?: string; confirmedOffense?: { userId: string; resetAfterDays: number } }) {
    await this.ensureSchema();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const update = await client.query(
        `UPDATE moderation_action_ledger SET status = $3, result = $4::jsonb, error = $5, updated_at = now()
         WHERE guild_id = $1 AND id = $2 AND status = 'pending'`,
        [input.guildId, input.actionId, input.status, input.result ? JSON.stringify(input.result) : null, input.error?.slice(0, 500) ?? null],
      );
      if (!update.rowCount) throw new Error("Action ledger is no longer pending");
      if (input.caseId) {
        await client.query(
          `UPDATE moderation_cases SET metadata = metadata || $3::jsonb, updated_at = now()
           WHERE guild_id = $1 AND id = $2`,
          [input.guildId, input.caseId, JSON.stringify({ outcome: input.outcome, ledgerActionId: input.actionId })],
        );
      }
      let offenseCount: number | undefined;
      if (input.confirmedOffense && input.status === "applied") {
        const resetAt = new Date(Date.now() - input.confirmedOffense.resetAfterDays * 86_400_000);
        const { rows } = await client.query<{ count: number }>(
          `INSERT INTO moderation_offenses (guild_id, user_id, count, last_at) VALUES ($1, $2, 1, now())
           ON CONFLICT (guild_id, user_id) DO UPDATE
           SET count = CASE WHEN moderation_offenses.last_at < $3 THEN 1 ELSE moderation_offenses.count + 1 END, last_at = now()
           RETURNING count`,
          [input.guildId, input.confirmedOffense.userId, resetAt],
        );
        offenseCount = rows[0]?.count;
      }
      await this.insertAudit(client, {
        guildId: input.guildId, actorId: input.actorId, eventType: "action.finalized",
        targetType: "action_ledger", targetId: input.actionId, detail: { status: input.status, caseId: input.caseId ?? null, offenseCount: offenseCount ?? null },
      });
      await client.query("COMMIT");
      return offenseCount === undefined ? {} : { offenseCount };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async recordConfirmedOffense(input: { guildId: string; userId: string; resetAfterDays: number }): Promise<number> {
    await this.ensureSchema();
    const resetAt = new Date(Date.now() - input.resetAfterDays * 86_400_000);
    const { rows } = await pool.query<{ count: number }>(
      `INSERT INTO moderation_offenses (guild_id, user_id, count, last_at) VALUES ($1, $2, 1, now())
       ON CONFLICT (guild_id, user_id) DO UPDATE
       SET count = CASE WHEN moderation_offenses.last_at < $3 THEN 1 ELSE moderation_offenses.count + 1 END,
           last_at = now()
       RETURNING count`,
      [input.guildId, input.userId, resetAt],
    );
    return rows[0]?.count ?? 1;
  }

  private async insertAudit(client: Pick<typeof pool, "query">, input: Omit<ModerationAuditLog, "id" | "createdAt">) {
    await client.query(
      `INSERT INTO moderation_audit_logs (id, guild_id, actor_id, event_type, target_type, target_id, detail)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
      [randomUUID(), input.guildId, input.actorId, input.eventType, input.targetType, input.targetId, JSON.stringify(input.detail)],
    );
  }
}

export const moderationStore: ModerationStore = new PostgresModerationStore();