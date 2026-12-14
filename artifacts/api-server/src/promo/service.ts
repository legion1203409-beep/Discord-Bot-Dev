/**
 * Ce face botul cu postările din canalul de promovare: le salvează (postare
 * nouă, editată, ștearsă), le importă din istoric, verifică periodic invitațiile
 * și împrospătează linkurile pozelor.
 *
 * Nu importă discord.js: tot ce ține de Discord intră prin porturi testabile.
 */
import { deriveTitle, extractImages, parsePromoMessage, type PromoMessageLike } from "./parse";
import type { InviteStatus, PromoConfig, PromoListing, PromoStore } from "./store";

export type ResolvedInvite =
  | { status: "valid" | "blocked"; guildId: string; guildName: string; guildIcon: string | null; memberCount: number | null; onlineCount: number | null; expiresAt?: Date | null }
  | { status: "invalid" | "unknown" };

export interface InviteResolver {
  resolve(code: string, options?: { fresh?: boolean }): Promise<ResolvedInvite>;
}

export interface PromoChannelPort {
  id: string;
  fetchPage(before: string | undefined, limit: number): Promise<PromoMessageLike[]>;
  fetchMessage(id: string): Promise<PromoMessageLike | null>;
  /** Șterge mesajul. true înseamnă șters sau deja inexistent; false înseamnă fără permisiuni. */
  deleteMessage(id: string): Promise<boolean>;
}

export class PromoChannelError extends Error {
  constructor(readonly reason: "missing" | "forbidden" | "not-text", message: string) {
    super(message);
    this.name = "PromoChannelError";
  }
}

export interface PromoGateway {
  channel(channelId: string): Promise<PromoChannelPort>;
}

export interface PromoDeps {
  store: PromoStore;
  invites: InviteResolver;
  gateway: PromoGateway;
  now?: () => Date;
  log?: { warn(data: unknown, message: string): void; info(data: unknown, message: string): void };
  confirmMs?: number;
}

const activeConfigs = new Map<string, PromoConfig>();

export function setActiveConfig(guildId: string, config: PromoConfig): void {
  if (config.enabled && config.channelIds.length) activeConfigs.set(guildId, config);
  else activeConfigs.delete(guildId);
}

export function clearActiveConfigs(): void {
  activeConfigs.clear();
}

export const getActiveConfig = (guildId: string): PromoConfig | undefined => activeConfigs.get(guildId);

export const isPromoChannel = (guildId: string | null | undefined, channelId: string | null | undefined): boolean =>
  Boolean(guildId && channelId && activeConfigs.get(guildId)?.channelIds.includes(channelId));

export const activeGuildIds = (): string[] => [...activeConfigs.keys()];

export type IngestResult =
  | { kind: "skipped"; reason: "bot" | "no-guild" | "no-invite" | "empty" }
  | { kind: "saved"; listing: PromoListing; created: boolean };

export const isShownOnSite = (listing: PromoListing): boolean =>
  !listing.hidden && (listing.inviteStatus === "valid" || listing.inviteStatus === "unknown");

export async function ingestMessage(deps: PromoDeps, message: PromoMessageLike, config: PromoConfig): Promise<IngestResult> {
  if (message.author.bot) return { kind: "skipped", reason: "bot" };
  if (!message.guildId) return { kind: "skipped", reason: "no-guild" };
  const draft = parsePromoMessage(message);

  if (config.requireInvite && draft.inviteCodes.length === 0) {
    await deps.store.deleteByMessage(message.guildId, message.id);
    return { kind: "skipped", reason: "no-invite" };
  }
  if (!draft.inviteCodes.length && !draft.text && !draft.images.length) {
    await deps.store.deleteByMessage(message.guildId, message.id);
    return { kind: "skipped", reason: "empty" };
  }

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

  if (resolved?.status === "invalid" && code) {
    await sleep(deps.confirmMs ?? 1_500);
    const confirmation = await deps.invites.resolve(code, { fresh: true });
    if (confirmation.status !== "invalid") resolved = confirmation;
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
  return { kind: "saved", listing, created };
}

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
  stoppedBy: "start" | "since" | "limit";
}

export async function scanChannel(
  deps: PromoDeps,
  guildId: string,
  channelId: string,
  config: PromoConfig,
  options: ScanOptions = {},
): Promise<ScanResult> {
  const channel = await deps.gateway.channel(channelId);
  const max = options.maxMessages ?? IMPORT_MAX_MESSAGES;
  const seen = new Set<string>();
  let before: string | undefined;
  let scanned = 0;
  let saved = 0;
  let skipped = 0;
  let oldest: number | null = null;
  let stoppedBy: ScanResult["stoppedBy"] | null = null;

  while (!stoppedBy) {
    const page = await channel.fetchPage(before, Math.min(IMPORT_PAGE_SIZE, max - scanned));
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
      else skipped += 1;
      if (scanned >= max) {
        stoppedBy = "limit";
        break;
      }
    }
    options.onPage?.({ scanned, saved, skipped });
    if (stoppedBy) break;
    before = page[page.length - 1]!.id;
    if (page.length < Math.min(IMPORT_PAGE_SIZE, max - scanned)) stoppedBy = "start";
  }

  const floor = stoppedBy === "start" ? undefined : oldest === null ? null : new Date(oldest);
  let removed = 0;
  if (floor !== null) {
    for (const id of await deps.store.listMessageIds(guildId, channelId, floor)) {
      if (!seen.has(id)) removed += await deps.store.deleteByMessage(guildId, id);
    }
  }
  return { scanned, saved, skipped, removed, stoppedBy: stoppedBy ?? "start" };
}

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

