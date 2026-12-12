import { describe, expect, it, vi } from "vitest";

vi.mock("@workspace/db", () => ({ pool: { query: vi.fn(), connect: vi.fn() } }));
vi.mock("../db", () => ({ ensureBotStateTable: vi.fn() }));
vi.mock("../../lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));

const { activityRoleAt, extrasLines, nextActivityRole } = await import("../activity-flair");

const auto = { roleRewards: null };
const custom = { roleRewards: [{ level: 3, roleId: "111111111111111111" }, { level: 15, roleId: "222222222222222222" }] };
const extras = { place: 2, monthlyXp: 1_250, streak: 12, bestStreak: 20, streakMaxDays: 0 };

describe("upgrade-ul pentru nivel nou și /rank", () => {
  it("găsește rolul de la nivelul atins și următorul rol (roluri automate)", () => {
    expect(activityRoleAt(auto, 10)?.roleName).toBe("Oracolul · Rang Activitate 10");
    expect(activityRoleAt(auto, 11)).toBeNull();
    expect(nextActivityRole(auto, 10)?.level).toBe(20);
    expect(nextActivityRole(auto, 100)).toBeNull();
  });

  it("folosește rolurile alese în site", () => {
    expect(activityRoleAt(custom, 3)?.roleId).toBe("111111111111111111");
    expect(nextActivityRole(custom, 3)).toMatchObject({ level: 15, roleId: "222222222222222222" });
  });

  it("scrie locul lunii, streak-ul și următorul rol", () => {
    const lines = extrasLines(custom, 5, extras);
    expect(lines[0]).toContain("Locul #2");
    expect(lines[1]).toContain("12 zile la rând");
    expect(lines[1]).toContain("record 20");
    expect(lines[2]).toContain("<@&222222222222222222>");
    expect(extrasLines(auto, 100, { ...extras, place: null, streak: 0 })).toEqual(["👑 Toate rolurile de nivel sunt câștigate."]);
  });
});
