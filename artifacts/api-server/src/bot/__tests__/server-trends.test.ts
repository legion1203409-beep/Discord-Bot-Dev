import { beforeAll, describe, expect, it } from "vitest";
import { pool } from "@workspace/db";
import { ensureHourlyMessagesTable, getServerTrends, recordDailyJoin, recordDailyMessage, statsHour } from "../daily-stats";

const GUILD = "990000000000000777";
const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)("trends for the public server page", () => {
  beforeAll(async () => {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS discord_daily_stats (guild_id text NOT NULL, day text NOT NULL, message_count integer NOT NULL DEFAULT 0,
        joins integer NOT NULL DEFAULT 0, leaves integer NOT NULL DEFAULT 0, boosts integer NOT NULL DEFAULT 0, peak_voice integer NOT NULL DEFAULT 0,
        report_message_id text, reported_at timestamptz, updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (guild_id, day));
      CREATE TABLE IF NOT EXISTS discord_daily_channels (guild_id text NOT NULL, day text NOT NULL, channel_id text NOT NULL, channel_name text NOT NULL,
        message_count integer NOT NULL DEFAULT 0, updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (guild_id, day, channel_id));
      CREATE TABLE IF NOT EXISTS discord_daily_users (guild_id text NOT NULL, day text NOT NULL, user_id text NOT NULL, message_count integer NOT NULL DEFAULT 0,
        PRIMARY KEY (guild_id, day, user_id));`);
    await ensureHourlyMessagesTable();
    for (const table of ["discord_daily_stats", "discord_daily_channels", "discord_daily_users", "discord_hourly_messages"]) {
      await pool.query(`DELETE FROM ${table} WHERE guild_id = $1`, [GUILD]);
    }
  });

  it("counts a month of messages, the busy hour, the top channel, active members and arrivals by month", async () => {
    const at = Date.parse("2026-12-18T18:30:00Z");
    await recordDailyMessage(GUILD, "u1", "c1", "general", at);
    await recordDailyMessage(GUILD, "u2", "c1", "general", at);
    await recordDailyMessage(GUILD, "u1", "c2", "memes", at);
    await recordDailyJoin(GUILD, at);
    const trends = await getServerTrends(GUILD, "2026-12-19");
    expect(trends.days).toHaveLength(30);
    expect(trends.days.find((d) => d.day === "2026-12-18")).toMatchObject({ messages: 3, joins: 1 });
    expect(trends.hours).toHaveLength(24);
    expect(trends.hours[statsHour(at)]).toBe(3);
    expect(trends.topChannels[0]).toMatchObject({ channelName: "general", messages: 2 });
    expect(trends.activeMembers).toBe(2);
    expect(trends.months.map((m) => m.month)).toEqual(["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
    expect(trends.months.at(-1)).toMatchObject({ joins: 1 });
  });
});
