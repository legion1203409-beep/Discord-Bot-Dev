import { Collection, ChannelType, GatewayIntentBits } from "discord.js";
import { describe, expect, it } from "vitest";
import { activityText, createStaffBoard } from "../staff-board";
import { DEFAULT_STAFF_BOARD, normalizeStaffBoardConfig, type StaffBoardConfig } from "../staff-board-core";
import { buildBoardComponents, countComponents } from "../staff-board-message";
import type { StaffBoardStore } from "../staff-board-store";

const GUILD = "200000000000000001";
const CHANNEL = "300000000000000001";
const MOD = "100000000000000003";

function makeWorld() {
  const sent: any[] = [];
  const messages = new Collection<string, any>();
  const roles = new Collection([[MOD, { id: MOD, name: "Moderator", managed: false }]]);
  const members = new Collection<string, any>();
  let sequence = 900;
  const channel: any = {
    id: CHANNEL, guildId: GUILD, type: ChannelType.GuildText, name: "staff",
    permissionsFor: () => ({ has: () => true }),
    messages: { fetch: async (arg: any) => typeof arg === "string" ? messages.get(arg) : messages.clone() },
    async send(payload: any) {
      const id = String(++sequence).padStart(18, "4");
      const message: any = {
        id, channelId: CHANNEL, author: { id: "bot" }, components: payload.components,
        attachments: new Collection(),
        async edit(next: any) { message.components = next.components; return message; },
        async delete() { messages.delete(id); },
      };
      sent.push(payload);
      messages.set(id, message);
      return message;
    },
  };
  const guild: any = {
    id: GUILD, name: "Test Guild", ownerId: "1", iconURL: () => null,
    roles: { cache: roles },
    members: { cache: members, me: {}, fetchMe: async () => ({}), fetch: async () => members },
    channels: { fetch: async (id: string) => id === CHANNEL ? channel : null },
  };
  const client: any = {
    isReady: () => true, user: { id: "bot" }, guilds: { cache: new Collection([[GUILD, guild]]) },
    options: { intents: { has: (intent: number) => intent === GatewayIntentBits.GuildPresences || intent === GatewayIntentBits.GuildMembers } },
    on() { return client; },
  };
  const addMember = (id: string, status: string) => {
    const member: any = {
      id, displayName: "Alex", partial: false, guild, user: { bot: false },
      roles: { cache: new Collection([[MOD, roles.get(MOD)]]) },
      presence: { status, activities: [] },
      displayAvatarURL: () => null,
    };
    members.set(id, member);
    return member;
  };
  return { client, guild, channel, sent, messages, addMember };
}

function store(): StaffBoardStore {
  const configs = new Map<string, StaffBoardConfig>();
  const rows = new Map<string, any>();
  return {
    async loadConfig(id) { return configs.get(id) ?? normalizeStaffBoardConfig(undefined); },
    async saveConfig(id, config) { const normalized = normalizeStaffBoardConfig(config); configs.set(id, normalized); return normalized; },
    async enabledGuilds() { return [...configs].filter(([, config]) => config.enabled).map(([id]) => id); },
    async loadRows(id) { return [...rows.values()].filter((row) => row.guildId === id); },
    async saveRow(row) { rows.set(`${row.guildId}:${row.userId}`, row); },
    async deleteRow(id, userId) { rows.delete(`${id}:${userId}`); },
  };
}

function setup() {
  let now = new Date("2026-12-12T12:00:00Z");
  const world = makeWorld();
  const storage = store();
  const site = { up: true };
  const board = createStaffBoard({
    store: storage,
    links: async () => [{ label: "Cere ajutor", emoji: "🎫", url: "https://discord.com/channels/1/2" }],
    bannerReady: async () => site.up,
    now: () => now,
    sleep: async () => undefined,
    minEditGapMs: 0,
  });
  board.attach(world.client);
  const configure = () => storage.saveConfig(GUILD, {
    ...DEFAULT_STAFF_BOARD, enabled: true, channelId: CHANNEL,
    categories: DEFAULT_STAFF_BOARD.categories.map((category) => ({ ...category, roleIds: category.id === "mods" ? [MOD] : [] })),
  });
  return { board, world, site, configure, advance: (ms: number) => { now = new Date(+now + ms); } };
}

