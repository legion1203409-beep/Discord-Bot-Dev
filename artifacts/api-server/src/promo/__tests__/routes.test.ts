import { once } from "node:events";
import type { Server } from "node:http";
import express, { Router, type RequestHandler } from "express";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { ModerationAuthError } from "../../moderation/auth";
import { registerPromoAdminRoutes } from "../admin-routes";
import { createPromoPublicRouter } from "../../routes/promo";
import { createCronicaToken } from "../../directory/auth";
import type { PromoReviewStore } from "../reviews";
import type { PublicAllianceSource } from "../alliances";
import type { PromoListing, PromoStore } from "../store";

const listing: PromoListing = {
  id: 7,
  guildId: "100000000000000001",
  channelId: "100000000000000002",
  messageId: "100000000000000003",
  authorName: "Nume privat",
  title: "Server de test",
  description: "O comunitate românească.",
  images: [],
  imagesExpireAt: null,
  inviteCode: "regat123",
  targetGuildId: "100000000000000004",
  targetGuildName: "Regatul de test",
  targetGuildIcon: null,
  memberCount: 12,
  onlineCount: 3,
  inviteStatus: "valid",
  inviteCheckedAt: new Date("2026-12-06T12:00:00Z"),
  hidden: false,
  postedAt: new Date("2026-12-06T11:00:00Z"),
  editedAt: null,
};

let server: Server | null = null;

const auth = (userId = "700000000000000001") => ({
  authorization: `Bearer ${createCronicaToken({ userId, name: "Ana", username: "ana", avatar: null })}`,
});

function reviewStore(overrides: Record<string, unknown> = {}) {
  return {
    ratingsFor: vi.fn(async () => new Map()),
    listReviews: vi.fn(async () => ({
      summary: { average: 0, count: 0, distribution: [0, 0, 0, 0, 0] as [number, number, number, number, number] },
      items: [],
    })),
    myReview: vi.fn(async () => null),
    upsertReview: vi.fn(async () => ({
      id: 9, serverKey: "100000000000000001:g:100000000000000004", userId: "700000000000000001", userName: "Ana", userAvatar: null,
      stars: 5, body: "Foarte bun", hidden: false, reportCount: 0, updatedAt: "2026-12-06T12:00:00.000Z",
    })),
    deleteReview: vi.fn(async () => true),
    reportReview: vi.fn(async () => ({ created: true })),
    ...overrides,
  } as unknown as PromoReviewStore;
}

async function serve(
  store: PromoStore,
  callback: (url: string) => Promise<void>,
  reviews = reviewStore(),
  alliances: PublicAllianceSource = { list: async () => ({ items: [], total: 0 }) },
) {
  const app = express();
  app.use(express.json());
  app.use("/api/promo", createPromoPublicRouter(store, "100000000000000005", reviews, alliances));
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected a local TCP address.");
  await callback(`http://127.0.0.1:${address.port}/api/promo`);
}

type AuditEntry = { guildId: string; actorId: string; eventType: string; targetType: string; targetId: string; detail: Record<string, unknown> };

async function serveAdmin(reviews: PromoReviewStore, allowed: boolean, audit: (entry: AuditEntry) => Promise<unknown>) {
  const app = express();
  app.use(express.json());
  const router = Router();
  const asyncRoute = (handler: (req: any, res: any) => Promise<void>): RequestHandler =>
    (req, res, next) => { handler(req, res).catch(next); };
  registerPromoAdminRoutes(router, {
    asyncRoute,
    parse: (schema, value) => schema.parse(value),
    snowflake: z.string().regex(/^\d{5,25}$/),
    sessionAndGuild: async () => {
      if (!allowed) throw new ModerationAuthError(403, "Fără acces.");
      return { userId: "700000000000000001" };
    },
    getClient: () => null,
    messageContent: () => ({ ok: true, reason: "active" }),
    audit,
    store: {} as PromoStore,
    reviewStore: reviews,
  });
  app.use("/api/moderation", router);
  app.use((error: unknown, _req: unknown, res: any, _next: unknown) => {
    if (error instanceof ModerationAuthError) res.status(error.status).json({ error: error.message });
    else if (error instanceof z.ZodError) res.status(400).json({ error: "invalid" });
    else res.status(500).json({ error: String(error) });
  });
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected a local TCP address.");
  return `http://127.0.0.1:${address.port}/api/moderation/guilds/100000000000000005/promo`;
}

afterEach(async () => {
  if (!server) return;
  const current = server;
  server = null;
  current.close();
  await once(current, "close");
});

