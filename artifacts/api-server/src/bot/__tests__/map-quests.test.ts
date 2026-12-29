import { pool } from "@workspace/db";
import { Collection } from "discord.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ModerationConfigSchema } from "../../moderation/config";

const G = "883000000000000001", ANA = "883000000000000011", VLAD = "883000000000000012";
const kingdomMap = ModerationConfigSchema.parse({}).kingdomMap;
vi.mock("../config-cache", () => ({ getConfigCached: async () => ({ kingdomMap, permissions: { staffRoleIds: [] } }) }));
vi.mock("../license-core", async (original) => ({ ...await original<object>(), MAIN_GUILD_ID: "883000000000000001" }));
import { ensureActivityRanksTable } from "../activity-ranks";
import { ensureBotStateTable } from "../db";
import { bricksOf } from "../home-style";
import { MIN_FLIGHT_MS, QUEST_BRICKS, QUEST_XP, finishQuest, publicQuests } from "../map-quests";
import { setTreasureXp } from "../treasure";

const award = vi.fn(async () => undefined);
const guild: any = { id: G, members: { cache: new Collection([[ANA, { displayName: "  Ana   Maria " }], [VLAD, { displayName: "Vlad" }]]), fetch: async () => null } };
const clean = async () => { await pool.query("DELETE FROM activity_ranks WHERE guild_id = $1", [G]); await pool.query("DELETE FROM bot_state WHERE key LIKE $1", [`%:${G}%`]); };
const record = async () => (await publicQuests(G))!.record;

beforeAll(async () => { await ensureActivityRanksTable(); await ensureBotStateTable(); setTreasureXp(award); });
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-29T12:00:00Z") });
  await clean(); award.mockClear(); kingdomMap.quests = true;
  for (const id of [ANA, VLAD]) await pool.query("INSERT INTO activity_ranks (guild_id, discord_id, total_xp, daily_key, month_key) VALUES ($1, $2, 100, 'd', 'm')", [G, id]);
});
afterAll(async () => { vi.useRealTimers(); await clean(); });

describe("jocurile de pe hartă", () => {
  it("dă premiul o dată pe zi pentru fiecare joc, chiar dacă se trimite de două ori deodată", async () => {
    const both = await Promise.all([finishQuest(guild, ANA, { kind: "scantei" }), finishQuest(guild, ANA, { kind: "scantei" })]);
    expect(both.map((item) => item.xp).sort((a, b) => a - b)).toEqual([0, QUEST_XP]);
    expect(await finishQuest(guild, ANA, { kind: "zbor", ms: 31_000 })).toEqual({ xp: QUEST_XP, bricks: QUEST_BRICKS, best: 31_000, record: true });
    expect(award).toHaveBeenCalledTimes(2);
    expect(award).toHaveBeenCalledWith(G, ANA, QUEST_XP, expect.anything());
    expect((await bricksOf(G, ANA)).left).toBe(2 * QUEST_BRICKS);
    vi.setSystemTime(new Date("2026-12-29T22:30:00Z"));
    expect((await finishQuest(guild, ANA, { kind: "scantei" })).xp).toBe(QUEST_XP);
  });

  it("ține cel mai rapid zbor al zilei", async () => {
    await finishQuest(guild, ANA, { kind: "zbor", ms: 31_000.4 });
    expect(await record()).toEqual({ name: "Ana Maria", ms: 31_000 });
    expect(await finishQuest(guild, VLAD, { kind: "zbor", ms: 35_000 })).toMatchObject({ best: 35_000, record: false });
    expect(await finishQuest(guild, VLAD, { kind: "zbor", ms: 28_000 })).toEqual({ xp: 0, bricks: 0, best: 28_000, record: true });
    expect(await finishQuest(guild, VLAD, { kind: "zbor", ms: 29_000 })).toMatchObject({ best: 28_000, record: false });
    expect(await record()).toEqual({ name: "Vlad", ms: 28_000 });
    await pool.query("INSERT INTO bot_state (key, value) VALUES ($1, '1')", [`home_hidden:${G}:${VLAD}`]);
    expect(await record()).toEqual({ name: "Un membru", ms: 28_000 });
    vi.setSystemTime(new Date("2026-12-30T08:00:00Z"));
    expect(await record()).toBeNull();
  });

  it("nu primește rezultate stricate, oameni din afară sau premii oprite", async () => {
    for (const bad of [null, {}, { kind: "altceva" }, { kind: "zbor" }, { kind: "zbor", ms: MIN_FLIGHT_MS - 1 }, { kind: "zbor", ms: "20000" }, { kind: "zbor", ms: 1e9 }]) await expect(finishQuest(guild, ANA, bad)).rejects.toMatchObject({ status: 400 });
    await expect(finishQuest(guild, "883000000000000099", { kind: "scantei" })).rejects.toMatchObject({ status: 403 });
    kingdomMap.quests = false;
    await expect(finishQuest(guild, ANA, { kind: "scantei" })).rejects.toMatchObject({ status: 403 });
    expect(award).not.toHaveBeenCalled();
    expect(await publicQuests("123")).toBeNull();
  });
});
