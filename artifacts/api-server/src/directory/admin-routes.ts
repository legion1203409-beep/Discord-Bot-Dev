/**
 * Partea de panou a directorului (sub /api/moderation): aprobarea serverelor
 * trimise, editarea lor, „recomandat” și categoriile. Aceleași reguli de acces ca
 * în restul panoului: verificate pe server, nu doar ascunse în interfață.
 */
import { sweepExpired } from "./sweep";
import { promotionNotice, approvedNotice, notify as notifyUser, rejectedNotice } from "./notify";
import type { RequestHandler, Response, Router } from "express";
import { z } from "zod";
import type { AuthenticatedRequest } from "../moderation/auth";
import { toAdminServer } from "./present";
import { directoryStore, type DirectoryStore } from "./store";
import { DIR_LIMITS, cleanText, cleanWebsite, normalizeTags, slugify } from "./validate";

export interface DirectoryAdminDeps {
  asyncRoute: (handler: (req: AuthenticatedRequest, res: Response) => Promise<void>) => RequestHandler;
  parse: <T extends z.ZodTypeAny>(schema: T, value: unknown) => z.infer<T>;
  snowflake: z.ZodType<string>;
  sessionAndGuild: (req: AuthenticatedRequest, guildId: string, purpose: "operations" | "config" | "audit", csrf?: boolean) => Promise<{ userId: string }>;
  audit: (entry: { guildId: string; actorId: string; eventType: string; targetType: string; targetId: string; detail: Record<string, unknown> }) => Promise<unknown>;
  store?: DirectoryStore;
  notify?: typeof notifyUser;
}

const listQuery = z.object({
  status: z.enum(["pending", "approved", "rejected", "all"]).default("pending"),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});
const id = z.coerce.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
const slugParam = z.string().regex(/^[a-z0-9-]{1,40}$/);

const reviewBody = z.object({ status: z.enum(["approved", "rejected", "pending"]), reason: z.string().trim().max(300).optional() }).strict();
const patchBody = z.object({
  description: z.string().max(2000).optional(),
  category: z.string().regex(/^[a-z0-9-]{1,40}$/).nullable().optional(),
  tags: z.array(z.string().max(60)).max(20).optional(),
  website: z.string().max(300).nullable().optional(),
  featured: z.boolean().optional(),
}).strict();
const categoryBody = z.object({ name: z.string().trim().min(2).max(DIR_LIMITS.categoryNameMax), position: z.number().int().min(0).max(1000).optional() }).strict();

