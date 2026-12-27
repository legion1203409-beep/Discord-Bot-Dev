import { beforeEach, describe, expect, it, vi } from "vitest";
import { pool } from "@workspace/db";
import { ensureDailyStatsTables } from "../daily-stats";
import { DEFAULT_INVITE_TRACKING_CONFIG, normalizeInviteTrackingConfig, saveInviteTrackingConfig } from "../db";
import { ensureInviteStatsTables } from "../invite-stats";
import { cachedPublicPartners, hiddenPartners, setPartnerHidden, duePartnerMonth, partnerTop, publicPartners, partnerTopEmbed, publishScheduledPartnerTop, sendPartnerTopNow } from "../partner-top";

const GUILD = "999000000000000889";
const CHANNEL = "999000000000000890";
const send = vi.fn(async (_: unknown) => ({ id: "m1" }));
const guild = {
  id: GUILD, members: { me: {} },
  channels: { cache: new Map([[CHANNEL, { isTextBased: () => true, guild: { members: { me: { id: "me" } } }, permissionsFor: () => ({ has: () => true }), send }]]), fetch: async () => null },
};
const client = { guilds: { cache: new Map([[GUILD, guild]]) } };
const join = (user: string, code: string, joined: string, left: string | null = null) =>
  pool.query("INSERT INTO discord_invite_joins (guild_id, user_id, invite_code, joined_at, left_at) VALUES ($1, $2, $3, $4, $5)", [GUILD, user, code, joined, left]);

beforeEach(async () => {
  send.mockClear();
  await ensureInviteStatsTables(); await ensureDailyStatsTables();
  for (const table of ["discord_invite_joins", "discord_invite_links", "discord_daily_users", "discord_invite_reports"]) await pool.query(`DELETE FROM ${table} WHERE guild_id = $1`, [GUILD]);
  await pool.query("INSERT INTO discord_invite_links (guild_id, invite_code, label, is_partner) VALUES ($1, 'a1', 'Domi*nos', true), ($1, 'a2', 'domi*nos', true), ($1, 'b', 'Mare', true), ($1, 't', 'TikTok', false)", [GUILD]);
  await join("1", "a1", "2026-12-10T10:00:00Z"); await join("2", "a2", "2026-12-31T20:00:00Z");
  for (const user of ["3", "4", "5"]) await join(user, "b", "2026-12-10T10:00:00Z", user === "5" ? "2026-12-12T10:00:00Z" : null);
  await join("6", "t", "2026-12-10T10:00:00Z"); await join("7", "a1", "2026-12-31T22:30:00Z");
  await pool.query("INSERT INTO discord_daily_users (guild_id, day, user_id, message_count) VALUES ($1, '2026-12-11', '1', 4), ($1, '2026-12-11', '6', 90)", [GUILD]);
});

describe("topul partenerilor", () => {
  it("pune întâi pe cine aduce oameni care scriu și adună linkurile aceluiași server", async () => {
    // Ora României: 31 decembrie 22:30 UTC e deja ianuarie.
    const rows = await partnerTop(GUILD, "2026-12-01", "2026-12-31");
    expect(rows.map((row) => ({ ...row, name: row.name.toLowerCase() }))).toEqual([
      { name: "domi*nos", joined: 2, here: 2, wrote: 1, messages: 4 }, { name: "mare", joined: 3, here: 2, wrote: 0, messages: 0 },
    ]);
    const text = partnerTopEmbed(rows, "Decembrie 2026").toJSON().description!;
    expect(text).toContain("omi\\*nos");
    expect(text).toContain("2 membri noi · 2 sunt încă aici · unul a scris");
  });

  it("pe site arată topul și restul partenerilor, fără linkurile care nu-s de partener", async () => {
    await pool.query("INSERT INTO bot_state (key, value, updated_at) VALUES ('ticket_progress:889901:1', $1, now()), ('ticket_progress:889902:1', $2, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
      [JSON.stringify({ alliancePosted: true, answers: { server_name: "MARE" } }), JSON.stringify({ alliancePosted: true, answers: { server_name: "ZZ Nou" } })]);
    const shown = await publicPartners(GUILD, Date.parse("2026-12-31T21:00:00Z"));
    await pool.query("DELETE FROM bot_state WHERE key LIKE 'ticket_progress:88990%'");
    expect(shown.top.map((row) => row.name.toLowerCase())).toEqual(["domi*nos", "mare"]);
    expect(shown.top[0]).toEqual({ name: expect.any(String), joined: 2, here: 2, wrote: 1 });
    expect(shown.others).toContain("ZZ Nou");
    expect(shown.others).not.toContain("MARE");
  });

  it("scoate de pe site doar partenerul ascuns și îl pune la loc", async () => {
    const seen = async () => { const { top, others } = await cachedPublicPartners(GUILD); return [...top.map((row) => row.name), ...others].map((name) => name.toLowerCase()); };
    const before = await seen();
    const target = before[0]!;
    await setPartnerHidden(GUILD, ` ${target.toUpperCase()} `, true);
    expect(await seen()).toEqual(before.filter((name) => name !== target));
    await setPartnerHidden(GUILD, "ZZ Nou", true);
    expect(await seen()).not.toContain("zz nou");
    await setPartnerHidden(GUILD, target, false); await setPartnerHidden(GUILD, "zz nou", false);
    expect(await hiddenPartners(GUILD)).toEqual([]);
    expect(await seen()).toEqual(before);
  });

  it("știe când e vremea: 1–3 ale lunii, pe 1 după prânz", () => {
    expect(duePartnerMonth(Date.parse("2027-01-01T08:00:00Z"))).toBeNull();
    expect(duePartnerMonth(Date.parse("2027-01-01T11:00:00Z"))).toEqual({ key: "partners:2026-12", fromDay: "2026-12-01", toDay: "2026-12-31", period: "Decembrie 2026" });
    expect(duePartnerMonth(Date.parse("2027-01-03T01:00:00Z"))?.key).toBe("partners:2026-12");
    expect(duePartnerMonth(Date.parse("2027-01-04T11:00:00Z"))).toBeNull();
  });

  it("postează luna o singură dată, cu podium și fără tag", async () => {
    const now = Date.parse("2027-01-01T11:00:00Z");
    await saveInviteTrackingConfig(GUILD, { ...DEFAULT_INVITE_TRACKING_CONFIG, enabled: true });
    expect(await publishScheduledPartnerTop(client as never, GUILD, now)).toBe(false);
    await saveInviteTrackingConfig(GUILD, { ...DEFAULT_INVITE_TRACKING_CONFIG, enabled: true, partnerReportChannelId: CHANNEL });
    const results = await Promise.all([publishScheduledPartnerTop(client as never, GUILD, now), publishScheduledPartnerTop(client as never, GUILD, now)]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await publishScheduledPartnerTop(client as never, GUILD, now)).toBe(false);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![0]).toMatchObject({ allowedMentions: { parse: [] }, files: [{ name: "podium.gif" }] });
  }, 30_000);

  it("nu trimite un top gol și ține canalul doar dacă e valid", async () => {
    expect(await sendPartnerTopNow(guild as never, CHANNEL, Date.parse("2028-01-01T11:00:00Z"))).toBeNull();
    expect(send).not.toHaveBeenCalled();
    expect(normalizeInviteTrackingConfig({ partnerReportChannelId: "abc" })).toEqual(DEFAULT_INVITE_TRACKING_CONFIG);
  });
});
