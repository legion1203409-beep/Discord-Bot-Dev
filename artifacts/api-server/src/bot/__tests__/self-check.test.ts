import { PermissionFlagsBits as P, PermissionsBitField } from "discord.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
const store = vi.hoisted(() => new Map<string, string>());
const posts = vi.hoisted(() => ({ list: [] as any[], repost: vi.fn() }));
const config = vi.hoisted(() => ({ value: null as any }));
vi.mock("@workspace/db", () => ({ pool: { query: async (sql: string, args: string[]) => { if (sql.startsWith("INSERT")) { store.set(args[0]!, args[1]!); return { rows: [] }; } const value = store.get(args[0]!); return { rows: value ? [{ value }] : [] }; } } }));
vi.mock("../db", () => ({ ensureBotStateTable: async () => undefined, loadVerificationConfig: async () => { throw new Error("nu"); }, loadOracleSettings: async () => null }));
vi.mock("../posted-messages", () => ({ PostedError: class extends Error {}, postedPlaces: async () => posts.list, repostMissing: posts.repost }));
vi.mock("../config-cache", () => ({ getConfigCached: async () => config.value }));
vi.mock("../verification", () => ({ normalizeVerificationConfig: (value: unknown) => value }));
import { defaultModerationConfig } from "../../moderation/config";
import { SUPER_ADMIN_ID } from "../constants";
import { MAIN_GUILD_ID } from "../license-core";
import { __selfCheck, checkOnce, findIssues, handleSelfFixButton, repair } from "../self-check";

const ALL = P.ViewChannel | P.SendMessages | P.EmbedLinks | P.AttachFiles | P.ReadMessageHistory | P.ManageRoles;
let rights: bigint, alive: Set<string>, sent: any[]; const edit = vi.fn();
const channel: any = { id: "111111", name: "sugestii", isTextBased: () => true, permissionsFor: () => new PermissionsBitField(rights), permissionOverwrites: { edit }, messages: { fetch: async ({ message }: any) => { if (!alive.has(message)) throw Object.assign(new Error("x"), { code: 10008 }); } } };
const client: any = { user: { id: "999999" }, users: { fetch: async () => ({ send: async (payload: any) => { sent.push(payload); } }) }, guilds: { cache: new Map() } };
const guild: any = { id: MAIN_GUILD_ID, name: "Regat", client, roles: { cache: new Map() }, members: { me: { permissions: new PermissionsBitField(ALL), roles: { highest: { position: 5 } } } },
  channels: { cache: new Map([["111111", channel]]), fetch: async () => { throw Object.assign(new Error("x"), { code: 10003 }); } } };
client.guilds.cache.set(MAIN_GUILD_ID, guild);
beforeEach(() => {
  store.clear(); __selfCheck.seenOnce.clear(); rights = ALL; alive = new Set(["222222"]); sent = []; edit.mockReset(); posts.repost.mockReset();
  posts.list = [{ id: "daily-xp", title: "Panoul Daily XP", href: "/ranguri-activitate", channelId: "111111", messageId: "222222" }];
  config.value = structuredClone(defaultModerationConfig); config.value.suggestions = { ...config.value.suggestions, enabled: true, channelId: "111111" };
});
const press = (customId: string, userId = SUPER_ADMIN_ID): any => ({ customId, client, user: { id: userId }, message: { embeds: [{ title: "x" }] }, reply: vi.fn(), deferUpdate: vi.fn(), editReply: vi.fn(), followUp: vi.fn() });

describe("botul se verifică singur", () => {
  it("tace când totul e bine", async () => { expect(await findIssues(guild)).toEqual([]); });
  it("anunță o singură dată, după a doua verificare, și iar dacă se strică din nou", async () => {
    rights = ALL & ~P.EmbedLinks;
    expect(await checkOnce(guild)).toBe(0);
    expect(await checkOnce(guild)).toBe(1);
    expect(await checkOnce(guild)).toBe(0);
    expect(sent[0].embeds[0].data.fields[0].value).toContain("Inserează linkuri");
    rights = ALL; await checkOnce(guild); rights = ALL & ~P.EmbedLinks;
    await checkOnce(guild); expect(await checkOnce(guild)).toBe(1);
  });
  it("își ia înapoi doar drepturile lipsă, doar la proprietar", async () => {
    rights = ALL & ~P.EmbedLinks;
    const [issue] = await findIssues(guild), id = `selffix_go_${issue!.id}`;
    const stranger = press(id, "123456"); await handleSelfFixButton(stranger);
    expect(edit).not.toHaveBeenCalled(); expect(stranger.reply).toHaveBeenCalled();
    await handleSelfFixButton(press(id));
    expect(edit).toHaveBeenCalledWith("999999", { EmbedLinks: true }, expect.anything());
  });
  it("nu promite ce Discord nu lasă", async () => {
    rights = ALL & ~P.EmbedLinks; guild.members.me.permissions = new PermissionsBitField(ALL & ~P.EmbedLinks);
    expect((await findIssues(guild))[0]).toMatchObject({ fix: null, text: expect.stringContaining("setările serverului") });
    guild.members.me.permissions = new PermissionsBitField(ALL);
  });
  it("postează iar panoul șters; canalul șters rămâne la om", async () => {
    alive.clear(); config.value.suggestions.channelId = "333333";
    const issues = await findIssues(guild);
    expect(issues.map((issue) => issue.fix?.kind ?? null).sort()).toEqual([null, "post"].sort());
    await repair(client, guild, issues.map((issue) => issue.id));
    expect(posts.repost).toHaveBeenCalledWith(client, guild, "daily-xp");
  });
  it("„Lasă așa” nu mai anunță", async () => {
    alive.clear(); await checkOnce(guild); await checkOnce(guild);
    const skip = sent[0].components[0].components[1].data.custom_id;
    await handleSelfFixButton(press(skip));
    store.set([...store.keys()][0]!, JSON.stringify({ ...JSON.parse([...store.values()][0]!), told: [] }));
    expect(await checkOnce(guild)).toBe(0);
  });
});