export function registerDirectoryAdminRoutes(router: Router, deps: DirectoryAdminDeps): void {
  const { asyncRoute, parse, snowflake, sessionAndGuild } = deps;
  const store = deps.store ?? directoryStore;
  const noStore = (res: Response) => res.set("Cache-Control", "no-store");
  const fail = (res: Response, status: number, message: string) => { res.status(status).json({ error: message }); };

  const reportList = z.object({ status: z.enum(["open", "resolved", "dismissed", "all"]).default("open"), page: z.coerce.number().int().min(1).max(1000).default(1), pageSize: z.coerce.number().int().min(1).max(50).default(20) });
  const reportBody = z.object({ status: z.enum(["resolved", "dismissed"]) }).strict();

  const hideBody = z.object({ hidden: z.boolean() }).strict();
  router.get("/guilds/:guildId/directory/review-reports", asyncRoute(async (req, res) => {
    const guildId = parse(snowflake, req.params.guildId);
    await sessionAndGuild(req, guildId, "operations");
    noStore(res).json({ items: await store.listReportedReviews() });
  }));
  router.post("/guilds/:guildId/directory/reviews/:reviewId", asyncRoute(async (req, res) => {
    const guildId = parse(snowflake, req.params.guildId);
    const session = await sessionAndGuild(req, guildId, "operations", true);
    const reviewId = parse(id, req.params.reviewId);
    const body = parse(hideBody, req.body);
    const review = await store.setReviewHidden(reviewId, body.hidden);
    if (!review) { fail(res, 404, "Recenzia nu există."); return; }
    await deps.audit({
      guildId, actorId: session.userId,
      eventType: body.hidden ? "directory.review_hidden" : "directory.review_shown",
      targetType: "directory_review", targetId: String(review.id),
      detail: { server: review.serverName, author: review.userId },
    });
    noStore(res).json({ review });
  }));

  const grantBody = z.object({
    plan: z.enum(["premium", "featured"]),
    days: z.number().int().min(1).max(365),
    note: z.string().max(200).optional(),
  }).strict();
  router.get("/guilds/:guildId/directory/promotions", asyncRoute(async (req, res) => {
    const guildId = parse(snowflake, req.params.guildId);
    await sessionAndGuild(req, guildId, "operations");
    void sweepExpired(store);
    noStore(res).json({ items: await store.listPromotions() });
  }));
  router.post("/guilds/:guildId/directory/:serverId/promotion", asyncRoute(async (req, res) => {
    const guildId = parse(snowflake, req.params.guildId);
    const session = await sessionAndGuild(req, guildId, "operations", true);
    const serverId = parse(id, req.params.serverId);
    const body = parse(grantBody, req.body);
    const promotion = await store.grantPromotion({
      serverId,
      plan: body.plan,
      days: body.days,
      note: body.note ? cleanText(body.note, 200) || null : null,
      grantedBy: session.userId,
    });
    if (!promotion) { fail(res, 404, "Doar serverele aprobate pot fi promovate."); return; }
    await deps.audit({
      guildId,
      actorId: session.userId,
      eventType: "directory.promotion_granted",
      targetType: "directory_server",
      targetId: String(serverId),
      detail: { plan: body.plan, days: body.days, server: promotion.serverName },
    });
    const owner = await store.getById(serverId);
    if (owner?.submittedBy) {
      await (deps.notify ?? notifyUser)(
        store,
        promotionNotice(owner.submittedBy, serverId, promotion.serverName, body.plan, promotion.endsAt),
      );
    }
    noStore(res).status(201).json({ promotion });
  }));
  router.delete("/guilds/:guildId/directory/promotions/:promoId", asyncRoute(async (req, res) => {
    const guildId = parse(snowflake, req.params.guildId);
    const session = await sessionAndGuild(req, guildId, "operations", true);
    const promoId = parse(id, req.params.promoId);
    const promotion = await store.cancelPromotion(promoId);
    if (!promotion) { fail(res, 404, "Promovarea nu există sau e deja oprită."); return; }
    await deps.audit({
      guildId,
      actorId: session.userId,
      eventType: "directory.promotion_cancelled",
      targetType: "directory_server",
      targetId: String(promotion.serverId),
      detail: { plan: promotion.plan, server: promotion.serverName },
    });
    noStore(res).json({ promotion });
  }));

  router.get("/guilds/:guildId/directory/reports", asyncRoute(async (req, res) => {
    const guildId = parse(snowflake, req.params.guildId);
    await sessionAndGuild(req, guildId, "operations");
    noStore(res).json(await store.listReports(parse(reportList, req.query)));
  }));

  router.post("/guilds/:guildId/directory/reports/:reportId", asyncRoute(async (req, res) => {
    const guildId = parse(snowflake, req.params.guildId);
    const session = await sessionAndGuild(req, guildId, "operations", true);
    const reportId = parse(id, req.params.reportId);
    const body = parse(reportBody, req.body);
    const report = await store.resolveReport(reportId, body.status, session.userId);
    if (!report) { fail(res, 404, "Raportul nu există."); return; }
    await deps.audit({ guildId, actorId: session.userId, eventType: `directory.report_${body.status}`, targetType: "directory_report", targetId: String(report.id), detail: { server: report.serverName, reason: report.reason } });
    noStore(res).json({ report });
  }));

  router.get("/guilds/:guildId/directory", asyncRoute(async (req, res) => {
    const guildId = parse(snowflake, req.params.guildId);
    await sessionAndGuild(req, guildId, "operations");
    const query = parse(listQuery, req.query);
    const { total, items, counts } = await store.listAdmin(query);
    noStore(res).json({ total, page: query.page, pageSize: query.pageSize, counts, items: items.map(toAdminServer), categories: await store.listCategories({ withCounts: true }) });
  }));

  router.post("/guilds/:guildId/directory/:serverId/review", asyncRoute(async (req, res) => {
    const guildId = parse(snowflake, req.params.guildId);
    const session = await sessionAndGuild(req, guildId, "operations", true);
    const serverId = parse(id, req.params.serverId);
    const body = parse(reviewBody, req.body);
    if (body.status === "rejected" && !body.reason) { fail(res, 400, "Scrie un motiv pentru respingere."); return; }
    const server = await store.review(serverId, body.status, session.userId, body.status === "rejected" ? cleanText(body.reason, 300) : null);
    if (!server) { fail(res, 404, "Serverul nu există."); return; }
    await deps.audit({ guildId, actorId: session.userId, eventType: `directory.server_${body.status}`, targetType: "directory_server", targetId: String(server.id), detail: { name: server.name, reason: body.reason ?? null } });
    if (server.submittedBy && (body.status === "approved" || body.status === "rejected")) {
      const send = deps.notify ?? notifyUser;
      await send(store, body.status === "approved"
        ? approvedNotice(server.submittedBy, server.id, server.name)
        : rejectedNotice(server.submittedBy, server.id, server.name, server.rejectReason));
    }
    noStore(res).json({ server: toAdminServer(server) });
  }));

  router.patch("/guilds/:guildId/directory/:serverId", asyncRoute(async (req, res) => {
    const guildId = parse(snowflake, req.params.guildId);
    const session = await sessionAndGuild(req, guildId, "operations", true);
    const serverId = parse(id, req.params.serverId);
    const body = parse(patchBody, req.body);
    const patch: Parameters<DirectoryStore["patch"]>[1] = {};
    if (body.description !== undefined) {
      const description = cleanText(body.description, DIR_LIMITS.descriptionMax);
      if (description.length < DIR_LIMITS.descriptionMin) { fail(res, 400, `Descrierea are nevoie de cel puțin ${DIR_LIMITS.descriptionMin} de caractere.`); return; }
      patch.description = description;
    }
    if (body.category !== undefined) {
      if (body.category !== null && !(await store.categorySlugs()).has(body.category)) { fail(res, 400, "Categoria nu există."); return; }
      patch.categorySlug = body.category;
    }
    if (body.tags !== undefined) patch.tags = normalizeTags(body.tags);
    if (body.website !== undefined) {
      const website = body.website === null || body.website.trim() === "" ? null : cleanWebsite(body.website);
      if (body.website && body.website.trim() && !website) { fail(res, 400, "Site-ul trebuie să înceapă cu https://."); return; }
      patch.website = website;
    }
    if (body.featured !== undefined) patch.featured = body.featured;
    const server = await store.patch(serverId, patch);
    if (!server) { fail(res, 404, "Serverul nu există."); return; }
    await deps.audit({ guildId, actorId: session.userId, eventType: "directory.server_edited", targetType: "directory_server", targetId: String(server.id), detail: { fields: Object.keys(body) } });
    noStore(res).json({ server: toAdminServer(server) });
  }));

  router.put("/guilds/:guildId/directory/categories/:slug", asyncRoute(async (req, res) => {
    const guildId = parse(snowflake, req.params.guildId);
    const session = await sessionAndGuild(req, guildId, "config", true);
    const slug = parse(slugParam, req.params.slug);
    const body = parse(categoryBody, req.body);
    await store.saveCategory({ slug, name: cleanText(body.name, DIR_LIMITS.categoryNameMax), position: body.position });
    await deps.audit({ guildId, actorId: session.userId, eventType: "directory.category_saved", targetType: "directory_category", targetId: slug, detail: { name: body.name } });
    noStore(res).json({ categories: await store.listCategories({ withCounts: true }) });
  }));

  /** Categorie nouă: slug-ul se face din nume. */
  router.post("/guilds/:guildId/directory/categories", asyncRoute(async (req, res) => {
    const guildId = parse(snowflake, req.params.guildId);
    const session = await sessionAndGuild(req, guildId, "config", true);
    const body = parse(categoryBody, req.body);
    const name = cleanText(body.name, DIR_LIMITS.categoryNameMax);
    const slug = slugify(name);
    if (!slug) { fail(res, 400, "Numele categoriei trebuie să aibă litere sau cifre."); return; }
    if ((await store.categorySlugs()).has(slug)) { fail(res, 409, "Există deja o categorie cu numele ăsta."); return; }
    await store.saveCategory({ slug, name, position: body.position });
    await deps.audit({ guildId, actorId: session.userId, eventType: "directory.category_saved", targetType: "directory_category", targetId: slug, detail: { name } });
    noStore(res).status(201).json({ categories: await store.listCategories({ withCounts: true }) });
  }));

  router.delete("/guilds/:guildId/directory/categories/:slug", asyncRoute(async (req, res) => {
    const guildId = parse(snowflake, req.params.guildId);
    const session = await sessionAndGuild(req, guildId, "config", true);
    const slug = parse(slugParam, req.params.slug);
    if (!(await store.deleteCategory(slug))) { fail(res, 404, "Categoria nu există."); return; }
    await deps.audit({ guildId, actorId: session.userId, eventType: "directory.category_removed", targetType: "directory_category", targetId: slug, detail: {} });
    noStore(res).json({ categories: await store.listCategories({ withCounts: true }) });
  }));
}
