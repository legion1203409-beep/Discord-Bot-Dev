import { PermissionsBitField, PermissionFlagsBits } from "discord.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ModerationConfigSchema } from "../../moderation/config";

const ALERT = "555000000000000001"; const OWNER = "555000000000000002"; const BAD = "555000000000000003"; const HELPER = "555000000000000004"; const ME = "555000000000000005";
const config = ModerationConfigSchema.parse({ guard: { enabled: true, alertChannelId: ALERT, twoPerson: { enabled: true } } });
vi.mock("../config-cache", () => ({ getConfigCached: vi.fn(async () => config) }));
const engine = vi.hoisted(() => ({ executeModerationAction: vi.fn(async (_: unknown) => ({ summary: "Banat." })), manualRefusal: vi.fn(async (_guild: string, _user: string, _type: string): Promise<string | null> => null) }));
vi.mock("../moderation/engine", () => ({ ...engine, getConfig: vi.fn(async () => config) }));
import { pool } from "@workspace/db";
import { compareBackup, restoreJob, startRestore, takeBackup } from "../guard-backup";
import { askSecondPerson, guardEvent, handleGuardButton, releaseMember } from "../guard";
import { ensureGuardTables, listBackups, listIncidents, listQuarantined } from "../guard-store";

const GUILD = "555000000000000000";
const col = (map: Map<string, any>) => Object.assign(map, { map: (fn: (item: any) => unknown) => [...map.values()].map(fn), filter: (fn: (item: any) => boolean) => col(new Map([...map].filter(([, item]) => fn(item)))), some: (fn: (item: any) => boolean) => [...map.values()].some(fn) }) as any;
let made = 0;

function world() {
  const roles = col(new Map()); const channels = col(new Map()); const members = col(new Map());
  const send = vi.fn(async (_: unknown) => ({})); const dm = vi.fn(async (_: unknown) => ({}));
  const role = (id: string, name: string, permissions = 0n, position = 1, over = {}) => {
    const item: any = { id, name, position, managed: false, editable: position < 50, hoist: false, mentionable: false, color: 1, permissions: new PermissionsBitField(permissions), edit: vi.fn(), ...over };
    Object.defineProperty(item, "members", { get: () => col(new Map([...members].filter(([, m]) => m.roles.cache.has(id)))) });
    roles.set(id, item); return item;
  };
  const member = (id: string, roleIds: string[]) => {
    const item: any = { id, displayName: `n${id.slice(-1)}`, user: { bot: false }, timeout: vi.fn(async () => undefined), roles: { cache: col(new Map(roleIds.map((r) => [r, roles.get(r)]))) } };
    item.roles.set = vi.fn(async (ids: string[]) => { item.roles.cache = col(new Map(ids.map((r) => [r, roles.get(r)]))); });
    item.roles.add = vi.fn(async (r: string) => { item.roles.cache.set(r, roles.get(r)); });
    members.set(id, item); return item;
  };
  const channel = (id: string, name: string, over = {}) => {
    const item: any = { id, name, type: 0, parentId: null, rawPosition: 1, isThread: () => false, isTextBased: () => true, send, edit: vi.fn(), permissionOverwrites: { cache: col(new Map()) }, ...over };
    channels.set(id, item); return item;
  };
  const guild: any = {
    id: GUILD, name: "Regat", ownerId: OWNER, maximumBitrate: 96_000,
    client: { user: { id: ME }, users: { fetch: async () => ({ send: dm }) }, deleteWebhook: vi.fn(async () => undefined), guilds: { cache: new Map() } },
    roles: { cache: roles, create: vi.fn(async (o: any) => role(`77700000000000${1000 + (made += 1)}`, o.name, o.permissions)), setPositions: vi.fn(async () => undefined) },
    channels: { cache: channels, create: vi.fn(async (o: any) => channel(`77800000000000${1000 + (made += 1)}`, o.name, { type: o.type, parentId: o.parent ?? null, created: o })) },
    members: { cache: members, me: { id: ME, permissions: new PermissionsBitField(PermissionFlagsBits.Administrator), roles: { highest: { position: 50 } } }, fetch: vi.fn(async (id?: string) => (id ? members.get(id) ?? Promise.reject(new Error("x")) : members)), ban: vi.fn() },
  };
  guild.client.guilds.cache.set(GUILD, guild);
  channel(ALERT, "alerte");
  return { guild, role, member, channel, send, dm };
}
const ev = (kind: "channelDelete" | "webhook", at: number, targetId = "1") => ({ kind, at, targetId, name: `canal-${at}`, weight: 1 });
const button = (w: ReturnType<typeof world>, customId: string, user: string, dm = false) => ({
  customId, user: { id: user, username: `u${user.slice(-1)}` }, guild: dm ? null : w.guild, guildId: dm ? null : GUILD, client: w.guild.client,
  message: { embeds: [{ title: "x" }] }, reply: vi.fn(async (_: any) => undefined), deferReply: vi.fn(), deferUpdate: vi.fn(), editReply: vi.fn(async (_: any) => undefined),
});

