import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pool } from "@workspace/db";
import { ensureStaffBoardTable, staffBoardStore } from "../staff-board-store";
import { DEFAULT_STAFF_BOARD } from "../staff-board-core";

const G = "210000000000000001";

describe("staff board store", () => {
  beforeAll(async () => {
    await ensureStaffBoardTable();
    await pool.query("DELETE FROM staff_board_members WHERE guild_id = $1", [G]);
    await pool.query("DELETE FROM bot_state WHERE key = $1", [`${G}:staff_board_config`]);
  });
  afterAll(async () => {
    await pool.query("DELETE FROM staff_board_members WHERE guild_id = $1", [G]);
    await pool.query("DELETE FROM bot_state WHERE key = $1", [`${G}:staff_board_config`]);
  });

  it("stores per-server settings and persistent member timestamps", async () => {
    await staffBoardStore.saveConfig(G, { ...DEFAULT_STAFF_BOARD, enabled: true, title: "Staff Hall" });
    expect((await staffBoardStore.loadConfig(G)).title).toBe("Staff Hall");
    expect(await staffBoardStore.enabledGuilds()).toContain(G);

    const seen = new Date("2026-12-12T10:00:00Z");
    const off = new Date("2026-12-12T10:05:00Z");
    await staffBoardStore.saveRow({ guildId: G, userId: "1", displayName: "Maria", roleId: "9", roleCategory: "mods", status: "offline", lastOnlineAt: seen, lastOfflineAt: off, lastSeenAt: seen, lastActivity: "", updatedAt: off });
    const rows = await staffBoardStore.loadRows(G);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ displayName: "Maria", status: "offline" });
    expect(rows[0]!.lastOfflineAt).toEqual(off);
    await staffBoardStore.deleteRow(G, "1");
    expect(await staffBoardStore.loadRows(G)).toHaveLength(0);
  });
});
