/**
 * Ce face botul cu postările din canalul de promovare: le salvează (postare
 * nouă, editată, ștearsă), le importă din istoric, verifică din când în când
 * dacă invitațiile încă merg și împrospătează linkurile pozelor.
 *
 * Nu importă discord.js: tot ce ține de Discord intră prin „porturi”
 * (InviteResolver, PromoGateway), ca logica să se poată testa cu mesaje false.
 * Adaptorul către discord.js e în discord.ts.
 */
import { deriveTitle, extractImages, parsePromoMessage, type PromoMessageLike } from "./parse";
import type { InviteStatus, PromoConfig, PromoListing, PromoStore } from "./store";

export type ResolvedInvite =
  | { status: "valid" | "blocked"; guildId: string; guildName: string; guildIcon: string | null; memberCount: number | null; onlineCount: number | null }
  | { status: "invalid" | "unknown" };

export interface InviteResolver {
  /** fresh: sare peste memoria de scurtă durată (la reverificări). */
  resolve(code: string, options?: { fresh?: boolean }): Promise<ResolvedInvite>;
}

export interface PromoChannelPort {
  id: string;
  /** Cel mult `limit` mesaje, de la cele mai noi la cele mai vechi, dinainte de `before`. */
  fetchPage(before: string | undefined, limit: number): Promise<PromoMessageLike[]>;
  /** Mesajul întreg, sau null dacă nu mai există. */
  fetchMessage(id: string): Promise<PromoMessageLike | null>;
  /** Șterge mesajul din canal. true = a dispărut (sau nu mai exista); false = botul n-are voie. */
  deleteMessage(id: string): Promise<boolean>;
}

export class PromoChannelError extends Error {
  constructor(readonly reason: "missing" | "forbidden" | "not-text", message: string) {
    super(message);
    this.name = "PromoChannelError";
  }
}

