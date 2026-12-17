/**
 * Directorul de servere, pe site: lista și pagina unui server (doar cele
 * aprobate de staff), categoriile și trimiterea unui server nou.
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { z } from "zod";
import { getBotClient, isBotOnline } from "../bot/index";
import { avatarUrl, cronicaIdentityFromRequest, type CronicaIdentity } from "../directory/auth";
import { sweepExpired } from "../directory/sweep";
import { notify, reviewNotice } from "../directory/notify";
import { toPublicServer } from "../directory/present";
import { createSubmitLimiters, submitServer, type SubmitDeps } from "../directory/service";
import { directoryStore, REPORT_REASONS, type DirectoryStore } from "../directory/store";
import { RateLimiter, cleanText } from "../directory/validate";
import { createInviteResolver } from "../promo/discord";

const listQuery = z.object({
  q: z.string().trim().max(100).optional(),
  category: z.string().trim().regex(/^[a-z0-9-]{1,40}$/).optional(),
  tag: z.string().trim().toLowerCase().max(20).optional(),
  sort: z.enum(["recent", "members", "featured"]).default("recent"),
  page: z.coerce.number().int().min(1).max(1_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(48).default(12),
});

/** Cine trimite: ultima adresă din X-Forwarded-For (pusă de proxy-ul cel mai apropiat), altfel adresa conexiunii. */
export function visitorKey(req: Request): string {
  const forwarded = req.headers["x-forwarded-for"];
  const last = (Array.isArray(forwarded) ? forwarded.join(",") : forwarded)?.split(",").pop()?.trim();
  return last || req.ip || "necunoscut";
}

