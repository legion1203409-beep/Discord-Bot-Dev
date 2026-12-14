import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PromoMessageLike } from "../parse";
import {
  IMPORT_PAGE_SIZE,
  PromoChannelError,
  catchUpGuild,
  getImportProgress,
  ingestMessage,
  isPromoChannel,
  isShownOnSite,
  refreshImages,
  refreshMessage,
  revalidateInvites,
  scanChannel,
  setActiveConfig,
  startImport,
  type InviteResolver,
  type PromoChannelPort,
  type PromoDeps,
  type ResolvedInvite,
} from "../service";
import type { InviteInfoUpdate, PromoConfig, PromoListing, PromoListingInput, PromoStore } from "../store";

const GUILD = "100000000000000001";
const CHANNEL = "200000000000000001";
const config: PromoConfig = { enabled: true, channelIds: [CHANNEL], requireInvite: true, replyWithSiteLink: true, sweepChannelIds: [] };

/** Un store în memorie, cât să se vadă ce a scris logica. */
class MemoryStore {
  rows = new Map<string, PromoListing>();
  private nextId = 1;

  async upsertListing(input: PromoListingInput) {
    const key = `${input.guildId}:${input.messageId}`;
    const existing = this.rows.get(key);
    const listing: PromoListing = {
      ...input, id: existing?.id ?? this.nextId++, hidden: existing?.hidden ?? false,
      inviteCheckedAt: input.inviteChecked ? new Date() : existing?.inviteCheckedAt ?? null,
    };
    this.rows.set(key, listing);
    return { listing, created: !existing };
  }
  async deleteByMessage(guildId: string, messageId: string) {
    return this.rows.delete(`${guildId}:${messageId}`) ? 1 : 0;
  }
  async deleteById(id: number) {
    for (const [key, row] of this.rows) if (row.id === id) this.rows.delete(key);
  }
  async listMessageIds(guildId: string, channelId: string, since?: Date) {
    return [...this.rows.values()]
      .filter((row) => row.guildId === guildId && row.channelId === channelId && (!since || row.postedAt >= since))
      .map((row) => row.messageId);
  }
  due: PromoListing[] = [];
  async dueForRevalidation() { return this.due; }
  async dueForImageRefresh() { return this.due; }
  updates: Array<[number, InviteInfoUpdate]> = [];
  async updateInviteInfo(id: number, info: InviteInfoUpdate) { this.updates.push([id, info]); }
  imageUpdates: Array<[number, string[], Date | null]> = [];
  async updateImages(id: number, images: string[], expiresAt: Date | null) { this.imageUpdates.push([id, images, expiresAt]); }
  async listWithInvites(guildId: string) { return [...this.rows.values()].filter((row) => row.guildId === guildId && row.inviteCode); }
  get messageIds() { return [...this.rows.values()].map((row) => row.messageId).sort(); }
}

function message(id: string, text: string, over: Partial<PromoMessageLike> = {}): PromoMessageLike {
  return {
    id, guildId: GUILD, channelId: CHANNEL, cleanContent: text,
    createdTimestamp: Date.parse("2026-12-01T00:00:00Z") + Number(id.slice(-6)) * 1000,
    author: { id: "300000000000000001", bot: false, username: "ion" },
    member: null, attachments: new Map(), embeds: [], ...over,
  };
}

const valid = (name: string, id = "400000000000000001"): ResolvedInvite => ({ status: "valid", guildId: id, guildName: name, guildIcon: `https://cdn.discordapp.com/icons/${id}/x.png`, memberCount: 120, onlineCount: 30 });

function resolverFrom(map: Record<string, ResolvedInvite>): InviteResolver & { calls: string[] } {
  const calls: string[] = [];
  return { calls, resolve: async (code) => { calls.push(code); return map[code.toLowerCase()] ?? { status: "invalid" }; } };
}

const deletedMessages: string[] = [];
let canDelete = true;

