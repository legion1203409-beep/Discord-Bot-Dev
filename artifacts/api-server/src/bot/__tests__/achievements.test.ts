import { describe, expect, it } from "vitest";
import {
  ACHIEVEMENTS, EMPTY_STATS, achievementById, achievementProgress, earnedAchievements,
  newAchievements, nextAchievement, rolesForAchievements, type AchievementStats,
} from "../achievements-core";
import { buildAchievementsEmbed, groupLines, progressBar } from "../achievements-command";

const stats = (patch: Partial<AchievementStats> = {}): AchievementStats => ({ ...EMPTY_STATS, ...patch });

describe("realizările", () => {
  it("au ID-uri unice și praguri crescătoare pe grupă", () => {
    const ids = ACHIEVEMENTS.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const group of ["nivel", "mesaje", "voice", "zilnic"] as const) {
      const goals = ACHIEVEMENTS.filter((item) => item.group === group).map((item) => item.goal);
      expect(goals).toEqual([...goals].sort((a, b) => a - b));
    }
    expect(achievementById("nivel_10")?.name).toBe("Călit în cenușă");
    expect(achievementById("nu-exista")).toBeUndefined();
  });

  it("se iau la prag, nu înainte", () => {
    const nivel10 = achievementById("nivel_10")!;
    expect(achievementProgress(nivel10, stats({ level: 9 })).earned).toBe(false);
    expect(achievementProgress(nivel10, stats({ level: 10 })).earned).toBe(true);
    expect(achievementProgress(nivel10, stats({ level: 12 })).value).toBe(12);
  });

  it("boostul și podiumul merg după stare, nu după cifre", () => {
    const boost = achievementById("boost")!;
    expect(achievementProgress(boost, stats({ boosting: false })).earned).toBe(false);
    expect(achievementProgress(boost, stats({ boosting: true })).earned).toBe(true);
    const podium = achievementById("podium")!;
    expect(achievementProgress(podium, stats({ monthlyPlace: 4 })).earned).toBe(false);
    expect(achievementProgress(podium, stats({ monthlyPlace: 3 })).earned).toBe(true);
    expect(achievementProgress(podium, stats({ monthlyPlace: null })).earned).toBe(false);
  });

  it("un membru nou n-are nimic, unul vechi le are pe cele mici", () => {
    expect(earnedAchievements(stats())).toEqual([]);
    const ids = earnedAchievements(stats({ level: 12, messages: 1_200, voiceMinutes: 700, streak: 9, invites: 2, days: 400, boosting: true, monthlyPlace: 2 }))
      .map((item) => item.id);
    expect(ids).toContain("nivel_10");
    expect(ids).toContain("mesaje_1000");
    expect(ids).toContain("voice_600");
    expect(ids).toContain("streak_7");
    expect(ids).toContain("zile_365");
    expect(ids).toContain("podium");
    expect(ids).not.toContain("nivel_25");
    expect(ids).not.toContain("mesaje_10000");
    expect(ids).not.toContain("invitatii_10");
  });

  it("dă doar realizările pe care nu le are deja", () => {
    const current = stats({ level: 10, messages: 150 });
    expect(newAchievements(current, []).map((item) => item.id)).toEqual(["nivel_5", "nivel_10", "mesaje_100"]);
    expect(newAchievements(current, ["nivel_5", "nivel_10"]).map((item) => item.id)).toEqual(["mesaje_100"]);
    expect(newAchievements(current, ACHIEVEMENTS.map((item) => item.id))).toEqual([]);
  });

  it("alege următoarea realizare pe cea mai aproape de prag", () => {
    const next = nextAchievement(stats({ level: 4, messages: 2 }));
    expect(next?.achievement.id).toBe("nivel_5");
    expect(next).toMatchObject({ value: 4, goal: 5 });
    expect(nextAchievement(stats({ level: 100, messages: 10_000, voiceMinutes: 6_000, streak: 30, invites: 10, days: 365, boosting: true, monthlyPlace: 1 }))).toBeNull();
  });

  it("strânge rolurile de dat, fără duplicate și fără ID-uri greșite", () => {
    const got = earnedAchievements(stats({ level: 10 }));
    expect(rolesForAchievements(got, { nivel_5: "111111111111111111", nivel_10: "111111111111111111" })).toEqual(["111111111111111111"]);
    expect(rolesForAchievements(got, { nivel_5: "nu-i-id" })).toEqual([]);
    expect(rolesForAchievements(got, {})).toEqual([]);
  });
});

describe("mesajul cu realizări", () => {
  it("bifează ce are și arată cât mai lipsește", () => {
    const lines = groupLines("mesaje", stats({ messages: 420 }), new Set(["mesaje_100"]));
    expect(lines[0]).toContain("✅");
    expect(lines[1]).toContain("420/1.000");
    expect(lines[2]).toContain("420/10.000");
  });

  it("desenează bara de progres", () => {
    expect(progressBar(0, 10)).toBe("▱▱▱▱▱▱▱▱▱▱");
    expect(progressBar(5, 10)).toBe("▰▰▰▰▰▱▱▱▱▱");
    expect(progressBar(10, 10)).toBe("▰▰▰▰▰▰▰▰▰▰");
    expect(progressBar(1, 0)).toBe("");
  });

  it("scrie câte are din toate și ce urmează", () => {
    const embed = buildAchievementsEmbed({ name: "Legion", avatarUrl: null, stats: stats({ level: 6, messages: 50 }), earnedIds: ["nivel_5"] }).toJSON();
    expect(embed.title).toContain("Legion");
    expect(embed.description).toContain(`din ${ACHIEVEMENTS.length}`);
    expect(embed.footer?.text).toContain("Urmează");
    expect(embed.fields?.map((field) => field.name)).toEqual(["Niveluri", "Mesaje", "Pe voice", "Zi de zi", "Regat"]);
    expect(embed.fields?.every((field) => field.value.length <= 1024)).toBe(true);
  });

  it("felicită pe cine le are pe toate", () => {
    const all = stats({ level: 100, messages: 10_000, voiceMinutes: 6_000, streak: 30, invites: 10, days: 365, boosting: true, monthlyPlace: 1 });
    const embed = buildAchievementsEmbed({ name: "Legion", avatarUrl: null, stats: all, earnedIds: ACHIEVEMENTS.map((item) => item.id) }).toJSON();
    expect(embed.footer?.text).toContain("Legendă");
    expect(embed.description).toContain(`**${ACHIEVEMENTS.length}** din ${ACHIEVEMENTS.length}`);
  });
});
