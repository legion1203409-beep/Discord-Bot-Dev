import { describe, expect, it } from "vitest";
import { dailyReward, dailyXpProblem } from "./daily-xp";

const ok = { enabled: true, channelId: "1382042144717410385", baseXp: 50, cooldownHours: 24, streakEnabled: true, streakBonusXp: 10, streakMaxDays: 0, title: "Daily XP Reward", description: "Revendică", color: "#e2b467", messagesRequired: 50, announceStreaks: true, announceChannelId: "" };

describe("Daily XP în site", () => {
  it("calculează recompensa cu bonusul de streak, fără limită sau cu plafon", () => {
    expect([1, 2, 7, 30].map((d) => dailyReward(ok, d))).toEqual([50, 60, 110, 340]);
    expect(dailyReward({ ...ok, streakMaxDays: 7 }, 30)).toBe(110);
    expect(dailyReward({ ...ok, streakEnabled: false }, 5)).toBe(50);
  });

  it("explică clar setările greșite", () => {
    expect(dailyXpProblem(ok)).toBe("");
    expect(dailyXpProblem({ ...ok, channelId: "" })).toContain("Alege canalul");
    expect(dailyXpProblem({ ...ok, enabled: false, channelId: "" })).toBe("");
    expect(dailyXpProblem({ ...ok, baseXp: Number.NaN })).toContain("Recompensa");
    expect(dailyXpProblem({ ...ok, cooldownHours: 0 })).toContain("Cooldown");
    expect(dailyXpProblem({ ...ok, messagesRequired: -1 })).toContain("Mesajele necesare");
  });
});