function channelOf(messages: PromoMessageLike[]): PromoChannelPort {
  const sorted = [...messages].sort((a, b) => b.createdTimestamp - a.createdTimestamp);
  return {
    id: CHANNEL,
    fetchPage: async (before, limit) => {
      const start = before ? sorted.findIndex((item) => item.id === before) + 1 : 0;
      return sorted.slice(start, start + limit);
    },
    fetchMessage: async (id) => messages.find((item) => item.id === id) ?? null,
    deleteMessage: async (id) => { if (!canDelete) return false; deletedMessages.push(id); return true; },
  };
}

function setup(messages: PromoMessageLike[] = [], invites: Record<string, ResolvedInvite> = {}) {
  const store = new MemoryStore();
  const resolver = resolverFrom(invites);
  const channel = channelOf(messages);
  const deps: PromoDeps = {
    store: store as unknown as PromoStore, invites: resolver,
    gateway: { channel: async () => channel },
    log: { warn: vi.fn(), info: vi.fn() },
    confirmMs: 0,
  };
  return { store, resolver, deps, messages };
}

beforeEach(() => {
  deletedMessages.length = 0; canDelete = true;
  setActiveConfig(GUILD, config);
});

describe("ingestMessage", () => {
  it("salvează postarea cu numele și numărul de membri ai serverului din invitație", async () => {
    const { deps, store } = setup([], { regat: valid("Regatul Cenușii") });
    const result = await ingestMessage(deps, message("900000000000000001", "O comunitate caldă. discord.gg/regat"), config);
    expect(result.kind).toBe("saved");
    const row = [...store.rows.values()][0]!;
    expect(row).toMatchObject({
      title: "Regatul Cenușii", description: "O comunitate caldă.", inviteCode: "regat", inviteStatus: "valid",
      targetGuildId: "400000000000000001", memberCount: 120, onlineCount: 30, inviteCheckedAt: expect.any(Date),
    });
    expect(isShownOnSite(row)).toBe(true);
  });

  it("ignoră mesajele boților și pe cele fără invitație, iar dacă o editare scoate invitația, postarea pleacă de pe site", async () => {
    const { deps, store } = setup([], { regat: valid("Regat") });
    expect(await ingestMessage(deps, message("900000000000000001", "salut", { author: { id: "1", bot: true, username: "bot" } }), config)).toEqual({ kind: "skipped", reason: "bot" });
    expect(await ingestMessage(deps, message("900000000000000002", "salut"), config)).toEqual({ kind: "skipped", reason: "no-invite" });
    await ingestMessage(deps, message("900000000000000003", "discord.gg/regat"), config);
    expect(store.messageIds).toEqual(["900000000000000003"]);
    await ingestMessage(deps, message("900000000000000003", "am șters linkul"), config);
    expect(store.messageIds).toEqual([]);
  });

  it("o invitație moartă de la început: mesajul se șterge pe loc din canal și de pe site", async () => {
    const { deps, store, resolver } = setup([], {});
    expect(await ingestMessage(deps, message("900000000000000001", "Vino! discord.gg/expirat"), config)).toEqual({ kind: "removed", reason: "dead-invite" });
    expect(deletedMessages).toEqual(["900000000000000001"]);
    expect(store.rows.size).toBe(0);
    expect(resolver.calls).toEqual(["expirat", "expirat"]);
  });

  it("o invitație moartă pe care botul n-o poate șterge rămâne, ascunsă de pe site", async () => {
    canDelete = false;
    const { deps, store } = setup([], {});
    await ingestMessage(deps, message("900000000000000001", "Vino! discord.gg/expirat"), config);
    const row = [...store.rows.values()][0]!;
    expect(row).toMatchObject({ inviteStatus: "invalid", targetGuildId: null, title: "Vino!" });
    expect(isShownOnSite(row)).toBe(false);
  });

  it("un server pentru adulți se păstrează marcat, fără să se arate", async () => {
    const { deps, store } = setup([], { adult: { status: "blocked", guildId: "400000000000000002", guildName: "Adulți", guildIcon: null, memberCount: 5, onlineCount: 1 } });
    await ingestMessage(deps, message("900000000000000001", "discord.gg/adult"), config);
    const row = [...store.rows.values()][0]!;
    expect(row.inviteStatus).toBe("blocked");
    expect(isShownOnSite(row)).toBe(false);
  });

  it("când Discord nu răspunde, postarea se vede, dar urmează să fie verificată din nou", async () => {
    const { deps, store } = setup([], { neclar: { status: "unknown" } });
    await ingestMessage(deps, message("900000000000000001", "Salut discord.gg/neclar"), config);
    const row = [...store.rows.values()][0]!;
    expect(row).toMatchObject({ inviteStatus: "unknown", inviteCheckedAt: null });
    expect(isShownOnSite(row)).toBe(true);
  });

  it("dintre mai multe invitații o alege pe prima care merge", async () => {
    const { deps, store, resolver } = setup([], { moarta: { status: "invalid" }, buna: valid("Bună"), alta: valid("Alta", "400000000000000009") });
    await ingestMessage(deps, message("900000000000000001", "discord.gg/moarta discord.gg/buna discord.gg/alta"), config);
    expect([...store.rows.values()][0]).toMatchObject({ inviteCode: "buna", title: "Bună" });
    expect(resolver.calls).toEqual(["moarta", "buna"]);
  });

  it("fără cerința de invitație păstrează și postările doar cu text, cu titlul din prima linie", async () => {
    const { deps, store } = setup();
    const loose = { ...config, requireInvite: false };
    await ingestMessage(deps, message("900000000000000001", "Căutăm jucători\nVorbiți cu mine"), loose);
    expect([...store.rows.values()][0]).toMatchObject({ title: "Căutăm jucători", inviteCode: null, inviteStatus: "unknown", description: "Căutăm jucători\nVorbiți cu mine" });
    expect(await ingestMessage(deps, message("900000000000000002", "   "), loose)).toEqual({ kind: "skipped", reason: "empty" });
  });

  it("spune dacă postarea e nouă sau doar actualizată", async () => {
    const { deps } = setup([], { regat: valid("Regat") });
    const first = await ingestMessage(deps, message("900000000000000001", "discord.gg/regat"), config);
    const second = await ingestMessage(deps, message("900000000000000001", "discord.gg/regat și text nou"), config);
    expect(first).toMatchObject({ kind: "saved", created: true });
    expect(second).toMatchObject({ kind: "saved", created: false });
  });
});

