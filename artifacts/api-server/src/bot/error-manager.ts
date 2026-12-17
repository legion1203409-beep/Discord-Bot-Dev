import { createHash, randomBytes } from "node:crypto";
import {
  EmbedBuilder,
  type Client,
} from "discord.js";
import { logger, registerCentralErrorLogSink, sanitizeLogText, withCentralErrorCaptureSuppressed } from "../lib/logger";
import { loadBotErrorLedger, saveBotErrorLedger } from "./db";

export type BotErrorSeverity = "INFO" | "WARNING" | "ERROR" | "CRITICAL";
export type BotErrorRecoveryState = "degraded" | "recovering" | "recovered";

export type BotErrorRecord = {
  errorId: string;
  severity: BotErrorSeverity;
  component: string;
  guildId?: string;
  channelId?: string;
  userId?: string;
  timestamp: string;
  technicalMessage: string;
  safeMessage: string;
  stack?: string;
  fingerprint: string;
  repeatCount: number;
  acknowledgedAt?: string;
  acknowledgedBy?: string;
  notificationSentAt?: string;
  recoveryState?: BotErrorRecoveryState;
  recoveryHint?: string;
};

export type BotErrorContext = {
  severity?: BotErrorSeverity;
  component?: string;
  guildId?: string | null;
  channelId?: string | null;
  userId?: string | null;
  recoveryHint?: string;
};

type ParsedError = {
  name: string;
  message: string;
  stack?: string;
  code?: string;
  status?: number;
};

type ErrorEnvironment = {
  ERROR_LOG_CHANNEL_ID?: string;
  ERROR_OWNER_IDS?: string;
  ERROR_ALERT_THRESHOLD?: string;
  ERROR_RETENTION_DAYS?: string;
};

type RetryOptions = {
  retries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
};

const DEFAULT_RETENTION_DAYS = 30;
const MAX_LEDGER_RECORDS = 500;
const ERROR_AGGREGATION_WINDOW_MS = 15 * 60_000;
const ERROR_NOTIFICATION_COOLDOWN_MS = 5 * 60_000;
const DEFAULT_REPEAT_ALERT_THRESHOLD = 5;
const SEVERITY_WEIGHT: Record<BotErrorSeverity, number> = {
  INFO: 10,
  WARNING: 20,
  ERROR: 30,
  CRITICAL: 40,
};
const NON_RETRYABLE_CODES = new Set(["50001", "50013", "50035", "400", "401", "403", "404"]);
const TRANSIENT_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "EAI_AGAIN",
  "ENETUNREACH",
  "EHOSTUNREACH",
  "EPIPE",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_SOCKET",
]);
const FRIENDLY_ERROR_MESSAGE = "Ceva nu a funcționat. Eroarea a fost înregistrată.";

function objectRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? value as Record<string, unknown> : null;
}

function parseError(error: unknown): ParsedError {
  const value = objectRecord(error);
  const name = error instanceof Error
    ? error.name
    : typeof value?.name === "string"
      ? value.name
      : "Error";
  const rawMessage = error instanceof Error
    ? error.message
    : typeof value?.message === "string"
      ? value.message
      : typeof error === "string"
        ? error
        : "Unknown error";
  const isValidationError = name.toLowerCase().includes("zoderror");
  const stack = error instanceof Error
    ? error.stack
    : typeof value?.stack === "string"
      ? value.stack
      : undefined;
  const rawCode = value?.code;
  const rawStatus = value?.status ?? value?.statusCode;
  return {
    name: sanitizeLogText(name).slice(0, 120),
    message: sanitizeLogText(isValidationError ? "Request validation failed" : rawMessage).slice(0, 1_500),
    ...(typeof stack === "string" ? { stack: sanitizeLogText(stack).slice(0, 6_000) } : {}),
    ...(rawCode !== undefined ? { code: sanitizeLogText(String(rawCode)).slice(0, 80) } : {}),
    ...(typeof rawStatus === "number" && Number.isFinite(rawStatus) ? { status: rawStatus } : {}),
  };
}

