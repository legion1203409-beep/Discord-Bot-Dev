/**
 * Rutele din panoul de moderare pentru canalele de promovare, importul
 * istoricului și ascunderea postărilor.
 */
import type { Client } from "discord.js";
import type { RequestHandler, Response, Router } from "express";
import { z } from "zod";
import { ModerationAuthError, type AuthenticatedRequest } from "../moderation/auth";
import { applyPromoConfig, createPromoDeps, siteOrigin } from "./discord";
import { toAdminListing } from "./present";
import { promoReviewStore, type PromoReviewStore } from "./reviews";
import { getImportProgress, getPurgeProgress, startDeadInvitePurge, startImport } from "./service";
import {
  PROMO_MAX_CHANNELS,
  PROMO_MAX_SWEEP_CHANNELS,
  normalizePromoConfig,
  promoStore,
  type PromoAdminFilter,
  type PromoStore,
} from "./store";

export interface PromoAdminDeps {
  asyncRoute: (handler: (req: AuthenticatedRequest, res: Response) => Promise<void>) => RequestHandler;
  parse: <T extends z.ZodTypeAny>(schema: T, value: unknown) => z.infer<T>;
  snowflake: z.ZodType<string>;
  sessionAndGuild: (req: AuthenticatedRequest, guildId: string, purpose: "operations" | "config" | "audit", csrf?: boolean) => Promise<{ userId: string }>;
  getClient: () => Client | null;
  messageContent: () => { ok: boolean; reason: "active" | "disabled" | "portal_toggle_missing" };
  audit: (entry: { guildId: string; actorId: string; eventType: string; targetType: string; targetId: string; detail: Record<string, unknown> }) => Promise<unknown>;
  store?: PromoStore;
  reviewStore?: PromoReviewStore;
}

const configBody = z.object({
  enabled: z.boolean(),
  channelIds: z.array(z.string().regex(/^\d{5,25}$/)).max(PROMO_MAX_CHANNELS),
  requireInvite: z.boolean(),
  replyWithSiteLink: z.boolean(),
}).strict();

const purgeBody = z.object({
  channelIds: z.array(z.string().regex(/^\d{5,25}$/)).max(PROMO_MAX_SWEEP_CHANNELS).optional(),
}).strict();

const importBody = z.object({
  since: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
}).strict();

