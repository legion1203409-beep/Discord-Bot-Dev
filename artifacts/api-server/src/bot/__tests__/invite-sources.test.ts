import { beforeEach, describe, expect, it, vi } from "vitest";
import { pool } from "@workspace/db";
import { ensureDailyStatsTables } from "../daily-stats";
import { ensureBotStateTable } from "../db";
import { buildInviteJoinLogEmbed, ensureInviteStatsTables } from "../invite-stats";
import { createNamedInvite, getInviteSources, inviteLabels, labelInvite, partnerServerNames, recentInvitePeople, reconcileLeavers, recordInviteJoins, recordInviteLeave } from "../invite-sources";

const GUILD = "999000000000000888";
const now = new Date("2026-12-25T12:00:00Z");
const member = (id: string, joined: string, bot = false) => ({ id, displayName: `Om ${id}`, user: { bot }, joinedTimestamp: Date.parse(joined) });
const guild = (present: string[]) => ({ id: GUILD, members: { cache: new Map(present.map((id) => [id, {}])), fetch: vi.fn(async () => new Map(present.map((id) => [id, {}]))) } });

beforeEach(async () => {
  await ensureInviteStatsTables(); await ensureDailyStatsTables();
  for (const table of ["discord_invite_joins", "discord_invite_links", "discord_daily_users"]) await pool.query(`DELETE FROM ${table} WHERE guild_id = $1`, [GUILD]);
  await pool.query("INSERT INTO discord_invite_links (guild_id, invite_code, inviter_id, inviter_name) VALUES ($1, 'aaa', '11', 'Ana'), ($1, 'bbb', '12', 'Bogdan')", [GUILD]);
});

describe("de unde vin membrii", () => {
  it("numără cine a rămas 7 zile și cine a scris, pe fiecare link", async () => {
    const all = guild(["1", "2", "3", "4"]);
    await recordInviteJoins(all as never, [member("1", "2026-12-10T10:00:00Z"), member("2", "2026-12-10T10:00:00Z"), member("3", "2026-12-24T10:00:00Z"), member("9", "2026-12-10T10:00:00Z", true)] as never, ["aaa", "aaa", "aaa", "aaa"]);
    await recordInviteJoins(all as never, [member("4", "2026-12-12T10:00:00Z")] as never, []);
    await recordInviteJoins(all as never, [member("1", "2026-12-10T10:00:00Z")] as never, [null]);
    await recordInviteLeave(GUILD, "2", new Date("2026-12-11T10:00:00Z"));
    // Mesajele dinainte de intrare nu se pun.
    await pool.query("INSERT INTO discord_daily_users (guild_id, day, user_id, message_count) VALUES ($1, '2026-12-01', '2', 50), ($1, '2026-12-11', '1', 7), ($1, '2026-12-12', '1', 3)", [GUILD]);
    expect(await labelInvite(GUILD, "aaa", " Partener X ")).toBe(true);
    expect(await labelInvite(GUILD, "nimic", "x")).toBe(false);

    const { rows, since } = await getInviteSources(GUILD, "30", now);
    expect(since).toBe("2026-12-10T10:00:00.000Z");
    expect(rows).toEqual([
      { code: "aaa", label: "Partener X", inviterId: "11", inviterName: "Ana", active: true, partner: true, joined: 3, here: 2, mature: 2, kept: 1, wrote: 1, messages: 10 },
      { code: null, label: null, inviterId: null, inviterName: null, active: false, partner: false, joined: 1, here: 1, mature: 1, kept: 1, wrote: 0, messages: 0 },
    ]);
    const people = await recentInvitePeople(GUILD);
    expect(people).toHaveLength(4);
    expect(people.slice(0, 2).map((item) => item.userId)).toEqual(["3", "4"]);
    expect(people.find((item) => item.userId === "1")).toMatchObject({ name: "Om 1", label: "Partener X", inviterName: "Ana", leftAt: null, messages: 10 });
    expect(people.find((item) => item.userId === "2")!.leftAt).toBe("2026-12-11T10:00:00.000Z");
    expect(await inviteLabels(GUILD, ["aaa", null, "bbb"])).toEqual(new Map([["aaa", "Partener X"]]));
    expect((await getInviteSources(GUILD, "7", now)).rows[0]).toMatchObject({ code: "aaa", joined: 1, mature: 0 });
  });

  it("cine reintră se numără o dată, iar cine a ieșit imediat apare plecat", async () => {
    await recordInviteJoins(guild(["1"]) as never, [member("1", "2026-12-10T10:00:00Z"), member("2", "2026-12-10T10:00:00Z")] as never, ["aaa", "aaa"]);
    await recordInviteLeave(GUILD, "1", new Date("2026-12-11T10:00:00Z"));
    await recordInviteJoins(guild(["1"]) as never, [member("1", "2026-12-20T10:00:00Z")] as never, ["bbb"]);
    const { rows } = await getInviteSources(GUILD, "all", now);
    expect(rows.map((row) => [row.code, row.joined, row.here])).toEqual([["bbb", 1, 1], ["aaa", 1, 0]]);
  });

  it("găsește plecările cât botul era oprit, dar nu ghicește fără lista de membri", async () => {
    await recordInviteJoins(guild(["1", "2"]) as never, [member("1", "2026-12-10T10:00:00Z"), member("2", "2026-12-10T10:00:00Z")] as never, ["aaa", "aaa"]);
    const broken = guild(["1"]); broken.members.fetch = vi.fn(async () => { throw new Error("timeout"); });
    await reconcileLeavers(broken as never, now.getTime());
    expect((await getInviteSources(GUILD, "all", now)).rows[0]!.here).toBe(2);
    await reconcileLeavers(guild(["1"]) as never, now.getTime() + 11 * 60_000);
    expect((await getInviteSources(GUILD, "all", now)).rows[0]!.here).toBe(1);
  });

  it("propune doar serverele cu alianța publicată și scrie serverul în jurnal", async () => {
    await ensureBotStateTable();
    const put = (key: string, value: object) => pool.query("INSERT INTO bot_state (key, value, updated_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [key, JSON.stringify(value)]);
    await put("ticket_progress:888801:1", { alliancePosted: true, answers: { server_name: " ZZ Partener " } });
    await put("ticket_progress:888802:1", { answers: { server_name: "ZZ Refuzat" } });
    const names = await partnerServerNames();
    await pool.query("DELETE FROM bot_state WHERE key LIKE 'ticket_progress:88880%'");
    expect(names).toContain("ZZ Partener");
    expect(names).not.toContain("ZZ Refuzat");
    const embed = buildInviteJoinLogEmbed("S", { memberId: "1", inviteCode: "aaa", inviterId: "2", inviterName: "Ana", attributionAmbiguous: false, source: "ZZ Partener" }).toJSON();
    expect(embed.fields!.at(-1)).toMatchObject({ name: "🌍 Vine de la", value: "ZZ Partener" });
  });

  it("linkul nou apare cu numele lui înainte să intre cineva", async () => {
    const create = vi.fn(async (..._args: unknown[]) => ({ code: "nou123", guild: { id: GUILD }, inviter: { id: "5", username: "Oracol" } }));
    expect(await createNamedInvite({ id: GUILD, invites: { create } } as never, "77", "TikTok")).toEqual({ code: "nou123", url: "https://discord.gg/nou123" });
    expect(create.mock.calls[0]![1]).toMatchObject({ maxAge: 0, maxUses: 0, unique: true });
    expect((await getInviteSources(GUILD, "30", now)).rows).toMatchObject([{ code: "nou123", label: "TikTok", joined: 0 }]);
  });
});
