import { describe, expect, it } from "vitest";
import {
  ACHIEVEMENTS, EMPTY_STATS, achievementById, achievementProgress, earnedAchievements,
  newAchievements, nextAchievement, rolesForAchievements, type AchievementStats,
} from "../achievements-core";
import { buildAchievementsEmbed, groupLines, progressBar } from "../achievements-command";
import { announcementContent, rarityLine } from "../achievements-core";

const stats = (patch: Partial<AchievementStats> = {}): AchievementStats => ({ ...EMPTY_STATS, ...patch });
const MAXED = stats({
  level: 100, messages: 25_000, voiceMinutes: 30_000, streak: 100, invites: 25, days: 730, boosting: true, monthlyPlace: 1,
  activeDays: 365, bestDayMessages: 300, bestDayVoice: 480,
});

describe("realizările", () => {
  it("au ID-uri unice și praguri crescătoare pe grupă", () => {
    const ids = ACHIEVEMENTS.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    const metrics = [...new Set(ACHIEVEMENTS.map((item) => item.metric))].filter((metric) => metric !== "monthlyPlace" && metric !== "boost");
    for (const metric of metrics) {
      const goals = ACHIEVEMENTS.filter((item) => item.metric === metric).map((item) => item.goal);
      expect(goals).toEqual([...goals].sort((a, b) => a - b));
    }
    expect(ACHIEVEMENTS.length).toBeGreaterThanOrEqual(40);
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
    expect(newAchievements(current, []).map((item) => item.id)).toEqual(["nivel_5", "nivel_10", "mesaje_10", "mesaje_100"]);
    expect(newAchievements(current, ["nivel_5", "nivel_10", "mesaje_10"]).map((item) => item.id)).toEqual(["mesaje_100"]);
    expect(newAchievements(current, ACHIEVEMENTS.map((item) => item.id))).toEqual([]);
  });

  it("alege următoarea realizare pe cea mai aproape de prag", () => {
    const next = nextAchievement(stats({ level: 4, messages: 2 }));
    expect(next?.achievement.id).toBe("nivel_5");
    expect(next).toMatchObject({ value: 4, goal: 5 });
    expect(nextAchievement(MAXED)).toBeNull();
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
    expect(lines[1]).toContain("✅");
    expect(lines[2]).toContain("420/500");
    expect(lines[3]).toContain("420/1.000");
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
    expect(embed.fields?.map((field) => field.name)).toEqual(["Niveluri", "Mesaje", "Pe voice", "Zi de zi", "Regat", "Recorduri", "Secrete"]);
    expect(embed.fields?.every((field) => field.value.length <= 1024)).toBe(true);
  });

  it("felicită pe cine le are pe toate", () => {
    const all = MAXED;
    const embed = buildAchievementsEmbed({ name: "Legion", avatarUrl: null, stats: all, earnedIds: ACHIEVEMENTS.map((item) => item.id) }).toJSON();
    expect(embed.footer?.text).toContain("Legendă");
    expect(embed.description).toContain(`**${ACHIEVEMENTS.length}** din ${ACHIEVEMENTS.length}`);
  });
});

describe("realizările noi", () => {
  it("recordurile pe o zi și zilele active", () => {
    const ids = earnedAchievements(stats({ bestDayMessages: 150, bestDayVoice: 200, activeDays: 40 })).map((item) => item.id);
    expect(ids).toEqual(expect.arrayContaining(["zi_100_mesaje", "zi_3h_voice", "activ_30"]));
    expect(ids).not.toContain("zi_300_mesaje");
    expect(ids).not.toContain("zi_8h_voice");
  });

  it("regele lunii doar pe locul 1, podiumul pe primele 3", () => {
    const second = earnedAchievements(stats({ monthlyPlace: 2 })).map((item) => item.id);
    expect(second).toContain("podium");
    expect(second).not.toContain("podium_1");
    expect(earnedAchievements(stats({ monthlyPlace: 1 })).map((item) => item.id)).toContain("podium_1");
  });
});

