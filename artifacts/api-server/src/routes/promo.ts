/**
 * Public API for the Cronica Cenușii server directory.
 * Only configured, visible listings with safe invite states are returned.
 */
import { Router, type IRouter, type Response } from "express";
import { z } from "zod";
import { avatarUrl, cronicaIdentityFromRequest } from "../directory/auth";
import { RateLimiter, cleanText } from "../directory/validate";
import { PUBLIC_DISCORD_GUILD_ID } from "../lib/discord-invite";
import { toPublicListing } from "../promo/present";
import { publicAllianceSource, type PublicAllianceSource } from "../promo/alliances";
import { promoReviewStore, type PromoReviewStore } from "../promo/reviews";
import { promoStore, type PromoListing, type PromoStore } from "../promo/store";

const listQuery = z.object({
  q: z.string().trim().max(100).optional(),
  sort: z.enum(["recent", "members"]).default("recent"),
  page: z.coerce.number().int().min(1).max(1_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(48).default(12),
});

export function createPromoPublicRouter(
  store: PromoStore = promoStore,
  guildId: string = PUBLIC_DISCORD_GUILD_ID,
  reviews: PromoReviewStore = promoReviewStore,
  alliances: PublicAllianceSource = publicAllianceSource,
): IRouter {
  const router = Router();
  const reviewLimit = new RateLimiter(20, 60 * 60_000);
  const reviewBody = z.object({ stars: z.number().int().min(1).max(5), body: z.string().max(600).optional() }).strict();
  const needLogin = { ok: false, error: "Conectează-te cu Discord ca să continui.", message: "Conectează-te cu Discord ca să continui.", login: true };
  const identity = (req: Parameters<typeof cronicaIdentityFromRequest>[0], res: Response) => {
    const who = cronicaIdentityFromRequest(req);
    if (!who) res.set("Cache-Control", "no-store").status(401).json(needLogin);
    return who;
  };
  const reviewOut = (item: {
    id: number; stars: number; body: string | null; userId: string; userName: string;
    userAvatar: string | null; updatedAt: string;
  }, me: string | null) => ({
    id: item.id,
    stars: item.stars,
    body: item.body,
    author: item.userName,
    avatarUrl: avatarUrl({ userId: item.userId, avatar: item.userAvatar }),
    updatedAt: item.updatedAt,
    mine: me === item.userId,
  });

  async function getVisibleListing(id: number) {
    const config = await store.loadConfig(guildId);
    return config.enabled ? store.getPublic(guildId, config.channelIds, id) : null;
  }
  const reviewServerKey = (listing: PromoListing) =>
    `${listing.guildId}:${listing.targetGuildId
      ? `g:${listing.targetGuildId}`
      : listing.inviteCode
        ? `i:${listing.inviteCode.toLowerCase()}`
        : `m:${listing.messageId}`}`;

  router.get("/listings", async (req, res, next) => {
    try {
      const parsed = listQuery.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({ error: "Căutarea nu e validă." });
        return;
      }
      const { q, sort, page, pageSize } = parsed.data;
      const config = await store.loadConfig(guildId);
      const alliancePage = await alliances.list(guildId, q);
      res.set("Cache-Control", "public, max-age=30");
      const { items, total } = config.enabled
        ? await store.listPublic(guildId, {
            channelIds: config.channelIds,
            search: q,
            sort,
            limit: pageSize,
            offset: (page - 1) * pageSize,
          })
        : { items: [], total: 0 };
      const ratings = await reviews.ratingsFor(items.map((item) => item.id));
      res.json({
        enabled: config.enabled || alliancePage.total > 0, total, page, pageSize,
        items: items.map((item) => toPublicListing(item, { rating: ratings.get(item.id) ?? null })),
        alliances: alliancePage.items,
        allianceTotal: alliancePage.total,
      });
    } catch (error) {
      next(error);
    }
  });

  router.get("/listings/:id", async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isSafeInteger(id) || id < 1) {
        res.status(404).json({ error: "Postarea nu există." });
        return;
      }
      const listing = await getVisibleListing(id);
      if (!listing) {
        res.status(404).json({ error: "Postarea nu există sau nu mai e pe site." });
        return;
      }
      const rating = (await reviews.ratingsFor([id])).get(id) ?? null;
      res.set("Cache-Control", "public, max-age=30").json({ listing: toPublicListing(listing, { full: true, rating }) });
    } catch (error) {
      next(error);
    }
  });

  router.get("/listings/:id/reviews", async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const listing = Number.isSafeInteger(id) && id > 0 ? await getVisibleListing(id) : null;
      if (!listing) {
        res.status(404).json({ error: "Postarea nu există sau nu mai e pe site." });
        return;
      }
      const who = cronicaIdentityFromRequest(req);
      const page = Math.min(Math.max(Number(req.query.page) || 1, 1), 100);
      const serverKey = reviewServerKey(listing);
      const { summary, items } = await reviews.listReviews(serverKey, page, 10);
      const mine = who ? await reviews.myReview(serverKey, who.userId) : null;
      res.set("Cache-Control", "no-store").json({
        summary,
        items: items.map((item) => reviewOut(item, who?.userId ?? null)),
        mine: mine ? { stars: mine.stars, body: mine.body } : null,
        canReview: Boolean(who),
      });
    } catch (error) {
      next(error);
    }
  });

  router.put("/listings/:id/review", async (req, res, next) => {
    try {
      res.set("Cache-Control", "no-store");
      const who = identity(req, res);
      if (!who) return;
      const id = Number(req.params.id);
      const listing = Number.isSafeInteger(id) && id > 0 ? await getVisibleListing(id) : null;
      if (!listing) {
        res.status(404).json({ error: "Postarea nu există sau nu mai e pe site." });
        return;
      }
      const parsed = reviewBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Alege de la 1 la 5 stele; textul poate avea cel mult 600 de caractere." });
        return;
      }
      const text = parsed.data.body ? cleanText(parsed.data.body, 600) : "";
      if (/discord(?:app)?\.com\/invite|discord\.gg\//i.test(text)) {
        res.status(422).json({ error: "Recenziile nu pot conține invitații Discord." });
        return;
      }
      if (!reviewLimit.take(who.userId)) {
        res.status(429).json({ error: "Ai trimis prea multe evaluări într-o oră. Încearcă mai târziu." });
        return;
      }
      const saved = await reviews.upsertReview(reviewServerKey(listing), { userId: who.userId, name: who.name, avatar: who.avatar }, parsed.data.stars, text || null);
      if (!saved) {
        res.status(404).json({ error: "Postarea nu mai este disponibilă." });
        return;
      }
      res.json({ ok: true, review: reviewOut(saved, who.userId) });
    } catch (error) {
      next(error);
    }
  });

  router.delete("/listings/:id/review", async (req, res, next) => {
    try {
      const who = identity(req, res);
      if (!who) return;
      const id = Number(req.params.id);
      const listing = Number.isSafeInteger(id) && id > 0 ? await getVisibleListing(id) : null;
      const removed = listing ? await reviews.deleteReview(reviewServerKey(listing), who.userId) : false;
      res.set("Cache-Control", "no-store")
        .status(removed ? 200 : 404)
        .json(removed ? { ok: true } : { error: "Nu ai nicio evaluare aici." });
    } catch (error) {
      next(error);
    }
  });

  router.post("/reviews/:reviewId/report", async (req, res, next) => {
    try {
      res.set("Cache-Control", "no-store");
      const who = identity(req, res);
      if (!who) return;
      const id = Number(req.params.reviewId);
      const result = Number.isSafeInteger(id) && id > 0 ? await reviews.reportReview(id, who.userId) : null;
      if (!result) {
        res.status(404).json({ error: "Recenzia nu există." });
        return;
      }
      res.status(result.created ? 201 : 200).json({ ok: true, alreadyReported: !result.created });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

export default createPromoPublicRouter();
