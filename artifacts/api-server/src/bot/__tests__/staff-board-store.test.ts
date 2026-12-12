import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pool } from "@workspace/db";
import { ensureStaffBoardTable, staffBoardStore } from "../staff-board-store";
import { DEFAULT_STAFF_BOARD } from "../staff-board-core";

const G = "210000000000000001";
const G2 = "210000000000000002";

describe("Staff Hall în baza de date", () => {
  beforeAll(async () => {
    await ensureStaffBoardTable();
    await pool.query("DELETE FROM staff_board_members WHERE guild_id = ANY($1)", [[G, G2]]);
    await pool.query("DELETE FROM bot_state WHERE key = ANY($1)", [[`${G}:staff_board_config`, `${G2}:staff_board_config`]]);
  });
  afterAll(async () => {
    await pool.query("DELETE FROM staff_board_members WHERE guild_id = ANY($1)", [[G, G2]]);
    await pool.query("DELETE FROM bot_state WHERE key = ANY($1)", [[`${G}:staff_board_config`, `${G2}:staff_board_config`]]);
  });

  it("setările sunt per server, iar serverele pornite se găsesc la pornirea botului", async () => {
    await staffBoardStore.saveConfig(G, { ...DEFAULT_STAFF_BOARD, enabled: true, title: "Sala A", channelId: "300000000000000001" });
    await staffBoardStore.saveConfig(G2, { ...DEFAULT_STAFF_BOARD, enabled: false, title: "Sala B" });
    expect((await staffBoardStore.loadConfig(G)).title).toBe("Sala A");
    expect((await staffBoardStore.loadConfig(G2)).title).toBe("Sala B");
    const enabled = await staffBoardStore.enabledGuilds();
    expect(enabled).toContain(G);
    expect(enabled).not.toContain(G2);
  });

  it("păstrează timpii între reporniri și șterge membrul care pleacă", async () => {
    const seen = new Date("2026-12-12T10:00:00Z");
    const off = new Date("2026-12-12T10:05:00Z");
    await staffBoardStore.saveRow({ guildId: G, userId: "1", displayName: "Maria", roleId: "9", roleCategory: "mods", status: "offline", lastOnlineAt: seen, lastOfflineAt: off, lastSeenAt: seen, lastActivity: "", updatedAt: off });
    await staffBoardStore.saveRow({ guildId: G, userId: "1", displayName: "Maria D.", roleId: "9", roleCategory: "mods", status: "offline", lastOnlineAt: seen, lastOfflineAt: off, lastSeenAt: seen, lastActivity: "", updatedAt: off });
    const rows = await staffBoardStore.loadRows(G);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ displayName: "Maria D.", status: "offline" });
    expect(rows[0]!.lastOfflineAt).toEqual(off);
    expect(rows[0]!.lastSeenAt).toEqual(seen);
    await staffBoardStore.deleteRow(G, "1");
    expect(await staffBoardStore.loadRows(G)).toHaveLength(0);
  });
});