const listQuery = z.object({
  filter: z.enum(["all", "visible", "hidden", "dead"]).default("all"),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

const hideBody = z.object({ hidden: z.boolean() }).strict();
const listingId = z.coerce.number().int().min(1).max(Number.MAX_SAFE_INTEGER);

export function registerPromoAdminRoutes(router: Router, deps: PromoAdminDeps): void {
  const { asyncRoute, parse, snowflake, sessionAndGuild } = deps;
  const store = deps.store ?? promoStore;
  const reviewStore = deps.reviewStore ?? promoReviewStore;
  const noStore = (res: Response) => res.set("Cache-Control", "no-store");

  async function overview(guildId: string) {
    const config = await store.loadConfig(guildId);
    const content = deps.messageContent();
    return {
      config,
      counts: await store.counts(guildId, config.channelIds),
      readsMessages: content.ok ? { ok: true as const } : { ok: false as const, reason: content.reason },
      siteOrigin: siteOrigin(),
      import: getImportProgress(guildId),
      purge: getPurgeProgress(guildId),
    };
  }

  router.get("/guilds/:guildId/promo", asyncRoute(async (req, res) => {
    const guildId = parse(snowflake, req.params.guildId);
    await sessionAndGuild(req, guildId, "config");
    noStore(res).json(await overview(guildId));
  }));

  router.put("/guilds/:guildId/promo", asyncRoute(async (req, res) => {
    const guildId = parse(snowflake, req.params.guildId);
    const session = await sessionAndGuild(req, guildId, "config", true);
    const input = parse(configBody, req.body);

    const client = deps.getClient();
    const guild = client?.isReady() ? client.guilds.cache.get(guildId) : undefined;
    if (guild) {
      for (const channelId of input.channelIds) {
        const channel = guild.channels.cache.get(channelId);
        if (!channel?.isTextBased()) {
          throw new ModerationAuthError(400, `Canalul ${channelId} nu există pe acest server sau nu e canal de text.`);
        }
      }
    }
    if (input.enabled && input.channelIds.length === 0) {
      throw new ModerationAuthError(400, "Alege cel puțin un canal înainte să pornești promovarea.");
    }
    if (input.enabled && !deps.messageContent().ok) {
      throw new ModerationAuthError(
        400,
        "Activează Message Content Intent în setările botului și în Discord Developer Portal înainte să pornești promovarea.",
      );
    }

    const previous = await store.loadConfig(guildId);
    const config = await store.saveConfig(guildId, normalizePromoConfig({
      ...input,
      sweepChannelIds: previous.sweepChannelIds,
    }));
    applyPromoConfig(guildId, config);
    await deps.audit({
      guildId,
      actorId: session.userId,
      eventType: "promo.config_saved",
      targetType: "guild",
      targetId: guildId,
      detail: {
        enabled: config.enabled,
        channels: config.channelIds.length,
        requireInvite: config.requireInvite,
        replyWithSiteLink: config.replyWithSiteLink,
      },
    }).catch(() => undefined);
    noStore(res).json(await overview(guildId));
  }));

  router.get("/guilds/:guildId/promo/import", asyncRoute(async (req, res) => {
    const guildId = parse(snowflake, req.params.guildId);
    await sessionAndGuild(req, guildId, "config");
    noStore(res).json({ import: getImportProgress(guildId) });
  }));

  router.post("/guilds/:guildId/promo/import", asyncRoute(async (req, res) => {
    const guildId = parse(snowflake, req.params.guildId);
    const session = await sessionAndGuild(req, guildId, "config", true);
    const input = parse(importBody, req.body ?? {});
    const client = deps.getClient();
    if (!client?.isReady()) {
      throw new ModerationAuthError(503, "Botul nu e online acum. Încearcă din nou în câteva momente.");
    }
    const config = await store.loadConfig(guildId);
    if (!config.channelIds.length) throw new ModerationAuthError(400, "Salvează întâi cel puțin un canal.");

    const since = input.since ? new Date(`${input.since}T00:00:00.000Z`) : undefined;
    if (since && Number.isNaN(since.getTime())) throw new ModerationAuthError(400, "Data nu e validă.");
    const result = startImport(createPromoDeps(client), guildId, config, { since });
    if (result.started) {
      await deps.audit({
        guildId,
        actorId: session.userId,
        eventType: "promo.import_started",
        targetType: "guild",
        targetId: guildId,
        detail: { channels: config.channelIds.length, since: input.since ?? null },
      }).catch(() => undefined);
    }
    noStore(res).json({ started: result.started, import: result.progress });
  }));

  router.post("/guilds/:guildId/promo/purge-dead", asyncRoute(async (req, res) => {
    const guildId = parse(snowflake, req.params.guildId);
    const session = await sessionAndGuild(req, guildId, "config", true);
    const body = parse(purgeBody, req.body ?? {});
    const client = deps.getClient();
    if (!client?.isReady()) throw new ModerationAuthError(503, "Botul nu e online acum. Încearcă din nou în câteva momente.");
    const guild = client.guilds.cache.get(guildId);
    if (!guild) throw new ModerationAuthError(503, "Botul nu este conectat la serverul ales.");
    if (!deps.messageContent().ok) {
      throw new ModerationAuthError(400, "Activează Message Content Intent în setările botului și în Discord Developer Portal înainte să verifici invitațiile.");
    }
    let config = await store.loadConfig(guildId);
    if (body.channelIds) {
      for (const channelId of body.channelIds) {
        const channel = guild.channels.cache.get(channelId) ?? await guild.channels.fetch(channelId).catch(() => null);
        if (!channel?.isTextBased() || !("guildId" in channel) || channel.guildId !== guildId) {
          throw new ModerationAuthError(400, `Canalul ${channelId} nu există pe acest server sau nu e canal de text.`);
        }
      }
      config = await store.saveConfig(guildId, normalizePromoConfig({ ...config, sweepChannelIds: body.channelIds }));
      applyPromoConfig(guildId, config);
    }
    if (!config.channelIds.length && !config.sweepChannelIds.length) {
      throw new ModerationAuthError(400, "Alege întâi canalele care trebuie verificate.");
    }
    const result = await startDeadInvitePurge(createPromoDeps(client), guildId, { config });
    if (result.started) {
      await deps.audit({
        guildId,
        actorId: session.userId,
        eventType: "promo.dead_invites_review",
        targetType: "guild",
        targetId: guildId,
        detail: {
          channels: config.channelIds.length,
          extraSweepChannels: config.sweepChannelIds.length,
          trackedSourceMessagesDeletedOnlyAfterDoubleInvalidConfirmation: true,
        },
      }).catch(() => undefined);
    }
    noStore(res).json({ started: result.started, purge: result.progress });
  }));

  router.get("/guilds/:guildId/promo/purge-dead", asyncRoute(async (req, res) => {
    const guildId = parse(snowflake, req.params.guildId);
    await sessionAndGuild(req, guildId, "config");
    noStore(res).json({ purge: getPurgeProgress(guildId) });
  }));

  router.get("/guilds/:guildId/promo/listings", asyncRoute(async (req, res) => {
    const guildId = parse(snowflake, req.params.guildId);
    await sessionAndGuild(req, guildId, "operations");
    const query = parse(listQuery, req.query);
    const { items, total } = await store.listAdmin(guildId, {
      filter: query.filter as PromoAdminFilter,
      search: query.q,
      limit: query.pageSize,
      offset: (query.page - 1) * query.pageSize,
    });
    noStore(res).json({ total, page: query.page, pageSize: query.pageSize, items: items.map(toAdminListing) });
  }));

  router.patch("/guilds/:guildId/promo/listings/:id", asyncRoute(async (req, res) => {
    const guildId = parse(snowflake, req.params.guildId);
    const session = await sessionAndGuild(req, guildId, "operations", true);
    const id = parse(listingId, req.params.id);
    const { hidden } = parse(hideBody, req.body);
    const listing = await store.setHidden(guildId, id, hidden);
    if (!listing) throw new ModerationAuthError(404, "Postarea nu există.");
    await deps.audit({
      guildId,
      actorId: session.userId,
      eventType: hidden ? "promo.listing_hidden" : "promo.listing_shown",
      targetType: "promo_listing",
      targetId: String(id),
      detail: { title: listing.title, targetGuildId: listing.targetGuildId },
    }).catch(() => undefined);
    noStore(res).json({ listing: toAdminListing(listing) });
  }));

  router.get("/guilds/:guildId/promo/review-reports", asyncRoute(async (req, res) => {
    const guildId = parse(snowflake, req.params.guildId);
    await sessionAndGuild(req, guildId, "operations");
    noStore(res).json({ items: await reviewStore.listReportedReviews() });
  }));

  router.post("/guilds/:guildId/promo/reviews/:reviewId", asyncRoute(async (req, res) => {
    const guildId = parse(snowflake, req.params.guildId);
    const session = await sessionAndGuild(req, guildId, "operations", true);
    const id = parse(listingId, req.params.reviewId);
    const { hidden } = parse(hideBody, req.body);
    const review = await reviewStore.setReviewHidden(id, hidden);
    if (!review) throw new ModerationAuthError(404, "Recenzia nu există.");
    await deps.audit({
      guildId,
      actorId: session.userId,
      eventType: hidden ? "promo.review_hidden" : "promo.review_shown",
      targetType: "promo_review",
      targetId: String(id),
      detail: { server: review.serverName, author: review.userId },
    }).catch(() => undefined);
    noStore(res).json({ review });
  }));
}
