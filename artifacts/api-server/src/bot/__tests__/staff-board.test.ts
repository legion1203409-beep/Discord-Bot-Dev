import { Collection } from "discord.js";
import { describe, expect, it } from "vitest";
import { createStaffBoard } from "../staff-board";
import { DEFAULT_STAFF_BOARD, normalizeStaffBoardConfig, type StaffBoardConfig, type StaffPresenceRow } from "../staff-board-core";
import { buildBoardComponents, countComponents, isBoardMessage, textLength } from "../staff-board-message";
import type { StaffBoardStore } from "../staff-board-store";

const G1 = "200000000000000001";
const G2 = "200000000000000002";
const CH = "300000000000000001";
const MOD = "100000000000000003";
const OWNER = "100000000000000001";

/* ------------------------------------------------------------------ */
/* Un Discord mic, în memorie                                          */
/* ------------------------------------------------------------------ */

type Fake = ReturnType<typeof world>;

function memoryStore(): StaffBoardStore & { configs: Map<string, StaffBoardConfig>; rows: Map<string, StaffPresenceRow> } {
  const configs = new Map<string, StaffBoardConfig>();
  const rows = new Map<string, StaffPresenceRow>();
  return {
    configs, rows,
    async loadConfig(guildId) { return configs.get(guildId) ?? normalizeStaffBoardConfig(undefined); },
    async saveConfig(guildId, value) { const c = normalizeStaffBoardConfig(value); configs.set(guildId, c); return c; },
    async enabledGuilds() { return [...configs].filter(([, c]) => c.enabled).map(([id]) => id); },
    async loadRows(guildId) { return [...rows.values()].filter((r) => r.guildId === guildId).map((r) => ({ ...r })); },
    async saveRow(row) { rows.set(`${row.guildId}:${row.userId}`, { ...row }); },
    async deleteRow(guildId, userId) { rows.delete(`${guildId}:${userId}`); },
  };
}

function world(options: { perms?: boolean } = {}) {
  let seq = 900;
  const sent: Array<{ id: string; payload: any }> = [];
  const edits: Array<{ id: string; payload: any }> = [];
  const messages = new Collection<string, any>();
  const failures: { edit: unknown[] } = { edit: [] };
  const roles = new Collection<string, any>([[MOD, { id: MOD, name: "Moderator", position: 5, managed: false }], [OWNER, { id: OWNER, name: "Owner", position: 9, managed: false }]]);
  const members = new Collection<string, any>();
  let channelExists = true;

  const makeMessage = (id: string, payload: any) => {
    const message: any = {
      id, channelId: CH, author: { id: "bot" }, components: payload.components,
      attachments: new Collection((payload.files ?? []).map((f: any, i: number) => [`a${i}`, { id: `a${i}`, name: f.name ?? f.attachment?.name ?? "staff-hall.gif" }])),
      async edit(next: any) {
        if (failures.edit.length) throw failures.edit.shift();
        if (!messages.has(id)) throw Object.assign(new Error("Unknown Message"), { code: 10008 });
        edits.push({ id, payload: next });
        message.components = next.components;
        if (Array.isArray(next.attachments) && next.attachments.length === 0 && !next.files?.length) message.attachments = new Collection();
        if (next.files?.length) message.attachments = new Collection([["b", { id: "b", name: "staff-hall.gif" }]]);
        return message;
      },
      async delete() { messages.delete(id); },
    };
    return message;
  };

  const channel: any = {
    id: CH, guildId: G1, type: 0, name: "staff",
    permissionsFor: () => ({ has: () => options.perms !== false }),
    messages: {
      async fetch(arg: any) {
        if (typeof arg === "string") {
          if (!messages.has(arg)) throw Object.assign(new Error("Unknown Message"), { code: 10008 });
          return messages.get(arg);
        }
        return messages.clone();
      },
    },
    async send(payload: any) {
      const id = String(++seq).padStart(18, "4");
      sent.push({ id, payload });
      const message = makeMessage(id, payload);
      messages.set(id, message);
      return message;
    },
  };

  const guild: any = {
    id: G1, name: "Regatul Cenușii", ownerId: "1",
    iconURL: () => "https://cdn.discordapp.com/icons/g.png",
    roles: { cache: roles },
    members: { cache: members, me: { id: "bot" }, fetchMe: async () => ({ id: "bot" }), fetch: async () => members },
    channels: { fetch: async (id: string) => (channelExists && id === CH ? channel : null) },
  };

  function addMember(id: string, name: string, roleIds: string[], status: string | null) {
    const m: any = {
      id, displayName: name, partial: false, guild, user: { bot: false },
      roles: { cache: new Collection(roleIds.map((r) => [r, roles.get(r) ?? { id: r, name: r }])) },
      presence: status ? { status, activities: [] } : null,
      displayAvatarURL: () => `https://cdn.discordapp.com/avatars/${id}.png`,
    };
    members.set(id, m);
    return m;
  }

  const client: any = {
    isReady: () => true, user: { id: "bot" },
    guilds: { cache: new Collection([[G1, guild]]) },
    options: { intents: { has: () => true } },
    on() { return client; },
  };

  return {
    client, guild, channel, members, roles, sent, edits, messages, failures, addMember,
    deleteChannel() { channelExists = false; },
  };
}