describe("Staff Hall service", () => {
  it("publishes one persistent message and edits it instead of duplicating", async () => {
    const { board, world, configure } = setup();
    await configure();
    world.addMember("500000000000000001", "online");
    expect(await board.publish(GUILD)).toMatchObject({ ok: true, action: "created" });
    expect(await board.publish(GUILD)).toMatchObject({ ok: true, action: "edited" });
    expect(world.sent).toHaveLength(1);
    expect(world.messages.size).toBe(1);
  });

  it("tracks live presence changes and increasing offline time", async () => {
    const { board, world, configure, advance } = setup();
    await configure();
    const member = world.addMember("500000000000000001", "online");
    await board.publish(GUILD);
    member.presence = { status: "offline", activities: [] };
    await board.handleMember(member);
    advance(60_000);
    await board.update(GUILD);
    const rendered = JSON.stringify([...world.messages.values()][0].components);
    expect(rendered).toContain("Offline de 1 minut");
  });

  it("does not post into a channel when the bot lacks permissions", async () => {
    const { board, world, configure } = setup();
    await configure();
    world.channel.permissionsFor = () => ({ has: () => false });
    const result = await board.publish(GUILD);
    expect(result).toMatchObject({ ok: false, code: "permissions" });
    expect(world.sent).toHaveLength(0);
  });

  it("arată butoanele spre tichete și spre profilul fiecăruia", async () => {
    const { board, world, configure } = setup();
    await configure();
    world.addMember("500000000000000001", "dnd");
    await board.publish(GUILD);
    const rendered = JSON.stringify(world.sent[0].components);
    expect(rendered).toContain("https://discord.com/channels/1/2");
    expect(rendered).toContain("https://discord.com/users/500000000000000001");
    expect(rendered).toContain("Nu deranja");
    // Poza rămâne și după actualizările de status.
    await board.update(GUILD, { force: true });
    expect(JSON.stringify([...world.messages.values()][0].components)).toContain("https://codelinked.app/sali/staff-hall.gif");
  });

  it("pune poza abia după ce site-ul o servește", async () => {
    const { board, world, site, configure } = setup();
    await configure();
    world.addMember("500000000000000001", "online");
    site.up = false;
    await board.publish(GUILD);
    const shown = () => JSON.stringify([...world.messages.values()][0].components).includes("staff-hall.gif");
    expect(shown()).toBe(false);
    site.up = true;
    await board.update(GUILD);
    expect(shown()).toBe(true);
  });

  it("nu arată statusul scris de om, doar jocul", () => {
    const activities = [{ type: 4, name: "Custom Status", state: "text personal" }, { type: 0, name: "ROB RUN" }] as never;
    expect(activityText({ activities })).toBe("Joacă ROB RUN");
    expect(activityText({ activities: [{ type: 4, name: "Custom Status", state: "text personal" }] as never })).toBe("");
  });

  it("încape în limitele Discord și cu un staff mare", () => {
    const members = Array.from({ length: 40 }, (_, i) => ({ userId: String(500000000000000000n + BigInt(i)), name: `Membru ${i}`, avatarUrl: "https://x.test/a.png", status: "online" as const, icon: "🟢", role: "Mod", line: "", detail: "", short: "Online" }));
    const view = { title: "Staff Hall", subtitle: "", availability: "x", totals: { online: 40, idle: 0, dnd: 0, offline: 0, unknown: 0, present: 40, all: 40 }, categories: [{ id: "a", name: "Mod", icon: "⚔️", color: "#4FB6FF", online: 40, members }] };
    for (const size of [1, 5, 6, 12, 40]) {
      const built = buildBoardComponents({ ...view, categories: [{ ...view.categories[0], members: members.slice(0, size) }] }, { guildName: "G", updatedAt: new Date(0), links: [] });
      expect(countComponents(built.components)).toBeLessThanOrEqual(40);
      expect(JSON.stringify(built.components).includes("discord.com/users/")).toBe(size <= 12);
    }
  });
});