export function classifyBotError(error: unknown): BotErrorSeverity {
  const parsed = parseError(error);
  const code = parsed.code ?? "";
  const lowerName = parsed.name.toLowerCase();
  if (lowerName.includes("zod") || NON_RETRYABLE_CODES.has(code) || [400, 401, 403, 404].includes(parsed.status ?? 0)) {
    return "WARNING";
  }
  if (parsed.status === 429 || (parsed.status !== undefined && parsed.status >= 500) || TRANSIENT_CODES.has(code)) {
    return "WARNING";
  }
  return "ERROR";
}

export function isRetryableBotError(error: unknown): boolean {
  const parsed = parseError(error);
  if (NON_RETRYABLE_CODES.has(parsed.code ?? "") || [400, 401, 403, 404].includes(parsed.status ?? 0)) {
    return false;
  }
  return parsed.status === 429
    || (parsed.status !== undefined && parsed.status >= 500)
    || TRANSIENT_CODES.has(parsed.code ?? "");
}

function retryAfterMs(error: unknown): number | null {
  const value = objectRecord(error);
  const raw = value?.retry_after ?? objectRecord(value?.data)?.retry_after;
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) return null;
  return Math.min(10_000, Math.ceil(raw * 1_000));
}

export async function withTransientRetry<T>(
  operation: () => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const retries = options.retries ?? 2;
  const baseDelayMs = options.baseDelayMs ?? 250;
  const maxDelayMs = options.maxDelayMs ?? 2_000;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  for (let attempt = 0; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (attempt >= retries || !isRetryableBotError(error)) throw error;
      const exponential = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
      await sleep(retryAfterMs(error) ?? exponential);
    }
  }
}

function integerSetting(raw: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) return fallback;
  return parsed;
}

export function getBotErrorSettings(env: ErrorEnvironment = process.env) {
  const channelId = env.ERROR_LOG_CHANNEL_ID?.trim() ?? "";
  return {
    channelId: /^\d{5,25}$/.test(channelId) ? channelId : "",
    ownerIds: [...new Set((env.ERROR_OWNER_IDS ?? "").split(/[,\s]+/).map((id) => id.trim()).filter((id) => /^\d{5,25}$/.test(id)))],
    repeatAlertThreshold: integerSetting(env.ERROR_ALERT_THRESHOLD, DEFAULT_REPEAT_ALERT_THRESHOLD, 2, 100),
    retentionDays: integerSetting(env.ERROR_RETENTION_DAYS, DEFAULT_RETENTION_DAYS, 1, 365),
  };
}

function makeFingerprint(parsed: ParsedError, component: string): string {
  return createHash("sha256")
    .update(`${component}\n${parsed.name}\n${parsed.code ?? ""}\n${parsed.message}`)
    .digest("hex")
    .slice(0, 24);
}

function validSeverity(value: unknown): value is BotErrorSeverity {
  return value === "INFO" || value === "WARNING" || value === "ERROR" || value === "CRITICAL";
}

