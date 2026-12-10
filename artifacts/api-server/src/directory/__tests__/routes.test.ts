import express, { Router, type ErrorRequestHandler, type RequestHandler } from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

vi.mock("@workspace/db", () => ({ pool: { query: vi.fn() } }));
vi.mock("../../bot/index", () => ({ getBotClient: vi.fn(() => null), isBotOnline: vi.fn(() => false) }));
vi.mock("../../promo/discord", () => ({ createInviteResolver: vi.fn() }));

import { ModerationAuthError } from "../../moderation/auth";
import { createDirectoryPublicRouter } from "../../routes/directory";
import { registerDirectoryAdminRoutes } from "../admin-routes";
import { createSubmitLimiters } from "../service";
import type { DirServer, DirectoryStore } from "../store";
import { allowedReturnUrl, createCronicaToken, parseCronicaToken } from "../auth";

const auth = (userId = "700000000000000001") => ({ authorization: `Bearer ${createCronicaToken({ userId, name: "Ana", username: "ana", avatar: null })}` });

const GUILD = "100000000000000001";
const server = (over: Partial<DirServer> = {}): DirServer => ({
  id: 5, guildId: "400000000000000001", inviteCode: "regat", name: "Regatul Cenușii", iconUrl: null, description: "O comunitate prietenoasă de oameni.",
  categorySlug: "gaming", tags: ["fun"], website: "https://exemplu.ro", memberCount: 120, onlineCount: 30, status: "approved", rejectReason: null,
  featured: false, inviteStatus: "valid", submittedAt: "2026-12-05T09:00:00.000Z", publishedAt: "2026-12-05T10:00:00.000Z", reviewedAt: null, ...over,
});

let http: Server | null = null;
async function serve(mount: (app: express.Express) => void): Promise<string> {
  const app = express();
  app.use(express.json());
  mount(app);
  const handler: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof ModerationAuthError) res.status(error.status).json({ error: error.message });
    else if (error instanceof z.ZodError) res.status(400).json({ error: "invalid" });
    else res.status(500).json({ error: String(error) });
  };
  app.use(handler);
  await new Promise<void>((resolve) => { http = app.listen(0, "127.0.0.1", () => resolve()); });
  return `http://127.0.0.1:${(http!.address() as AddressInfo).port}`;
}
afterEach(async () => { if (http) await new Promise<void>((resolve) => http!.close(() => resolve())); http = null; });

const json = async (response: Response) => (await response.json()) as any;
const post = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

