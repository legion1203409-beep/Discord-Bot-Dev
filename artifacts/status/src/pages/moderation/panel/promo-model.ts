/** Contractul și etichetele pentru setările paginii publice Cronica. */
export type PromoInviteStatus = "valid" | "invalid" | "blocked" | "unknown";
export type PromoFilter = "all" | "visible" | "hidden" | "dead";

export interface PromoConfig {
  enabled: boolean;
  channelIds: string[];
  requireInvite: boolean;
  replyWithSiteLink: boolean;
  sweepChannelIds?: string[];
}

export const PROMO_MAX_CHANNELS = 5;
export const PROMO_MAX_SWEEP_CHANNELS = 25;

export const DEFAULT_PROMO_CONFIG: PromoConfig = {
  enabled: false,
  channelIds: [],
  requireInvite: true,
  replyWithSiteLink: true,
  sweepChannelIds: [],
};

/** Setările salvate separat de acțiunea de curățare nu intră în corpul PUT. */
export const promoConfigBody = (config: PromoConfig) => ({
  enabled: config.enabled,
  channelIds: config.channelIds,
  requireInvite: config.requireInvite,
  replyWithSiteLink: config.replyWithSiteLink,
});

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
  purge?: PromoPurgeProgress;
}

export type PromoPurgeProgress = {
  state: "idle" | "running" | "done" | "error";
  phase: "history" | "listings" | "done";
  scanned: number;
  checked: number;
  total: number;
  hidden: number;
  removed: number;
  cannotDelete: number;
  failed: number;
  currentChannelId: string | null;
  lastError: string | null;
  finishedAt: string | null;
};

export function purgeSummary(progress: PromoPurgeProgress): string {
  if (progress.state === "running" && progress.phase === "history") {
    return `Citesc istoricul: ${progress.scanned.toLocaleString("ro-RO")} mesaje. ${progress.removed.toLocaleString("ro-RO")} șterse după confirmarea invitațiilor invalide.`;
  }
  if (progress.state === "running") {
    return `Verific invitațiile: ${progress.checked} din ${progress.total}; ${progress.removed.toLocaleString("ro-RO")} mesaje șterse…`;
  }
  if (progress.state === "error") {
    return `Verificarea s-a oprit: ${progress.lastError ?? "a apărut o eroare."}`;
  }
  if (progress.state !== "done") return "";
  if (!progress.scanned && !progress.total && !progress.failed) return "Nu am găsit mesaje cu invitații de verificat.";
  const messages = progress.removed
    ? `${progress.removed.toLocaleString("ro-RO")} ${progress.removed === 1 ? "mesaj cu invitație confirmată invalidă a fost șters" : "mesaje cu invitații confirmate invalide au fost șterse"}`
    : "niciun mesaj nu a fost șters";
  const blocked = progress.cannotDelete
    ? ` ${progress.cannotDelete.toLocaleString("ro-RO")} nu au putut fi șterse: botului îi lipsește permisiunea „Manage Messages”.`
    : "";
  const hidden = progress.hidden
    ? ` ${progress.hidden.toLocaleString("ro-RO")} ${progress.hidden === 1 ? "postare de pe site a fost ascunsă" : "postări de pe site au fost ascunse"}; istoricul a fost păstrat.`
    : "";
  const failed = progress.failed
    ? ` ${progress.failed.toLocaleString("ro-RO")} verificări nu au putut fi încheiate sau nu au confirmat ștergerea. ${progress.lastError ?? ""}`
    : "";
  return `Gata: ${progress.scanned.toLocaleString("ro-RO")} mesaje citite; ${messages}.${blocked}${hidden}${failed}`;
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
  ["dead", "Invitație expirată"],
];

export function inviteStatusLabel(status: PromoInviteStatus): { text: string; tone: "ok" | "bad" | "warn" } {
  switch (status) {
    case "valid": return { text: "Invitație bună", tone: "ok" };
    case "invalid": return { text: "Invitația nu mai merge", tone: "bad" };
    case "blocked": return { text: "Server pentru adulți: nu apare", tone: "bad" };
    default: return { text: "Invitația nu e verificată încă", tone: "warn" };
  }
}

export function readsMessagesProblem(reason: string): string {
  if (reason === "disabled") return "Botul nu citește textul mesajelor: ORACLE_MESSAGE_CONTENT_ENABLED nu este activ.";
  if (reason === "portal_toggle_missing") return "Botul nu citește textul mesajelor: „Message Content Intent” nu este activat în Discord Developer Portal.";
  return "Botul nu poate citi textul mesajelor acum.";
}

export function importSummary(progress: PromoImportProgress): string {
  const read = `${progress.scanned.toLocaleString("ro-RO")} mesaje citite, ${progress.saved.toLocaleString("ro-RO")} postări găsite`;
  if (progress.state === "running") {
    return progress.channelsTotal > 1
      ? `Canalul ${Math.min(progress.channelsDone + 1, progress.channelsTotal)} din ${progress.channelsTotal}: ${read}.`
      : `${read}…`;
  }
  if (progress.state === "done") {
    const tail = progress.stoppedBy === "limit" ? " Importul s-a oprit la limita de mesaje; alege o dată mai nouă ca să continui." : "";
    const removed = progress.removed > 0 ? ` ${progress.removed.toLocaleString("ro-RO")} postări șterse pe Discord au dispărut și de pe site.` : "";
    return `Gata: ${read}.${removed}${tail}`;
  }
  if (progress.state === "error") return progress.error ?? "Importul s-a oprit.";
  return "";
}

export function validSinceDate(value: string, now: number = Date.now()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value) return false;
  return time <= now;
}

export const promoConfigChanged = (a: PromoConfig, b: PromoConfig) =>
  a.enabled !== b.enabled ||
  a.requireInvite !== b.requireInvite ||
  a.replyWithSiteLink !== b.replyWithSiteLink ||
  a.channelIds.length !== b.channelIds.length ||
  a.channelIds.some((id, index) => id !== b.channelIds[index]);