function normalizeStoredLedger(value: unknown): BotErrorRecord[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): BotErrorRecord[] => {
    const item = objectRecord(entry);
    if (
      !item
      || typeof item.errorId !== "string"
      || !validSeverity(item.severity)
      || typeof item.timestamp !== "string"
      || typeof item.component !== "string"
      || typeof item.technicalMessage !== "string"
      || typeof item.fingerprint !== "string"
    ) return [];
    return [{
      errorId: item.errorId,
      severity: item.severity,
      component: item.component.slice(0, 120),
      ...(typeof item.guildId === "string" ? { guildId: item.guildId } : {}),
      ...(typeof item.channelId === "string" ? { channelId: item.channelId } : {}),
      ...(typeof item.userId === "string" ? { userId: item.userId } : {}),
      timestamp: item.timestamp,
      technicalMessage: sanitizeLogText(item.technicalMessage).slice(0, 1_500),
      safeMessage: FRIENDLY_ERROR_MESSAGE,
      ...(typeof item.stack === "string" ? { stack: sanitizeLogText(item.stack).slice(0, 6_000) } : {}),
      fingerprint: item.fingerprint,
      repeatCount: typeof item.repeatCount === "number" && Number.isInteger(item.repeatCount) ? item.repeatCount : 1,
      ...(typeof item.acknowledgedAt === "string" ? { acknowledgedAt: item.acknowledgedAt } : {}),
      ...(typeof item.acknowledgedBy === "string" ? { acknowledgedBy: item.acknowledgedBy } : {}),
      ...(typeof item.notificationSentAt === "string" ? { notificationSentAt: item.notificationSentAt } : {}),
      ...(item.recoveryState === "degraded" || item.recoveryState === "recovering" || item.recoveryState === "recovered"
        ? { recoveryState: item.recoveryState }
        : {}),
      ...(typeof item.recoveryHint === "string" ? { recoveryHint: item.recoveryHint.slice(0, 240) } : {}),
    }];
  });
}

function recordEmbed(record: BotErrorRecord, severity = record.severity): EmbedBuilder {
  const color = severity === "CRITICAL" ? 0xc62828 : severity === "ERROR" ? 0xef6c00 : 0xf9a825;
  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(`${severity} · ${record.errorId}`)
    .setDescription(record.technicalMessage.slice(0, 1_000))
    .addFields(
      { name: "Componentă", value: record.component.slice(0, 256), inline: true },
      { name: "Repetări", value: String(record.repeatCount), inline: true },
      { name: "Ora", value: `<t:${Math.floor(Date.parse(record.timestamp) / 1_000)}:F>`, inline: false },
    );
  if (record.guildId) embed.addFields({ name: "Server", value: record.guildId, inline: true });
  if (record.channelId) embed.addFields({ name: "Canal", value: record.channelId, inline: true });
  if (record.userId) embed.addFields({ name: "Utilizator", value: record.userId, inline: true });
  if (record.recoveryState) {
    embed.addFields({
      name: "Recuperare",
      value: `${record.recoveryState}${record.recoveryHint ? ` · ${record.recoveryHint}` : ""}`.slice(0, 1_024),
      inline: false,
    });
  }
  return embed;
}

export class BotErrorManager {
  private client: Client | null = null;
  private records: BotErrorRecord[] = [];
  private loaded = false;
  private loading: Promise<void> | null = null;
  private queue: Promise<void> = Promise.resolve();
  private readonly issuedIds = new Set<string>();

  setClient(client: Client | null): void {
    this.client = client;
  }