describe("director, pe site", () => {
  const store = (rows: DirServer[]) => ({
    listPublic: vi.fn(async () => ({ total: rows.length, items: rows })),
    getPublic: vi.fn(async (id: number) => rows.find((row) => row.id === id) ?? null),
    ratingsFor: vi.fn(async () => new Map()),
    activePlans: vi.fn(async () => new Map()),
    listCategories: vi.fn(async () => [{ slug: "gaming", name: "Gaming", position: 0, count: 1 }]),
    myReview: vi.fn(async () => null),
    listNotifications: vi.fn(async () => ({ items: [], unread: 0 })),
    markNotificationsRead: vi.fn(async () => undefined),
    addNotification: vi.fn(async () => undefined),
    categorySlugs: vi.fn(async () => new Set(["gaming"])),
    submit: vi.fn(async () => ({ created: true, status: "pending" })),
    listByUser: vi.fn(async () => [server({ status: "rejected", rejectReason: "Spam" })]),
    listFavorites: vi.fn(async () => [server()]),
    favoriteIds: vi.fn(async () => [5]),
    setFavorite: vi.fn(async (_user: string, id: number, on: boolean) => (id === 5 ? { favorite: on } : null)),
    addReport: vi.fn(async (input: { serverId: number }) => (input.serverId === 5 ? { created: true } : null)),
  });
  const mount = (fake: ReturnType<typeof store>, extra = {}) => (app: express.Express) =>
    app.use("/api/directory", createDirectoryPublicRouter(fake as unknown as DirectoryStore, extra));

  it("arată serverele aprobate, cu linkul făcut din cod și fără date interne", async () => {
    const fake = store([server()]);
    const base = await serve(mount(fake));
    const response = await fetch(`${base}/api/directory/servers?q=%20regat%20&category=gaming&sort=members&page=2&pageSize=5`);
    expect(response.headers.get("cache-control")).toBe("public, max-age=30");
    const body = await json(response);
    expect(fake.listPublic).toHaveBeenCalledWith({ q: "regat", category: "gaming", tag: undefined, sort: "members", page: 2, pageSize: 5 });
    expect(body.items[0]).toMatchObject({ id: 5, name: "Regatul Cenușii", inviteUrl: "https://discord.gg/regat", verified: true, category: "gaming" });
    expect(JSON.stringify(body)).not.toMatch(/guildId|400000000000000001|status|rejectReason|inviteCode/);
  });

  it("refuză parametri stricați și id-uri false", async () => {
    const base = await serve(mount(store([server()])));
    expect((await fetch(`${base}/api/directory/servers?sort=drop%20table`)).status).toBe(400);
    expect((await fetch(`${base}/api/directory/servers?category=A%20B`)).status).toBe(400);
    expect((await fetch(`${base}/api/directory/servers/abc`)).status).toBe(404);
    expect((await fetch(`${base}/api/directory/servers/999`)).status).toBe(404);
    expect((await fetch(`${base}/api/directory/servers/5`)).status).toBe(200);
  });

  it("dă categoriile cu numărul de servere", async () => {
    const base = await serve(mount(store([])));
    expect((await json(await fetch(`${base}/api/directory/categories`))).categories[0]).toMatchObject({ slug: "gaming", count: 1 });
  });

  it("primește un server nou și îl lasă în așteptare", async () => {
    const fake = store([]);
    const invites = () => ({ resolve: async () => ({ status: "valid" as const, guildId: "4", guildName: "Server", guildIcon: null, memberCount: 3, onlineCount: 1 }) });
    const base = await serve(mount(fake, { invites }));
    const response = await post(`${base}/api/directory/submissions`, { invite: "discord.gg/abc", category: "gaming", description: "O comunitate prietenoasă de oameni care joacă." }, auth());
    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await json(response)).toMatchObject({ ok: true, state: "pending" });
    expect(fake.submit).toHaveBeenCalledOnce();
  });

  it("primește raportări, ignoră capcana și refuză motive inventate", async () => {
    const fake = store([server()]);
    const base = await serve(mount(fake));
    const url = `${base}/api/directory/servers`;
    expect((await post(`${url}/5/reports`, { reason: "spam", details: "  link   fals " }, auth())).status).toBe(201);
    expect(fake.addReport).toHaveBeenCalledWith(expect.objectContaining({ serverId: 5, reason: "spam", details: "link fals" }));
    expect((await post(`${url}/5/reports`, { reason: "altceva" }, auth())).status).toBe(400);
    expect((await post(`${url}/999/reports`, { reason: "spam" }, auth())).status).toBe(404);
    expect((await post(`${url}/abc/reports`, { reason: "spam" }, auth())).status).toBe(404);
    fake.addReport.mockClear();
    expect((await post(`${url}/5/reports`, { reason: "spam", company: "bot" }, auth())).status).toBe(201);
    expect(fake.addReport).not.toHaveBeenCalled();
  });

  it("limita se numără pe contul Discord, nu pe adresă", async () => {
    const fake = store([]);
    const invites = () => ({ resolve: async () => ({ status: "valid" as const, guildId: "4", guildName: "Server", guildIcon: null, memberCount: null, onlineCount: null }) });
    const base = await serve(mount(fake, { invites, ...createSubmitLimiters() }));
    const send = (user: string) => post(`${base}/api/directory/submissions`, { invite: "discord.gg/abc", category: "gaming", description: "O comunitate prietenoasă de oameni care joacă." }, auth(user));
    for (let i = 0; i < 3; i += 1) expect((await send("700000000000000001")).status).toBe(201);
    expect((await send("700000000000000001")).status).toBe(429);
    expect((await send("700000000000000002")).status).toBe(201);
  });

  it("arată media la liste și recenziile la server, fără date interne", async () => {
    const review = {
      id: 9, serverId: 5, userId: "700000000000000002", userName: "Dan", userAvatar: null,
      stars: 4, body: "Comunitate bună.", hidden: false, reportCount: 0,
      createdAt: "2026-12-05T09:00:00.000Z", updatedAt: "2026-12-05T09:00:00.000Z",
    };
    const fake = {
      ...store([server()]),
      ratingsFor: vi.fn(async () => new Map([[5, { average: 4.5, count: 2 }]])),
      listReviews: vi.fn(async () => ({
        summary: { average: 4.5, count: 2, distribution: [0, 0, 0, 1, 1] as [number, number, number, number, number] },
        items: [review],
        total: 2,
      })),
      myReview: vi.fn(async () => null),
      isOwnServer: vi.fn(async () => false),
    };
    const base = await serve(mount(fake));
    const list = await json(await fetch(`${base}/api/directory/servers`));
    expect(list.items[0].rating).toEqual({ average: 4.5, count: 2 });
    const detail = await json(await fetch(`${base}/api/directory/servers/5`));
    expect(detail.server.rating).toEqual({ average: 4.5, count: 2 });
    const body = await json(await fetch(`${base}/api/directory/servers/5/reviews`, { headers: auth("700000000000000002") }));
    expect(body.summary).toMatchObject({ average: 4.5, count: 2 });
    expect(body.items[0]).toMatchObject({ stars: 4, author: "Dan", mine: true });
    expect(JSON.stringify(body)).not.toMatch(/userId|700000000000000002|reportCount|hidden/);
    expect((await fetch(`${base}/api/directory/servers/999/reviews`)).status).toBe(404);
  });

  it("arată promovarea activă atât în listă, cât și în pagina serverului", async () => {
    const fake = {
      ...store([server()]),
      activePlans: vi.fn(async () => new Map([[5, { plan: "featured" as const, endsAt: "2026-12-31T00:00:00.000Z" }]])),
    };
    const base = await serve(mount(fake));
    expect((await json(await fetch(`${base}/api/directory/servers`))).items[0].promo).toEqual({
      plan: "featured", endsAt: "2026-12-31T00:00:00.000Z",
    });
    expect((await json(await fetch(`${base}/api/directory/servers/5`))).server.promo.plan).toBe("featured");
  });

  it("proteje notificările și le marchează ca citite", async () => {
    const fake = store([server()]);
    const base = await serve(mount(fake));
    expect((await fetch(`${base}/api/directory/notifications`)).status).toBe(401);
    expect((await fetch(`${base}/api/directory/notifications`, { headers: auth() })).status).toBe(200);
    expect((await post(`${base}/api/directory/notifications/read`, {}, auth())).status).toBe(200);
    expect(fake.listNotifications).toHaveBeenCalledWith("700000000000000001");
    expect(fake.markNotificationsRead).toHaveBeenCalledWith("700000000000000001");
  });

  it("evaluarea cere cont și stele valide, refuză serverul propriu și invitațiile", async () => {
    const review = {
      id: 9, serverId: 5, userId: "700000000000000001", userName: "Ana", userAvatar: null,
      stars: 5, body: null, hidden: false, reportCount: 0,
      createdAt: "2026-12-05T09:00:00.000Z", updatedAt: "2026-12-05T09:00:00.000Z",
    };
    const fake = {
      ...store([server()]),
      isOwnServer: vi.fn(async () => false),
      upsertReview: vi.fn(async (_id: number, _author: unknown, stars: number, body: string | null) => ({ ...review, stars, body })),
    };
    const base = await serve(mount(fake));
    const url = `${base}/api/directory/servers/5/review`;
    const put = (body: unknown, headers: Record<string, string> = auth()) => fetch(url, {
      method: "PUT",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
    expect((await put({ stars: 5 }, {})).status).toBe(401);
    expect((await put({ stars: 6 })).status).toBe(400);
    expect((await put({ stars: 0 })).status).toBe(400);
    expect((await put({ stars: 3.5 })).status).toBe(400);
    expect((await put({ stars: 5, extra: 1 })).status).toBe(400);
    expect((await put({ stars: 5, body: "intră pe discord.gg/abc" })).status).toBe(422);
    expect(fake.upsertReview).not.toHaveBeenCalled();
    expect((await put({ stars: 5, body: "  Foarte   bun  " })).status).toBe(200);
    expect(fake.upsertReview).toHaveBeenCalledWith(5, expect.objectContaining({ userId: "700000000000000001" }), 5, "Foarte bun");
  });

  it("nu poți evalua propriul server", async () => {
    const fake = {
      ...store([server()]),
      isOwnServer: vi.fn(async () => true),
      upsertReview: vi.fn(),
    };
    const base = await serve(mount(fake));
    const response = await fetch(`${base}/api/directory/servers/5/review`, {
      method: "PUT",
      headers: { "content-type": "application/json", ...auth() },
      body: JSON.stringify({ stars: 5 }),
    });
    expect(response.status).toBe(403);
    expect(fake.upsertReview).not.toHaveBeenCalled();
  });

  it("limitează recenziile per cont Discord", async () => {
    const review = {
      id: 9, serverId: 5, userId: "700000000000000009", userName: "User", userAvatar: null,
      stars: 4, body: null, hidden: false, reportCount: 0,
      createdAt: "2026-12-05T09:00:00.000Z", updatedAt: "2026-12-05T09:00:00.000Z",
    };
    const fake = {
      ...store([server()]),
      isOwnServer: vi.fn(async () => false),
      upsertReview: vi.fn(async () => review),
    };
    const base = await serve(mount(fake));
    const send = () => fetch(`${base}/api/directory/servers/5/review`, {
      method: "PUT",
      headers: { "content-type": "application/json", ...auth("700000000000000009") },
      body: JSON.stringify({ stars: 4 }),
    });
    for (let index = 0; index < 20; index += 1) expect((await send()).status).toBe(200);
    expect((await send()).status).toBe(429);
  });

  it("șterge evaluarea proprie și raportează recenzii", async () => {
    const fake = {
      ...store([server()]),
      deleteReview: vi.fn(async () => true),
      reportReview: vi.fn(async (id: number) => (id === 9 ? { created: true } : null)),
    };
    const base = await serve(mount(fake));
    expect((await fetch(`${base}/api/directory/servers/5/review`, { method: "DELETE", headers: auth() })).status).toBe(200);
    expect(fake.deleteReview).toHaveBeenCalledWith(5, "700000000000000001");
    expect((await post(`${base}/api/directory/reviews/9/report`, {}, auth())).status).toBe(201);
    expect((await post(`${base}/api/directory/reviews/8/report`, {}, auth())).status).toBe(404);
    expect((await post(`${base}/api/directory/reviews/9/report`, {})).status).toBe(401);
  });
});

describe("conectare cu Discord", () => {
  const fake = () => ({
    listByUser: vi.fn(async () => [server({ status: "rejected", rejectReason: "Spam" })]),
    listFavorites: vi.fn(async () => [server()]),
    favoriteIds: vi.fn(async () => [5]),
    setFavorite: vi.fn(async (_user: string, id: number, on: boolean) => (id === 5 ? { favorite: on } : null)),
    submit: vi.fn(), addReport: vi.fn(), categorySlugs: vi.fn(async () => new Set(["gaming"])),
  });
  const mount = (store: ReturnType<typeof fake>) => (app: express.Express) => app.use("/api/directory", createDirectoryPublicRouter(store as unknown as DirectoryStore));

  it("fără cont nu se poate trimite, raporta sau salva nimic", async () => {
    const store = fake();
    const base = await serve(mount(store));
    const u = `${base}/api/directory`;
    expect((await post(`${u}/submissions`, { invite: "x" })).status).toBe(401);
    expect((await post(`${u}/servers/5/reports`, { reason: "spam" })).status).toBe(401);
    expect((await fetch(`${u}/servers/5/favorite`, { method: "PUT" })).status).toBe(401);
    expect((await fetch(`${u}/mine`)).status).toBe(401);
    expect((await fetch(`${u}/favorites`)).status).toBe(401);
    expect((await json(await fetch(`${u}/me`))).authenticated).toBe(false);
    expect((await post(`${u}/submissions`, { invite: "x" }, { authorization: "Bearer inventat.fals" })).status).toBe(401);
    expect(store.submit).not.toHaveBeenCalled();
    expect(store.addReport).not.toHaveBeenCalled();
    expect(store.setFavorite).not.toHaveBeenCalled();
  });

  it("cu cont: /me, serverele mele și favoritele", async () => {
    const store = fake();
    const base = await serve(mount(store));
    const u = `${base}/api/directory`;
    const me = await json(await fetch(`${u}/me`, { headers: auth() }));
    expect(me).toMatchObject({ authenticated: true, user: { id: "700000000000000001", name: "Ana" }, favorites: [5] });
    const mine = await json(await fetch(`${u}/mine`, { headers: auth() }));
    expect(mine.items[0]).toMatchObject({ id: 5, status: "rejected", rejectReason: "Spam" });
    expect((await fetch(`${u}/servers/5/favorite`, { method: "PUT", headers: auth() })).status).toBe(200);
    expect(store.setFavorite).toHaveBeenLastCalledWith("700000000000000001", 5, true);
    expect((await fetch(`${u}/servers/5/favorite`, { method: "DELETE", headers: auth() })).status).toBe(200);
    expect(store.setFavorite).toHaveBeenLastCalledWith("700000000000000001", 5, false);
    expect((await fetch(`${u}/servers/999/favorite`, { method: "PUT", headers: auth() })).status).toBe(404);
    expect((await json(await fetch(`${u}/favorites`, { headers: auth() }))).items).toHaveLength(1);
  });
});

describe("jeton și adresă de întoarcere", () => {
  const who = { userId: "700000000000000001", name: "Ana", username: "ana", avatar: null };
  it("jetonul expiră și nu poate fi falsificat", () => {
    const token = createCronicaToken(who, 1_000);
    expect(parseCronicaToken(token, 2_000)?.userId).toBe(who.userId);
    expect(parseCronicaToken(token, 1_000 + 15 * 24 * 3_600_000)).toBeNull();
    const [payload, sig] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ kind: "cronica", ...who, userId: "999999999999999999", exp: 9e15 })).toString("base64url");
    expect(parseCronicaToken(`${forged}.${sig}`, 2_000)).toBeNull();
    expect(parseCronicaToken(`${payload}.${sig}.x`, 2_000)).toBeNull();
    expect(parseCronicaToken(null)).toBeNull();
  });
  it("întoarcerea doar spre site-uri permise, fără query sau fragment", () => {
    expect(allowedReturnUrl("https://codelinked.app/cronica-cenusii/?a=1#/x")).toBe("https://codelinked.app/cronica-cenusii/");
    expect(allowedReturnUrl("https://legion1203409-beep.github.io/Discord-Bot-Dev/")).toBe("https://legion1203409-beep.github.io/Discord-Bot-Dev/");
    expect(allowedReturnUrl("https://evil.example/")).toBeNull();
    expect(allowedReturnUrl("https://codelinked.app.evil.example/")).toBeNull();
    expect(allowedReturnUrl("http://codelinked.app/")).toBeNull();
    expect(allowedReturnUrl("javascript:alert(1)")).toBeNull();
    expect(allowedReturnUrl(undefined)).toBeNull();
  });
});