describe("setările active", () => {
  it("recunoaște doar canalele din setări și uită serverul când e oprit", () => {
    expect(isPromoChannel(GUILD, CHANNEL)).toBe(true);
    expect(isPromoChannel(GUILD, "200000000000000009")).toBe(false);
    expect(isPromoChannel(null, CHANNEL)).toBe(false);
    setActiveConfig(GUILD, { ...config, enabled: false });
    expect(isPromoChannel(GUILD, CHANNEL)).toBe(false);
  });
});

describe("scanChannel", () => {
  const history = (count: number) => Array.from({ length: count }, (_, index) => message(String(900000000000000000n + BigInt(index + 1)), `Server ${index + 1} discord.gg/regat`));

  it("citește tot canalul, pagină cu pagină, și salvează postările", async () => {
    const { deps, store } = setup(history(250), { regat: valid("Regat") });
    const pages: number[] = [];
    const result = await scanChannel(deps, GUILD, CHANNEL, config, { onPage: (stats) => pages.push(stats.scanned) });
    expect(result).toEqual({ scanned: 250, saved: 250, skipped: 0, removed: 0, deadRemoved: 0, stoppedBy: "start" });
    expect(pages).toEqual([100, 200, 250]);
    expect(store.rows.size).toBe(250);
  });

  it("numără separat mesajele care nu sunt postări", async () => {
    const messages = [...history(3), message("900000000000000050", "doar vorbă")];
    const { deps } = setup(messages, { regat: valid("Regat") });
    expect(await scanChannel(deps, GUILD, CHANNEL, config)).toMatchObject({ scanned: 4, saved: 3, skipped: 1 });
  });

  it("după ce a citit tot canalul, scoate postările al căror mesaj a dispărut", async () => {
    const messages = history(5);
    const { deps, store } = setup(messages, { regat: valid("Regat") });
    for (const gone of ["900000000000000777", "900000000000000778"]) {
      await store.upsertListing({
        guildId: GUILD, channelId: CHANNEL, messageId: gone, authorName: "", title: "Dispărută", description: "", images: [], imagesExpireAt: null,
        inviteCode: "regat", targetGuildId: null, targetGuildName: null, targetGuildIcon: null, memberCount: null, onlineCount: null,
        inviteStatus: "valid", inviteChecked: true, postedAt: new Date("2026-11-01T00:00:00Z"), editedAt: null,
      });
    }
    const result = await scanChannel(deps, GUILD, CHANNEL, config);
    expect(result.removed).toBe(2);
    expect(store.messageIds).toEqual(messages.map((item) => item.id).sort());
  });

  it("se oprește la data cerută și nu scoate nimic dinainte de ea", async () => {
    const messages = history(10);
    const { deps, store } = setup(messages, { regat: valid("Regat") });
    const old = {
      guildId: GUILD, channelId: CHANNEL, messageId: "900000000000000500", authorName: "", title: "Veche", description: "", images: [], imagesExpireAt: null,
      inviteCode: "regat", targetGuildId: null, targetGuildName: null, targetGuildIcon: null, memberCount: null, onlineCount: null,
      inviteStatus: "valid" as const, inviteChecked: true, postedAt: new Date("2026-10-01T00:00:00Z"), editedAt: null,
    };
    await store.upsertListing(old);
    const since = new Date(messages[4]!.createdTimestamp);
    const result = await scanChannel(deps, GUILD, CHANNEL, config, { since });
    expect(result).toMatchObject({ scanned: 6, stoppedBy: "since", removed: 0 });
    expect(store.messageIds).toContain("900000000000000500");
  });

  it("la limita de mesaje se oprește și scoate doar din partea citită", async () => {
    const messages = history(250);
    const { deps, store } = setup(messages, { regat: valid("Regat") });
    const recentGone = {
      guildId: GUILD, channelId: CHANNEL, messageId: "900000000000009999", authorName: "", title: "Ștearsă recent", description: "", images: [], imagesExpireAt: null,
      inviteCode: "regat", targetGuildId: null, targetGuildName: null, targetGuildIcon: null, memberCount: null, onlineCount: null,
      inviteStatus: "valid" as const, inviteChecked: true, postedAt: new Date(messages[249]!.createdTimestamp + 5_000), editedAt: null,
    };
    await store.upsertListing(recentGone);
    const result = await scanChannel(deps, GUILD, CHANNEL, config, { maxMessages: IMPORT_PAGE_SIZE });
    expect(result).toMatchObject({ scanned: 100, stoppedBy: "limit", removed: 1 });
    // Mesajele mai vechi decât ce s-a citit nu s-au atins: n-au fost nici citite, nici salvate.
    expect(store.rows.size).toBe(100);
  });

  it("nu scoate nimic dacă canalul nu poate fi citit", async () => {
    const { deps, store } = setup();
    await store.upsertListing({
      guildId: GUILD, channelId: CHANNEL, messageId: "900000000000000001", authorName: "", title: "Rămâne", description: "", images: [], imagesExpireAt: null,
      inviteCode: "regat", targetGuildId: null, targetGuildName: null, targetGuildIcon: null, memberCount: null, onlineCount: null,
      inviteStatus: "valid", inviteChecked: true, postedAt: new Date(), editedAt: null,
    });
    deps.gateway = { channel: async () => { throw new PromoChannelError("forbidden", "fără acces"); } };
    await expect(scanChannel(deps, GUILD, CHANNEL, config)).rejects.toBeInstanceOf(PromoChannelError);
    expect(store.rows.size).toBe(1);
  });

  it("la pornire citește doar ultimele 100 de mesaje din fiecare canal", async () => {
    const { deps, store } = setup(history(150), { regat: valid("Regat") });
    await catchUpGuild(deps, GUILD, config);
    expect(store.rows.size).toBe(100);
  });
});