describe("public promo routes", () => {
  it("returns only the public listing fields for enabled channels", async () => {
    const store = {
      loadConfig: vi.fn(async () => ({
        enabled: true,
        channelIds: ["100000000000000002"],
        requireInvite: true,
        replyWithSiteLink: true,
      })),
      listPublic: vi.fn(async () => ({ items: [listing], total: 1 })),
    } as unknown as PromoStore;

    const reviews = reviewStore({
      ratingsFor: vi.fn(async () => new Map([[7, { average: 4.5, count: 2 }]])),
    });
    await serve(store, async (url) => {
      const response = await fetch(`${url}/listings?sort=recent&page=1&pageSize=12`);
      const body = await response.json() as { enabled: boolean; items: Array<Record<string, unknown>> };
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toContain("max-age=30");
      expect(body.enabled).toBe(true);
      expect(body.items).toHaveLength(1);
      expect(body.items[0]).not.toHaveProperty("authorName");
      expect(body.items[0]).not.toHaveProperty("guildId");
      expect(body.items[0].inviteUrl).toBe("https://discord.gg/regat123");
      expect(body.items[0].rating).toEqual({ average: 4.5, count: 2 });
    }, reviews);
  });

  it("does not show disabled or hidden listings", async () => {
    const store = {
      loadConfig: vi.fn(async () => ({
        enabled: false,
        channelIds: [],
        requireInvite: true,
        replyWithSiteLink: true,
      })),
      listPublic: vi.fn(),
      getPublic: vi.fn(),
    } as unknown as PromoStore;

    await serve(store, async (url) => {
      const listResponse = await fetch(`${url}/listings`);
      const listBody = await listResponse.json() as {
        enabled: boolean; total: number; page: number; pageSize: number; items: unknown[];
        alliances: unknown[]; allianceTotal: number;
      };
      const detailResponse = await fetch(`${url}/listings/7`);
      expect(listBody).toEqual({
        enabled: false, total: 0, page: 1, pageSize: 12, items: [], alliances: [], allianceTotal: 0,
      });
      expect(detailResponse.status).toBe(404);
      expect(store.listPublic).not.toHaveBeenCalled();
      expect(store.getPublic).not.toHaveBeenCalled();
    });
  });

  it("shows published alliances even when regular promotions are disabled", async () => {
    const alliance = {
      id: "alliance-1460000000000000000",
      name: "Regatul de test",
      description: "O comunitate românească.",
      inviteUrl: "https://discord.gg/testinvite",
      discordUrl: "https://discord.com/channels/100000000000000005/100000000000000002/1460000000000000000",
      postedAt: "2026-12-15T12:00:00.000Z",
    };
    const store = {
      loadConfig: vi.fn(async () => ({
        enabled: false,
        channelIds: [],
        requireInvite: true,
        replyWithSiteLink: true,
      })),
      listPublic: vi.fn(),
    } as unknown as PromoStore;
    const alliances: PublicAllianceSource = {
      list: vi.fn(async () => ({ items: [alliance], total: 1 })),
    };

    await serve(store, async (url) => {
      const response = await fetch(`${url}/listings`);
      const body = await response.json() as {
        enabled: boolean;
        alliances: Array<Record<string, unknown>>;
        allianceTotal: number;
      };
      expect(response.status).toBe(200);
      expect(body.enabled).toBe(true);
      expect(body.allianceTotal).toBe(1);
      expect(body.alliances).toEqual([alliance]);
      expect(body.alliances[0]).not.toHaveProperty("applicantId");
      expect(store.listPublic).not.toHaveBeenCalled();
    }, reviewStore(), alliances);
  });

  it("rejects invalid pagination and oversized searches", async () => {
    const store = {
      loadConfig: vi.fn(),
    } as unknown as PromoStore;

    await serve(store, async (url) => {
      expect((await fetch(`${url}/listings?page=0`)).status).toBe(400);
      expect((await fetch(`${url}/listings?q=${"a".repeat(101)}`)).status).toBe(400);
      expect(store.loadConfig).not.toHaveBeenCalled();
    });
  });

  it("returns reviews and a private current-user review only for visible listings", async () => {
    const store = {
      loadConfig: vi.fn(async () => ({ enabled: true, channelIds: ["100000000000000002"], requireInvite: true, replyWithSiteLink: true, sweepChannelIds: [] })),
      getPublic: vi.fn(async () => listing),
    } as unknown as PromoStore;
    const reviews = reviewStore({
      listReviews: vi.fn(async () => ({
        summary: { average: 4.5, count: 2, distribution: [0, 0, 0, 1, 1] as [number, number, number, number, number] },
        items: [{ id: 9, serverKey: "100000000000000001:g:100000000000000004", userId: "700000000000000002", userName: "Mara", userAvatar: null, stars: 4, body: "Foarte bun", hidden: false, reportCount: 0, updatedAt: "2026-12-06T12:00:00.000Z" }],
      })),
      myReview: vi.fn(async () => ({ stars: 5, body: "Recomand" })),
    });

    await serve(store, async (url) => {
      const response = await fetch(`${url}/listings/7/reviews`, { headers: auth() });
      const body = await response.json() as any;
      expect(response.status).toBe(200);
      expect(body.summary).toMatchObject({ average: 4.5, count: 2 });
      expect(body.items[0]).toMatchObject({ author: "Mara", stars: 4, body: "Foarte bun", mine: false });
      expect(body.items[0]).not.toHaveProperty("userId");
      expect(body.mine).toEqual({ stars: 5, body: "Recomand" });
      expect(body.canReview).toBe(true);
      expect(reviews.listReviews).toHaveBeenCalledWith("100000000000000001:g:100000000000000004", 1, 10);
    }, reviews);
  });

  it("saves, deletes, and reports reviews only for signed-in users", async () => {
    const store = {
      loadConfig: vi.fn(async () => ({ enabled: true, channelIds: ["100000000000000002"], requireInvite: true, replyWithSiteLink: true, sweepChannelIds: [] })),
      getPublic: vi.fn(async () => listing),
    } as unknown as PromoStore;
    const reviews = reviewStore();

    await serve(store, async (url) => {
      const noLogin = await fetch(`${url}/listings/7/review`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ stars: 5 }),
      });
      expect(noLogin.status).toBe(401);
      expect(reviews.upsertReview).not.toHaveBeenCalled();

      const saved = await fetch(`${url}/listings/7/review`, {
        method: "PUT",
        headers: { "content-type": "application/json", ...auth() },
        body: JSON.stringify({ stars: 5, body: "Foarte bun" }),
      });
      expect(saved.status).toBe(200);
      expect(reviews.upsertReview).toHaveBeenCalledWith("100000000000000001:g:100000000000000004", expect.objectContaining({ userId: "700000000000000001" }), 5, "Foarte bun");

      const badText = await fetch(`${url}/listings/7/review`, {
        method: "PUT",
        headers: { "content-type": "application/json", ...auth("700000000000000003") },
        body: JSON.stringify({ stars: 4, body: "discord.gg/spam" }),
      });
      expect(badText.status).toBe(422);

      const deleted = await fetch(`${url}/listings/7/review`, { method: "DELETE", headers: auth() });
      expect(deleted.status).toBe(200);
      expect(reviews.deleteReview).toHaveBeenCalledWith("100000000000000001:g:100000000000000004", "700000000000000001");

      const reported = await fetch(`${url}/reviews/9/report`, {
        method: "POST",
        headers: { "content-type": "application/json", ...auth("700000000000000004") },
        body: "{}",
      });
      expect(reported.status).toBe(201);
      expect(reviews.reportReview).toHaveBeenCalledWith(9, "700000000000000004");
    }, reviews);
  });

  it("keeps promo review moderation restricted and writes audit records", async () => {
    const reviews = reviewStore({
      listReportedReviews: vi.fn(async () => [{ id: 9, serverKey: "100000000000000001:g:100000000000000004", serverName: "Regatul de test" }]),
      setReviewHidden: vi.fn(async () => ({
        id: 9, serverKey: "100000000000000001:g:100000000000000004", serverName: "Regatul de test", userId: "700000000000000002",
      })),
    });
    const deniedAudit = vi.fn(async (_entry: AuditEntry) => undefined);
    const denied = await serveAdmin(reviews, false, deniedAudit);
    expect((await fetch(`${denied}/review-reports`)).status).toBe(403);
    expect((await fetch(`${denied}/reviews/9`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ hidden: true }),
    })).status).toBe(403);
    expect((await fetch(`${denied}/purge-dead`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    })).status).toBe(403);
    expect(reviews.listReportedReviews).not.toHaveBeenCalled();
    expect(reviews.setReviewHidden).not.toHaveBeenCalled();
    expect(deniedAudit).not.toHaveBeenCalled();

    await new Promise<void>((resolve) => server!.close(() => resolve()));
    server = null;
    const audit = vi.fn(async (_entry: AuditEntry) => undefined);
    const allowed = await serveAdmin(reviews, true, audit);
    const reports = await fetch(`${allowed}/review-reports`);
    expect(reports.status).toBe(200);
    expect((await reports.json() as any).items[0].serverName).toBe("Regatul de test");
    expect((await fetch(`${allowed}/reviews/9`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ hidden: "da" }),
    })).status).toBe(400);
    expect((await fetch(`${allowed}/reviews/9`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ hidden: true }),
    })).status).toBe(200);
    expect(reviews.setReviewHidden).toHaveBeenCalledWith(9, true);
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({
      eventType: "promo.review_hidden",
      targetType: "promo_review",
      targetId: "9",
    }));
  });
});
