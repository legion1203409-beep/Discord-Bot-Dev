/**
 * Trimiterea unui server în director: verifică invitația la Discord, apoi îl
 * pune „în așteptare”. Numele, sigla și numărul de membri vin de la Discord,
 * niciodată din ce scrie vizitatorul.
 */
import type { InviteResolver } from "../promo/service";
import { RateLimiter, parseSubmission } from "./validate";
import type { DirectoryStore } from "./store";

export type SubmitOutcome =
  | { status: 201 | 200; body: { ok: true; state: "pending" | "approved"; name: string; alreadyListed: boolean } }
  | { status: 400 | 409 | 422 | 429 | 503; body: { ok: false; field?: string; message: string } };

export interface SubmitDeps {
  store: DirectoryStore;
  /** null = botul nu e conectat, deci nu putem verifica invitația. */
  invites: () => InviteResolver | null;
  perVisitor: RateLimiter;
  global: RateLimiter;
}

export const SUBMIT_LIMITS = { perVisitor: 3, perVisitorWindowMs: 60 * 60_000, global: 40, globalWindowMs: 60 * 60_000 } as const;

export function createSubmitLimiters(now?: () => number) {
  return {
    perVisitor: new RateLimiter(SUBMIT_LIMITS.perVisitor, SUBMIT_LIMITS.perVisitorWindowMs, now),
    global: new RateLimiter(SUBMIT_LIMITS.global, SUBMIT_LIMITS.globalWindowMs, now),
  };
}

export async function submitServer(deps: SubmitDeps, visitor: string, body: unknown): Promise<SubmitOutcome> {
  // Câmp-capcană: un om nu îl vede, un robot îl completează. Răspundem ca la succes, fără să salvăm nimic.
  if (body && typeof body === "object" && typeof (body as Record<string, unknown>).company === "string" && (body as Record<string, unknown>).company !== "") {
    return { status: 201, body: { ok: true, state: "pending", name: "", alreadyListed: false } };
  }

  const parsed = parseSubmission(body, await deps.store.categorySlugs());
  if (!parsed.ok) return { status: 400, body: { ok: false, field: parsed.field, message: parsed.message } };

  if (!deps.perVisitor.take(visitor) || !deps.global.take("all")) {
    return { status: 429, body: { ok: false, message: "Prea multe trimiteri. Încearcă din nou peste o oră." } };
  }

  const resolver = deps.invites();
  if (!resolver) return { status: 503, body: { ok: false, message: "Nu putem verifica invitația acum. Încearcă din nou în câteva minute." } };

  const invite = await resolver.resolve(parsed.value.inviteCode, { fresh: true });
  if (invite.status === "unknown") return { status: 503, body: { ok: false, field: "invite", message: "Discord nu a răspuns. Încearcă din nou în câteva minute." } };
  if (invite.status === "invalid") return { status: 422, body: { ok: false, field: "invite", message: "Invitația nu merge: a expirat, a fost ștearsă sau nu duce la un server." } };
  if (!("guildId" in invite)) return { status: 503, body: { ok: false, field: "invite", message: "Discord nu a răspuns. Încearcă din nou în câteva minute." } };
  if (invite.status === "blocked") return { status: 422, body: { ok: false, field: "invite", message: "Serverele marcate pentru adulți nu pot fi listate." } };

  const result = await deps.store.submit({
    guildId: invite.guildId, inviteCode: parsed.value.inviteCode, name: invite.guildName.slice(0, 100), iconUrl: invite.guildIcon,
    description: parsed.value.description, categorySlug: parsed.value.categorySlug, tags: parsed.value.tags, website: parsed.value.website,
    memberCount: invite.memberCount, onlineCount: invite.onlineCount, submittedBy: visitor, inviteExpiresAt: invite.expiresAt ?? null,
  });
  if (!result.created) {
    return { status: 409, body: { ok: false, field: "invite", message: result.status === "approved" ? "Serverul acesta e deja în listă." : "Serverul acesta a fost deja trimis și așteaptă aprobarea." } };
  }
  return { status: 201, body: { ok: true, state: "pending", name: invite.guildName, alreadyListed: false } };
}
