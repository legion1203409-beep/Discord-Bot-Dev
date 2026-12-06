/**
 * Pagina publică de promovare: lista serverelor din canalul ales și o
 * postare deschisă singură. Fără sesiune; citește doar ce a ales staff-ul să se
 * vadă (canalele din setări, fără postări ascunse sau cu invitații moarte).
 */
import { Router, type IRouter } from "express";
import { z } from "zod";
import { PUBLIC_DISCORD_GUILD_ID } from "../lib/discord-invite";
import { toPublicListing } from "../promo/present";
import { promoStore, type PromoStore } from "../promo/store";

const listQuery = z.object({
  q: z.string().trim().max(100).optional(),
  sort: z.enum(["recent", "members"]).default("recent"),
  page: z.coerce.number().int().min(1).max(1_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(48).default(12),
});

export function createPromoPublicRouter(store: PromoStore = promoStore, guildId: string = PUBLIC_DISCORD_GUILD_ID): IRouter {
  const router = Router();

  router.get("/listings", async (req, res, next) => {
    try {
      const parsed = listQuery.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({ error: "Căutarea nu e validă." });
        return;
      }
      const { q, sort, page, pageSize } = parsed.data;
      const config = await store.loadConfig(guildId);
      res.set("Cache-Control", "public, max-age=30");
      if (!config.enabled) {
        res.json({ enabled: false, total: 0, page, pageSize, items: [] });
        return;
      }
      const { items, total } = await store.listPublic(guildId, {
        channelIds: config.channelIds, search: q, sort, limit: pageSize, offset: (page - 1) * pageSize,
      });
      res.json({ enabled: true, total, page, pageSize, items: items.map((item) => toPublicListing(item)) });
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
      const config = await store.loadConfig(guildId);
      const listing = config.enabled ? await store.getPublic(guildId, config.channelIds, id) : null;
      if (!listing) {
        res.status(404).json({ error: "Postarea nu există sau nu mai e pe site." });
        return;
      }
      res.set("Cache-Control", "public, max-age=30").json({ listing: toPublicListing(listing, { full: true }) });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

export default createPromoPublicRouter();
