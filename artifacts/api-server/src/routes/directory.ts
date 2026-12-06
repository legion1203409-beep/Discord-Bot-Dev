/**
 * Directorul de servere, pe site: lista și pagina unui server (doar cele
 * aprobate de staff), categoriile și trimiterea unui server nou.
 */
import { Router, type IRouter, type Request } from "express";
import { z } from "zod";
import { getBotClient, isBotOnline } from "../bot/index";
import { toPublicServer } from "../directory/present";
import { createSubmitLimiters, submitServer, type SubmitDeps } from "../directory/service";
import { directoryStore, type DirectoryStore } from "../directory/store";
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
      res.set("Cache-Control", "public, max-age=30").json({ total, page: query.page, pageSize: query.pageSize, items: items.map(toPublicServer) });
    } catch (error) { next(error); }
  });

  router.get("/servers/:id", async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isSafeInteger(id) || id < 1) { res.status(404).json({ error: "Serverul nu e în listă." }); return; }
      const server = await store.getPublic(id);
      if (!server) { res.status(404).json({ error: "Serverul nu e în listă." }); return; }
      res.set("Cache-Control", "public, max-age=30").json({ server: toPublicServer(server) });
    } catch (error) { next(error); }
  });

  router.post("/submissions", async (req, res, next) => {
    try {
      res.set("Cache-Control", "no-store");
      const outcome = await submitServer(deps, visitorKey(req), req.body);
      res.status(outcome.status).json(outcome.body);
    } catch (error) { next(error); }
  });

  return router;
}

export default createDirectoryPublicRouter();
