/** Jocurile de pe hartă: câte scântei sunt, pe unde trec inelele și ce ai făcut azi. Premiile se dau din bot/map-quests.ts. */
export type QuestKind = "scantei" | "zbor";

export const SPARKS = 10;
/** Inelele, în sensul în care zboară dragonul și de obicei; după ultimul urmează iar primul. */
export const RINGS: ReadonlyArray<readonly [number, number, number]> = [
  [22, 9, 0], [20.2, 6, 14.7], [6.5, 11.5, 21], [-8, 5, 24.7], [-15.4, 11.5, 11.2], [-25, 7, 0], [-20.5, 15, -15], [-6.2, 19, -20], [6, 18, -17.5], [18, 11, -13],
];
export const LAPS = 2;
export const RING_COUNT = RINGS.length * LAPS;

/** Ziua din România: scânteile și premiile se schimbă la miezul nopții de acolo. */
export const dayKey = (now: Date, timeZone = "Europe/Bucharest"): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

/** „41,2 s”, iar peste un minut „1:05,3”. */
export function timeText(ms: number): string {
  const tenths = Math.max(0, Math.round(ms / 100)), seconds = Math.floor(tenths / 10), rest = tenths % 10;
  return seconds < 60 ? `${seconds},${rest}\u00a0s` : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")},${rest}`;
}

export interface Progress { day: string; got: number[]; paid: QuestKind[]; flight: number | null }
const KEY = "harta-azi";
const fresh = (day: string): Progress => ({ day, got: [], paid: [], flight: null });

/** Ce ai făcut azi pe hartă, ținut în browser; ce e de ieri se uită. */
export function readProgress(day: string): Progress {
  try {
    const old = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Progress> | null;
    if (old?.day !== day) return fresh(day);
    return {
      day, got: [...new Set((Array.isArray(old.got) ? old.got : []).filter((item) => Number.isInteger(item) && item >= 0 && item < SPARKS))],
      paid: (Array.isArray(old.paid) ? old.paid : []).filter((item) => item === "scantei" || item === "zbor"), flight: typeof old.flight === "number" ? old.flight : null,
    };
  } catch { return fresh(day); }
}
export function saveProgress(next: Progress): Progress {
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* fără loc de salvat, jocul merge până închizi pagina */ }
  return next;
}
/** Ce ai terminat azi și încă n-ai fost premiat. */
export const unpaid = (now: Progress): QuestKind[] => [...(now.got.length >= SPARKS ? ["scantei" as const] : []), ...(now.flight !== null ? ["zbor" as const] : [])].filter((kind) => !now.paid.includes(kind));