function setup(options: { perms?: boolean } = {}) {
  let clock = new Date("2026-12-12T12:00:00Z");
  const sleeps: number[] = [];
  const store = memoryStore();
  const w = world(options);
  const board = createStaffBoard({
    store,
    renderBanner: async () => Buffer.from("GIF89a"),
    sleep: async (ms) => { sleeps.push(ms); },
    now: () => clock,
    debounceMs: 0, maxWaitMs: 0, minEditGapMs: 0,
  });
  board.attach(w.client);
  const advance = (minutes: number) => { clock = new Date(+clock + minutes * 60_000); };
  const configure = async (over: Partial<StaffBoardConfig> = {}) => store.saveConfig(G1, {
    ...DEFAULT_STAFF_BOARD, enabled: true, channelId: CH,
    categories: DEFAULT_STAFF_BOARD.categories.map((c) => ({ ...c, roleIds: c.id === "mods" ? [MOD] : c.id === "owners" ? [OWNER] : [] })),
    ...over,
  });
  return { board, store, w, sleeps, advance, configure, now: () => clock };
}

const lastText = (w: Fake) => JSON.stringify((w.edits.at(-1) ?? w.sent.at(-1))!.payload.components);

/* ------------------------------------------------------------------ */

describe("mesajul", () => {
  it("rămâne în limitele Discord și trece la listă când staff-ul e mare", async () => {
    const { board, w, configure } = setup();
    await configure();
    for (let i = 0; i < 40; i += 1) w.addMember(`5000000000000000${String(i).padStart(2, "0")}`, `Mod ${i}`, [MOD], i % 2 ? "online" : null);
    const preview = (await board.preview(G1))!;
    expect(preview.mode).toBe("list");
    const { components } = buildBoardComponents(preview.view, { guildName: "x", iconUrl: null, banner: true, updatedAt: new Date() });
    expect(countComponents(components)).toBeLessThanOrEqual(40);
    expect(textLength(components)).toBeLessThanOrEqual(3900);
    expect(isBoardMessage(components)).toBe(true);
  });

  it("cu puțini membri arată avatarele", async () => {
    const { board, w, configure } = setup();
    await configure();
    w.addMember("500000000000000001", "Maria", [MOD], "online");
    expect((await board.preview(G1))!.mode).toBe("avatars");
  });
});

describe("publicarea", () => {
  it("creează un singur panou și apoi îl editează (fără duplicate)", async () => {
    const { board, w, configure } = setup();
    await configure();
    w.addMember("500000000000000001", "Maria", [MOD], "online");
    expect(await board.publish(G1)).toMatchObject({ ok: true, action: "created" });
    expect(await board.publish(G1)).toMatchObject({ ok: true, action: "edited" });
    expect(w.sent).toHaveLength(1);
    expect(w.sent[0]!.payload.files).toHaveLength(1);
  });

  it("după un restart fără id găsește panoul existent în canal", async () => {
    const first = setup();
    await first.configure();
    first.w.addMember("500000000000000001", "Maria", [MOD], "online");
    await first.board.publish(G1);
    // Un al doilea proces cu același canal, dar fără id salvat.
    const second = createStaffBoard({ store: first.store, renderBanner: async () => null, sleep: async () => undefined, now: first.now, debounceMs: 0, maxWaitMs: 0, minEditGapMs: 0 });
    second.attach(first.w.client);
    await first.store.saveConfig(G1, { ...(await first.store.loadConfig(G1)), messageId: "" });
    expect(await second.publish(G1)).toMatchObject({ ok: true, action: "edited" });
    expect(first.w.sent).toHaveLength(1);
  });

  it("nu creează panoul dacă lipsesc permisiunile și spune care", async () => {
    const { board, w, configure } = setup({ perms: false });
    await configure();
    w.addMember("500000000000000001", "Maria", [MOD], "online");
    const result = await board.publish(G1);
    expect(result).toMatchObject({ ok: false, code: "permissions" });
    expect((result as { error: string }).error).toContain("View Channel");
    expect(w.sent).toHaveLength(0);
  });

  it("recrearea șterge panoul vechi și face unul nou", async () => {
    const { board, w, configure } = setup();
    await configure();
    w.addMember("500000000000000001", "Maria", [MOD], "online");
    await board.publish(G1);
    expect(await board.publish(G1, "recreate")).toMatchObject({ ok: true, action: "recreated" });
    expect(w.messages.size).toBe(1);
  });

  it("oprit: mesajul rămâne, marcat ca oprit", async () => {
    const { board, w, configure, store } = setup();
    await configure();
    w.addMember("500000000000000001", "Maria", [MOD], "online");
    await board.publish(G1);
    await board.disable(G1);
    expect((await store.loadConfig(G1)).enabled).toBe(false);
    expect(lastText(w)).toContain("oprit");
    expect(w.messages.size).toBe(1);
  });
});