describe("startImport", () => {
  const waitDone = async (guildId: string) => {
    for (let i = 0; i < 200 && getImportProgress(guildId).state === "running"; i += 1) await new Promise((resolve) => setTimeout(resolve, 5));
    return getImportProgress(guildId);
  };

  it("pornește în fundal, numără și se termină", async () => {
    const messages = Array.from({ length: 30 }, (_, index) => message(String(900000000000000100n + BigInt(index)), "discord.gg/regat"));
    const { deps } = setup(messages, { regat: valid("Regat") });
    const guild = "100000000000000010";
    const started = startImport(deps, guild, config);
    expect(started.started).toBe(true);
    expect(started.progress.state).toBe("running");
    const done = await waitDone(guild);
    expect(done).toMatchObject({ state: "done", scanned: 30, saved: 30, channelsDone: 1, channelsTotal: 1, stoppedBy: "start", error: null });
    expect(done.finishedAt).not.toBeNull();
  });

  it("nu pornește două importuri deodată pe același server", async () => {
    const { deps } = setup([message("900000000000000100", "discord.gg/regat")], { regat: valid("Regat") });
    const guild = "100000000000000011";
    expect(startImport(deps, guild, config).started).toBe(true);
    expect(startImport(deps, guild, config).started).toBe(false);
    await waitDone(guild);
    expect(startImport(deps, guild, config).started).toBe(true);
    await waitDone(guild);
  });

  it("spune pe înțeles de ce nu poate citi canalul", async () => {
    const { deps } = setup();
    deps.gateway = { channel: async () => { throw new PromoChannelError("forbidden", "x"); } };
    const guild = "100000000000000012";
    startImport(deps, guild, config);
    const done = await waitDone(guild);
    expect(done.state).toBe("error");
    expect(done.error).toContain("Read Message History");
    expect(done.error).toContain(CHANNEL);
  });

  it("cere întâi un canal", () => {
    const { deps } = setup();
    const result = startImport(deps, "100000000000000013", { ...config, channelIds: [], enabled: false });
    expect(result.started).toBe(false);
    expect(result.progress).toMatchObject({ state: "error", error: "Alege întâi un canal." });
  });
});

