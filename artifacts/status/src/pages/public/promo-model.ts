/**
 * Pagina de promovare, fără React: cum se scriu numerele, datele și inițiala
 * din locul pozei serverului. Ce arată pagina vine de la API (api-server/src/promo/present.ts).
 */

export interface PromoServer {
  id: number;
  title: string;
  excerpt: string;
  /** Doar la o postare deschisă singură. */
  description?: string;
  images: string[];
  server: { name: string; iconUrl: string | null; memberCount: number | null; onlineCount: number | null };
  inviteUrl: string | null;
  discordUrl: string;
  postedAt: string;
}

export type PromoSort = "recent" | "members";

export const PROMO_SORTS: ReadonlyArray<{ id: PromoSort; label: string }> = [
  { id: "recent", label: "Cele mai noi" },
  { id: "members", label: "Cei mai mulți membri" },
];

/** „1.250 membri”, „1 membru”, sau nimic dacă nu știm. */
export function memberLabel(count: number | null): string | null {
  if (count == null) return null;
  return `${count.toLocaleString("ro-RO")} ${count === 1 ? "membru" : "membri"}`;
}

export function onlineLabel(count: number | null): string | null {
  if (count == null) return null;
  return `${count.toLocaleString("ro-RO")} online`;
}

/** Prima literă a serverului, pentru locul pozei când nu are iconiță. */
export function serverInitial(name: string): string {
  const letter = [...name.trim()].find((char) => /\p{L}|\p{N}/u.test(char));
  return (letter ?? "?").toLocaleUpperCase("ro-RO");
}

const UNITS: ReadonlyArray<[Intl.RelativeTimeFormatUnit, number]> = [
  ["year", 365 * 86_400_000],
  ["month", 30 * 86_400_000],
  ["week", 7 * 86_400_000],
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
];

/** „acum 3 zile”, „acum o oră”; sub un minut, „chiar acum”. */
export function postedLabel(iso: string, now: number = Date.now()): string {
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return "";
  const diff = Math.max(0, now - time);
  const format = new Intl.RelativeTimeFormat("ro", { numeric: "auto" });
  for (const [unit, size] of UNITS) {
    if (diff >= size) return format.format(-Math.floor(diff / size), unit);
  }
  return "chiar acum";
}

/** Linkul spre pagina unei postări, pentru lista de pe site. */
export const promoPath = (id: number) => `/promovare/${id}`;

/** Numărul de pagini de rezultate rămase de adus, după ce s-au adus `loaded` din `total`. */
export const hasMorePromo = (loaded: number, total: number) => loaded < total;

/** O nuanță stabilă pentru fiecare server (0–359), ca bannerul fără poză să aibă culoarea lui. */
export function serverHue(name: string): number {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  // Ținem culorile în zona caldă a regatului: roșu, portocaliu, auriu, violet.
  const warm = [8, 18, 28, 38, 345, 330, 280, 265];
  return warm[hash % warm.length];
}