describe("actualizarea live", () => {
  it("online → offline → online, apoi timpul offline crește la refresh", async () => {
    const { board, w, configure, advance } = setup();
    await configure();
    const maria = w.addMember("500000000000000001", "Maria", [MOD], "online");
    await board.publish(G1);
    expect(lastText(w)).toContain("Moderator • Online");

    maria.presence = { status: "offline", activities: [] };
    await board.handleMember(maria);
    advance(1);
    await board.update(G1);
    expect(lastText(w)).toContain("Offline de 1 minut");

    // Fără evenimente noi: la refresh textul crește singur.
    advance(17);
    const editsBefore = w.edits.length;
    await board.tick();
    expect(w.edits.length).toBe(editsBefore + 1);
    expect(lastText(w)).toContain("Offline de 18 minute");

    maria.presence = { status: "online", activities: [] };
    await board.handleMember(maria);
    await board.update(G1);
    expect(lastText(w)).toContain("Moderator • Online");
  });

  it("nu editează dacă nu s-a schimbat nimic", async () => {
    const { board, w, configure, advance } = setup();
    await configure();
    w.addMember("500000000000000001", "Maria", [MOD], "online");
    await board.publish(G1);
    const before = w.edits.length;
    advance(2);
    expect(await board.update(G1)).toMatchObject({ ok: true, action: "unchanged" });
    expect(w.edits.length).toBe(before);
  });

  it("idle și DND", async () => {
    const { board, w, configure } = setup();
    await configure();
    w.addMember("500000000000000001", "Ana", [MOD], "idle");
    w.addMember("500000000000000002", "Bob", [MOD], "dnd");
    await board.publish(G1);
    expect(lastText(w)).toContain("🌙 **Ana**");
    expect(lastText(w)).toContain("Moderator • Do Not Disturb");
  });

  it("membru care primește sau pierde rolul de staff", async () => {
    const { board, w, configure, store } = setup();
    await configure();
    const alex = w.addMember("500000000000000003", "Alex", [], "online");
    await board.publish(G1);
    expect(lastText(w)).not.toContain("Alex");
    alex.roles.cache.set(MOD, w.roles.get(MOD));
    await board.handleMember(alex);
    await board.update(G1);
    expect(lastText(w)).toContain("Alex");
    alex.roles.cache.delete(MOD);
    await board.handleMember(alex);
    await board.update(G1);
    expect(lastText(w)).not.toContain("Alex");
    expect(store.rows.has(`${G1}:500000000000000003`)).toBe(false);
  });

  it("membru care părăsește serverul dispare și nu rămâne salvat", async () => {
    const { board, w, configure, store } = setup();
    await configure();
    const elena = w.addMember("500000000000000004", "Elena", [MOD], "online");
    w.addMember("500000000000000001", "Maria", [MOD], "online");
    await board.publish(G1);
    w.members.delete(elena.id);
    await board.handleRemoved(elena);
    await board.update(G1);
    expect(lastText(w)).not.toContain("Elena");
    expect(store.rows.has(`${G1}:${elena.id}`)).toBe(false);
  });

  it("panoul șters se reface o singură dată", async () => {
    const { board, w, configure, store } = setup();
    await configure();
    const maria = w.addMember("500000000000000001", "Maria", [MOD], "online");
    await board.publish(G1);
    w.messages.clear();
    maria.presence = { status: "idle", activities: [] };
    await board.handleMember(maria);
    expect(await board.update(G1)).toMatchObject({ ok: true, action: "recreated" });
    expect(w.sent).toHaveLength(2);
    // Șters iar imediat: nu-l mai facem la nesfârșit, spunem în site.
    w.messages.clear();
    maria.presence = { status: "online", activities: [] };
    await board.handleMember(maria);
    expect(await board.update(G1)).toMatchObject({ ok: false, code: "deleted" });
    expect(w.sent).toHaveLength(2);
    expect((await store.loadConfig(G1)).lastError).toContain("șters");
  });

  it("canal șters: se oprește, nu trimite în alt canal", async () => {
    const { board, w, configure, store } = setup();
    await configure();
    const maria = w.addMember("500000000000000001", "Maria", [MOD], "online");
    await board.publish(G1);
    w.deleteChannel();
    maria.presence = { status: "offline", activities: [] };
    await board.handleMember(maria);
    expect(await board.update(G1)).toMatchObject({ ok: false, code: "channel" });
    expect(w.sent).toHaveLength(1);
    expect((await store.loadConfig(G1)).lastError).toContain("nu mai există");
    // Cât timp e eroare, ceasul nu mai încearcă.
    expect(await board.update(G1)).toMatchObject({ ok: true, action: "skipped" });
  });

  it("două actualizări simultane fac o singură editare", async () => {
    const { board, w, configure } = setup();
    await configure();
    const maria = w.addMember("500000000000000001", "Maria", [MOD], "online");
    await board.publish(G1);
    maria.presence = { status: "dnd", activities: [] };
    await board.handleMember(maria);
    const before = w.edits.length;
    const [a, b] = await Promise.all([board.update(G1), board.update(G1)]);
    expect([a, b].map((r) => (r.ok ? r.action : r.code)).sort()).toEqual(["edited", "unchanged"]);
    expect(w.edits.length).toBe(before + 1);
  });

  it("reîncearcă la rate limit și la erori temporare, apoi renunță", async () => {
    const { board, w, configure, sleeps } = setup();
    await configure();
    const maria = w.addMember("500000000000000001", "Maria", [MOD], "online");
    await board.publish(G1);
    w.failures.edit.push(Object.assign(new Error("rate limited"), { status: 429, retryAfter: 2500 }), Object.assign(new Error("bad gateway"), { status: 502 }));
    maria.presence = { status: "idle", activities: [] };
    await board.handleMember(maria);
    expect(await board.update(G1)).toMatchObject({ ok: true, action: "edited" });
    expect(sleeps).toEqual([2500, 2000]);

    w.failures.edit.push(...[1, 2, 3].map(() => Object.assign(new Error("down"), { status: 503 })));
    maria.presence = { status: "online", activities: [] };
    await board.handleMember(maria);
    expect(await board.update(G1)).toMatchObject({ ok: false, code: "failed" });
  });

  it("ascunde ultima activitate dacă e oprită din setări", async () => {
    const { board, w, configure } = setup();
    await configure({ showLastSeen: false });
    w.addMember("500000000000000001", "Maria", [MOD], null);
    await board.publish(G1);
    expect(lastText(w)).not.toContain("activitate");
  });
});

