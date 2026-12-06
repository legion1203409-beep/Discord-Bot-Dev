import { once } from "node:events";
import type { Server } from "node:http";
import express from "express";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPromoPublicRouter } from "../../routes/promo";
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

async function serve(store: PromoStore, callback: (url: string) => Promise<void>) {
  const app = express();
  app.use("/api/promo", createPromoPublicRouter(store, "100000000000000005"));
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected a local TCP address.");
  await callback(`http://127.0.0.1:${address.port}/api/promo`);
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
    });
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
      const listBody = await listResponse.json() as { enabled: boolean; total: number; items: unknown[] };
      const detailResponse = await fetch(`${url}/listings/7`);
      expect(listBody).toEqual({ enabled: false, total: 0, page: 1, pageSize: 12, items: [] });
      expect(detailResponse.status).toBe(404);
      expect(store.listPublic).not.toHaveBeenCalled();
      expect(store.getPublic).not.toHaveBeenCalled();
    });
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
});