export interface PromoGateway {
  /** Aruncă PromoChannelError dacă botul nu poate citi canalul. */
  channel(channelId: string): Promise<PromoChannelPort>;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export interface PromoDeps {
  store: PromoStore;
  invites: InviteResolver;
  gateway: PromoGateway;
  now?: () => Date;
  log?: { warn(data: unknown, message: string): void; info(data: unknown, message: string): void };
  /** Cât așteptăm înainte de a doua verificare a unei invitații moarte (implicit 1,5 s). */
  confirmMs?: number;
}

/* ------------------------------------------------------------------ */
/* Setările la îndemână, pentru ascultătorii de evenimente             */
/* ------------------------------------------------------------------ */

const activeConfigs = new Map<string, PromoConfig>();

/** Ținute în memorie: ascultătorii de mesaje nu pot întreba baza la fiecare mesaj. */
export function setActiveConfig(guildId: string, config: PromoConfig): void {
  if (config.enabled && config.channelIds.length) activeConfigs.set(guildId, config);
  else activeConfigs.delete(guildId);
}

export const getActiveConfig = (guildId: string): PromoConfig | undefined => activeConfigs.get(guildId);

export const isPromoChannel = (guildId: string | null | undefined, channelId: string | null | undefined): boolean =>
  Boolean(guildId && channelId && activeConfigs.get(guildId)?.channelIds.includes(channelId));

export const activeGuildIds = (): string[] => [...activeConfigs.keys()];

/* ------------------------------------------------------------------ */
/* O postare                                                           */
/* ------------------------------------------------------------------ */

export type IngestResult =
  | { kind: "skipped"; reason: "bot" | "no-guild" | "no-invite" | "empty" }
  | { kind: "saved"; listing: PromoListing; created: boolean }
  | { kind: "removed"; reason: "dead-invite" };

/** Dacă postarea se vede pe site acum (altfel nu are rost să-i răspundem cu „vezi pe site”). */
export const isShownOnSite = (listing: PromoListing): boolean =>
  !listing.hidden && (listing.inviteStatus === "valid" || listing.inviteStatus === "unknown");

export async function ingestMessage(deps: PromoDeps, message: PromoMessageLike, config: PromoConfig): Promise<IngestResult> {
  if (message.author.bot) return { kind: "skipped", reason: "bot" };
  if (!message.guildId) return { kind: "skipped", reason: "no-guild" };
  const draft = parsePromoMessage(message);

  if (config.requireInvite && draft.inviteCodes.length === 0) {
    // Ștearsă din text după editare: nu mai are ce căuta pe site.
    await deps.store.deleteByMessage(message.guildId, message.id);
    return { kind: "skipped", reason: "no-invite" };
  }
  if (!draft.inviteCodes.length && !draft.text && !draft.images.length) {
    await deps.store.deleteByMessage(message.guildId, message.id);
    return { kind: "skipped", reason: "empty" };
  }

  // Prima invitație care merge; dacă niciuna nu merge, rămâne răspunsul pentru prima.
  let resolved: ResolvedInvite | null = null;
  let code: string | null = null;
  for (const candidate of draft.inviteCodes) {
    const result = await deps.invites.resolve(candidate);
    if (!resolved || result.status === "valid") {
      resolved = result;
      code = candidate;
    }
    if (result.status === "valid") break;
  }

  const known = resolved && (resolved.status === "valid" || resolved.status === "blocked") ? resolved : null;
  const status: InviteStatus = resolved?.status ?? "unknown";
  const { listing, created } = await deps.store.upsertListing({
    guildId: draft.guildId,
    channelId: draft.channelId,
    messageId: draft.messageId,
    authorName: draft.authorName,
    title: known ? known.guildName : deriveTitle(draft.text, "Postare din Regat"),
    description: draft.text,
    images: draft.images,
    imagesExpireAt: draft.imagesExpireAt,
    inviteCode: code,
    targetGuildId: known?.guildId ?? null,
    targetGuildName: known?.guildName ?? null,
    targetGuildIcon: known?.guildIcon ?? null,
    memberCount: known?.memberCount ?? null,
    onlineCount: known?.onlineCount ?? null,
    inviteStatus: status,
    inviteChecked: status !== "unknown",
    postedAt: draft.postedAt,
    editedAt: draft.editedAt,
  });
  // Invitație moartă de la început: o mai verificăm o dată, apoi ștergem mesajul pe loc, nu peste zile.
  if (status === "invalid" && code) {
    await sleep(deps.confirmMs ?? 1_500);
    const again = await deps.invites.resolve(code, { fresh: true });
    if (again.status === "invalid" && await removeDeadListing(deps, listing)) return { kind: "removed", reason: "dead-invite" };
  }
  return { kind: "saved", listing, created };
}

/** O ștergere sau o editare venită de la Discord, pentru un mesaj care poate nu era în memoria botului. */
export async function refreshMessage(deps: PromoDeps, guildId: string, channelId: string, messageId: string): Promise<void> {
  const config = getActiveConfig(guildId);
  if (!config?.channelIds.includes(channelId)) return;
  const channel = await deps.gateway.channel(channelId);
  const message = await channel.fetchMessage(messageId);
  if (!message) {
    await deps.store.deleteByMessage(guildId, messageId);
    return;
  }
  await ingestMessage(deps, message, config);
}

export async function forgetMessages(guildId: string, channelId: string, messageIds: string[], store: PromoStore): Promise<void> {
  if (!isPromoChannel(guildId, channelId)) return;
  for (const id of messageIds) await store.deleteByMessage(guildId, id);
}

/* ------------------------------------------------------------------ */
/* Istoricul canalului                                                 */
/* ------------------------------------------------------------------ */

export const IMPORT_PAGE_SIZE = 100;
export const IMPORT_MAX_MESSAGES = 25_000;

export interface ImportProgress {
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
  /** Cum s-a oprit ultimul canal: a ajuns la început, la data cerută sau la limita de mesaje. */
  stoppedBy: "start" | "since" | "limit" | null;
  error: string | null;
}

export const idleProgress = (): ImportProgress => ({
  state: "idle", startedAt: null, finishedAt: null, channelId: null, channelsDone: 0, channelsTotal: 0,
  scanned: 0, saved: 0, skipped: 0, removed: 0, stoppedBy: null, error: null,
});

export interface ScanOptions {
  since?: Date;
  maxMessages?: number;
  onPage?: (stats: { scanned: number; saved: number; skipped: number }) => void;
}

export interface ScanResult {
  scanned: number;
  saved: number;
  skipped: number;
  removed: number;
  /** Mesaje cu invitații moarte șterse din canal în timpul citirii. */
  deadRemoved?: number;
  stoppedBy: "start" | "since" | "limit";
}

/**
 * Citește canalul de la cel mai nou mesaj spre cel mai vechi și salvează ce
 * găsește (de câte ori îl rulezi iese la fel). La final scoate din site
 * postările al căror mesaj nu mai există, dar doar pentru partea de istoric
 * pe care am citit-o cu adevărat.
 */
export async function scanChannel(deps: PromoDeps, guildId: string, channelId: string, config: PromoConfig, options: ScanOptions = {}): Promise<ScanResult> {
  const channel = await deps.gateway.channel(channelId);
  const max = options.maxMessages ?? IMPORT_MAX_MESSAGES;
  const seen = new Set<string>();
  let before: string | undefined;
  let scanned = 0;
  let saved = 0;
  let skipped = 0;
  let deadRemoved = 0;
  let oldest: number | null = null;
  let stoppedBy: ScanResult["stoppedBy"] | null = null;

  while (!stoppedBy) {
    const page = await channel.fetchPage(before, IMPORT_PAGE_SIZE);
    if (page.length === 0) {
      stoppedBy = "start";
      break;
    }
    for (const message of page) {
      if (options.since && message.createdTimestamp < options.since.getTime()) {
        stoppedBy = "since";
        break;
      }
      scanned += 1;
      seen.add(message.id);
      oldest = oldest === null ? message.createdTimestamp : Math.min(oldest, message.createdTimestamp);
      const result = await ingestMessage(deps, message, config);
      if (result.kind === "saved") saved += 1;
      else if (result.kind === "removed") { deadRemoved += 1; skipped += 1; }
      else skipped += 1;
    }
    options.onPage?.({ scanned, saved, skipped });
    if (stoppedBy) break;
    before = page[page.length - 1]!.id;
    if (page.length < IMPORT_PAGE_SIZE) stoppedBy = "start";
    else if (scanned >= max) stoppedBy = "limit";
  }

  // Tot istoricul citit (sau tot ce e mai nou decât cel mai vechi mesaj citit).
  const floor = stoppedBy === "start" ? undefined : oldest === null ? null : new Date(oldest);
  let removed = 0;
  if (floor !== null) {
    for (const id of await deps.store.listMessageIds(guildId, channelId, floor)) {
      if (!seen.has(id)) removed += await deps.store.deleteByMessage(guildId, id);
    }
  }
  return { scanned, saved, skipped, removed, deadRemoved, stoppedBy };
}

/** Câte 100 de mesaje din fiecare canal, la pornire: prinde ce s-a postat, editat sau șters cât botul era oprit. */
export async function catchUpGuild(deps: PromoDeps, guildId: string, config: PromoConfig): Promise<void> {
  for (const channelId of config.channelIds) {
    try {
      await scanChannel(deps, guildId, channelId, config, { maxMessages: IMPORT_PAGE_SIZE });
    } catch (error) {
      deps.log?.warn({ error, guildId, channelId }, "Promo catch-up failed for channel");
    }
  }
}

const imports = new Map<string, ImportProgress>();

export const getImportProgress = (guildId: string): ImportProgress => imports.get(guildId) ?? idleProgress();

export function describeChannelError(error: unknown, channelId: string): string {
  if (error instanceof PromoChannelError) {
    if (error.reason === "forbidden") return `Botul nu poate citi canalul <#${channelId}>. Are nevoie de „View Channel” și „Read Message History”.`;
    if (error.reason === "missing") return `Canalul <#${channelId}> nu mai există sau botul nu îl vede.`;
    return `<#${channelId}> nu este un canal de text.`;
  }
  return error instanceof Error && error.message ? `Importul s-a oprit: ${error.message}` : "Importul s-a oprit dintr-o eroare neașteptată.";
}

/**
 * Pornește importul istoricului în fundal și răspunde imediat; progresul se
 * citește cu getImportProgress. Un singur import pe server odată.
 */
export function startImport(deps: PromoDeps, guildId: string, config: PromoConfig, options: { since?: Date } = {}): { started: boolean; progress: ImportProgress } {
  const current = getImportProgress(guildId);
  if (current.state === "running") return { started: false, progress: current };
  if (!config.channelIds.length) {
    const progress: ImportProgress = { ...idleProgress(), state: "error", error: "Alege întâi un canal." };
    imports.set(guildId, progress);
    return { started: false, progress };
  }
  const now = deps.now ?? (() => new Date());
  const progress: ImportProgress = { ...idleProgress(), state: "running", startedAt: now().toISOString(), channelsTotal: config.channelIds.length };
  imports.set(guildId, progress);

  void (async () => {
    let totals = { scanned: 0, saved: 0, skipped: 0, removed: 0 };
    try {
      for (const channelId of config.channelIds) {
        progress.channelId = channelId;
        const base = { ...totals };
        const result = await scanChannel(deps, guildId, channelId, config, {
          since: options.since,
          onPage: (stats) => {
            progress.scanned = base.scanned + stats.scanned;
            progress.saved = base.saved + stats.saved;
            progress.skipped = base.skipped + stats.skipped;
          },
        });
        totals = {
          scanned: base.scanned + result.scanned, saved: base.saved + result.saved,
          skipped: base.skipped + result.skipped, removed: base.removed + result.removed,
        };
        Object.assign(progress, totals, { stoppedBy: result.stoppedBy, channelsDone: progress.channelsDone + 1 });
      }
      progress.state = "done";
    } catch (error) {
      deps.log?.warn({ error, guildId, channelId: progress.channelId }, "Promo history import failed");
      progress.state = "error";
      progress.error = describeChannelError(error, progress.channelId ?? "");
    } finally {
      progress.finishedAt = now().toISOString();
    }
  })();
  return { started: true, progress };
}

/* ------------------------------------------------------------------ */
/* Întreținere: invitații și poze                                      */
/* ------------------------------------------------------------------ */

/** O invitație bună se reverifică la 2 ore; una moartă pe care n-am putut-o șterge, la o oră. */
export const REVALIDATE_LIVE_AFTER_MS = 2 * 3_600_000;
export const REVALIDATE_DEAD_AFTER_MS = 3_600_000;
/** Discord semnează linkurile pozelor cam pentru o zi; le împrospătăm cu mult înainte să expire. */
export const IMAGE_REFRESH_WINDOW_MS = 8 * 3_600_000;
const IMAGE_RETRY_MS = 3_600_000;
const imageRetryAfter = new Map<number, number>();


export async function revalidateInvites(deps: PromoDeps, options: { limit?: number; pauseMs?: number; confirmMs?: number } = {}): Promise<number> {
  const now = (deps.now ?? (() => new Date()))().getTime();
  const due = await deps.store.dueForRevalidation(options.limit ?? 10, new Date(now - REVALIDATE_LIVE_AFTER_MS), new Date(now - REVALIDATE_DEAD_AFTER_MS));
  for (const [index, listing] of due.entries()) {
    if (index > 0 && options.pauseMs) await sleep(options.pauseMs);
    let result = await deps.invites.resolve(listing.inviteCode!, { fresh: true });
    if (result.status === "invalid") {
      // Un singur „invalid” poate fi o scăpare; confirmăm încă o dată înainte să ștergem ceva.
      await sleep(options.confirmMs ?? deps.confirmMs ?? 2_000);
      result = await deps.invites.resolve(listing.inviteCode!, { fresh: true });
    }
    if (result.status === "invalid") {
      if (await removeDeadListing(deps, listing)) continue;
      await deps.store.updateInviteInfo(listing.id, { status: "invalid" });
      continue;
    }
    if (result.status === "valid" || result.status === "blocked") {
      await deps.store.updateInviteInfo(listing.id, {
        status: result.status, targetGuildId: result.guildId, targetGuildName: result.guildName,
        targetGuildIcon: result.guildIcon, memberCount: result.memberCount, onlineCount: result.onlineCount,
      });
    } else {
      await deps.store.updateInviteInfo(listing.id, { status: result.status });
    }
  }
  return due.length;
}

/** Invitația e moartă: ștergem mesajul din canal și serverul de pe site. Dacă botul n-are voie să șteargă, lăsăm înregistrarea (ascunsă) ca să nu reapară. */
async function removeDeadListing(deps: PromoDeps, listing: PromoListing): Promise<boolean> {
  try {
    const channel = await deps.gateway.channel(listing.channelId);
    if (!(await channel.deleteMessage(listing.messageId))) {
      deps.log?.warn({ listingId: listing.id }, "Dead promo invite: bot cannot delete the message (needs Manage Messages)");
      return false;
    }
  } catch (error) {
    if (!(error instanceof PromoChannelError && error.reason === "missing")) {
      deps.log?.warn({ error, listingId: listing.id }, "Dead promo invite: message delete failed");
      return false;
    }
  }
  await deps.store.deleteById(listing.id);
  return true;
}

export async function refreshImages(deps: PromoDeps, options: { limit?: number; pauseMs?: number } = {}): Promise<number> {
  const clock = (deps.now ?? (() => new Date()))().getTime();
  const due = (await deps.store.dueForImageRefresh(options.limit ?? 25, new Date(clock + IMAGE_REFRESH_WINDOW_MS)))
    .filter((listing) => (imageRetryAfter.get(listing.id) ?? 0) <= clock);
  let refreshed = 0;
  for (const [index, listing] of due.entries()) {
    if (index > 0 && options.pauseMs) await sleep(options.pauseMs);
    try {
      const channel = await deps.gateway.channel(listing.channelId);
      const message = await channel.fetchMessage(listing.messageId);
      if (!message) {
        await deps.store.deleteById(listing.id);
        continue;
      }
      const images = extractImages(message);
      await deps.store.updateImages(listing.id, images.urls, images.expiresAt);
      imageRetryAfter.delete(listing.id);
      refreshed += 1;
    } catch (error) {
      if (error instanceof PromoChannelError && error.reason === "missing") {
        await deps.store.deleteById(listing.id);
      } else {
        imageRetryAfter.set(listing.id, clock + IMAGE_RETRY_MS);
        deps.log?.warn({ error, listingId: listing.id }, "Promo image refresh failed");
      }
    }
  }
  return refreshed;
}

/* ------------------------------------------------------------------ */
/* Curățenia la cerere: toate invitațiile serverului, acum               */
/* ------------------------------------------------------------------ */

export type PurgeProgress = {
  state: "idle" | "running" | "done"; phase: "history" | "listings" | "done";
  /** Mesaje vechi citite din canale (și cele care n-au ajuns niciodată pe site). */
  scanned: number;
  checked: number; total: number; removed: number; cannotDelete: number; finishedAt: string | null;
};
const purges = new Map<string, PurgeProgress>();
export const getPurgeProgress = (guildId: string): PurgeProgress =>
  purges.get(guildId) ?? { state: "idle", phase: "done", scanned: 0, checked: 0, total: 0, removed: 0, cannotDelete: 0, finishedAt: null };

/** Verifică acum fiecare invitație de pe site și șterge din canal mesajele cu invitații moarte. Rulează în fundal. */
/**
 * Curăță un canal oarecare (nu de promovare): șterge mesajele în care toate invitațiile sunt moarte.
 * Nu pune nimic pe site. O invitație moartă e verificată de două ori înainte de ștergere.
 */
export async function sweepChannelDeadInvites(
  deps: PromoDeps, channelId: string,
  options: { maxMessages?: number; onPage?: (stats: { scanned: number; removed: number; cannotDelete: number }) => void } = {},
): Promise<{ scanned: number; removed: number; cannotDelete: number }> {
  const channel = await deps.gateway.channel(channelId);
  const max = options.maxMessages ?? IMPORT_MAX_MESSAGES;
  const verdicts = new Map<string, boolean>();
  const isDead = async (code: string): Promise<boolean> => {
    const known = verdicts.get(code);
    if (known !== undefined) return known;
    let result = await deps.invites.resolve(code, { fresh: true });
    if (result.status === "invalid") {
      await sleep(deps.confirmMs ?? 1_500);
      result = await deps.invites.resolve(code, { fresh: true });
    }
    // „unknown” (eroare, limită de cereri) nu șterge nimic.
    const dead = result.status === "invalid";
    verdicts.set(code, dead);
    return dead;
  };
  let before: string | undefined;
  let scanned = 0;
  let removed = 0;
  let cannotDelete = 0;
  for (;;) {
    const page = await channel.fetchPage(before, IMPORT_PAGE_SIZE);
    if (page.length === 0) break;
    for (const message of page) {
      scanned += 1;
      if (message.author.bot) continue;
      const { inviteCodes } = parsePromoMessage(message);
      if (!inviteCodes.length) continue;
      let allDead = true;
      for (const code of inviteCodes) {
        if (!(await isDead(code))) { allDead = false; break; }
      }
      if (!allDead) continue;
      if (await channel.deleteMessage(message.id)) removed += 1;
      else cannotDelete += 1;
    }
    options.onPage?.({ scanned, removed, cannotDelete });
    before = page[page.length - 1]!.id;
    if (page.length < IMPORT_PAGE_SIZE || scanned >= max) break;
  }
  return { scanned, removed, cannotDelete };
}

export async function startDeadInvitePurge(deps: PromoDeps, guildId: string, options: { pauseMs?: number; config?: PromoConfig } = {}): Promise<{ started: boolean; progress: PurgeProgress }> {
  const current = getPurgeProgress(guildId);
  if (current.state === "running") return { started: false, progress: current };
  const progress: PurgeProgress = { state: "running", phase: "history", scanned: 0, checked: 0, total: 0, removed: 0, cannotDelete: 0, finishedAt: null };
  purges.set(guildId, progress);
  const run = (async () => {
    // 1. Tot istoricul canalelor, și mesajele vechi care n-au fost niciodată importate:
    //    fiecare mesaj cu invitație moartă se șterge pe loc (vezi ingestMessage).
    const config = options.config ?? getActiveConfig(guildId);
    for (const channelId of config?.channelIds ?? []) {
      try {
        const before = progress.scanned;
        const result = await scanChannel(deps, guildId, channelId, config!, {
          onPage: (stats) => { progress.scanned = before + stats.scanned; },
        });
        progress.scanned = before + result.scanned;
        progress.removed += result.deadRemoved ?? 0;
      } catch (error) {
        deps.log?.warn({ error, guildId, channelId }, "Dead invite purge: channel scan failed");
      }
    }
    // 1b. Celelalte canale alese: doar ștergere, nimic pe site.
    const promoIds = new Set(config?.channelIds ?? []);
    for (const channelId of (config?.sweepChannelIds ?? []).filter((id) => !promoIds.has(id))) {
      try {
        const scannedBefore = progress.scanned;
        const removedBefore = progress.removed;
        const blockedBefore = progress.cannotDelete;
        await sweepChannelDeadInvites(deps, channelId, {
          onPage: (stats) => {
            progress.scanned = scannedBefore + stats.scanned;
            progress.removed = removedBefore + stats.removed;
            progress.cannotDelete = blockedBefore + stats.cannotDelete;
          },
        });
      } catch (error) {
        deps.log?.warn({ error, guildId, channelId }, "Dead invite purge: sweep failed");
      }
    }
    // 2. Ce a rămas pe site: fiecare invitație verificată acum.
    progress.phase = "listings";
    const listings = await deps.store.listWithInvites(guildId);
    progress.total = listings.length;
    for (const [index, listing] of listings.entries()) {
      if (index > 0) await sleep(options.pauseMs ?? 400);
      try {
        let result = await deps.invites.resolve(listing.inviteCode!, { fresh: true });
        if (result.status === "invalid") {
          await sleep(deps.confirmMs ?? 1_500);
          result = await deps.invites.resolve(listing.inviteCode!, { fresh: true });
        }
        if (result.status === "invalid") {
          if (await removeDeadListing(deps, listing)) progress.removed += 1;
          else { progress.cannotDelete += 1; await deps.store.updateInviteInfo(listing.id, { status: "invalid" }); }
        } else if (result.status === "valid" || result.status === "blocked") {
          await deps.store.updateInviteInfo(listing.id, {
            status: result.status, targetGuildId: result.guildId, targetGuildName: result.guildName,
            targetGuildIcon: result.guildIcon, memberCount: result.memberCount, onlineCount: result.onlineCount,
          });
        }
      } catch (error) {
        deps.log?.warn({ error, listingId: listing.id }, "Dead invite purge: check failed");
      }
      progress.checked += 1;
    }
    progress.state = "done";
    progress.phase = "done";
    progress.finishedAt = (deps.now ?? (() => new Date()))().toISOString();
  })();
  void run;
  return { started: true, progress };
}