export function createDirectoryPublicRouter(
  store: DirectoryStore = directoryStore,
  submitDeps: Partial<SubmitDeps> = {},
): IRouter {
  const router = Router();
  const limiters = createSubmitLimiters();
  const deps: SubmitDeps = {
    store,
    invites: submitDeps.invites ?? (() => {
      const client = getBotClient();
      return client && isBotOnline() ? createInviteResolver(client) : null;
    }),
    perVisitor: submitDeps.perVisitor ?? limiters.perVisitor,
    global: submitDeps.global ?? limiters.global,
  };

  router.get("/categories", async (_req, res, next) => {
    try {
      res.set("Cache-Control", "public, max-age=60").json({ categories: await store.listCategories({ withCounts: true }) });
    } catch (error) { next(error); }
  });

  router.get("/servers", async (req, res, next) => {
    try {
      const parsed = listQuery.safeParse(req.query);
      if (!parsed.success) { res.status(400).json({ error: "Căutare invalidă." }); return; }
      const query = parsed.data;
      const { total, items } = await store.listPublic({ ...query, q: query.q || undefined });
      void sweepExpired(store);
      const ids = items.map((item) => item.id);
      const [ratings, plans] = await Promise.all([store.ratingsFor(ids), store.activePlans(ids)]);
      res.set("Cache-Control", "public, max-age=30").json({
        total, page: query.page, pageSize: query.pageSize,
        items: items.map((item) => ({ ...toPublicServer(item), rating: ratings.get(item.id) ?? null, promo: plans.get(item.id) ?? null })),
      });
    } catch (error) { next(error); }
  });

  router.get("/servers/:id", async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isSafeInteger(id) || id < 1) { res.status(404).json({ error: "Serverul nu e în listă." }); return; }
      const server = await store.getPublic(id);
      if (!server) { res.status(404).json({ error: "Serverul nu e în listă." }); return; }
      const rating = (await store.ratingsFor([server.id])).get(server.id) ?? null;
      const promo = (await store.activePlans([server.id])).get(server.id) ?? null;
      res.set("Cache-Control", "public, max-age=30").json({ server: { ...toPublicServer(server), rating, promo } });
    } catch (error) { next(error); }
  });

  const NEED_LOGIN = { ok: false, error: "Conectează-te cu Discord ca să continui.", message: "Conectează-te cu Discord ca să continui.", login: true };
  const identity = (req: Request, res: Response): CronicaIdentity | null => {
    const who = cronicaIdentityFromRequest(req);
    if (!who) res.set("Cache-Control", "no-store").status(401).json(NEED_LOGIN);
    return who;
  };

  router.get("/me", async (req, res, next) => {
    try {
      res.set("Cache-Control", "no-store");
      const who = cronicaIdentityFromRequest(req);
      if (!who) { res.json({ authenticated: false }); return; }
      res.json({ authenticated: true, user: { id: who.userId, name: who.name, avatarUrl: avatarUrl(who) }, favorites: await store.favoriteIds(who.userId) });
    } catch (error) { next(error); }
  });

  router.get("/notifications", async (req, res, next) => {
    try {
      const who = identity(req, res); if (!who) return;
      res.set("Cache-Control", "no-store").json(await store.listNotifications(who.userId));
    } catch (error) { next(error); }
  });
  router.post("/notifications/read", async (req, res, next) => {
    try {
      const who = identity(req, res); if (!who) return;
      await store.markNotificationsRead(who.userId);
      res.set("Cache-Control", "no-store").json({ ok: true });
    } catch (error) { next(error); }
  });

  router.get("/mine", async (req, res, next) => {
    try {
      const who = identity(req, res); if (!who) return;
      const items = await store.listByUser(who.userId);
      res.set("Cache-Control", "no-store").json({ items: items.map((item) => ({ ...toPublicServer(item), status: item.status, rejectReason: item.rejectReason })) });
    } catch (error) { next(error); }
  });

  router.get("/favorites", async (req, res, next) => {
    try {
      const who = identity(req, res); if (!who) return;
      res.set("Cache-Control", "no-store").json({ items: (await store.listFavorites(who.userId)).map(toPublicServer) });
    } catch (error) { next(error); }
  });

  for (const method of ["put", "delete"] as const) {
    router[method]("/servers/:id/favorite", async (req, res, next) => {
      try {
        const who = identity(req, res); if (!who) return;
        const id = Number(req.params.id);
        const result = Number.isSafeInteger(id) && id > 0 ? await store.setFavorite(who.userId, id, method === "put") : null;
        if (!result) { res.status(404).json({ error: "Serverul nu e în listă." }); return; }
        res.set("Cache-Control", "no-store").json(result);
      } catch (error) { next(error); }
    });
  }

  const reviewBody = z.object({ stars: z.number().int().min(1).max(5), body: z.string().max(600).optional() }).strict();
  const reviewLimit = new RateLimiter(20, 60 * 60_000);
  const reviewOut = (item: { id: number; stars: number; body: string | null; userId: string; userName: string; userAvatar: string | null; updatedAt: string }, me: string | null) => ({
    id: item.id, stars: item.stars, body: item.body, author: item.userName,
    avatarUrl: avatarUrl({ userId: item.userId, avatar: item.userAvatar }),
    updatedAt: item.updatedAt,
    mine: me === item.userId,
  });

  router.get("/servers/:id/reviews", async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isSafeInteger(id) || id < 1 || !(await store.getPublic(id))) {
        res.status(404).json({ error: "Serverul nu e în listă." });
        return;
      }
      const who = cronicaIdentityFromRequest(req);
      const page = Math.min(Math.max(Number(req.query.page) || 1, 1), 100);
      const { summary, items } = await store.listReviews(id, page, 10);
      const mine = who ? await store.myReview(id, who.userId) : null;
      res.set("Cache-Control", "no-store").json({
        summary,
        items: items.map((item) => reviewOut(item, who?.userId ?? null)),
        mine: mine ? { stars: mine.stars, body: mine.body } : null,
        canReview: Boolean(who) && !(who && (await store.isOwnServer(id, who.userId))),
      });
    } catch (error) { next(error); }
  });

  router.put("/servers/:id/review", async (req, res, next) => {
    try {
      res.set("Cache-Control", "no-store");
      const who = identity(req, res);
      if (!who) return;
      const id = Number(req.params.id);
      const body = reviewBody.safeParse(req.body);
      if (!Number.isSafeInteger(id) || id < 1) { res.status(404).json({ error: "Serverul nu e în listă." }); return; }
      if (!body.success) { res.status(400).json({ error: "Alege de la 1 la 5 stele; textul poate avea cel mult 600 de caractere." }); return; }
      if (await store.isOwnServer(id, who.userId)) { res.status(403).json({ error: "Nu poți evalua propriul server." }); return; }
      const text = body.data.body ? cleanText(body.data.body, 600) : "";
      if (/discord(?:app)?\.com\/invite|discord\.gg\//i.test(text)) {
        res.status(422).json({ error: "Recenziile nu pot conține invitații Discord." });
        return;
      }
      if (!reviewLimit.take(who.userId)) { res.status(429).json({ error: "Prea multe evaluări într-o oră. Încearcă mai târziu." }); return; }
      const had = await store.myReview(id, who.userId);
      const saved = await store.upsertReview(id, { userId: who.userId, name: who.name, avatar: who.avatar }, body.data.stars, text || null);
      if (!saved) { res.status(404).json({ error: "Serverul nu e în listă." }); return; }
      const server = await store.getPublic(id);
      if (!had && server?.submittedBy && server.submittedBy !== who.userId) {
        void notify(store, reviewNotice(server.submittedBy, id, server.name, body.data.stars));
      }
      res.json({ ok: true, review: reviewOut(saved, who.userId) });
    } catch (error) { next(error); }
  });

  router.delete("/servers/:id/review", async (req, res, next) => {
    try {
      const who = identity(req, res);
      if (!who) return;
      const id = Number(req.params.id);
      const removed = Number.isSafeInteger(id) && id > 0 ? await store.deleteReview(id, who.userId) : false;
      res.set("Cache-Control", "no-store").status(removed ? 200 : 404).json(removed ? { ok: true } : { error: "Nu ai nicio evaluare aici." });
    } catch (error) { next(error); }
  });

  router.post("/reviews/:reviewId/report", async (req, res, next) => {
    try {
      res.set("Cache-Control", "no-store");
      const who = identity(req, res);
      if (!who) return;
      const id = Number(req.params.reviewId);
      const result = Number.isSafeInteger(id) && id > 0 ? await store.reportReview(id, who.userId) : null;
      if (!result) { res.status(404).json({ error: "Recenzia nu există." }); return; }
      res.status(result.created ? 201 : 200).json({ ok: true, alreadyReported: !result.created });
    } catch (error) { next(error); }
  });

  const reportBody = z.object({ reason: z.enum(REPORT_REASONS as unknown as [string, ...string[]]), details: z.string().max(500).optional(), company: z.string().max(100).optional() });
  const reportLimit = new RateLimiter(10, 60 * 60_000);
  router.post("/servers/:id/reports", async (req, res, next) => {
    try {
      res.set("Cache-Control", "no-store");
      const who = identity(req, res); if (!who) return;
      const id = Number(req.params.id);
      const body = reportBody.safeParse(req.body);
      if (!Number.isSafeInteger(id) || id < 1) { res.status(404).json({ error: "Serverul nu e în listă." }); return; }
      if (!body.success) { res.status(400).json({ error: "Alege un motiv din listă." }); return; }
      if (body.data.company) { res.status(201).json({ ok: true }); return; }
      const key = `u:${who.userId}`;
      if (!reportLimit.take(key)) { res.status(429).json({ error: "Ai trimis prea multe raportări. Încearcă mai târziu." }); return; }
      const details = body.data.details ? cleanText(body.data.details, 500) || null : null;
      const result = await store.addReport({ serverId: id, reason: body.data.reason as never, details, reporterKey: key });
      if (!result) { res.status(404).json({ error: "Serverul nu e în listă." }); return; }
      res.status(result.created ? 201 : 200).json({ ok: true, alreadyReported: !result.created });
    } catch (error) { next(error); }
  });

  router.post("/submissions", async (req, res, next) => {
    try {
      res.set("Cache-Control", "no-store");
      const who = identity(req, res); if (!who) return;
      const outcome = await submitServer(deps, who.userId, req.body);
      res.status(outcome.status).json(outcome.body);
    } catch (error) { next(error); }
  });

  return router;
}

export default createDirectoryPublicRouter();
