import { EventEmitter } from "node:events";
import { Events, MessageType, PermissionsBitField } from "discord.js";
import { pool } from "@workspace/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const settings = { welcomeEnabled: true, leaveEnabled: true, channelId: "81", style: "normal", customStyle: "", cards: true, boostEnabled: true, boostChannelId: "" };
vi.mock("../gameplay-store", () => ({ getGameplayConfig: () => ({ memberMessages: settings }) }));
import { ensureInviteStatsTables } from "../invite-stats";
import { inviterOf, nextBoostGoal, registerBoostThanks, sendAiMemberMessage, sendBoostThanks, stayedFor } from "../member-messages";

const GUILD = "member-cards";
const send = vi.fn(async (_: any) => ({}));
let next = 0;
function person(attach = true): any {
  const guild: any = { id: GUILD, name: "Regatul", memberCount: 1061, premiumSubscriptionCount: 9, members: { me: {}, cache: new Map([["inv", { displayName: "Deea" }]]) } };
  const channel = { guild, isTextBased: () => true, send, permissionsFor: () => new PermissionsBitField(attach ? PermissionsBitField.All : 0n) };
  guild.channels = { fetch: async () => channel };
  return { id: `m${++next}`, user: { bot: false }, guild, displayName: "Ana", joinedTimestamp: Date.now() - 40 * 86_400_000 };
}
const joined = (id: string, code: string) => pool.query("INSERT INTO discord_invite_joins (guild_id, user_id, invite_code, joined_at) VALUES ($1, $2, $3, now())", [GUILD, id, code]);
const clean = async () => { for (const table of ["discord_invite_joins", "discord_invite_links"]) await pool.query(`DELETE FROM ${table} WHERE guild_id = $1`, [GUILD]); };

beforeAll(async () => {
  await ensureInviteStatsTables(); await clean();
  await pool.query("INSERT INTO discord_invite_links (guild_id, invite_code, inviter_id, inviter_name, label) VALUES ($1, 'a', 'inv', 'deea_x', NULL), ($1, 'b', 'inv', 'deea_x', 'Flash Market')", [GUILD]);
});
afterAll(clean);
beforeEach(() => { send.mockClear(); settings.cards = true; settings.boostEnabled = true; delete process.env.OPENAI_API_KEY; });

describe("cardurile membrilor", () => {
  it("spune cine l-a invitat sau linkul cu nume", async () => {
    const [ana, bob, cris] = [person(), person(), person()];
    await joined(ana.id, "a"); await joined(bob.id, "b");
    expect(await inviterOf(ana, 1)).toBe("Invitat de Deea");
    expect(await inviterOf(bob, 1)).toBe("A venit prin Flash Market");
    expect(await inviterOf(cris, 1)).toBeNull();
  });

  it("pune cardul sub mesajul de bun venit, dar trimite și fără el", async () => {
    const ana = person(); await joined(ana.id, "a");
    const edit = vi.fn(async (_payload: { files: Array<{ name: string }> }) => ({}));
    send.mockResolvedValueOnce({ edit } as never);
    await sendAiMemberMessage(ana, "welcome");
    expect(send.mock.calls[0]![0].files).toBeUndefined();
    await vi.waitFor(() => expect(edit.mock.calls[0]?.[0].files[0]!.name).toBe("welcome.gif"), 15_000);
    await sendAiMemberMessage(person(false), "welcome");
    settings.cards = false;
    await sendAiMemberMessage(person(), "welcome");
    expect(send.mock.calls.slice(1).map(([message]) => message.files)).toEqual([undefined, undefined]);
  }, 20_000);

  it("mulțumește o singură dată pentru același boost", async () => {
    const ana = person();
    expect(await Promise.all([sendBoostThanks(ana, 100_000, 0), sendBoostThanks(ana, 100_500, 0)])).toEqual([true, false]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![0]).toMatchObject({ files: [{ name: "boost.gif" }], allowedMentions: { users: [ana.id] } });
    settings.boostEnabled = false;
    expect(await sendBoostThanks(person(), 100_000, 0)).toBe(false);
  }, 20_000);

  it("ascultă mesajul Discord și primul boost, nu orice schimbare", async () => {
    settings.cards = false;
    vi.useFakeTimers();
    const client = new EventEmitter(); registerBoostThanks(client as never);
    client.emit(Events.MessageCreate, { type: MessageType.Default, member: person() });
    client.emit(Events.GuildMemberUpdate, { premiumSince: new Date() }, { ...person(), premiumSince: new Date() });
    client.emit(Events.GuildMemberUpdate, { partial: true, premiumSince: null }, { ...person(), premiumSince: new Date() });
    client.emit(Events.MessageCreate, { type: MessageType.GuildBoost, member: person() });
    client.emit(Events.GuildMemberUpdate, { premiumSince: null }, { ...person(), premiumSince: new Date() });
    await vi.advanceTimersByTimeAsync(4_000);
    vi.useRealTimers();
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("socotește nivelul și timpul petrecut", () => {
    expect([0, 1, 2, 13, 14, 40].map(nextBoostGoal)).toEqual([{ tier: 0, next: 2 }, { tier: 0, next: 2 }, { tier: 1, next: 7 }, { tier: 2, next: 14 }, { tier: 3, next: null }, { tier: 3, next: null }]);
    const now = Date.now(), day = 86_400_000;
    expect([400 * day, 65 * day, 25 * day, day, 3_600_000, 5].map((ago) => stayedFor(now - ago, now))).toEqual(["un an", "2 luni", "25 de zile", "o zi", "o oră", "mai puțin de o oră"]);
    expect(stayedFor(null)).toBeNull();
  });
});
