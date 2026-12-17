import { EventEmitter } from "node:events";
import { Events } from "discord.js";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { store } = vi.hoisted(() => ({
  store: {
    upsertListing: vi.fn(),
    deleteByMessage: vi.fn(async () => 1),
    getByMessage: vi.fn(),
    setHidden: vi.fn(async () => null),
  },
}));

vi.mock("@workspace/db", () => ({ pool: { query: vi.fn() } }));
vi.mock("../store", async (importOriginal) => ({ ...(await importOriginal<typeof import("../store")>()), promoStore: store }));
vi.mock("../../moderation/oauth", () => ({ getAppealWebsiteUrl: vi.fn(() => "https://exemplu.ro/contestatie?guildId=0") }));

import { createInviteResolver, registerPromoListeners, stopPromoService } from "../discord";
import { setActiveConfig } from "../service";

const GUILD = "100000000000000001";
const CHANNEL = "200000000000000001";

function guildInvite(over: Record<string, unknown> = {}) {
  return {
    guild: { id: "400000000000000001", name: "Regatul Cenușii", nsfwLevel: 0, iconURL: () => "https://cdn.discordapp.com/icons/4/x.png" },
    memberCount: 120, presenceCount: 30, ...over,
  };
}

function fakeClient(fetchInvite: (code: string) => unknown, channelMessages: Record<string, unknown> = {}) {
  const client = new EventEmitter() as EventEmitter & Record<string, unknown>;
  client.fetchInvite = vi.fn(async (code: string) => fetchInvite(code));
  client.channels = { fetch: vi.fn(async () => ({ isTextBased: () => true, messages: { fetch: vi.fn(async ({ message }: { message: string }) => channelMessages[message] ?? Promise.reject(Object.assign(new Error("x"), { code: 10008 }))) } })) };
  return client;
}

const post = (id: string, text: string, over: Record<string, unknown> = {}) => ({
  id, guildId: GUILD, channelId: CHANNEL, cleanContent: text, createdTimestamp: Date.parse("2026-12-05T10:00:00Z"), editedTimestamp: null,
  author: { id: "300000000000000001", bot: false, username: "ion" }, member: null, attachments: new Map(), embeds: [],
  reply: vi.fn(async () => undefined), ...over,
});

const saved = (over: Record<string, unknown> = {}) => ({ id: 42, hidden: false, inviteStatus: "valid", ...over });

beforeEach(() => {
  vi.clearAllMocks();
  stopPromoService();
  setActiveConfig(GUILD, { enabled: true, channelIds: [CHANNEL], requireInvite: true, replyWithSiteLink: true, sweepChannelIds: [] });
  store.upsertListing.mockImplementation(async (input) => ({ listing: saved({ ...input, id: 42 }), created: true }));
});

