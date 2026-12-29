/** Date și formatări pentru pagina „Starea botului” (doar proprietarul). */
export type HealthLevel = "warn" | "error" | "fatal";

export type HealthEntry = {
  id: string;
  level: HealthLevel;
  message: string;
  detail: string | null;
  errorName: string | null;
  stack: string | null;
  guildId: string | null;
  count: number;
  firstAt: string;
  lastAt: string;
  previousRun?: boolean;
};

export type HealthCounts = Record<HealthLevel, number>;

export type BotHealth = {
  now: string;
  bot: { online: boolean; tag: string | null; readyAt: string | null; pingMs: number | null; guilds: number | null; autoModRules?: number | null };
  process: { startedAt: string; uptimeSeconds: number; memoryMb: number; node: string };
  db: { ok: boolean; ms: number | null; outside?: boolean; lastBackupAt?: string | null };
  oracle: { mode: string; reason?: string | null };
  counts: { lastHour: HealthCounts; lastDay: HealthCounts };
  entries: HealthEntry[];
};

export type HealthFilter = "all" | "errors" | "warnings";

export const LEVEL_LABEL: Record<HealthLevel, string> = { fatal: "Fatală", error: "Eroare", warn: "Avertisment" };

/** „3 z 4 h”, „2 h 15 min”, „45 s”. */
export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(s / 86_400);
  const hours = Math.floor((s % 86_400) / 3_600);
  const minutes = Math.floor((s % 3_600) / 60);
  if (days > 0) return hours ? `${days} z ${hours} h` : `${days} z`;
  if (hours > 0) return minutes ? `${hours} h ${minutes} min` : `${hours} h`;
  if (minutes > 0) return `${minutes} min`;
  return `${s} s`;
}

/** „chiar acum”, „acum 5 min”, „acum 2 h”, „acum 3 z”. */
export function timeAgo(iso: string, nowIso: string): string {
  const diff = (Date.parse(nowIso) - Date.parse(iso)) / 1_000;
  if (!Number.isFinite(diff) || diff < 45) return "chiar acum";
  return `acum ${formatDuration(diff).split(" ").slice(0, 2).join(" ")}`;
}

export function filterEntries(entries: readonly HealthEntry[], filter: HealthFilter): HealthEntry[] {
  if (filter === "errors") return entries.filter((entry) => entry.level !== "warn");
  if (filter === "warnings") return entries.filter((entry) => entry.level === "warn");
  return [...entries];
}

/** Ton general: roșu dacă botul e offline sau baza de date nu răspunde, galben la erori în ultima oră. */
export function overallTone(health: BotHealth): "good" | "warn" | "bad" {
  if (!health.bot.online || !health.db.ok) return "bad";
  if (health.counts.lastHour.error + health.counts.lastHour.fatal > 0) return "warn";
  return "good";
}

export function oracleLabel(oracle: BotHealth["oracle"]): string {
  if (oracle.mode === "full") return "Răspunde la tot";
  if (oracle.reason === "portal_toggle_missing") return "Redus: lipsește Message Content";
  return "Redus";
}
