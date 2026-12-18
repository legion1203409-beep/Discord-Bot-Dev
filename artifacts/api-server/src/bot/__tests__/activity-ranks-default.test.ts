import { describe, expect, it } from "vitest";

describe.skipIf(!process.env.DATABASE_URL)("activity ranks default", () => {
  it("is off on servers that never saved settings, except the main server", async () => {
    const { getActivityRankConfig, saveActivityRankConfig } = await import("../activity-ranks");
    const { pool } = await import("@workspace/db");
    const other = "999000000000000888";
    await pool.query("DELETE FROM bot_state WHERE key LIKE $1", [`${other}:%`]).catch(() => undefined);
    expect((await getActivityRankConfig(other)).enabled).toBe(false);
    expect((await getActivityRankConfig("1382035307607883816")).enabled).toBe(true);
    const saved = await saveActivityRankConfig(other, { ...(await getActivityRankConfig(other)), enabled: true });
    expect(saved.enabled).toBe(true);
    expect((await getActivityRankConfig(other)).enabled).toBe(true);
    await pool.query("DELETE FROM bot_state WHERE key LIKE $1", [`${other}:%`]);
  });
});
