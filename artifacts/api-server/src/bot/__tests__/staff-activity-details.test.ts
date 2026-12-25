import { beforeAll, describe, expect, it } from "vitest";
import { pool } from "@workspace/db";
import { ensureDailyStatsTables, ensureMemberActivityTable, recordDailyMessage, recordDailyVoiceMinutes } from "../daily-stats";
import { lastSeen, newest, staffDetailsFor } from "../staff-activity-details";

const GUILD = "999000000000000654";
const now = new Date("2026-12-25T12:00:00Z");
const member = (id: string, extra = {}) => ({ id, joinedAt: new Date("2026-01-02T10:00:00Z"), presence: null, voice: { channel: null }, ...extra });
const guild = { id: GUILD, channels: { cache: new Map([["c1", { name: "general" }]]) } };

describe("detaliile staffului", () => {
  beforeAll(async () => {
    await ensureDailyStatsTables();
    await ensureMemberActivityTable();
    for (const table of ["discord_daily_users", "discord_daily_voice", "discord_member_activity"]) await pool.query(`DELETE FROM ${table} WHERE guild_id = $1`, [GUILD]);
  });

  it("ține minte ultimul mesaj și ultima dată pe voice, fără să dea înapoi", async () => {
    await recordDailyMessage(GUILD, "50001", "c1", "general", Date.parse("2026-12-24T19:40:00Z"), "m9");
    await recordDailyMessage(GUILD, "50001", "c2", "altul", Date.parse("2026-12-24T18:00:00Z"), "m8");
    await recordDailyMessage(GUILD, "50001", "c1", "general", Date.parse("2026-12-15T18:00:00Z"), "m1");
    await recordDailyVoiceMinutes(GUILD, ["50001"], Date.parse("2026-12-25T09:00:00Z"));
    // Activitate dinainte de tabelul nou: se știe doar ziua.
    await pool.query("INSERT INTO discord_daily_users (guild_id, day, user_id, message_count) VALUES ($1, '2026-10-03', '50002', 4)", [GUILD]);

    const details = await staffDetailsFor(guild as never, [member("50001", { presence: { status: "online" } }), member("50002"), member("50003")] as never, now);
    const active = details.get("50001")!;
    expect(active.lastMessage).toMatchObject({ at: "2026-12-24T19:40:00.000Z", channelName: "general", url: `https://discord.com/channels/${GUILD}/c1/m9` });
    expect(active.lastActive).toMatchObject({ kind: "voice", at: "2026-12-25T09:00:00.000Z" });
    expect(active.days).toHaveLength(8);
    expect(active.days[6]).toEqual({ day: "2026-12-24", messages: 2, voiceMinutes: 0 });
    expect(active.today).toEqual({ messages: 0, voiceMinutes: 1, actions: 0, thanks: 0 });
    expect(active.previous.messages).toBe(1);
    expect(active.month).toMatchObject({ messages: 3, voiceMinutes: 1, activeDays: 3 });
    expect(active.presence).toBe("online");
    expect(details.get("50002")!.lastActive).toEqual({ at: null, day: "2026-10-03", kind: "message" });
    expect(details.get("50002")!.presence).toBe("offline");
    expect(details.get("50003")!.lastActive).toEqual({ at: null, day: null, kind: null });
  });

  it("alege momentul cel mai nou", () => {
    expect(lastSeen(new Date("2026-12-20T10:00:00Z"), "2026-12-22")).toEqual({ at: null, day: "2026-12-22" });
    expect(newest([{ at: null, day: "2026-12-22", kind: "message" }, { at: "2026-12-22T08:00:00.000Z", day: "2026-12-22", kind: "action" }]).kind).toBe("action");
  });
});