describe("anunțul unei realizări", () => {
  const base = {
    memberId: "585841275765522442", memberName: "Andrei", guildName: "Regatul Cenușii",
    totalEarned: 12, stats: stats({ messages: 1_240, level: 6 }), roles: {} as Record<string, string>, holders: new Map<string, number>(),
  };

  it("o singură realizare: titlul ei, descrierea, felicitarea și ce urmează", () => {
    const content = announcementContent({ ...base, fresh: [achievementById("mesaje_1000")!], holders: new Map([["mesaje_1000", 3]]), roles: { mesaje_1000: "111111111111111111" } });
    expect(content.author).toBe("Andrei a câștigat o realizare");
    expect(content.title).toContain("Vocea regatului");
    expect(content.description).toContain("Trimiți 1.000 de mesaje.");
    expect(content.description).toContain("<@585841275765522442>");
    expect(content.description).toContain("Doar 3 membri o au.");
    const names = content.fields.map((field) => field.name);
    expect(names).toEqual(["🎭 Rol primit", "💠 Treapta", "📊 Colecția", "➡️ Urmează"]);
    expect(content.fields[0]!.value).toBe("<@&111111111111111111>");
    expect(content.fields[1]!.value).toBe("Aur");
    expect(content.fields[2]!.value).toContain(`**12** din ${ACHIEVEMENTS.length}`);
    expect(content.fields[3]!.value).toContain("din");
  });

  it("fără rol legat, nu apare câmpul de rol", () => {
    const content = announcementContent({ ...base, fresh: [achievementById("mesaje_1000")!] });
    expect(content.fields.map((field) => field.name)).not.toContain("🎭 Rol primit");
  });

  it("mai multe deodată: listă scurtă și trimitere la /realizari", () => {
    const fresh = ACHIEVEMENTS.slice(0, 9);
    const content = announcementContent({ ...base, fresh });
    expect(content.author).toBe("Andrei a câștigat 9 realizări");
    expect(content.description).toContain("încă 3");
    expect(content.description).toContain("/realizari");
  });

  it("în privat îi vorbește direct, fără mențiune", () => {
    const content = announcementContent({ ...base, fresh: [achievementById("nivel_5")!], direct: true });
    expect(content.author).toBe("Ai câștigat o realizare");
    expect(content.description).not.toContain("<@");
  });

  it("rarul: primul, puțini, mulți", () => {
    expect(rarityLine(1)).toContain("Primul");
    expect(rarityLine(4)).toBe("Doar 4 membri o au.");
    expect(rarityLine(1_200)).toBe("1.200 membri o au.");
  });
});

describe("insignele", () => {
  it("fiecare realizare are insigna desenată în assets", async () => {
    const { existsSync } = await import("node:fs");
    const { join } = await import("node:path");
    const { badgeAssetPath } = await import("../achievements-core");
    for (const item of ACHIEVEMENTS) {
      const file = badgeAssetPath(item.id).replace("/api/assets/", "");
      expect(existsSync(join(__dirname, "..", "..", "..", "assets", file)), file).toBe(true);
    }
  });

  it("treapta crește în același lanț, de la bronz la legendar", async () => {
    const { achievementTier, TIER_LABELS } = await import("../achievements-core");
    expect(achievementTier("nivel_5")).toBe(1);
    expect(achievementTier("nivel_100")).toBe(5);
    expect(achievementTier("mesaje_10")).toBeLessThan(achievementTier("mesaje_25000"));
    expect(achievementTier("podium")).toBe(4);
    expect(achievementTier("podium_1")).toBe(5);
    expect(achievementTier("boost")).toBe(4);
    expect(achievementTier("zi_100_mesaje")).toBe(3);
    expect(achievementTier("zi_300_mesaje")).toBe(5);
    expect(TIER_LABELS[achievementTier("nivel_100")]).toBe("Legendar");
  });

  it("poza ta înlocuiește insigna, iar o poză greșită e ignorată", async () => {
    const { achievementImagePath, publicImageUrl } = await import("../achievements-core");
    expect(achievementImagePath("nivel_5")).toBe("/api/assets/achievement-nivel_5.png");
    expect(achievementImagePath("nivel_5", { nivel_5: "https://cdn.exemplu.ro/p.png" })).toBe("https://cdn.exemplu.ro/p.png");
    expect(achievementImagePath("nivel_5", { nivel_5: "/api/storage/objects/uploads/abc" })).toBe("/api/storage/objects/uploads/abc");
    expect(achievementImagePath("nivel_5", { nivel_5: "javascript:alert(1)" })).toBe("/api/assets/achievement-nivel_5.png");
    expect(publicImageUrl("/api/assets/a.png", { REPLIT_DOMAINS: "codelinked.app,alt.app" })).toBe("https://codelinked.app/api/assets/a.png");
    expect(publicImageUrl("https://x.ro/a.png", {})).toBe("https://x.ro/a.png");
    expect(publicImageUrl("/api/assets/a.png", {})).toBeNull();
  });

  it("anunțul arată treapta realizării celei mai mari", async () => {
    const { announcementContent, headlineAchievement } = await import("../achievements-core");
    const fresh = [achievementById("nivel_5")!, achievementById("nivel_100")!, achievementById("mesaje_10")!];
    expect(headlineAchievement(fresh)?.id).toBe("nivel_100");
    const content = announcementContent({
      memberId: "1", memberName: "A", guildName: "R", fresh, totalEarned: 3, stats: stats(), roles: {}, holders: new Map(),
    });
    expect(content.fields.find((field) => field.name === "💠 Treapta")?.value).toContain("Legendar");
  });
});

