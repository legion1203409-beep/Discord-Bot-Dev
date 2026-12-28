import { pool } from "@workspace/db";
import { ChannelType, Collection, PermissionsBitField } from "discord.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ModerationConfigSchema } from "../../moderation/config";

const kingdomMap = { ...ModerationConfigSchema.parse({}).kingdomMap, homesChannelId: "882000000000000091" };
vi.mock("../config-cache", () => ({ getConfigCached: async () => ({ kingdomMap, permissions: { staffRoleIds: [] } }) }));
import { ensureActivityRanksTable } from "../activity-ranks";
import { ensureBotStateTable } from "../db";
import { bricksOf } from "../home-style";
import { TREASURE_BRICKS, TREASURE_SPOTS, TREASURE_XP, claimTreasure, planFor, setTreasureXp, tickTreasure, treasureFor } from "../treasure";

const G = "882000000000000001", ANA = "882000000000000011", VLAD = "882000000000000012";
const send = vi.fn(async (_: any) => undefined);
const award = vi.fn(async () => undefined);
const channel = { id: "882000000000000091", type: ChannelType.GuildText, name: "chat", isTextBased: () => true, send, permissionsFor: () => new PermissionsBitField(PermissionsBitField.All) };
const guild: any = {
  id: G, client: { user: { id: "1" } }, members: { me: {}, cache: new Collection(), fetch: async () => null }, channels: { cache: new Collection([[channel.id, channel]]) },
  roles: { everyone: { permissionsIn: () => ({ has: () => false }) }, cache: new Collection() },
};
const clean = async () => { await pool.query("DELETE FROM activity_ranks WHERE guild_id = $1", [G]); await pool.query("DELETE FROM bot_state WHERE key LIKE $1", [`%:${G}%`]); };
/** Ora României, iarna. */
const at = (day: string, minute: number) => new Date(Date.parse(`${day}T00:00:00Z`) + (minute - 120) * 60_000);
const plan = (day: string) => planFor(G, day);
const today = "2026-12-10", tomorrow = "2026-12-11";

beforeAll(async () => { await ensureActivityRanksTable(); await ensureBotStateTable(); setTreasureXp(award); });
beforeEach(async () => {
  await clean(); send.mockClear(); award.mockClear(); kingdomMap.treasure = true;
  for (const id of [ANA, VLAD]) await pool.query("INSERT INTO activity_ranks (guild_id, discord_id, total_xp, daily_key, month_key) VALUES ($1, $2, 100, 'd', 'm')", [G, id]);
});
afterAll(clean);

describe("comoara ascunsă", () => {
  it("apare o dată pe zi, la ora ei, cu indiciu și fără să spună locul", async () => {
    const { minute, spot } = plan(today);
    expect(minute).toBeGreaterThanOrEqual(12 * 60);
    expect(minute).toBeLessThan(21 * 60);
    expect(await tickTreasure(guild, at(today, minute - 1))).toBeNull();
    expect(await tickTreasure(guild, at(today, minute))).toBe("opened");
    expect(await tickTreasure(guild, at(today, minute + 1))).toBeNull();
    expect(JSON.stringify(send.mock.calls[0])).toContain(TREASURE_SPOTS[spot][0]);
    expect(JSON.stringify(send.mock.calls[0])).not.toContain(TREASURE_SPOTS[spot][1]);
    expect(await treasureFor(guild)).toEqual({ spot });
  });

  it("dă un singur al doilea indiciu după o oră și se închide a doua zi", async () => {
    const { minute, spot } = plan(today);
    await tickTreasure(guild, at(today, minute));
    expect(await tickTreasure(guild, at(today, minute + 60))).toBe("hinted");
    expect(await tickTreasure(guild, at(today, minute + 90))).toBeNull();
    expect(JSON.stringify(send.mock.calls[1])).toContain(TREASURE_SPOTS[spot][1]);
    expect(await tickTreasure(guild, at(tomorrow, 1))).toBe("closed");
    expect(await treasureFor(guild)).toEqual({ spot: null });
  });

  it("o ia un singur om, chiar dacă apasă doi deodată", async () => {
    const { minute, spot } = plan(today);
    await tickTreasure(guild, at(today, minute));
    const results = await Promise.allSettled([claimTreasure(guild, ANA, spot), claimTreasure(guild, VLAD, spot)]);
    expect(results.filter((item) => item.status === "fulfilled")).toHaveLength(1);
    expect(award).toHaveBeenCalledTimes(1);
    expect(award).toHaveBeenCalledWith(G, expect.any(String), TREASURE_XP, null);
    const bricks = await Promise.all([ANA, VLAD].map(async (id) => (await bricksOf(G, id)).left));
    expect(bricks.sort((a, b) => a - b)).toEqual([0, TREASURE_BRICKS]);
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    expect(await tickTreasure(guild, at(today, minute + 5))).toBeNull();
  });

  it("câștigătorul de ieri o lasă azi altcuiva", async () => {
    await tickTreasure(guild, at(today, plan(today).minute));
    await claimTreasure(guild, ANA, (await treasureFor(guild)).spot);
    expect(await tickTreasure(guild, at(tomorrow, 22 * 60))).toBe("opened");
    const { spot } = await treasureFor(guild);
    expect(spot).not.toBe(plan(today).spot);
    await expect(claimTreasure(guild, ANA, spot)).rejects.toThrow("altcuiva");
    await expect(claimTreasure(guild, VLAD, "alt-loc")).rejects.toMatchObject({ status: 400 });
    await expect(claimTreasure(guild, "882000000000000099", spot)).rejects.toMatchObject({ status: 403 });
    expect(await claimTreasure(guild, VLAD, spot)).toEqual({ xp: TREASURE_XP, bricks: TREASURE_BRICKS });
  });

  it("tace când e oprită din panou", async () => {
    kingdomMap.treasure = false;
    expect(await tickTreasure(guild, at(today, 22 * 60))).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });
});
