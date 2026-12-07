/**
 * Directorul de servere: validarea a ceea ce trimite vizitatorul și a ceea ce
 * editează staff-ul. Fără Discord, fără bază de date: doar reguli.
 */
import { extractInviteCodes } from "../promo/parse";

export const DIR_LIMITS = {
  descriptionMin: 20,
  descriptionMax: 600,
  tagsMax: 5,
  tagMax: 20,
  nameMax: 40,
  categoryNameMax: 40,
} as const;

/** Text fără caractere de control și fără spații în exces; tot ce intră în baza de date trece pe aici. */
export function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value
    .normalize("NFC")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​-‏‪-‮⁦-⁩]/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max);
}

export function normalizeTags(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const tag = item.normalize("NFC").toLowerCase().replace(/^#/, "").replace(/[^\p{L}\p{N}-]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, DIR_LIMITS.tagMax);
    if (tag.length >= 2) seen.add(tag);
    if (seen.size >= DIR_LIMITS.tagsMax) break;
  }
  return [...seen];
}

export function slugify(value: string): string {
  return value
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
}

/** Doar https, fără date de autentificare în adresă. */
export function cleanWebsite(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || url.username || url.password) return null;
    return url.href.slice(0, 200);
  } catch {
    return null;
  }
}

export interface SubmissionInput {
  inviteCode: string;
  categorySlug: string;
  description: string;
  tags: string[];
  website: string | null;
}

export type SubmissionResult = { ok: true; value: SubmissionInput } | { ok: false; field: "invite" | "category" | "description" | "website"; message: string };

export function parseSubmission(body: unknown, knownCategories: ReadonlySet<string>): SubmissionResult {
  const input = body && typeof body === "object" ? body as Record<string, unknown> : {};
  const codes = typeof input.invite === "string" ? extractInviteCodes(input.invite.trim().slice(0, 200)) : [];
  // Acceptă și doar codul („regatulcenusii”), nu numai linkul întreg.
  const bare = typeof input.invite === "string" && /^[A-Za-z0-9-]{2,32}$/.test(input.invite.trim()) ? input.invite.trim() : null;
  const inviteCode = codes[0] ?? bare;
  if (!inviteCode) return { ok: false, field: "invite", message: "Pune linkul de invitație, de forma discord.gg/cod." };

  const categorySlug = typeof input.category === "string" ? input.category.trim() : "";
  if (!knownCategories.has(categorySlug)) return { ok: false, field: "category", message: "Alege o categorie din listă." };

  const description = cleanText(input.description, DIR_LIMITS.descriptionMax + 50);
  if (description.length < DIR_LIMITS.descriptionMin) return { ok: false, field: "description", message: `Descrierea are nevoie de cel puțin ${DIR_LIMITS.descriptionMin} de caractere.` };
  if (description.length > DIR_LIMITS.descriptionMax) return { ok: false, field: "description", message: `Descrierea poate avea cel mult ${DIR_LIMITS.descriptionMax} de caractere.` };
  if (extractInviteCodes(description).length > 1) return { ok: false, field: "description", message: "Pune o singură invitație, în câmpul ei, nu în descriere." };

  const rawSite = typeof input.website === "string" ? input.website.trim() : "";
  const website = cleanWebsite(rawSite);
  if (rawSite && !website) return { ok: false, field: "website", message: "Site-ul trebuie să înceapă cu https://." };

  return { ok: true, value: { inviteCode, categorySlug, description, tags: normalizeTags(input.tags), website } };
}

/** Fereastră glisantă în memorie: cel mult `max` încercări per cheie într-un interval. */
export class RateLimiter {
  private readonly hits = new Map<string, number[]>();
  constructor(private readonly max: number, private readonly windowMs: number, private readonly now: () => number = Date.now) {}

  /** true dacă încercarea e permisă (și o numără). */
  take(key: string): boolean {
    const now = this.now();
    const recent = (this.hits.get(key) ?? []).filter((time) => now - time < this.windowMs);
    if (recent.length >= this.max) { this.hits.set(key, recent); return false; }
    recent.push(now);
    this.hits.set(key, recent);
    if (this.hits.size > 5_000) this.sweep(now);
    return true;
  }

  private sweep(now: number): void {
    for (const [key, times] of this.hits) if (!times.some((time) => now - time < this.windowMs)) this.hits.delete(key);
  }
}
