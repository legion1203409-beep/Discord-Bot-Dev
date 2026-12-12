import { describe, expect, it } from "vitest";
import {
  DEFAULT_STAFF_BOARD, applyPresence, buildBoardView, classifyMember, durationRo, normalizeStaffBoardConfig,
  offlineLabel, presenceChanged, suggestRoles, type BoardMemberInput, type PresenceStatus, type StaffBoardConfig,
} from "../staff-board-core";

const OWNER = "100000000000000001";
const MOD = "100000000000000003";
const HELPER = "100000000000000005";
const t0 = new Date("2026-12-12T12:00:00Z");
const config = (over: Partial<StaffBoardConfig> = {}) => normalizeStaffBoardConfig({
  ...DEFAULT_STAFF_BOARD, enabled: true,
  categories: DEFAULT_STAFF_BOARD.categories.map((c) => ({ ...c, roleIds: c.id === "owners" ? [OWNER] : c.id === "mods" ? [MOD] : c.id === "helpers" ? [HELPER] : [] })),
  ...over,
});
const member = (id: string, roles: string[], status: PresenceStatus, row: BoardMemberInput["row"] = null): BoardMemberInput => ({
  userId: id, displayName: id, avatarUrl: null, roleIds: roles, roleNames: { [OWNER]: "Owner", [MOD]: "Moderator", [HELPER]: "Helper" }, status, row,
});

describe("Staff Hall core", () => {
  it("normalizes bad input and places a member in the first matching visible category", () => {
    const c = config();
    expect(normalizeStaffBoardConfig({ refreshSeconds: 1 }).refreshSeconds).toBe(30);
    expect(classifyMember([MOD, OWNER], c)).toEqual({ categoryId: "owners", roleId: OWNER });
    c.categories = c.categories.map((category) => category.id === "owners" ? { ...category, hidden: true } : category);
    expect(classifyMember([OWNER, MOD], c)?.categoryId).toBe("mods");
  });

  it("suggests matching roles only for an unconfigured board", () => {
    const suggested = suggestRoles(normalizeStaffBoardConfig({}), [
      { id: OWNER, name: "Owner" }, { id: MOD, name: "Moderator" }, { id: HELPER, name: "Helper" },
    ]);
    expect(suggested.categories.find((c) => c.id === "owners")?.roleIds).toEqual([OWNER]);
    expect(suggested.categories.find((c) => c.id === "mods")?.roleIds).toEqual([MOD]);
    expect(suggestRoles(config(), [{ id: "x", name: "Owner" }])).toEqual(config());
  });

  it("tracks online-to-offline time and does not invent a departure time", () => {
    const base = { guildId: "g", userId: "u", displayName: "Alex", roleId: MOD, roleCategory: "mods", activity: "" };
    const online = applyPresence(null, { ...base, status: "online" }, t0);
    const offline = applyPresence(online, { ...base, status: "offline" }, new Date(+t0 + 60_000));
    expect(offline.lastOfflineAt).toEqual(new Date(+t0 + 60_000));
    expect(offline.lastSeenAt).toEqual(t0);
    expect(applyPresence(null, { ...base, status: "offline" }, t0).lastOfflineAt).toBeNull();
    expect(presenceChanged(online, applyPresence(online, { ...base, status: "online" }, new Date(+t0 + 60_000)))).toBe(false);
  });

  it("builds ordered public-safe totals and Romanian time labels", () => {
    const view = buildBoardView(config(), [member("z", [MOD], "offline"), member("a", [MOD], "online"), member("b", [OWNER, MOD], "dnd")], t0);
    expect(view.totals).toMatchObject({ present: 2, all: 3, online: 1, dnd: 1, offline: 1 });
    expect(view.categories.map((c) => c.id)).toEqual(["owners", "mods"]);
    expect(durationRo(30_000)).toBeNull();
    expect(offlineLabel(t0, new Date(+t0 + 25 * 60_000))).toBe("Offline de 25 de minute");
  });
});
