import express, { Router, type ErrorRequestHandler, type RequestHandler } from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

// Rutele nu au nevoie de bază: store-ul e fals, iar ce atinge Discord e înlocuit.
vi.mock("@workspace/db", () => ({ pool: { query: vi.fn() } }));
vi.mock("../discord", () => ({
  applyPromoConfig: vi.fn(),
  createPromoDeps: vi.fn(() => ({ store: {}, invites: {}, gateway: {} })),
  siteOrigin: vi.fn(() => "https://exemplu.ro"),
}));

import { ModerationAuthError } from "../../moderation/auth";
import { createPromoPublicRouter } from "../../routes/promo";
import { registerPromoAdminRoutes, type PromoAdminDeps } from "../admin-routes";
import { applyPromoConfig } from "../discord";
import { setActiveConfig, type ImportProgress } from "../service";
import type { PromoConfig, PromoListing, PromoStore } from "../store";

const GUILD = "100000000000000001";
const CHANNEL = "200000000000000001";
const ON: PromoConfig = { enabled: true, channelIds: [CHANNEL], requireInvite: true, replyWithSiteLink: true, sweepChannelIds: [] };

const listing = (over: Partial<PromoListing> = {}): PromoListing => ({
  id: 7, guildId: GUILD, channelId: CHANNEL, messageId: "900000000000000001", authorName: "Ion Secret",
  title: "Regatul Cenușii", description: "O comunitate caldă.\nVino la noi.", images: ["https://cdn.discordapp.com/attachments/1/2/a.png"],
  imagesExpireAt: null, inviteCode: "regat", targetGuildId: "400000000000000001", targetGuildName: "Regatul Cenușii",
  targetGuildIcon: "https://cdn.discordapp.com/icons/1/x.png", memberCount: 120, onlineCount: 30, inviteStatus: "valid",
  inviteCheckedAt: new Date("2026-12-05T10:00:00Z"), hidden: false, postedAt: new Date("2026-12-05T09:00:00Z"), editedAt: null, ...over,
});

let server: Server | null = null;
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
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", () => resolve()); });
  return `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
}
afterEach(async () => {
  if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
  server = null;
});

describe("pagina publică", () => {
  const store = (config: PromoConfig, rows: PromoListing[]) => ({
    loadConfig: vi.fn(async () => config),
    listPublic: vi.fn(async () => ({ items: rows, total: rows.length })),
    getPublic: vi.fn(async (_guild: string, _channels: string[], id: number) => rows.find((row) => row.id === id) ?? null),
  });
  const mount = (fake: ReturnType<typeof store>) => (app: express.Express) => app.use("/api/promo", createPromoPublicRouter(fake as unknown as PromoStore, GUILD));

  it("fără promovare pornită nu arată nimic", async () => {
    const fake = store({ ...ON, enabled: false }, [listing()]);
    const base = await serve(mount(fake));
    const body = await (await fetch(`${base}/api/promo/listings`)).json() as any;
    expect(body).toEqual({ enabled: false, total: 0, page: 1, pageSize: 12, items: [] });
    expect(fake.listPublic).not.toHaveBeenCalled();
    expect((await fetch(`${base}/api/promo/listings/7`)).status).toBe(404);
  });

  it("arată serverele, fără nimic despre cine a postat, cu linkul făcut doar din codul invitației", async () => {
    const fake = store(ON, [listing()]);
    const base = await serve(mount(fake));
    const response = await fetch(`${base}/api/promo/listings?q=%20regat%20&sort=members&page=2&pageSize=5`);
    expect(response.headers.get("cache-control")).toBe("public, max-age=30");
    const body = await response.json() as any;
    expect(fake.listPublic).toHaveBeenCalledWith(GUILD, { channelIds: [CHANNEL], search: "regat", sort: "members", limit: 5, offset: 5 });
    expect(body).toMatchObject({ enabled: true, total: 1, page: 2, pageSize: 5 });
    expect(body.items[0]).toEqual({
      id: 7, title: "Regatul Cenușii", excerpt: "O comunitate caldă. Vino la noi.",
      images: ["https://cdn.discordapp.com/attachments/1/2/a.png"],
      server: { name: "Regatul Cenușii", iconUrl: "https://cdn.discordapp.com/icons/1/x.png", memberCount: 120, onlineCount: 30 },
      inviteUrl: "https://discord.gg/regat",
      discordUrl: `https://discord.com/channels/${GUILD}/${CHANNEL}/900000000000000001`,
      postedAt: "2026-12-05T09:00:00.000Z",
    });
    expect(JSON.stringify(body)).not.toContain("Ion Secret");
  });

  it("respinge o căutare nepotrivită", async () => {
    const base = await serve(mount(store(ON, [])));
    for (const query of ["page=0", "pageSize=500", "sort=altceva", `q=${"a".repeat(101)}`]) {
      expect((await fetch(`${base}/api/promo/listings?${query}`)).status).toBe(400);
    }
  });

  it("deschide o postare cu tot textul, iar una care nu există primește 404", async () => {
    const fake = store(ON, [listing()]);
    const base = await serve(mount(fake));
    const body = await (await fetch(`${base}/api/promo/listings/7`)).json() as any;
    expect(body.listing).toMatchObject({ id: 7, description: "O comunitate caldă.\nVino la noi." });
    expect(fake.getPublic).toHaveBeenCalledWith(GUILD, [CHANNEL], 7);
    for (const id of ["8", "abc", "0", "-3", "1.5"]) expect((await fetch(`${base}/api/promo/listings/${id}`)).status).toBe(404);
  });
});