describe("refreshMessage", () => {
  it("șterge postarea dacă mesajul nu mai există și o actualizează dacă există", async () => {
    const present = message("900000000000000001", "discord.gg/regat și text nou");
    const { deps, store } = setup([present], { regat: valid("Regat") });
    await store.upsertListing({
      guildId: GUILD, channelId: CHANNEL, messageId: "900000000000000002", authorName: "", title: "Ștearsă", description: "", images: [], imagesExpireAt: null,
      inviteCode: "regat", targetGuildId: null, targetGuildName: null, targetGuildIcon: null, memberCount: null, onlineCount: null,
      inviteStatus: "valid", inviteChecked: true, postedAt: new Date(), editedAt: null,
    });
    await refreshMessage(deps, GUILD, CHANNEL, "900000000000000002");
    expect(store.messageIds).toEqual([]);
    await refreshMessage(deps, GUILD, CHANNEL, "900000000000000001");
    expect(store.messageIds).toEqual(["900000000000000001"]);
    await refreshMessage(deps, GUILD, "200000000000000099", "900000000000000001");
  });
});

describe("întreținere", () => {
  const row = (over: Partial<PromoListing> = {}): PromoListing => ({
    id: 7, guildId: GUILD, channelId: CHANNEL, messageId: "900000000000000001", authorName: "", title: "T", description: "", images: [], imagesExpireAt: null,
    inviteCode: "regat", targetGuildId: "4", targetGuildName: "Vechi", targetGuildIcon: null, memberCount: 1, onlineCount: 0,
    inviteStatus: "valid", inviteCheckedAt: null, hidden: false, postedAt: new Date(), editedAt: null, ...over,
  });

  it("reverifică invitațiile: aduce numele și membrii noi, marchează invitațiile moarte", async () => {
    const { deps, store } = setup([], { regat: valid("Nume nou"), moarta: { status: "invalid" }, neclar: { status: "unknown" } });
    store.due = [row({ id: 1, inviteCode: "regat" }), row({ id: 2, inviteCode: "moarta" }), row({ id: 3, inviteCode: "neclar" })];
    expect(await revalidateInvites(deps, { confirmMs: 0 })).toBe(3);
    expect(store.updates).toEqual([
      [1, { status: "valid", targetGuildId: "400000000000000001", targetGuildName: "Nume nou", targetGuildIcon: expect.any(String), memberCount: 120, onlineCount: 30 }],
      [3, { status: "unknown" }],
    ]);
  });

  it("invitația moartă (confirmată a doua oară): șterge mesajul din canal și postarea de pe site", async () => {
    const { deps, store, resolver } = setup([], { moarta: { status: "invalid" } });
    const listing = row({ id: 9, messageId: "900000000000000009", inviteCode: "moarta" });
    store.rows.set(`${GUILD}:${listing.messageId}`, listing);
    store.due = [listing];
    await revalidateInvites(deps, { confirmMs: 0 });
    expect(deletedMessages).toEqual([listing.messageId]);
    expect(store.rows.size).toBe(0);
    expect(resolver.calls).toEqual(["moarta", "moarta"]);
  });

  it("dacă botul nu are voie să șteargă mesajul, postarea rămâne marcată ca moartă", async () => {
    canDelete = false;
    const { deps, store } = setup([], { moarta: { status: "invalid" } });
    store.due = [row({ id: 2, inviteCode: "moarta" })];
    await revalidateInvites(deps, { confirmMs: 0 });
    expect(deletedMessages).toEqual([]);
    expect(store.updates).toEqual([[2, { status: "invalid" }]]);
  });

  it("un „invalid” trecător (a doua verificare reușește) nu șterge nimic", async () => {
    const { deps, store } = setup([], {});
    const answers: ResolvedInvite[] = [{ status: "invalid" }, valid("Înapoi")];
    deps.invites = { resolve: async () => answers.shift()! };
    store.due = [row({ id: 5, inviteCode: "regat" })];
    await revalidateInvites(deps, { confirmMs: 0 });
    expect(deletedMessages).toEqual([]);
    expect(store.updates[0]?.[1]).toMatchObject({ status: "valid", targetGuildName: "Înapoi" });
  });

  it("împrospătează pozele din mesajul original și șterge postarea dacă mesajul nu mai e", async () => {
    const fresh = message("900000000000000001", "discord.gg/regat", {
      attachments: new Map([["a", { url: "https://cdn.discordapp.com/attachments/1/2/p.png?ex=69000000&is=1&hm=2", name: "p.png", contentType: "image/png" }]]),
    });
    const { deps, store } = setup([fresh], {});
    const { listing: gone } = await store.upsertListing({
      guildId: GUILD, channelId: CHANNEL, messageId: "900000000000000404", authorName: "", title: "x", description: "", images: [], imagesExpireAt: null,
      inviteCode: null, targetGuildId: null, targetGuildName: null, targetGuildIcon: null, memberCount: null, onlineCount: null,
      inviteStatus: "unknown", inviteChecked: false, postedAt: new Date(), editedAt: null,
    });
    store.due = [row({ id: 101, messageId: "900000000000000001" }), gone];
    expect(await refreshImages(deps)).toBe(1);
    expect(store.imageUpdates).toEqual([[101, ["https://cdn.discordapp.com/attachments/1/2/p.png?ex=69000000&is=1&hm=2"], new Date(0x69000000 * 1000)]]);
    expect(store.messageIds).toEqual([]);
  });

  it("dacă un canal nu mai poate fi citit, încearcă din nou abia peste o oră", async () => {
    const { deps, store } = setup();
    store.due = [row({ id: 99 })];
    const channel = vi.fn(async () => { throw new PromoChannelError("forbidden", "x"); });
    deps.gateway = { channel };
    expect(await refreshImages(deps)).toBe(0);
    expect(await refreshImages(deps)).toBe(0);
    expect(channel).toHaveBeenCalledTimes(1);
    expect(deps.log?.warn).toHaveBeenCalledTimes(1);
  });
});