beforeEach(async () => {
  vi.stubEnv("OPENAI_API_KEY", ""); vi.stubEnv("AI_INTEGRATIONS_OPENAI_API_KEY", "");
  config.guard.mode = "quarantine"; config.guard.trustedUserIds = []; engine.executeModerationAction.mockClear(); engine.manualRefusal.mockResolvedValue(null);
  await ensureGuardTables();
  for (const table of ["guard_incidents", "guard_quarantine", "guard_backups", "guard_approvals"]) await pool.query(`DELETE FROM ${table} WHERE guild_id = $1`, [GUILD]);
  await pool.query("DELETE FROM bot_state WHERE key LIKE 'guard_%555000000000000000'");
});

describe("Garda Regatului", () => {
  it("oprește atacul o singură dată, salvează rolurile și le dă înapoi", async () => {
    const w = world(); w.role("901", "Admin", PermissionFlagsBits.Administrator, 10); w.role("902", "Peste bot", 0n, 60);
    const bad = w.member(BAD, ["901", "902"]);
    for (let i = 0; i < 3; i += 1) await guardEvent(w.guild, BAD, ev("channelDelete", 1_000 + i));
    expect(bad.roles.set).not.toHaveBeenCalled();
    // Restul atacului vine în rafală.
    await Promise.all([ev("channelDelete", 1_010), ev("channelDelete", 1_011), ev("webhook", 1_012, "hook")].map((item) => guardEvent(w.guild, BAD, item)));
    expect(bad.roles.set).toHaveBeenCalledTimes(1);
    expect([...bad.roles.cache.keys()]).toEqual(["902"]);
    expect(w.guild.client.deleteWebhook).toHaveBeenCalledWith("hook", expect.anything());
    const incidents = await listIncidents(GUILD);
    expect(incidents).toHaveLength(1);
    expect(incidents[0]!.events).toHaveLength(6);
    expect(w.dm).toHaveBeenCalledTimes(1); expect(w.send).toHaveBeenCalledTimes(1);
    expect((await listQuarantined(GUILD))[0]).toMatchObject({ userId: BAD, roleIds: ["901"] });

    const stranger = button(w, `guard_release_${GUILD}_${BAD}`, HELPER);
    await handleGuardButton(stranger as never);
    expect(stranger.deferReply).not.toHaveBeenCalled();
    const owner = button(w, `guard_release_${GUILD}_${BAD}`, OWNER, true);
    await handleGuardButton(owner as never);
    expect([...bad.roles.cache.keys()].sort()).toEqual(["901", "902"]);
    expect(await listQuarantined(GUILD)).toHaveLength(0);
    expect((await listIncidents(GUILD))[0]!.status).toBe("released");
  });

  it("nu atinge owner-ul și oamenii de încredere, iar pe „doar anunță” nu ia roluri", async () => {
    const w = world(); w.role("901", "Admin", 8n, 10);
    const bad = w.member("555000000000000013", ["901"]); w.member(OWNER, ["901"]);
    for (let i = 0; i < 9; i += 1) await guardEvent(w.guild, OWNER, ev("channelDelete", 1_000 + i));
    config.guard.trustedUserIds = ["555000000000000013"];
    for (let i = 0; i < 9; i += 1) await guardEvent(w.guild, "555000000000000013", ev("channelDelete", 1_000 + i));
    expect(w.dm).not.toHaveBeenCalled();
    config.guard.trustedUserIds = []; config.guard.mode = "alert";
    for (let i = 0; i < 9; i += 1) await guardEvent(w.guild, "555000000000000013", ev("channelDelete", 2_000 + i));
    expect(w.dm).toHaveBeenCalledTimes(1);
    expect(bad.roles.set).not.toHaveBeenCalled();
    expect((await releaseMember(w.guild, "555000000000000013", "x")).ok).toBe(false);
  });

  it("regula celor doi: altcineva aprobă, nu cel care cere", async () => {
    const w = world();
    const input = { guildId: GUILD, actorId: HELPER, type: "ban" as const, targetId: BAD, reason: "spam" };
    expect(await askSecondPerson(w.guild, { ...input, actorId: OWNER })).toBeNull();
    expect(await askSecondPerson(w.guild, { ...input, type: "kick" })).toBeNull();
    expect(await askSecondPerson(w.guild, input)).toContain("așteaptă aprobarea");
    expect(await askSecondPerson(w.guild, input)).toContain("Există deja");
    const id = (w.send.mock.calls[0]![0] as any).components[0].toJSON().components[0].custom_id as string;
    await handleGuardButton(button(w, id, HELPER) as never);
    engine.manualRefusal.mockResolvedValueOnce("n-ai voie");
    await handleGuardButton(button(w, id, BAD) as never);
    expect(engine.executeModerationAction).not.toHaveBeenCalled();
    await Promise.all([handleGuardButton(button(w, id, OWNER) as never), handleGuardButton(button(w, id, OWNER) as never)]);
    expect(engine.executeModerationAction).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: "ban", actorId: HELPER, approvedBy: OWNER }));
  });

  it("reface rolurile, canalele și cine le avea, fără cei din carantină, și nu le reface de două ori", async () => {
    const w = world(); w.role("601000", "Membru", 0n, 5);
    const a = w.member("555000000000000021", ["601000"]); const locked = w.member("555000000000000022", ["601000"]);
    w.channel("701000", "GENERAL", { type: 4 });
    w.channel("702000", "chat", { parentId: "701000", permissionOverwrites: { cache: col(new Map([["601000", { id: "601000", type: 0, allow: { bitfield: 1024n }, deny: { bitfield: 0n } }]])) } });
    const backup = await takeBackup(w.guild, "manual");
    w.guild.roles.cache.delete("601000"); w.guild.channels.cache.delete("701000"); w.guild.channels.cache.delete("702000");
    a.roles.cache.clear(); locked.roles.cache.clear();
    await pool.query("INSERT INTO guard_quarantine (guild_id, user_id, user_name, role_ids) VALUES ($1, $2, 'x', '[]')", [GUILD, locked.id]);
    const diff = (await compareBackup(w.guild, backup))!;
    expect([diff.missingRoles.length, diff.missingChannels.length]).toEqual([1, 2]);
    await startRestore(w.guild, backup, { roleIds: ["601000"], channelIds: ["702000", "701000"] });
    expect(restoreJob(GUILD)).toMatchObject({ running: false, failures: [], restored: ["@Membru", "#GENERAL", "#chat"] });
    const chat = [...w.guild.channels.cache.values()].find((item: any) => item.name === "chat"); const cat = [...w.guild.channels.cache.values()].find((item: any) => item.name === "GENERAL"); const back = [...w.guild.roles.cache.values()].find((item: any) => item.name === "Membru");
    expect(chat.parentId).toBe(cat.id);
    expect(chat.created.permissionOverwrites).toEqual([{ id: back.id, type: 0, allow: 1024n, deny: 0n }]);
    expect(a.roles.cache.has(back.id)).toBe(true); expect(locked.roles.cache.has(back.id)).toBe(false);
    const again = (await compareBackup(w.guild, backup))!;
    expect([again.missingRoles.length, again.missingChannels.length]).toEqual([0, 0]);
    expect((await listBackups(GUILD)).map((item) => item.kind)).toEqual(["înainte de refacere", "manual"]);
  });
});