describe("realizările secrete", () => {
  it("sunt 8, au indiciu și treapta Secret", async () => {
    const { achievementTier, TIER_LABELS } = await import("../achievements-core");
    const secrets = ACHIEVEMENTS.filter((item) => item.secret);
    expect(secrets).toHaveLength(8);
    for (const item of secrets) {
      expect(item.hint?.length).toBeGreaterThan(3);
      expect(TIER_LABELS[achievementTier(item.id)]).toBe("Secret");
    }
  });

  it("ora și ziua în România deschid secretele potrivite", async () => {
    const { secretsForMessage } = await import("../achievements-core");
    const born = new Date("2025-06-04T15:00:00Z");
    // 01:30 UTC iarna = 03:30 în România
    expect(secretsForMessage(new Date("2026-02-10T01:30:00Z"), born)).toEqual(["secret_bufnita"]);
    // 02:30 UTC vara = 05:30 în România
    expect(secretsForMessage(new Date("2026-07-10T02:30:00Z"), born)).toEqual(["secret_zori"]);
    expect(secretsForMessage(new Date("2026-12-31T22:20:00Z"), born)).toEqual(["secret_an_nou"]);
    expect(secretsForMessage(new Date("2026-12-25T12:00:00Z"), born)).toEqual(["secret_craciun"]);
    expect(secretsForMessage(new Date("2026-10-31T18:00:00Z"), born)).toEqual(["secret_halloween"]);
    expect(secretsForMessage(new Date("2026-06-04T12:00:00Z"), born)).toEqual(["secret_ziua_regatului"]);
    expect(secretsForMessage(new Date("2025-06-04T18:00:00Z"), born)).toEqual([]);
    expect(secretsForMessage(new Date("2026-03-03T12:00:00Z"), born)).toEqual([]);
    expect(secretsForMessage(new Date("2026-12-25T01:10:00Z"), null)).toEqual(["secret_bufnita", "secret_craciun"]);
  });

  it("cele cu ore și zile nu vin din cifre, iar maratonul și potopul da", () => {
    const ids = earnedAchievements(MAXED).map((item) => item.id);
    expect(ids).not.toContain("secret_bufnita");
    expect(earnedAchievements(stats({ bestDayVoice: 720, bestDayMessages: 500 })).map((item) => item.id))
      .toEqual(expect.arrayContaining(["secret_maraton", "secret_potop"]));
  });

  it("nu apar la „urmează” și nu-și arată numele în /realizari până nu le ai", () => {
    const next = nextAchievement(stats({ bestDayVoice: 700 }));
    expect(next?.achievement.secret).toBeFalsy();
    const hidden = groupLines("secrete", stats(), new Set()).join("\n");
    expect(hidden).toContain("???");
    expect(hidden).toContain("Unii nu dorm niciodată.");
    expect(hidden).not.toContain("Bufnița");
    const shown = groupLines("secrete", stats(), new Set(["secret_bufnita"])).join("\n");
    expect(shown).toContain("Bufnița");
  });

  it("anunțul spune că a descoperit un secret", async () => {
    const { announcementContent } = await import("../achievements-core");
    const content = announcementContent({
      memberId: "1", memberName: "Andrei", guildName: "R", fresh: [achievementById("secret_bufnita")!],
      totalEarned: 3, stats: stats(), roles: {}, holders: new Map([["secret_bufnita", 1]]),
    });
    expect(content.author).toBe("Andrei a descoperit o realizare secretă");
    expect(content.title).toContain("🔓");
    expect(content.description).toContain("secretă");
    expect(content.fields.find((field) => field.name === "💠 Treapta")?.value).toBe("Secret");
  });
});
