import pino from "pino";
import { AsyncLocalStorage } from "node:async_hooks";
import { recordLog } from "./error-journal";

const isProduction = process.env.NODE_ENV === "production";

export type CentralErrorLogEvent = {
  level: number;
  message: string;
  fields: Record<string, unknown>;
  error: unknown;
};

type CentralErrorLogSink = (event: CentralErrorLogEvent) => void | Promise<void>;

const errorCaptureContext = new AsyncLocalStorage<boolean>();
let centralErrorLogSink: CentralErrorLogSink | null = null;

const sensitiveKeyPattern =
  /(?:token|secret|password|passwd|authorization|cookie|api[_-]?key|client[_-]?secret|private[_-]?key)/i;

const secretTextPatterns: Array<{ pattern: RegExp; replacement: string }> = [
  {
    pattern: /\b((?:api[_-]?key|client[_-]?secret|access[_-]?token|refresh[_-]?token|discord[_-]?token|session[_-]?secret|token|password|passwd|secret|authorization|cookie)\s*[:=]\s*)(?:Bearer\s+[^\s,;]+|"[^"]*"|'[^']*'|[^\s,;]+)/gi,
    replacement: "$1[REDACTED]",
  },
  {
    pattern: /([?&](?:access_token|refresh_token|token|api_key|key|secret|password|authorization|cookie)=)[^&#\s]+/gi,
    replacement: "$1[REDACTED]",
  },
  { pattern: /\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, replacement: "Bearer [REDACTED]" },
  { pattern: /\bsk-[A-Za-z0-9_-]{16,}\b/g, replacement: "[REDACTED]" },
  { pattern: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{8,}\b/g, replacement: "[REDACTED]" },
  { pattern: /\b[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{20,}\b/g, replacement: "[REDACTED]" },
  { pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, replacement: "[REDACTED PRIVATE KEY]" },
  { pattern: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, replacement: "[EMAIL REDACTED]" },
  { pattern: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g, replacement: "[IP REDACTED]" },
  { pattern: /\+[1-9]\d{1,2}[ -]?\(?\d{2,4}\)?[ -]?\d{3,4}[ -]?\d{3,4}\b/g, replacement: "[PHONE REDACTED]" },
];

export function sanitizeLogText(value: string): string {
  return secretTextPatterns.reduce(
    (safe, entry) => safe.replace(entry.pattern, entry.replacement),
    value,
  );
}

export function sanitizeLogValue(value: unknown, seen = new WeakSet<object>(), depth = 0): unknown {
  if (typeof value === "string") return sanitizeLogText(value);
  if (typeof value === "bigint") return value.toString();
  if (value === null || typeof value !== "object") return value;
  if (depth > 8) return "[MAX_DEPTH]";
  if (seen.has(value)) return "[CIRCULAR]";
  seen.add(value);

  if (value instanceof Error) {
    const safeError: Record<string, unknown> = {
      name: sanitizeLogText(value.name),
      message: sanitizeLogText(value.message),
    };
    if (value.stack) safeError.stack = sanitizeLogText(value.stack);
    const code = "code" in value ? (value as Error & { code?: unknown }).code : undefined;
    if (code !== undefined) safeError.code = sanitizeLogValue(code, seen, depth + 1);
    const cause = "cause" in value ? (value as Error & { cause?: unknown }).cause : undefined;
    if (cause !== undefined) safeError.cause = sanitizeLogValue(cause, seen, depth + 1);
    return safeError;
  }
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (Buffer.isBuffer(value)) return "[BINARY_REDACTED]";
  if (Array.isArray(value)) {
    return value.slice(0, 100).map((item) => sanitizeLogValue(item, seen, depth + 1));
  }

  const safeObject: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (sensitiveKeyPattern.test(key)) {
      safeObject[key] = "[REDACTED]";
    } else {
      safeObject[key] = sanitizeLogValue(item, seen, depth + 1);
    }
  }
  return safeObject;
}

function errorFieldsFromArgs(args: unknown[]): Record<string, unknown> {
  const candidate = args.find((arg) => arg !== null && typeof arg === "object" && !Array.isArray(arg));
  return candidate && typeof candidate === "object" ? candidate as Record<string, unknown> : {};
}

function errorValueFromFields(fields: Record<string, unknown>, message: string): unknown {
  return fields.err ?? fields.error ?? fields.reason ?? new Error(message || "Logged error");
}

export function registerCentralErrorLogSink(sink: CentralErrorLogSink): void {
  centralErrorLogSink = sink;
}

export function withCentralErrorCaptureSuppressed<T>(callback: () => T): T {
  return errorCaptureContext.run(true, callback);
}

export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  redact: [
    "req.headers.authorization",
    "req.headers.cookie",
    "res.headers['set-cookie']",
    "token",
    "*.token",
    "**.token",
    "secret",
    "*.secret",
    "**.secret",
    "password",
    "*.password",
    "**.password",
    "apiKey",
    "*.apiKey",
    "**.apiKey",
    "authorization",
    "*.authorization",
    "**.authorization",
    "cookie",
    "*.cookie",
    "**.cookie",
  ],
  hooks: {
    logMethod(args, method, level) {
      const safeArgs = args.map((arg) => sanitizeLogValue(arg));
      // Keep the owner health journal in sync with the same sanitized log event.
      recordLog(level, safeArgs);
      const fields = errorFieldsFromArgs(safeArgs);
      const messageArg = safeArgs.find((arg) => typeof arg === "string");
      const message = typeof messageArg === "string" ? messageArg : "";
      const error = fields.err ?? fields.error ?? fields.reason;
      const hasErrorContext = error !== undefined && error !== null;
      const isHttpCompletionSummary =
        fields.req !== undefined
        && fields.res !== undefined
        && fields.responseTime !== undefined
        && !hasErrorContext;

      if (
        centralErrorLogSink
        && !errorCaptureContext.getStore()
        && !isHttpCompletionSummary
        && (level >= 50 || (level >= 40 && hasErrorContext))
      ) {
        const event: CentralErrorLogEvent = {
          level,
          message,
          fields,
          error: error ?? new Error(message || "Error-level log"),
        };
        try {
          const captured = errorCaptureContext.run(true, () => centralErrorLogSink?.(event));
          if (captured && typeof (captured as Promise<void>).catch === "function") {
            void (captured as Promise<void>).catch(() => undefined);
          }
        } catch {
          // Error capture must never prevent the original log from being written.
        }
      }

      return method.apply(this, safeArgs);
    },
  },
  ...(isProduction
    ? {}
    : {
        transport: {
          target: "pino-pretty",
          options: { colorize: true },
        },
      }),
});