describe("curățenia la cerere", () => {
  it("verifică toate invitațiile și șterge mesajele cu invitații moarte", async () => {
    const { startDeadInvitePurge, getPurgeProgress } = await import("../service");
    const { deps, store } = setup([], { buna: valid("Bun") });
    const add = (id: number, code: string) => store.rows.set(`${GUILD}:9000000000000000${id}`, { ...[...store.rows.values()][0]!, id, messageId: `9000000000000000${id}`, inviteCode: code } as never);
    await ingestMessage(deps, message("900000000000000050", "discord.gg/buna"), config);
    add(51, "moarta1"); add(52, "moarta2");
    const { started } = await startDeadInvitePurge(deps, GUILD, { pauseMs: 0, config: { ...config, channelIds: [] } });
    expect(started).toBe(true);
    for (let i = 0; i < 50 && getPurgeProgress(GUILD).state === "running"; i += 1) await new Promise((r) => setTimeout(r, 5));
    expect(getPurgeProgress(GUILD)).toMatchObject({ state: "done", total: 3, checked: 3, removed: 2 });
    expect(store.messageIds).toEqual(["900000000000000050"]);
  });

  it("citește și mesajele vechi care n-au ajuns niciodată pe site și le șterge pe cele cu invitații moarte", async () => {
    const { startDeadInvitePurge, getPurgeProgress } = await import("../service");
    const old = [message("900000000000000061", "vechi discord.gg/moarta"), message("900000000000000062", "bun discord.gg/buna"), message("900000000000000063", "fara invitatie")];
    const { deps, store } = setup(old, { buna: valid("Bun") });
    await startDeadInvitePurge(deps, GUILD, { pauseMs: 0, config });
    for (let i = 0; i < 100 && getPurgeProgress(GUILD).state === "running"; i += 1) await new Promise((r) => setTimeout(r, 5));
    expect(getPurgeProgress(GUILD)).toMatchObject({ state: "done", scanned: 3, removed: 1 });
    expect(deletedMessages).toEqual(["900000000000000061"]);
    expect(store.messageIds).toEqual(["900000000000000062"]);
  });
});