describe("mesaj nou în canalul de promovare", () => {
  it("îl salvează și răspunde cu butonul „Vezi pe site”, fără ping", async () => {
    const client = fakeClient(() => guildInvite());
    registerPromoListeners(client as never);
    const message = post("900000000000000001", "O comunitate caldă. discord.gg/regat");
    client.emit(Events.MessageCreate, message);

    await vi.waitFor(() => expect(message.reply).toHaveBeenCalledTimes(1));
    expect(store.upsertListing).toHaveBeenCalledWith(expect.objectContaining({ title: "Regatul Cenușii", inviteCode: "regat", inviteStatus: "valid", memberCount: 120 }));
    const reply = (message.reply.mock.calls as unknown as Array<[{ content: string; components: Array<{ toJSON(): { components: Array<{ label: string; url: string; style: number }> } }>; allowedMentions: unknown }]>)[0]![0];
    expect(reply.allowedMentions).toEqual({ parse: [], repliedUser: false });
    expect(reply.components[0]!.toJSON().components[0]).toMatchObject({ label: "Vezi pe site", url: "https://exemplu.ro/cronica-cenusii/#/42", style: 5 });
  });

  it("răspunde cu linkul chiar dacă listarea fusese importată înainte", async () => {
    const client = fakeClient(() => guildInvite());
    registerPromoListeners(client as never);
    const alreadyImported = post("900000000000000001", "discord.gg/regat");
    store.upsertListing.mockResolvedValueOnce({ listing: saved(), created: false });
    client.emit(Events.MessageCreate, alreadyImported);
    await vi.waitFor(() => expect(alreadyImported.reply).toHaveBeenCalledTimes(1));
    client.emit(Events.MessageCreate, alreadyImported);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(alreadyImported.reply).toHaveBeenCalledTimes(1);

    const hidden = post("900000000000000002", "discord.gg/regat");
    store.upsertListing.mockResolvedValueOnce({ listing: saved({ hidden: true }), created: true });
    client.emit(Events.MessageCreate, hidden);
    await vi.waitFor(() => expect(store.upsertListing).toHaveBeenCalledTimes(3));

    setActiveConfig(GUILD, { enabled: true, channelIds: [CHANNEL], requireInvite: true, replyWithSiteLink: false, sweepChannelIds: [] });
    const quiet = post("900000000000000003", "discord.gg/regat");
    store.upsertListing.mockResolvedValueOnce({ listing: saved(), created: true });
    client.emit(Events.MessageCreate, quiet);
    await vi.waitFor(() => expect(store.upsertListing).toHaveBeenCalledTimes(4));

    expect(hidden.reply).not.toHaveBeenCalled();
    expect(quiet.reply).not.toHaveBeenCalled();
  });

  it("ignoră alte canale, boții și serverele fără promovare", async () => {
    const client = fakeClient(() => guildInvite());
    registerPromoListeners(client as never);
    client.emit(Events.MessageCreate, post("900000000000000001", "discord.gg/regat", { channelId: "200000000000000099" }));
    client.emit(Events.MessageCreate, post("900000000000000002", "discord.gg/regat", { author: { id: "1", bot: true, username: "bot" } }));
    client.emit(Events.MessageCreate, post("900000000000000003", "discord.gg/regat", { guildId: "100000000000000099" }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(store.upsertListing).not.toHaveBeenCalled();
  });

  it("dacă răspunsul pe Discord nu merge (fără permisiuni), postarea rămâne salvată", async () => {
    const client = fakeClient(() => guildInvite());
    registerPromoListeners(client as never);
    const message = post("900000000000000001", "discord.gg/regat", { reply: vi.fn(async () => { throw new Error("Missing Permissions"); }) });
    client.emit(Events.MessageCreate, message);
    await vi.waitFor(() => expect(message.reply).toHaveBeenCalled());
    expect(store.upsertListing).toHaveBeenCalledTimes(1);
  });
});

describe("evenimente brute: ștergeri și editări", () => {
  const raw = (t: string, d: Record<string, unknown>) => ({ t, d: { guild_id: GUILD, channel_id: CHANNEL, ...d } });

  it("șterge postarea când mesajul e șters, și el nu mai era în memoria botului", async () => {
    const client = fakeClient(() => guildInvite());
    registerPromoListeners(client as never);
    client.emit(Events.Raw, raw("MESSAGE_DELETE", { id: "900000000000000001" }));
    client.emit(Events.Raw, raw("MESSAGE_DELETE_BULK", { ids: ["900000000000000002", "900000000000000003"] }));
    await vi.waitFor(() => expect(store.deleteByMessage).toHaveBeenCalledTimes(3));
    expect((store.deleteByMessage.mock.calls as unknown as unknown[][]).map((call) => call[1])).toEqual(["900000000000000001", "900000000000000002", "900000000000000003"]);
  });

  it("păstrează în istoric o postare invalidă ștearsă de verificarea automată", async () => {
    store.getByMessage.mockResolvedValueOnce({ id: 42, inviteStatus: "invalid" });
    const client = fakeClient(() => guildInvite());
    registerPromoListeners(client as never);

    client.emit(Events.Raw, raw("MESSAGE_DELETE", { id: "900000000000000077" }));
    await vi.waitFor(() => expect(store.setHidden).toHaveBeenCalledWith(GUILD, 42, true));
    expect(store.deleteByMessage).not.toHaveBeenCalled();
  });

  it("citește din nou mesajul doar la o editare adevărată, nu când Discord adaugă o previzualizare", async () => {
    const edited = post("900000000000000001", "text nou discord.gg/regat", { editedTimestamp: Date.now() });
    const client = fakeClient(() => guildInvite(), { "900000000000000001": edited });
    registerPromoListeners(client as never);
    client.emit(Events.Raw, raw("MESSAGE_UPDATE", { id: "900000000000000001" }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(store.upsertListing).not.toHaveBeenCalled();

    client.emit(Events.Raw, raw("MESSAGE_UPDATE", { id: "900000000000000001", edited_timestamp: "2026-12-05T11:00:00.000000+00:00" }));
    await vi.waitFor(() => expect(store.upsertListing).toHaveBeenCalledTimes(1));
    expect(store.upsertListing).toHaveBeenCalledWith(expect.objectContaining({ description: "text nou", messageId: "900000000000000001" }));
    expect(edited.reply).not.toHaveBeenCalled();
  });

  it("șterge postarea dacă mesajul editat nu mai există și ignoră alte canale sau alte evenimente", async () => {
    const client = fakeClient(() => guildInvite());
    registerPromoListeners(client as never);
    client.emit(Events.Raw, raw("MESSAGE_UPDATE", { id: "900000000000000404", edited_timestamp: "2026-12-05T11:00:00+00:00" }));
    await vi.waitFor(() => expect(store.deleteByMessage).toHaveBeenCalledWith(GUILD, "900000000000000404"));
    store.deleteByMessage.mockClear();
    client.emit(Events.Raw, { t: "MESSAGE_DELETE", d: { id: "9", guild_id: GUILD, channel_id: "200000000000000099" } });
    client.emit(Events.Raw, { t: "TYPING_START", d: { guild_id: GUILD, channel_id: CHANNEL } });
    client.emit(Events.Raw, { t: null, d: null });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(store.deleteByMessage).not.toHaveBeenCalled();
  });
});

describe("invitațiile", () => {
  it("recunoaște serverul și numără membrii, iar un server pentru adulți nu se arată", async () => {
    const resolver = createInviteResolver(fakeClient((code) => (code === "adult" ? guildInvite({ guild: { ...guildInvite().guild, nsfwLevel: 3 } }) : guildInvite())) as never);
    expect(await resolver.resolve("regat-a")).toEqual({
      status: "valid", guildId: "400000000000000001", guildName: "Regatul Cenușii", guildIcon: "https://cdn.discordapp.com/icons/4/x.png", memberCount: 120, onlineCount: 30, expiresAt: null,
    });
    expect((await resolver.resolve("adult")).status).toBe("blocked");
  });

  it("deosebește o invitație moartă de o eroare trecătoare, și nu ține minte erorile", async () => {
    const answers: Array<unknown> = [
      Object.assign(new Error("Unknown Invite"), { code: 10006 }),
      Object.assign(new Error("not found"), { status: 404 }),
      new Error("rețea"),
      guildInvite({ guild: null }),
    ];
    const client = fakeClient(() => { const next = answers.shift(); if (next instanceof Error) throw next; return next; });
    const resolver = createInviteResolver(client as never);
    expect(await resolver.resolve("moarta-1")).toEqual({ status: "invalid" });
    expect(await resolver.resolve("moarta-2")).toEqual({ status: "invalid" });
    expect(await resolver.resolve("eroare-1")).toEqual({ status: "unknown" });
    expect(await resolver.resolve("eroare-1")).toEqual({ status: "invalid" });
    expect(client.fetchInvite).toHaveBeenCalledTimes(4);
  });

  it("nu întreabă Discord de două ori același cod, dar la reverificare întreabă", async () => {
    const client = fakeClient(() => guildInvite());
    const resolver = createInviteResolver(client as never);
    await resolver.resolve("cache-test");
    await resolver.resolve("CACHE-TEST");
    expect(client.fetchInvite).toHaveBeenCalledTimes(1);
    await resolver.resolve("cache-test", { fresh: true });
    expect(client.fetchInvite).toHaveBeenCalledTimes(2);
  });
});