export function startImport(
  deps: PromoDeps,
  guildId: string,
  config: PromoConfig,
  options: { since?: Date } = {},
): { started: boolean; progress: ImportProgress } {
  const current = getImportProgress(guildId);
  if (current.state === "running") return { started: false, progress: current };
  if (!config.channelIds.length) {
    const progress: ImportProgress = { ...idleProgress(), state: "error", error: "Alege întâi un canal." };
    imports.set(guildId, progress);
    return { started: false, progress };
  }
  const now = deps.now ?? (() => new Date());
  const progress: ImportProgress = {
    ...idleProgress(),
    state: "running",
    startedAt: now().toISOString(),
    channelsTotal: config.channelIds.length,
  };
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
          scanned: base.scanned + result.scanned,
          saved: base.saved + result.saved,
          skipped: base.skipped + result.skipped,
          removed: base.removed + result.removed,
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

export const REVALIDATE_LIVE_AFTER_MS = 2 * 3_600_000;
export const REVALIDATE_DEAD_AFTER_MS = 3_600_000;
export const IMAGE_REFRESH_WINDOW_MS = 8 * 3_600_000;
const IMAGE_RETRY_MS = 3_600_000;
const imageRetryAfter = new Map<number, number>();

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function revalidateInvites(
  deps: PromoDeps,
  options: { limit?: number; pauseMs?: number; confirmMs?: number } = {},
): Promise<number> {
  const now = (deps.now ?? (() => new Date()))().getTime();
  const due = await deps.store.dueForRevalidation(
    options.limit ?? 10,
    new Date(now - REVALIDATE_LIVE_AFTER_MS),
    new Date(now - REVALIDATE_DEAD_AFTER_MS),
  );
  for (const [index, listing] of due.entries()) {
    if (index > 0 && options.pauseMs) await sleep(options.pauseMs);
    let result = await deps.invites.resolve(listing.inviteCode!, { fresh: true });
    if (result.status === "invalid") {
      // Confirmăm separat înainte să ascundem o postare pe baza unei erori trecătoare.
      await sleep(options.confirmMs ?? deps.confirmMs ?? 2_000);
      result = await deps.invites.resolve(listing.inviteCode!, { fresh: true });
    }
    if (result.status === "valid" || result.status === "blocked") {
      await deps.store.updateInviteInfo(listing.id, {
        status: result.status,
        targetGuildId: result.guildId,
        targetGuildName: result.guildName,
        targetGuildIcon: result.guildIcon,
        memberCount: result.memberCount,
        onlineCount: result.onlineCount,
      });
    } else {
      await deps.store.updateInviteInfo(listing.id, { status: result.status });
    }
  }
  return due.length;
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
/* Curățenia la cerere: verifică invitațiile, fără să șteargă postări.   */
/* ------------------------------------------------------------------ */

export type PurgeProgress = {
  state: "idle" | "running" | "done";
  phase: "history" | "listings" | "done";
  scanned: number;
  checked: number;
  total: number;
  hidden: number;
  removed: number;
  cannotDelete: number;
  finishedAt: string | null;
};

const purges = new Map<string, PurgeProgress>();
const idlePurgeProgress = (): PurgeProgress => ({
  state: "idle",
  phase: "done",
  scanned: 0,
  checked: 0,
  total: 0,
  hidden: 0,
  removed: 0,
  cannotDelete: 0,
  finishedAt: null,
});

export const getPurgeProgress = (guildId: string): PurgeProgress =>
  purges.get(guildId) ?? idlePurgeProgress();

/**
 * Recitește istoricul și verifică invitațiile de pe site. Două răspunsuri invalide
 * ascund listarea de pe site, dar păstrează mesajul Discord și datele listării.
 */
export async function startDeadInvitePurge(
  deps: PromoDeps,
  guildId: string,
  options: { pauseMs?: number; config?: PromoConfig } = {},
): Promise<{ started: boolean; progress: PurgeProgress }> {
  const current = getPurgeProgress(guildId);
  if (current.state === "running") return { started: false, progress: current };

  const progress: PurgeProgress = {
    state: "running",
    phase: "history",
    scanned: 0,
    checked: 0,
    total: 0,
    hidden: 0,
    removed: 0,
    cannotDelete: 0,
    finishedAt: null,
  };
  purges.set(guildId, progress);
  const config = options.config ?? getActiveConfig(guildId);

  void (async () => {
    if (config) {
      for (const channelId of config.channelIds) {
        try {
          const channel = await deps.gateway.channel(channelId);
          let before: string | undefined;
          let channelScanned = 0;
          while (channelScanned < IMPORT_MAX_MESSAGES) {
            const limit = Math.min(IMPORT_PAGE_SIZE, IMPORT_MAX_MESSAGES - channelScanned);
            const page = await channel.fetchPage(before, limit);
            if (!page.length) break;
            progress.scanned += page.length;
            channelScanned += page.length;
            for (const message of page) {
              if (message.author.bot || !message.guildId || !parsePromoMessage(message).inviteCodes.length) continue;
              await ingestMessage(deps, message, config);
            }
            before = page[page.length - 1]!.id;
            if (page.length < limit) break;
            if (options.pauseMs) await sleep(options.pauseMs);
          }
        } catch (error) {
          deps.log?.warn({ error, guildId, channelId }, "Dead invite review: channel scan failed");
        }
      }
    }

    // Canalele suplimentare sunt curățate numai la cerere; mesajele urmărite
    // pentru site rămân păstrate și sunt doar ascunse dacă invitația e moartă.
    const promoChannelIds = new Set(config?.channelIds ?? []);
    for (const channelId of (config?.sweepChannelIds ?? []).filter((id) => !promoChannelIds.has(id))) {
      try {
        const scannedBefore = progress.scanned;
        const removedBefore = progress.removed;
        const cannotDeleteBefore = progress.cannotDelete;
        await sweepChannelDeadInvites(deps, channelId, {
          onPage: (stats) => {
            progress.scanned = scannedBefore + stats.scanned;
            progress.removed = removedBefore + stats.removed;
            progress.cannotDelete = cannotDeleteBefore + stats.cannotDelete;
          },
        });
      } catch (error) {
        deps.log?.warn({ error, guildId, channelId }, "Dead invite purge: sweep failed");
      }
    }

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
          await deps.store.updateInviteInfo(listing.id, { status: "invalid" });
          if (listing.inviteStatus !== "invalid") progress.hidden += 1;
        } else if (result.status === "valid" || result.status === "blocked") {
          await deps.store.updateInviteInfo(listing.id, {
            status: result.status,
            targetGuildId: result.guildId,
            targetGuildName: result.guildName,
            targetGuildIcon: result.guildIcon,
            memberCount: result.memberCount,
            onlineCount: result.onlineCount,
          });
        }
      } catch (error) {
        deps.log?.warn({ error, listingId: listing.id }, "Dead invite review: check failed");
      }
      progress.checked += 1;
    }
    progress.state = "done";
    progress.phase = "done";
    progress.finishedAt = (deps.now ?? (() => new Date()))().toISOString();
  })().catch((error) => {
    deps.log?.warn({ error, guildId }, "Dead invite review failed");
    progress.state = "done";
    progress.phase = "done";
    progress.finishedAt = (deps.now ?? (() => new Date()))().toISOString();
  });

  return { started: true, progress };
}