describe("restartul", () => {
  it("păstrează lastSeenAt și lastOfflineAt și recalculează timpul offline", async () => {
    const first = setup();
    await first.configure();
    const maria = first.w.addMember("500000000000000001", "Maria", [MOD], "online");
    await first.board.publish(G1);
    maria.presence = { status: "offline", activities: [] };
    await first.board.handleMember(maria);

    first.advance(90);
    const second = createStaffBoard({ store: first.store, renderBanner: async () => null, sleep: async () => undefined, now: first.now, debounceMs: 0, maxWaitMs: 0, minEditGapMs: 0 });
    await second.start(first.w.client);
    second.stop();
    expect(lastText(first.w)).toContain("Offline de 1 oră");
    expect(first.w.sent).toHaveLength(1);
  });

  it("două servere au setări și mesaje separate", async () => {
    const { board, store, configure } = setup();
    await configure({ title: "Sala A" });
    await store.saveConfig(G2, { ...DEFAULT_STAFF_BOARD, title: "Sala B", enabled: false });
    expect((await board.getConfig(G1)).title).toBe("Sala A");
    expect((await board.getConfig(G2)).title).toBe("Sala B");
    expect((await board.getConfig(G2)).enabled).toBe(false);
  });
});

describe("pagina publică", () => {
  it("arată staff-ul doar dacă e pornit pentru site și are roluri", async () => {
    const { board, w, configure } = setup();
    await configure({ enabled: false });
    w.addMember("500000000000000001", "Maria", [MOD], "online");
    const view = await board.publicView(G1);
    expect(view!.totals.present).toBe(1);
    expect(view!.categories[0]!.members[0]!.name).toBe("Maria");
  });

  it("oprită din setări: nu apare nimic", async () => {
    const { board, w, configure } = setup();
    await configure({ showOnSite: false });
    w.addMember("500000000000000001", "Maria", [MOD], "online");
    expect(await board.publicView(G1)).toBeNull();
  });
});
