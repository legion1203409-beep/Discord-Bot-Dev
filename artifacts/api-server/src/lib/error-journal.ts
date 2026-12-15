/**
 * Jurnalul de erori al botului, pentru pagina „Starea botului” (doar proprietarul).
 * Fiecare avertisment și eroare din logger trece pe aici. Erorile la fel se
 * grupează (de câte ori, prima și ultima dată), ca o eroare repetată să nu
 * umple lista. Se ține în memorie și, dacă e pornit, se salvează în baza de
 * date, ca erorile dinaintea unei reporniri să nu se piardă.
 */
export type JournalLevel = "warn" | "error" | "fatal";

export type JournalEntry = {
  key: string;
  level: JournalLevel;
  message: string;
  detail: string | null;
  errorName: string | null;
  stack: string | null;
  guildId: string | null;
  count: number;
  firstAt: number;
  lastAt: number;
  /** True pentru erorile din rularea dinainte de ultima repornire. */
  previousRun?: boolean;
};

export type JournalStore = {
  load: () => Promise<JournalEntry[]>;
  save: (entries: JournalEntry[]) => Promise<void>;
};

const MAX_ENTRIES = 80;
const SAVE_DELAY_MS = 15_000;
const SNOWFLAKE = /^\d{5,25}$/;

const entries = new Map<string, JournalEntry>();
const startedAt = Date.now();
let store: JournalStore | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let saving = false;

/** Scoate tokenuri și secrete din text, înainte să ajungă pe pagină sau în baza de date. */
export function scrubSecrets(text: string): string {
  return text
    .replace(/[\w-]{23,28}\.[\w-]{6,7}\.[\w-]{27,40}/g, "[token ascuns]")
    .replace(/\b(Bearer|Bot)\s+[\w.-]{20,}/gi, "$1 [ascuns]")
    .replace(/\b(client_secret|access_token|refresh_token|password|token)=([^&\s]+)/gi, "$1=[ascuns]")
    .replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "postgres://[ascuns]");
}

function clip(text: string, max: number): string {
  const clean = scrubSecrets(text).trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function asError(value: unknown): { name: string; message: string; stack: string | null; code?: unknown } | null {
  if (value instanceof Error) return { name: value.name, message: value.message, stack: value.stack ?? null, code: (value as { code?: unknown }).code };
  if (value && typeof value === "object" && typeof (value as { message?: unknown }).message === "string") {
    const v = value as { name?: unknown; message: string; stack?: unknown; code?: unknown };
    return { name: typeof v.name === "string" ? v.name : "Error", message: v.message, stack: typeof v.stack === "string" ? v.stack : null, code: v.code };
  }
  return null;
}

function levelName(level: number): JournalLevel | null {
  if (level >= 60) return "fatal";
  if (level >= 50) return "error";
  if (level >= 40) return "warn";
  return null;
}

/** Cheia de grupare: mesajul fără numere și ID-uri, ca aceeași eroare să cadă în același loc. */
export function journalKey(level: JournalLevel, message: string, errorName: string | null, detail: string | null): string {
  const norm = (text: string | null) => (text ?? "").replace(/\d+/g, "#").slice(0, 160);
  return `${level}|${norm(message)}|${errorName ?? ""}|${norm(detail)}`;
}

/** Ce primește loggerul (pino): (obiect, mesaj) sau (eroare, mesaj) sau (mesaj). */
export function recordLog(level: number, args: readonly unknown[], now = Date.now()): void {
  const name = levelName(level);
  if (!name || saving) return;
  try {
    const [first, second] = args;
    let message = typeof first === "string" ? first : typeof second === "string" ? second : "";
    let err = asError(first);
    let guildId: string | null = null;
    if (!err && first && typeof first === "object") {
      const obj = first as Record<string, unknown>;
      err = asError(obj.err) ?? asError(obj.error) ?? asError(obj.reason);
      if (!err && typeof obj.reason === "string") err = { name: "Rejection", message: obj.reason, stack: null };
      const gid = obj.guildId ?? obj.guild_id;
      if (typeof gid === "string" && SNOWFLAKE.test(gid)) guildId = gid;
      if (!message && typeof obj.msg === "string") message = obj.msg;
    }
    if (!message) message = err?.message ?? "(fără mesaj)";
    const detail = err ? clip(`${err.message}${err.code !== undefined ? ` (cod ${String(err.code)})` : ""}`, 400) : null;
    const errorName = err?.name ?? null;
    const key = journalKey(name, message, errorName, detail);
    const existing = entries.get(key);
    if (existing && !existing.previousRun) {
      existing.count += 1;
      existing.lastAt = now;
      if (guildId) existing.guildId = guildId;
      entries.delete(key);
      entries.set(key, existing);
    } else {
      entries.delete(key);
      entries.set(key, {
        key, level: name, message: clip(message, 240), detail, errorName,
        stack: err?.stack ? clip(err.stack.split("\n").slice(1, 7).join("\n"), 900) : null,
        guildId, count: 1, firstAt: now, lastAt: now,
      });
    }
    while (entries.size > MAX_ENTRIES) {
      const oldest = entries.keys().next().value;
      if (oldest === undefined) break;
      entries.delete(oldest);
    }
    scheduleSave();
  } catch {
    // Jurnalul nu are voie să strice logarea.
  }
}

/** Erorile, cele mai recente primele. */
export function journalEntries(): JournalEntry[] {
  return [...entries.values()].sort((a, b) => b.lastAt - a.lastAt);
}

export function journalStartedAt(): number {
  return startedAt;
}

/** Câte probleme diferite au apărut (măcar o dată) de la un moment încoace, pe nivel. */
export function journalCounts(since: number): Record<JournalLevel, number> {
  const out: Record<JournalLevel, number> = { warn: 0, error: 0, fatal: 0 };
  for (const entry of entries.values()) {
    if (entry.previousRun || entry.lastAt < since) continue;
    out[entry.level] += 1;
  }
  return out;
}

export function clearJournal(): void {
  entries.clear();
  scheduleSave();
}

function scheduleSave(): void {
  if (!store || saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void flushJournal();
  }, SAVE_DELAY_MS);
  saveTimer.unref?.();
}

export async function flushJournal(): Promise<void> {
  if (!store) return;
  saving = true;
  try {
    await store.save(journalEntries());
  } catch {
    // Fără logare aici: o eroare la salvare ar intra din nou în jurnal.
  } finally {
    saving = false;
  }
}

/** Pornește salvarea și aduce erorile din rularea de dinainte (marcate ca atare). */
export async function attachJournalStore(next: JournalStore): Promise<void> {
  store = next;
  try {
    const previous = await next.load();
    for (const entry of previous.slice(0, MAX_ENTRIES)) {
      if (!entry || typeof entry.key !== "string" || entries.has(entry.key)) continue;
      entries.set(entry.key, { ...entry, previousRun: entry.previousRun || entry.lastAt < startedAt });
    }
  } catch {
    // Pornim cu jurnalul gol.
  }
}

export function resetJournalForTests(): void {
  entries.clear();
  store = null;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  saving = false;
}