/**
 * Curăță la cerere un canal suplimentar: șterge doar mesajele cu invitații
 * confirmate invalide de două ori. Nu adaugă și nu șterge listări de pe site.
 */
export async function sweepChannelDeadInvites(
  deps: PromoDeps,
  channelId: string,
  options: {
    maxMessages?: number;
    onPage?: (stats: { scanned: number; removed: number; cannotDelete: number }) => void;
  } = {},
): Promise<{ scanned: number; removed: number; cannotDelete: number }> {
  const channel = await deps.gateway.channel(channelId);
  const maxMessages = options.maxMessages ?? IMPORT_MAX_MESSAGES;
  const verdicts = new Map<string, boolean>();
  const isDead = async (code: string): Promise<boolean> => {
    const known = verdicts.get(code);
    if (known !== undefined) return known;
    let result = await deps.invites.resolve(code, { fresh: true });
    if (result.status === "invalid") {
      await sleep(deps.confirmMs ?? 1_500);
      result = await deps.invites.resolve(code, { fresh: true });
    }
    // Un rezultat necunoscut (eroare sau limită de cereri) nu șterge mesajul.
    const dead = result.status === "invalid";
    verdicts.set(code, dead);
    return dead;
  };

  let before: string | undefined;
  let scanned = 0;
  let removed = 0;
  let cannotDelete = 0;
  while (scanned < maxMessages) {
    const page = await channel.fetchPage(before, Math.min(IMPORT_PAGE_SIZE, maxMessages - scanned));
    if (!page.length) break;
    for (const message of page) {
      scanned += 1;
      if (message.author.bot) continue;
      const { inviteCodes } = parsePromoMessage(message);
      if (!inviteCodes.length) continue;
      let allDead = true;
      for (const code of inviteCodes) {
        if (!(await isDead(code))) {
          allDead = false;
          break;
        }
      }
      if (!allDead) continue;
      if (await channel.deleteMessage(message.id)) removed += 1;
      else cannotDelete += 1;
    }
    options.onPage?.({ scanned, removed, cannotDelete });
    before = page[page.length - 1]!.id;
    if (page.length < IMPORT_PAGE_SIZE) break;
  }
  return { scanned, removed, cannotDelete };
}