  private nextErrorId(): string {
    let id = "";
    do {
      id = `ERR-${randomBytes(3).toString("hex").toUpperCase()}`;
    } while (this.issuedIds.has(id) || this.records.some((record) => record.errorId === id));
    this.issuedIds.add(id);
    return id;
  }

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    if (!this.loading) {
      this.loading = withTransientRetry(() => loadBotErrorLedger())
        .then((stored) => {
          this.records = normalizeStoredLedger(stored);
          this.loaded = true;
        })
        .catch((error: unknown) => {
          withCentralErrorCaptureSuppressed(() => logger.error(
            { err: error, component: "error-manager" },
            "Could not load persistent bot error ledger",
          ));
          throw error;
        })
        .finally(() => {
          this.loading = null;
        });
    }
    await this.loading;
  }

  private async persist(): Promise<void> {
    if (!this.loaded) return;
    await withTransientRetry(() => saveBotErrorLedger(this.records.slice(0, MAX_LEDGER_RECORDS)));
  }

  private logQueueFailure(error: unknown): void {
    withCentralErrorCaptureSuppressed(() => logger.error(
      { err: error, component: "error-manager" },
      "Central bot error handling failed",
    ));
  }

  private enqueue(work: () => Promise<void>): void {
    this.queue = this.queue.then(work).catch((error: unknown) => {
      this.logQueueFailure(error);
    });
  }

  private serialize<T>(work: () => Promise<T>): Promise<T> {
    const operation = this.queue.then(work);
    this.queue = operation.then(() => undefined).catch((error: unknown) => {
      this.logQueueFailure(error);
    });
    return operation;
  }

  report(error: unknown, context: BotErrorContext = {}): BotErrorRecord {
    const parsed = parseError(error);
    const severity = context.severity ?? classifyBotError(error);
    const component = sanitizeLogText(context.component?.trim() || "bot").slice(0, 120);
    const timestamp = new Date().toISOString();
    const fingerprint = makeFingerprint(parsed, component);
    const record: BotErrorRecord = {
      errorId: this.nextErrorId(),
      severity,
      component,
      ...(context.guildId ? { guildId: sanitizeLogText(context.guildId).slice(0, 32) } : {}),
      ...(context.channelId ? { channelId: sanitizeLogText(context.channelId).slice(0, 32) } : {}),
      ...(context.userId ? { userId: sanitizeLogText(context.userId).slice(0, 32) } : {}),
      timestamp,
      technicalMessage: `${parsed.name}: ${parsed.message}`.slice(0, 1_500),
      safeMessage: FRIENDLY_ERROR_MESSAGE,
      ...(parsed.stack ? { stack: parsed.stack } : {}),
      fingerprint,
      repeatCount: 1,
      ...(severity === "CRITICAL"
        ? {
            recoveryState: context.recoveryHint ? "recovering" as const : "degraded" as const,
            ...(context.recoveryHint ? { recoveryHint: sanitizeLogText(context.recoveryHint).slice(0, 240) } : {}),
          }
        : {}),
    };

    this.enqueue(async () => {
      try {
        await this.ensureLoaded();
      } catch {
        // Keep the error in memory if the database is temporarily unavailable.
      }

      const now = Date.parse(record.timestamp);
      const previous = this.records.filter((item) =>
        item.fingerprint === fingerprint
        && now - Date.parse(item.timestamp) <= ERROR_AGGREGATION_WINDOW_MS
        && !item.acknowledgedAt,
      );
      record.repeatCount = previous.length + 1;
      const settings = getBotErrorSettings();
      if (record.repeatCount >= settings.repeatAlertThreshold && record.severity !== "CRITICAL") {
        record.severity = "CRITICAL";
        record.recoveryState = "degraded";
        record.recoveryHint = "Repeated error threshold reached";
      }

      this.records.unshift(record);
      const oldestAllowed = now - settings.retentionDays * 86_400_000;
      this.records = this.records
        .filter((item) => Date.parse(item.timestamp) >= oldestAllowed)
        .slice(0, MAX_LEDGER_RECORDS);

      try {
        await this.persist();
      } catch (persistError) {
        withCentralErrorCaptureSuppressed(() => logger.error(
          { err: persistError, component: "error-manager", errorId: record.errorId },
          "Could not persist bot error record",
        ));
      }

      const lastNotification = previous.find((item) => item.notificationSentAt)?.notificationSentAt;
      const notificationDue = now - (lastNotification ? Date.parse(lastNotification) : 0) >= ERROR_NOTIFICATION_COOLDOWN_MS;
      const importantEnough =
        record.severity === "ERROR"
        || record.severity === "CRITICAL"
        || record.repeatCount >= settings.repeatAlertThreshold;
      if (notificationDue && importantEnough) {
        const channelNotified = await this.notify(record);
        const ownerNotified = record.severity === "CRITICAL" ? await this.notifyOwners(record) : false;
        if (channelNotified || ownerNotified) {
          record.notificationSentAt = new Date().toISOString();
          try {
            await this.persist();
          } catch (persistError) {
            withCentralErrorCaptureSuppressed(() => logger.warn(
              { err: persistError, component: "error-manager", errorId: record.errorId },
              "Could not persist error notification timestamp",
            ));
          }
        }
      }

      withCentralErrorCaptureSuppressed(() => logger.info(
        { errorId: record.errorId, severity: record.severity, component, fingerprint, repeatCount: record.repeatCount },
        "Bot error recorded",
      ));
    });

    return record;
  }

  captureLog(event: { level: number; message: string; fields: Record<string, unknown>; error: unknown }): void {
    const fields = event.fields;
    const explicitSeverity = fields.severity;
    const severity: BotErrorSeverity = validSeverity(explicitSeverity)
      ? explicitSeverity
      : event.level >= 60
        ? "CRITICAL"
        : event.level >= 50
          ? "ERROR"
          : "WARNING";
    const component = typeof fields.component === "string"
      ? fields.component
      : typeof fields.command === "string"
        ? `command:${fields.command}`
        : typeof fields.label === "string"
          ? `interaction:${fields.label}`
          : typeof fields.event === "string"
            ? `discord-event:${fields.event}`
          : "bot";
    this.report(event.error, {
      severity,
      component,
      guildId: typeof fields.guildId === "string" ? fields.guildId : null,
      channelId: typeof fields.channelId === "string" ? fields.channelId : null,
      userId: typeof fields.userId === "string"
        ? fields.userId
        : typeof fields.discordId === "string"
          ? fields.discordId
          : null,
      recoveryHint: typeof fields.recoveryHint === "string" ? fields.recoveryHint : undefined,
    });
  }

  private async notify(record: BotErrorRecord): Promise<boolean> {
    const channelId = getBotErrorSettings().channelId;
    if (!channelId || !this.client) return false;
    try {
      await withTransientRetry(async () => {
        const channel = await this.client!.channels.fetch(channelId);
        if (!channel || !("send" in channel) || typeof channel.send !== "function") {
          throw Object.assign(new Error("Configured error channel is not text-based"), { code: "50035" });
        }
        await channel.send({
          embeds: [recordEmbed(record)],
          allowedMentions: { parse: [] },
        });
      });
      return true;
    } catch (error) {
      withCentralErrorCaptureSuppressed(() => logger.warn(
        { err: error, component: "error-manager", errorId: record.errorId },
        "Could not send error notification to configured Discord channel",
      ));
      return false;
    }
  }

  private async notifyOwners(record: BotErrorRecord): Promise<boolean> {
    if (!this.client) return false;
    let sentAny = false;
    for (const ownerId of getBotErrorSettings().ownerIds) {
      try {
        await withTransientRetry(async () => {
          const owner = await this.client!.users.fetch(ownerId);
          const embed = recordEmbed(record, "CRITICAL");
          if (record.stack) embed.addFields({ name: "Stack trace", value: `\`\`\`\n${record.stack.slice(0, 900)}\n\`\`\``, inline: false });
          await owner.send({ embeds: [embed], allowedMentions: { parse: [] } });
        });
        sentAny = true;
      } catch (error) {
        withCentralErrorCaptureSuppressed(() => logger.warn(
          { err: error, component: "error-manager", ownerId, errorId: record.errorId },
          "Could not send critical error privately to configured owner",
        ));
      }
    }
    return sentAny;
  }

  async list(guildId?: string, limit = 10): Promise<BotErrorRecord[]> {
    try {
      await this.ensureLoaded();
    } catch {
      // The in-memory records remain available when storage is offline.
    }
    await this.queue;
    return this.records
      .filter((record) => !guildId || record.guildId === guildId)
      .slice(0, Math.max(1, Math.min(MAX_LEDGER_RECORDS, limit)));
  }

  async find(errorId: string, guildId?: string): Promise<BotErrorRecord | null> {
    try {
      await this.ensureLoaded();
    } catch {
      // The in-memory records remain available when storage is offline.
    }
    await this.queue;
    return this.records.find((record) =>
      record.errorId === errorId && (!guildId || record.guildId === guildId),
    ) ?? null;
  }

  async stats(guildId?: string) {
    const records = await this.list(guildId, MAX_LEDGER_RECORDS);
    const bySeverity: Record<BotErrorSeverity, number> = { INFO: 0, WARNING: 0, ERROR: 0, CRITICAL: 0 };
    const byComponent = new Map<string, number>();
    for (const record of records) {
      bySeverity[record.severity] += 1;
      byComponent.set(record.component, (byComponent.get(record.component) ?? 0) + 1);
    }
    return {
      total: records.length,
      unacknowledged: records.filter((record) => !record.acknowledgedAt).length,
      bySeverity,
      byComponent: [...byComponent.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10),
      degradedComponents: [...new Set(records
        .filter((record) => record.recoveryState === "degraded" || record.recoveryState === "recovering")
        .map((record) => record.component))],
    };
  }

  async acknowledge(errorId: string, actorId: string, guildId?: string): Promise<BotErrorRecord | null> {
    return this.serialize(async () => {
      await this.ensureLoaded();
      const record = this.records.find((item) =>
        item.errorId === errorId && (!guildId || item.guildId === guildId),
      );
      if (!record) return null;
      if (!record.acknowledgedAt) {
        record.acknowledgedAt = new Date().toISOString();
        record.acknowledgedBy = actorId;
        try {
          await this.persist();
        } catch (error) {
          delete record.acknowledgedAt;
          delete record.acknowledgedBy;
          throw error;
        }
      }
      return record;
    });
  }

  async clear(guildId?: string): Promise<number> {
    return this.serialize(async () => {
      await this.ensureLoaded();
      const previous = this.records;
      this.records = guildId ? previous.filter((record) => record.guildId !== guildId) : [];
      try {
        await this.persist();
      } catch (error) {
        this.records = previous;
        throw error;
      }
      return previous.length - this.records.length;
    });
  }

  async markComponentRecovered(component: string): Promise<void> {
    const safeComponent = sanitizeLogText(component).slice(0, 120);
    await this.serialize(async () => {
      try {
        await this.ensureLoaded();
      } catch {
        return;
      }
      const changed = this.records.filter((record) =>
        record.component === safeComponent
        && (record.recoveryState === "degraded" || record.recoveryState === "recovering"),
      );
      if (changed.length === 0) return;
      for (const record of changed) record.recoveryState = "recovered";
      await this.persistSafely("component-recovered");
    });
  }

  private async persistSafely(context: string): Promise<void> {
    try {
      await this.ensureLoaded();
      if (!this.loaded) return;
      await withTransientRetry(() => saveBotErrorLedger(this.records.slice(0, MAX_LEDGER_RECORDS)));
    } catch (error) {
      withCentralErrorCaptureSuppressed(() => logger.error(
        { err: error, component: "error-manager", context },
        "Could not save bot error ledger update",
      ));
    }
  }
}

export const botErrorManager = new BotErrorManager();

try {
  if (typeof registerCentralErrorLogSink === "function") {
    registerCentralErrorLogSink((event) => botErrorManager.captureLog(event));
  }
} catch {
  // Some isolated unit tests intentionally mock only the logger methods they exercise.
}

export function errorUserMessage(record: Pick<BotErrorRecord, "errorId">): string {
  return `${FRIENDLY_ERROR_MESSAGE} Cod: \`${record.errorId}\`.`;
}

export function isExpiredDiscordInteractionError(error: unknown): boolean {
  const value = objectRecord(error);
  const code = value?.code;
  const message = typeof value?.message === "string" ? value.message.toLowerCase() : "";
  return code === 10062 || code === 10015 || message.includes("unknown interaction") || message.includes("unknown webhook");
}

export function getOwnerIds(): string[] {
  return getBotErrorSettings().ownerIds;
}
