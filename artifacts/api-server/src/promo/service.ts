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
  purgeTimeoutMs?: number;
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
  for (const id of messageIds) {
    const listing = await store.getByMessage(guildId, id);
    if (listing?.inviteStatus === "invalid") {
      await store.setHidden(guildId, listing.id, true);
      continue;
    }
    await store.deleteByMessage(guildId, id);
  }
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
  const due = await withPurgeTimeout(
    deps,
    "promo revalidation listing fetch",
    deps.store.dueForRevalidation(
      options.limit ?? 10,
      new Date(now - REVALIDATE_LIVE_AFTER_MS),
      new Date(now - REVALIDATE_DEAD_AFTER_MS),
    ),
  );
  const sourceChannels = new Map<string, PromoChannelPort>();
  for (const [index, listing] of due.entries()) {
    if (index > 0 && options.pauseMs) await sleep(options.pauseMs);
    try {
      const { result, invalidTwice } = await checkInviteTwice(deps, listing.inviteCode!, options.confirmMs);
      await withPurgeTimeout(deps, "promo listing update", deps.store.updateInviteInfo(listing.id, {
        status: result.status,
        ...(result.status === "valid" || result.status === "blocked"
          ? {
              targetGuildId: result.guildId,
              targetGuildName: result.guildName,
              targetGuildIcon: result.guildIcon,
              memberCount: result.memberCount,
              onlineCount: result.onlineCount,
            }
          : {}),
      }));
      if (invalidTwice) {
        const sourceChannelIds = new Set(getActiveConfig(listing.guildId)?.channelIds ?? []);
        const deleted = await deleteTrackedPromoMessage(
          deps,
          listing,
          sourceChannelIds,
          listing.inviteCode!,
          sourceChannels,
          options.confirmMs,
        );
        if (deleted === "cannot-delete") {
          deps.log?.warn({ guildId: listing.guildId, channelId: listing.channelId, messageId: listing.messageId }, "Dead promo post could not be deleted; check Manage Messages permission");
        }
      }
    } catch (error) {
      deps.log?.warn({ error, guildId: listing.guildId, listingId: listing.id }, "Promo invite revalidation failed");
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
/* Curățenia la cerere: verifică invitațiile și elimină postările invalide. */
/* ------------------------------------------------------------------ */

export type PurgeProgress = {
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

const purges = new Map<string, PurgeProgress>();
const DEFAULT_PURGE_TIMEOUT_MS = 20_000;
const idlePurgeProgress = (): PurgeProgress => ({
  state: "idle",
  phase: "done",
  scanned: 0,
  checked: 0,
  total: 0,
  hidden: 0,
  removed: 0,
  cannotDelete: 0,
  failed: 0,
  currentChannelId: null,
  lastError: null,
  finishedAt: null,
});

export const getPurgeProgress = (guildId: string): PurgeProgress =>
  purges.get(guildId) ?? idlePurgeProgress();

class PromoOperationTimeoutError extends Error {
  constructor(readonly operation: string) {
    super(`${operation} timed out`);
    this.name = "PromoOperationTimeoutError";
  }
}

function withPurgeTimeout<T>(deps: Pick<PromoDeps, "purgeTimeoutMs">, operation: string, task: Promise<T>): Promise<T> {
  const timeoutMs = deps.purgeTimeoutMs ?? DEFAULT_PURGE_TIMEOUT_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    task,
    new Promise<T>((_resolve, reject) => {
      timer = setTimeout(() => reject(new PromoOperationTimeoutError(operation)), timeoutMs);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

const purgeFailureMessage = (error: unknown): string =>
  error instanceof PromoOperationTimeoutError
    ? error.operation.includes("delete")
      ? "Discord nu a confirmat rezultatul ștergerii. Verifică mesajele înainte să reîncerci."
      : "Discord nu a răspuns la timp. Mesajele neverificate au fost păstrate."
    : error instanceof PromoChannelError && error.reason === "forbidden"
      ? "Botul nu are permisiunile necesare pentru unul dintre canalele selectate."
      : error instanceof PromoChannelError && error.reason === "missing"
        ? "Unul dintre canalele selectate nu mai există sau botul nu îl poate vedea."
        : "Unele invitații sau mesaje nu au putut fi verificate; acestea au fost păstrate.";

export async function checkInviteTwice(
  deps: Pick<PromoDeps, "invites" | "confirmMs" | "purgeTimeoutMs">,
  code: string,
  confirmMs?: number,
): Promise<{ result: ResolvedInvite; invalidTwice: boolean }> {
  const first = await withPurgeTimeout(
    deps,
    "invite lookup",
    deps.invites.resolve(code, { fresh: true }),
  );
  if (first.status !== "invalid") return { result: first, invalidTwice: false };
  await sleep(confirmMs ?? deps.confirmMs ?? 1_500);
  const second = await withPurgeTimeout(
    deps,
    "invite confirmation",
    deps.invites.resolve(code, { fresh: true }),
  );
  return { result: second, invalidTwice: second.status === "invalid" };
}

type TrackedPromoDeleteResult = "deleted" | "not-found" | "not-all-invalid" | "unconfirmed" | "cannot-delete";

async function deleteTrackedPromoMessage(
  deps: PromoDeps,
  listing: PromoListing,
  sourceChannelIds: ReadonlySet<string>,
  confirmedInvalidCode: string,
  sourceChannels: Map<string, PromoChannelPort>,
  confirmMs?: number,
): Promise<TrackedPromoDeleteResult> {
  if (!sourceChannelIds.has(listing.channelId)) return "not-all-invalid";
  let channel = sourceChannels.get(listing.channelId);
  if (!channel) {
    channel = await withPurgeTimeout(deps, "channel fetch", deps.gateway.channel(listing.channelId));
    sourceChannels.set(listing.channelId, channel);
  }
  const message = await withPurgeTimeout(deps, "promo message fetch", channel.fetchMessage(listing.messageId));
  if (!message) return "not-found";
  const codes = parsePromoMessage(message).inviteCodes;
  if (!codes.length) return "not-all-invalid";
  for (const code of codes) {
    if (code.toLowerCase() === confirmedInvalidCode.toLowerCase()) continue;
    const checked = await checkInviteTwice(deps, code, confirmMs);
    if (!checked.invalidTwice) return checked.result.status === "unknown" ? "unconfirmed" : "not-all-invalid";
  }
  const deleted = await withPurgeTimeout(deps, "promo message delete", channel.deleteMessage(listing.messageId));
  return deleted ? "deleted" : "cannot-delete";
}

/**
 * Recitește istoricul. Două verificări invalide ascund listarea, șterg postarea
 * Discord și păstrează datele istorice în baza de date.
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
    failed: 0,
    currentChannelId: null,
    lastError: null,
    finishedAt: null,
  };
  purges.set(guildId, progress);
  const config = options.config ?? getActiveConfig(guildId);

  void (async () => {
    try {
      if (config) {
        for (const channelId of config.channelIds) {
          progress.currentChannelId = channelId;
          try {
            const channel = await withPurgeTimeout(deps, "channel fetch", deps.gateway.channel(channelId));
            let before: string | undefined;
            let channelScanned = 0;
            while (channelScanned < IMPORT_MAX_MESSAGES) {
              const limit = Math.min(IMPORT_PAGE_SIZE, IMPORT_MAX_MESSAGES - channelScanned);
              const page = await withPurgeTimeout(deps, "message history fetch", channel.fetchPage(before, limit));
              if (!page.length) break;
              progress.scanned += page.length;
              channelScanned += page.length;
              for (const message of page) {
                if (message.author.bot || !message.guildId || !parsePromoMessage(message).inviteCodes.length) continue;
                try {
                  await withPurgeTimeout(deps, "promo message import", ingestMessage(deps, message, config));
                } catch (error) {
                  progress.failed += 1;
                  progress.lastError = purgeFailureMessage(error);
                  deps.log?.warn({ error, guildId, channelId, messageId: message.id }, "Dead invite review: message import failed");
                }
              }
              before = page[page.length - 1]!.id;
              if (page.length < limit) break;
              if (options.pauseMs) await sleep(options.pauseMs);
            }
          } catch (error) {
            progress.failed += 1;
            progress.lastError = purgeFailureMessage(error);
            deps.log?.warn({ error, guildId, channelId }, "Dead invite review: channel scan failed");
          }
        }
      }

      const trackedPromoChannelIds = new Set(config?.channelIds ?? []);
      for (const channelId of (config?.sweepChannelIds ?? []).filter((id) => !trackedPromoChannelIds.has(id))) {
        progress.currentChannelId = channelId;
        try {
          const scannedBefore = progress.scanned;
          const removedBefore = progress.removed;
          const cannotDeleteBefore = progress.cannotDelete;
          const failedBefore = progress.failed;
          await sweepChannelDeadInvites(deps, channelId, {
            onPage: (stats) => {
              progress.scanned = scannedBefore + stats.scanned;
              progress.removed = removedBefore + stats.removed;
              progress.cannotDelete = cannotDeleteBefore + stats.cannotDelete;
              progress.failed = failedBefore + stats.failed;
            },
          });
        } catch (error) {
          progress.failed += 1;
          progress.lastError = purgeFailureMessage(error);
          deps.log?.warn({ error, guildId, channelId }, "Dead invite purge: sweep failed");
        }
      }

      progress.phase = "listings";
      const listings = await withPurgeTimeout(deps, "promo listing fetch", deps.store.listWithInvites(guildId));
      progress.total = listings.length;
      const sourceChannels = new Map<string, PromoChannelPort>();
      const promoChannelIds = new Set(config?.channelIds ?? []);
      for (const [index, listing] of listings.entries()) {
        progress.currentChannelId = listing.channelId;
        if (index > 0) await sleep(options.pauseMs ?? 400);
        try {
          const { result, invalidTwice } = await checkInviteTwice(deps, listing.inviteCode!);
          if (invalidTwice) {
            await withPurgeTimeout(deps, "promo listing update", deps.store.updateInviteInfo(listing.id, { status: "invalid" }));
            if (listing.inviteStatus !== "invalid") progress.hidden += 1;
            const deletion = await deleteTrackedPromoMessage(
              deps,
              listing,
              promoChannelIds,
              listing.inviteCode!,
              sourceChannels,
            );
            if (deletion === "deleted") progress.removed += 1;
            if (deletion === "cannot-delete") {
              progress.cannotDelete += 1;
              progress.lastError = "Botului îi lipsește permisiunea „Manage Messages”; postarea rămâne pe Discord.";
            }
            if (deletion === "unconfirmed") {
              progress.failed += 1;
              progress.lastError = purgeFailureMessage(new Error("Invite status unknown"));
            }
          } else if (result.status === "valid" || result.status === "blocked") {
            await withPurgeTimeout(deps, "promo listing update", deps.store.updateInviteInfo(listing.id, {
              status: result.status,
              targetGuildId: result.guildId,
              targetGuildName: result.guildName,
              targetGuildIcon: result.guildIcon,
              memberCount: result.memberCount,
              onlineCount: result.onlineCount,
            }));
          } else if (result.status === "unknown") {
            progress.failed += 1;
            progress.lastError = purgeFailureMessage(new Error("Invite status unknown"));
          }
        } catch (error) {
          progress.failed += 1;
          progress.lastError = purgeFailureMessage(error);
          deps.log?.warn({ error, listingId: listing.id, guildId }, "Dead invite review: check failed");
        }
        progress.checked += 1;
      }
      progress.state = "done";
      progress.phase = "done";
      progress.currentChannelId = null;
      progress.finishedAt = (deps.now ?? (() => new Date()))().toISOString();
    } catch (error) {
      deps.log?.warn({ error, guildId }, "Dead invite review failed");
      progress.state = "error";
      progress.phase = "done";
      progress.failed += 1;
      progress.lastError = purgeFailureMessage(error);
      progress.finishedAt = (deps.now ?? (() => new Date()))().toISOString();
    }
  })();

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
    onPage?: (stats: { scanned: number; removed: number; cannotDelete: number; failed: number }) => void;
  } = {},
): Promise<{ scanned: number; removed: number; cannotDelete: number; failed: number }> {
  const channel = await withPurgeTimeout(deps, "channel fetch", deps.gateway.channel(channelId));
  const maxMessages = options.maxMessages ?? IMPORT_MAX_MESSAGES;
  const verdicts = new Map<string, boolean>();
  const isDead = async (code: string): Promise<boolean> => {
    const known = verdicts.get(code);
    if (known !== undefined) return known;
    const { invalidTwice: dead, result } = await checkInviteTwice(deps, code);
    verdicts.set(code, dead);
    if (!dead && result.status === "unknown") failed += 1;
    return dead;
  };

  let before: string | undefined;
  let scanned = 0;
  let removed = 0;
  let cannotDelete = 0;
  let failed = 0;
  while (scanned < maxMessages) {
    const page = await withPurgeTimeout(
      deps,
      "message history fetch",
      channel.fetchPage(before, Math.min(IMPORT_PAGE_SIZE, maxMessages - scanned)),
    );
    if (!page.length) break;
    for (const message of page) {
      scanned += 1;
      if (message.author.bot) continue;
      const { inviteCodes } = parsePromoMessage(message);
      if (!inviteCodes.length) continue;
      let allDead = true;
      for (const code of inviteCodes) {
        try {
          if (!(await isDead(code))) {
            allDead = false;
            break;
          }
        } catch (error) {
          failed += 1;
          allDead = false;
          deps.log?.warn({ error, channelId, messageId: message.id }, "Dead invite sweep: invite check failed");
          break;
        }
      }
      if (!allDead) continue;
      try {
        if (await withPurgeTimeout(deps, "message delete", channel.deleteMessage(message.id))) removed += 1;
        else cannotDelete += 1;
      } catch (error) {
        failed += 1;
        deps.log?.warn({ error, channelId, messageId: message.id }, "Dead invite sweep: message delete failed");
      }
    }
    options.onPage?.({ scanned, removed, cannotDelete, failed });
    before = page[page.length - 1]!.id;
    if (page.length < IMPORT_PAGE_SIZE) break;
  }
  return { scanned, removed, cannotDelete, failed };
}