describe("panoul", () => {
  const progress: ImportProgress = {
    state: "idle", startedAt: null, finishedAt: null, channelId: null, channelsDone: 0, channelsTotal: 0,
    scanned: 0, saved: 0, skipped: 0, removed: 0, stoppedBy: null, error: null,
  };
  let saved: PromoConfig;
  let store: Record<string, ReturnType<typeof vi.fn>>;
  let audit: ReturnType<typeof vi.fn>;
  let session: ReturnType<typeof vi.fn>;
  let client: unknown;
  let messageContent: PromoAdminDeps["messageContent"];

  beforeEach(() => {
    saved = { enabled: false, channelIds: [], requireInvite: true, replyWithSiteLink: true, sweepChannelIds: [] };
    store = {
      loadConfig: vi.fn(async () => saved),
      saveConfig: vi.fn(async (_guild: string, config: PromoConfig) => (saved = config)),
      counts: vi.fn(async () => ({ total: 3, servers: 2, hidden: 1, dead: 0 })),
      listAdmin: vi.fn(async () => ({ items: [listing({ hidden: true })], total: 1 })),
      setHidden: vi.fn(async (_guild: string, id: number, hidden: boolean) => (id === 7 ? listing({ hidden }) : null)),
    };
    audit = vi.fn(async () => undefined);
    session = vi.fn(async () => ({ userId: "500000000000000001" }));
    client = { isReady: () => true, guilds: { cache: new Map([[GUILD, { channels: { cache: new Map([[CHANNEL, { isTextBased: () => true }], ["200000000000000009", { isTextBased: () => false }]]) } }]]) } };
    messageContent = () => ({ ok: true, reason: "active" });
    setActiveConfig(GUILD, ON);
  });

  const mount = (app: express.Express) => {
    const router = Router();
    const asyncRoute: PromoAdminDeps["asyncRoute"] = (handler) => ((req, res, next) => { void handler(req as never, res).catch(next); }) as RequestHandler;
    registerPromoAdminRoutes(router, {
      asyncRoute, parse: (schema, value) => schema.parse(value), snowflake: z.string().regex(/^\d{5,25}$/),
      sessionAndGuild: session as never, getClient: () => client as never, messageContent: () => messageContent(), audit: audit as never,
      store: store as unknown as PromoStore,
    });
    app.use("/api/moderation", router);
  };
  const send = (base: string, path: string, method: string, body?: unknown) =>
    fetch(`${base}/api/moderation/guilds/${GUILD}/promo${path}`, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });

  it("arată setările, numerele, starea importului și dacă botul poate citi mesajele", async () => {
    const base = await serve(mount);
    const body = await (await send(base, "", "GET")).json() as any;
    expect(body).toMatchObject({
      config: saved, counts: { total: 3, servers: 2, hidden: 1, dead: 0 }, readsMessages: { ok: true },
      siteOrigin: "https://exemplu.ro", import: { state: "idle" },
    });
    expect(session).toHaveBeenCalledWith(expect.anything(), GUILD, "config");
    messageContent = () => ({ ok: false, reason: "disabled" });
    expect(((await (await send(base, "", "GET")).json()) as any).readsMessages).toEqual({ ok: false, reason: "disabled" });
    expect(progress.state).toBe("idle");
  });

  it("salvează setările, le dă ascultătorilor pe loc și lasă urmă în audit", async () => {
    const base = await serve(mount);
    const input = { enabled: true, channelIds: [CHANNEL], requireInvite: false, replyWithSiteLink: false };
    const response = await send(base, "", "PUT", input);
    expect(response.status).toBe(200);
    expect(store.saveConfig).toHaveBeenCalledWith(GUILD, { ...input, sweepChannelIds: [] });
    expect(applyPromoConfig).toHaveBeenCalledWith(GUILD, { ...input, sweepChannelIds: [] });
    expect(session).toHaveBeenLastCalledWith(expect.anything(), GUILD, "config", true);
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ guildId: GUILD, actorId: "500000000000000001", eventType: "promo.config_saved" }));
  });

  it("nu primește canale care nu sunt de text, o promovare pornită fără canal sau câmpuri în plus", async () => {
    const base = await serve(mount);
    const ok = { enabled: true, channelIds: [CHANNEL], requireInvite: true, replyWithSiteLink: true };
    expect((await send(base, "", "PUT", { ...ok, channelIds: ["200000000000000009"] })).status).toBe(400);
    expect((await send(base, "", "PUT", { ...ok, channelIds: ["200000000000000077"] })).status).toBe(400);
    expect((await send(base, "", "PUT", { ...ok, channelIds: [] })).status).toBe(400);
    expect((await send(base, "", "PUT", { ...ok, ceva: 1 })).status).toBe(400);
    expect((await send(base, "", "PUT", { ...ok, channelIds: Array(6).fill(CHANNEL) })).status).toBe(400);
    expect(store.saveConfig).not.toHaveBeenCalled();
  });

  it("refuză importul cât botul e oprit sau fără canal salvat", async () => {
    const base = await serve(mount);
    client = { isReady: () => false };
    expect((await send(base, "/import", "POST", {})).status).toBe(503);
    client = { isReady: () => true };
    expect((await send(base, "/import", "POST", {})).status).toBe(400);
    expect((await send(base, "/import", "POST", { since: "ieri" })).status).toBe(400);
  });

  it("listează postările pentru panou, cu autorul și starea invitației", async () => {
    const base = await serve(mount);
    const body = await (await send(base, "/listings?filter=hidden&q=%20caldă&page=2&pageSize=10", "GET")).json() as any;
    expect(store.listAdmin).toHaveBeenCalledWith(GUILD, { filter: "hidden", search: "caldă", limit: 10, offset: 10 });
    expect(session).toHaveBeenCalledWith(expect.anything(), GUILD, "operations");
    expect(body.items[0]).toMatchObject({ id: 7, authorName: "Ion Secret", inviteStatus: "valid", hidden: true, channelId: CHANNEL });
    expect((await send(base, "/listings?filter=altceva", "GET")).status).toBe(400);
  });

  it("ascunde și arată din nou o postare, cu urmă în audit", async () => {
    const base = await serve(mount);
    const hidden = await (await send(base, "/listings/7", "PATCH", { hidden: true })).json() as any;
    expect(hidden.listing.hidden).toBe(true);
    expect(store.setHidden).toHaveBeenCalledWith(GUILD, 7, true);
    expect(session).toHaveBeenLastCalledWith(expect.anything(), GUILD, "operations", true);
    expect(audit).toHaveBeenLastCalledWith(expect.objectContaining({ eventType: "promo.listing_hidden", targetId: "7" }));
    await send(base, "/listings/7", "PATCH", { hidden: false });
    expect(audit).toHaveBeenLastCalledWith(expect.objectContaining({ eventType: "promo.listing_shown" }));
    expect((await send(base, "/listings/99", "PATCH", { hidden: true })).status).toBe(404);
    expect((await send(base, "/listings/7", "PATCH", { hidden: "da" })).status).toBe(400);
    expect((await send(base, "/listings/abc", "PATCH", { hidden: true })).status).toBe(400);
  });
});
