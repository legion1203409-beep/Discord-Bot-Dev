import { pool } from "@workspace/db";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ModerationConfigSchema } from "../../moderation/config";

const G = "680000000000000001", STAFF = "680000000000000002", CHAT = "680000000000000003", BAD = "680000000000000005", MOD = "680000000000000008";
const config = ModerationConfigSchema.parse({ messageReports: { channelId: STAFF } });
vi.mock("../config-cache", () => ({ getConfigCached: async () => config }));
vi.mock("../../lib/openai-resilient", () => ({ resilientOpenAI: () => null }));
vi.mock("../moderation/engine", () => ({ executeModerationAction: vi.fn(), manualRefusal: vi.fn() }));
vi.mock("../../moderation/store", () => ({ moderationStore: { writeAudit: async () => undefined, listCases: async () => [] } }));
import { __watch, endExpired, handleWatchedMessage, handleWatchInteraction, plainSign, startWatch, stopWatch, watchedIn } from "../member-watch";

let memberSees = false;
const send = vi.fn(async (_p: any) => undefined);
const channel: any = { id: STAFF, isTextBased: () => true, send, permissionsFor: (who: any) => ({ has: () => (who.id === "bot" ? true : memberSees) }) };
const member = (id: string, staff = false): any => ({ id, displayName: "Rău", displayAvatarURL: () => "https://cdn.discordapp.com/a.png", roles: { cache: new Map() }, permissions: { has: () => staff }, user: { id, bot: false } });
const guild: any = { id: G, channels: { cache: new Map([[STAFF, channel]]) }, members: { me: { id: "bot" }, cache: new Map(), fetch: async (id: string) => member(id, id === MOD) } };
let n = 0;
const say = (content: string, at: number, extra: any = {}, judge = vi.fn(async (): Promise<any> => null)) => handleWatchedMessage({ guild, id: `68${(++n).toString().padStart(16, "0")}`, channelId: CHAT, url: "https://discord.com/channels/1/2/3", content, author: { id: BAD, bot: false }, webhookId: null, attachments: new Map(), mentions: { users: new Map(), everyone: false, ...extra } } as any, { now: at, judge });
const clean = () => pool.query("DELETE FROM bot_state WHERE key LIKE $1", [`member_watch:${G}:%`]).catch(() => undefined);
beforeEach(async () => { await clean(); __watch.cache.clear(); __watch.eyes.clear(); send.mockClear(); memberSees = false; config.messageReports.channelId = STAFF; });
afterAll(clean);

describe("sub observație", () => {
  it("nu pornește pe staff, fără canal sau când membrul vede canalul", async () => {
    await expect(startWatch(guild, MOD, 3, "test", "1")).rejects.toThrow("staff");
    memberSees = true; await expect(startWatch(guild, BAD, 3, "test", MOD)).rejects.toThrow("vede");
    memberSees = false; await expect(startWatch(guild, BAD, 99, "test", MOD)).rejects.toThrow("între 1 și");
    config.messageReports.channelId = null; await expect(startWatch(guild, BAD, 3, "test", MOD)).rejects.toThrow("canal");
  });
  it("tace la mesaje obișnuite și anunță semnele clare, fără potop", async () => {
    const now = Date.now(); await startWatch(guild, BAD, 3, "face reclamă", MOD, now);
    expect(await say("salut, ce faceți?", now)).toBe(false);
    expect(await say("intrați pe discord.gg/abcdef", now)).toBe(true);
    expect(await say("hai pe discord.gg/abcdef", now + 1_000)).toBe(false);
    expect(send).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(send.mock.calls[0]![0].embeds[0].toJSON())).toContain("alt server");
    expect(await say("discord.gg/altul", now + 6 * 60_000)).toBe(true);
    expect(send.mock.calls[1]![0].embeds[0].toJSON().footer.text).toContain("Încă 1 semn");
    __watch.cache.clear();
    expect((await watchedIn(G)).get(BAD)).toMatchObject({ alerts: 2, messages: 4 });
  });
  it("AI-ul citește câte 8 mesaje și arată exact mesajul cu pricina", async () => {
    const now = Date.now(); await startWatch(guild, BAD, 3, "provoacă", MOD, now);
    const judge = vi.fn(async (_reason: string, _lines: any): Promise<any> => ({ why: "Îl provoacă pe Dan.", index: 2 }));
    for (let i = 0; i < 7; i++) expect(await say(`mesajul numărul ${i}`, now + i, {}, judge as any)).toBe(false);
    expect(await say("mesajul numărul 7", now + 8, {}, judge as any)).toBe(true);
    expect(judge).toHaveBeenCalledTimes(1);
    expect(judge.mock.calls[0]![0]).toBe("provoacă");
    expect(send.mock.calls[0]![0].embeds[0].toJSON().description).toContain("mesajul numărul 2");
  });
  it("recunoaște semnele simple", () => {
    const line = { key: "cumparati", channelId: "1" };
    expect(plainSign("cumpărați", 0, false, [])).toBeNull();
    expect(plainSign("cumparati", 0, false, [line, line, line])).toContain("Repetă");
    expect(plainSign("bă, prostule", 1, false, [])).toBeNull();
    expect(plainSign("hei", 6, false, [])).toContain("tag");
  });
  it("oprirea ține: numărătoarea de după nu învie observația", async () => {
    const now = Date.now(); await startWatch(guild, BAD, 3, "test", MOD, now);
    await say("bună", now);
    expect(await stopWatch(G, BAD, MOD)).toMatchObject({ userId: BAD, messages: 1 });
    expect(await say("discord.gg/abcdef", now)).toBe(false);
    __watch.cache.clear(); expect((await watchedIn(G)).size).toBe(0);
  });
  it("se termină singură, cu rezumat", async () => {
    const now = Date.now(); await startWatch(guild, BAD, 1, "test", MOD, now);
    expect(await endExpired(guild, now + 1_000)).toBe(0);
    expect(await endExpired(guild, now + 25 * 3_600_000)).toBe(1);
    expect(send.mock.calls[0]![0].embeds[0].toJSON().title).toContain("s-a terminat");
    expect(await endExpired(guild, now + 26 * 3_600_000)).toBe(0);
  });
  it("butoanele sunt doar pentru staff", async () => {
    await startWatch(guild, BAD, 3, "test", MOD);
    const i: any = { customId: `watch_stop_${BAD}`, guild, guildId: G, user: { id: BAD }, member: { roles: [] }, memberPermissions: { has: () => false }, reply: vi.fn() };
    await handleWatchInteraction(i);
    expect(i.reply.mock.calls[0][0].content).toContain("Doar staff-ul"); expect((await watchedIn(G)).size).toBe(1);
  });
});
