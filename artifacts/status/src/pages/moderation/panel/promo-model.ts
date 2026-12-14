/**
 * Pagina „Promovare” din panou, fără React: forma datelor de la server și
 * mici funcții pentru ce se arată (progresul importului, starea invitației).
 */

export type PromoInviteStatus = "valid" | "invalid" | "blocked" | "unknown";
export type PromoFilter = "all" | "visible" | "hidden" | "dead";

export interface PromoConfig {
  enabled: boolean;
  channelIds: string[];
  requireInvite: boolean;
  replyWithSiteLink: boolean;
  /** Alte canale curățate de butonul „Șterge acum invitațiile moarte”. */
  sweepChannelIds?: string[];
}

export const PROMO_MAX_CHANNELS = 5;

export const DEFAULT_PROMO_CONFIG: PromoConfig = { enabled: false, channelIds: [], requireInvite: true, replyWithSiteLink: true, sweepChannelIds: [] };
export const PROMO_MAX_SWEEP_CHANNELS = 25;

export interface PromoImportProgress {
  state: "idle" | "running" | "done" | "error";
  startedAt: string | null;
  finishedAt: string | null;
  channelId: string | null;
  channelsDone: number;
  channelsTotal: number;
  scanned: number;
  saved: number;
  skipped: number;
  removed: number;
  stoppedBy: "start" | "since" | "limit" | null;
  error: string | null;
}

export interface PromoOverview {
  config: PromoConfig;
  counts: { total: number; servers: number; hidden: number; dead: number };
  readsMessages: { ok: true } | { ok: false; reason: string };
  siteOrigin: string | null;
  import: PromoImportProgress;
  /** Curățenia invitațiilor moarte, pornită din panou. */
  purge?: PromoPurgeProgress;
  /** Canalele în care botul nu poate șterge mesaje (îi lipsește Manage Messages). */
  cannotDeleteIn?: string[];
}

export type PromoPurgeProgress = {
  state: "idle" | "running" | "done"; phase?: "history" | "listings" | "done"; scanned?: number;
  checked: number; total: number; removed: number; cannotDelete: number; finishedAt: string | null;
};

export function purgeSummary(p: PromoPurgeProgress): string {
  if (p.state === "running" && p.phase === "history") return `Citesc mesajele vechi din canale: ${p.scanned ?? 0} citite, ${p.removed} șterse până acum…`;
  if (p.state === "running") return `Verific invitațiile de pe site: ${p.checked} din ${p.total}…`;
  if (p.state !== "done") return "";
  if (!p.total && !p.scanned) return "Nu e nicio postare cu invitație de verificat.";
  const removed = p.removed === 1 ? "1 mesaj cu invitație moartă a fost șters" : `${p.removed} mesaje cu invitații moarte au fost șterse`;
  const blocked = p.cannotDelete ? ` ${p.cannotDelete} n-au putut fi șterse: botului îi lipsește „Manage Messages”.` : "";
  const read = p.scanned ? `${p.scanned} mesaje citite, ` : "";
  return `Gata: ${read}${p.removed ? removed : "nicio invitație moartă"}.${blocked}`;
}

export interface PromoAdminListing {
  id: number;
  title: string;
  excerpt: string;
  images: string[];
  server: { name: string; iconUrl: string | null; memberCount: number | null; onlineCount: number | null };
  inviteUrl: string | null;
  discordUrl: string;
  postedAt: string;
  authorName: string;
  channelId: string;
  inviteStatus: PromoInviteStatus;
  hidden: boolean;
  inviteCheckedAt: string | null;
}

export const PROMO_FILTERS: ReadonlyArray<readonly [PromoFilter, string]> = [
  ["all", "Toate"],
  ["visible", "Pe site"],
  ["hidden", "Ascunse"],
  ["dead", "Invitație moartă"],
];

/** Ce înseamnă pentru oameni starea unei invitații. */
export function inviteStatusLabel(status: PromoInviteStatus): { text: string; tone: "ok" | "bad" | "warn" } {
  switch (status) {
    case "valid": return { text: "Invitație bună", tone: "ok" };
    case "invalid": return { text: "Invitația nu mai merge", tone: "bad" };
    case "blocked": return { text: "Server pentru adulți: nu apare", tone: "bad" };
    default: return { text: "Invitația nu e verificată încă", tone: "warn" };
  }
}

/** De ce nu poate citi botul textul postărilor, în cuvinte. */
export function readsMessagesProblem(reason: string): string {
  if (reason === "disabled") return "Botul nu citește textul mesajelor: ORACLE_MESSAGE_CONTENT_ENABLED nu e „true”.";
  if (reason === "portal_toggle_missing") return "Botul nu citește textul mesajelor: „Message Content Intent” nu e pornit în Discord Developer Portal.";
  return "Botul nu poate citi textul mesajelor acum.";
}

/** „3 din 5 canale”, apoi „42 de postări citite” — o singură linie pentru bara de progres. */
export function importSummary(progress: PromoImportProgress): string {
  const read = `${progress.scanned.toLocaleString("ro-RO")} mesaje citite, ${progress.saved.toLocaleString("ro-RO")} postări de server găsite`;
  if (progress.state === "running") {
    return progress.channelsTotal > 1 ? `Canalul ${Math.min(progress.channelsDone + 1, progress.channelsTotal)} din ${progress.channelsTotal}: ${read}.` : `${read}…`;
  }
  if (progress.state === "done") {
    const tail = progress.stoppedBy === "limit" ? " Am oprit la limita de mesaje; alege o dată mai nouă ca să iei și restul." : "";
    const removed = progress.removed > 0 ? ` ${progress.removed.toLocaleString("ro-RO")} postări șterse pe Discord au dispărut și de pe site.` : "";
    return `Gata: ${read}.${removed}${tail}`;
  }
  if (progress.state === "error") return progress.error ?? "Importul s-a oprit.";
  return "";
}

/** Data din `<input type="date">` e bună dacă e o zi reală, nu în viitor. */
export function validSinceDate(value: string, now: number = Date.now()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value) return false;
  return time <= now;
}

export const promoConfigChanged = (a: PromoConfig, b: PromoConfig) =>
  a.enabled !== b.enabled || a.requireInvite !== b.requireInvite || a.replyWithSiteLink !== b.replyWithSiteLink ||
  a.channelIds.length !== b.channelIds.length || a.channelIds.some((id, index) => id !== b.channelIds[index]);