describe("sweepChannelDeadInvites (alte canale)", () => {
  it("șterge doar mesajele în care toate invitațiile sunt moarte și nu pune nimic pe site", async () => {
    const { sweepChannelDeadInvites } = await import("../service");
    const { deps, store } = setup([
      message("900000000000000001", "intrați discord.gg/mort"),
      message("900000000000000002", "două: discord.gg/mort și discord.gg/viu"),
      message("900000000000000003", "doar text"),
      message("900000000000000004", "bot discord.gg/mort", { author: { id: "1", bot: true, username: "bot" } }),
      message("900000000000000005", "(https://discord.gg/jF4MgQtz9) @everyone"),
    ], { viu: valid("Viu") });
    const result = await sweepChannelDeadInvites(deps, CHANNEL);
    expect(result).toEqual({ scanned: 5, removed: 2, cannotDelete: 0 });
    expect(deletedMessages.sort()).toEqual(["900000000000000001", "900000000000000005"]);
    expect(store.rows.size).toBe(0);
  });

  it("nu șterge nimic când verificarea dă eroare și numără mesajele pe care nu le poate șterge", async () => {
    const { sweepChannelDeadInvites } = await import("../service");
    const { deps } = setup([message("900000000000000001", "discord.gg/necunoscut"), message("900000000000000002", "discord.gg/mort")]);
    deps.invites = { resolve: async (code) => (code === "necunoscut" ? { status: "unknown" } : { status: "invalid" }) } as InviteResolver;
    canDelete = false;
    expect(await sweepChannelDeadInvites(deps, CHANNEL)).toEqual({ scanned: 2, removed: 0, cannotDelete: 1 });
  });
});