describe("director, în panou", () => {
  function admin(allowed: boolean) {
    const fake = {
      listAdmin: vi.fn(async () => ({ total: 1, items: [server({ status: "pending", publishedAt: null })], counts: { pending: 1, approved: 0, rejected: 0 } })),
      listCategories: vi.fn(async () => []),
      categorySlugs: vi.fn(async () => new Set(["gaming"])),
      review: vi.fn(async (id: number, status: string) => server({ id, status: status as DirServer["status"] })),
      patch: vi.fn(async (id: number) => server({ id })),
      saveCategory: vi.fn(async () => undefined),
      deleteCategory: vi.fn(async () => true),
      listReportedReviews: vi.fn(async () => []),
      setReviewHidden: vi.fn(async (reviewId: number, hidden: boolean) => ({ id: reviewId, serverId: 5, serverName: "Regatul", userId: "1", hidden })),
      listReports: vi.fn(async () => ({ total: 0, open: 0, items: [] })),
      resolveReport: vi.fn(async (reportId: number, status: string) => ({ id: reportId, serverId: 5, serverName: "Regatul", reason: "spam", details: null, status, createdAt: "2026-12-05T09:00:00.000Z", resolvedAt: null })),
      listPromotions: vi.fn(async () => []),
      grantPromotion: vi.fn(async () => ({
        id: 8, serverId: 5, serverName: "Regatul", plan: "premium" as const,
        startsAt: "2026-12-10T00:00:00.000Z", endsAt: "2027-01-09T00:00:00.000Z",
        note: null, grantedBy: "700000000000000001", cancelledAt: null, active: true,
      })),
      cancelPromotion: vi.fn(async () => ({
        id: 8, serverId: 5, serverName: "Regatul", plan: "premium" as const,
        startsAt: "2026-12-10T00:00:00.000Z", endsAt: "2027-01-09T00:00:00.000Z",
        note: null, grantedBy: "700000000000000001", cancelledAt: "2026-12-10T00:00:00.000Z", active: false,
      })),
      getById: vi.fn(async () => server()),
      takeExpiredPromotions: vi.fn(async () => []),
      addNotification: vi.fn(async () => undefined),
    };
    const audit = vi.fn(async () => undefined);
    const purposes: string[] = [];
    const asyncRoute = (handler: (req: any, res: any) => Promise<void>): RequestHandler => (req, res, next) => { handler(req, res).catch(next); };
    const mount = (app: express.Express) => {
      const router = Router();
      registerDirectoryAdminRoutes(router, {
        asyncRoute, parse: (schema, value) => schema.parse(value), snowflake: z.string().regex(/^\d{5,25}$/),
        sessionAndGuild: async (_req, _guild, purpose, csrf) => {
          purposes.push(`${purpose}${csrf ? "+csrf" : ""}`);
          if (!allowed) throw new ModerationAuthError(403, "Fără acces.");
          return { userId: "700000000000000001" };
        },
        audit, store: fake as unknown as DirectoryStore,
      });
      app.use("/api/moderation", router);
    };
    return { fake, audit, purposes, mount };
  }

  it("fără acces, nu atinge baza", async () => {
    const { fake, mount, audit } = admin(false);
    const base = await serve(mount);
    const url = `${base}/api/moderation/guilds/${GUILD}/directory`;
    expect((await fetch(url)).status).toBe(403);
    expect((await post(`${url}/5/review`, { status: "approved" })).status).toBe(403);
    expect((await fetch(`${url}/5`, { method: "PATCH", headers: { "content-type": "application/json" }, body: "{}" })).status).toBe(403);
    expect((await fetch(`${url}/categories/gaming`, { method: "DELETE" })).status).toBe(403);
    expect((await post(`${url}/categories`, { name: "Nou" })).status).toBe(403);
    for (const fn of Object.values(fake)) expect(fn).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it("aprobă cu motiv obligatoriu la respingere și scrie în audit", async () => {
    const { fake, mount, audit, purposes } = admin(true);
    const base = await serve(mount);
    const url = `${base}/api/moderation/guilds/${GUILD}/directory`;
    expect((await post(`${url}/5/review`, { status: "rejected" })).status).toBe(400);
    expect(fake.review).not.toHaveBeenCalled();
    const ok = await post(`${url}/5/review`, { status: "approved" });
    expect(ok.status).toBe(200);
    expect(fake.review).toHaveBeenCalledWith(5, "approved", "700000000000000001", null);
    expect(await post(`${url}/5/review`, { status: "rejected", reason: "Spam" })).toBeTruthy();
    expect(fake.review).toHaveBeenLastCalledWith(5, "rejected", "700000000000000001", "Spam");
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ eventType: "directory.server_approved", targetId: "5" }));
    expect(purposes).toContain("operations+csrf");
    expect((await post(`${url}/5/review`, { status: "approved", extra: 1 })).status).toBe(400);
  });

  it("listarea nu cere CSRF, iar categoriile cer permisiunea de configurare", async () => {
    const { mount, purposes } = admin(true);
    const base = await serve(mount);
    const url = `${base}/api/moderation/guilds/${GUILD}/directory`;
    expect((await json(await fetch(url))).counts.pending).toBe(1);
    expect((await post(`${url}/categories`, { name: "Comunități Noi" })).status).toBe(201);
    expect(purposes).toEqual(["operations", "config+csrf"]);
  });

  it("raportările: listare și rezolvare, doar cu acces și audit", async () => {
    const denied = admin(false);
    const deniedBase = await serve(denied.mount);
    expect((await fetch(`${deniedBase}/api/moderation/guilds/${GUILD}/directory/reports`)).status).toBe(403);
    expect((await post(`${deniedBase}/api/moderation/guilds/${GUILD}/directory/reports/3`, { status: "resolved" })).status).toBe(403);
    expect(denied.fake.resolveReport).not.toHaveBeenCalled();
    await new Promise<void>((resolve) => http!.close(() => resolve())); http = null;

    const { fake, mount, audit } = admin(true);
    const base = await serve(mount);
    const url = `${base}/api/moderation/guilds/${GUILD}/directory/reports`;
    expect((await fetch(url)).status).toBe(200);
    expect(fake.listReports).toHaveBeenCalledWith({ status: "open", page: 1, pageSize: 20 });
    expect((await post(`${url}/3`, { status: "banat" })).status).toBe(400);
    expect((await post(`${url}/3`, { status: "dismissed" })).status).toBe(200);
    expect(fake.resolveReport).toHaveBeenCalledWith(3, "dismissed", "700000000000000001");
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ eventType: "directory.report_dismissed", targetId: "3" }));
  });

  it("gestionează promovările doar cu permisiune de operațiuni și CSRF la modificări", async () => {
    const denied = admin(false);
    const deniedBase = await serve(denied.mount);
    const deniedUrl = `${deniedBase}/api/moderation/guilds/${GUILD}/directory/promotions`;
    expect((await fetch(deniedUrl)).status).toBe(403);
    expect((await post(`${deniedBase}/api/moderation/guilds/${GUILD}/directory/5/promotion`, { plan: "premium", days: 30 })).status).toBe(403);
    expect(denied.fake.listPromotions).not.toHaveBeenCalled();
    expect(denied.fake.grantPromotion).not.toHaveBeenCalled();
    await new Promise<void>((resolve) => http!.close(() => resolve())); http = null;

    const { fake, mount, audit, purposes } = admin(true);
    const base = await serve(mount);
    const url = `${base}/api/moderation/guilds/${GUILD}/directory`;
    expect((await json(await fetch(`${url}/promotions`))).items).toEqual([]);
    expect((await post(`${url}/5/promotion`, { plan: "premium", days: 30 })).status).toBe(201);
    expect(fake.grantPromotion).toHaveBeenCalledWith({
      serverId: 5, plan: "premium", days: 30, note: null, grantedBy: "700000000000000001",
    });
    expect((await fetch(`${url}/promotions/8`, { method: "DELETE" })).status).toBe(200);
    expect(fake.cancelPromotion).toHaveBeenCalledWith(8);
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ eventType: "directory.promotion_granted" }));
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ eventType: "directory.promotion_cancelled" }));
    expect(purposes).toContain("operations+csrf");
  });

  it("recenzii raportate: doar cu acces; ascunderea intră în audit", async () => {
    const denied = admin(false);
    const deniedBase = await serve(denied.mount);
    expect((await fetch(`${deniedBase}/api/moderation/guilds/${GUILD}/directory/review-reports`)).status).toBe(403);
    expect((await post(`${deniedBase}/api/moderation/guilds/${GUILD}/directory/reviews/9`, { hidden: true })).status).toBe(403);
    expect(denied.fake.setReviewHidden).not.toHaveBeenCalled();
    await new Promise<void>((resolve) => http!.close(() => resolve())); http = null;

    const { fake, mount, audit } = admin(true);
    const base = await serve(mount);
    const url = `${base}/api/moderation/guilds/${GUILD}/directory`;
    expect((await fetch(`${url}/review-reports`)).status).toBe(200);
    expect((await post(`${url}/reviews/9`, { hidden: "da" })).status).toBe(400);
    expect((await post(`${url}/reviews/9`, { hidden: true })).status).toBe(200);
    expect(fake.setReviewHidden).toHaveBeenCalledWith(9, true);
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ eventType: "directory.review_hidden", targetId: "9" }));
  });

  it("verifică editările: descriere, categorie și site", async () => {
    const { fake, mount } = admin(true);
    const base = await serve(mount);
    const url = `${base}/api/moderation/guilds/${GUILD}/directory/5`;
    const patch = (body: unknown) => fetch(url, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    expect((await patch({ description: "scurt" })).status).toBe(400);
    expect((await patch({ category: "inexistenta" })).status).toBe(400);
    expect((await patch({ website: "http://x.ro" })).status).toBe(400);
    expect((await patch({ featured: true, tags: ["Fun", "Fun", "RPG"] })).status).toBe(200);
    expect(fake.patch).toHaveBeenCalledWith(5, { featured: true, tags: ["fun", "rpg"] });
  });
});
