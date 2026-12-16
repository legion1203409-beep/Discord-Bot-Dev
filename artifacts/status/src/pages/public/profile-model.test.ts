import { describe, expect, it } from "vitest";
import { barHeights, chartDayLabel, formatVoice, rankLine, dailyLine, daysInKingdom, levelFraction, levelLine, profileAvatarUrl, untilText, type MemberProfile } from "./profile-model";

const activity = (patch: Partial<MemberProfile["activity"]> = {}): MemberProfile["activity"] => ({
  level: 12, maxLevel: false, totalXp: 7000, progressXp: 400, requiredXp: 1200, monthlyXp: 300, monthlyPlace: 4, ...patch,
});

describe("profilul membrului", () => {
  it("calculează progresul nivelului", () => {
    expect(levelFraction(activity())).toBeCloseTo(1 / 3);
    expect(levelFraction(activity({ maxLevel: true }))).toBe(1);
    expect(levelFraction(activity({ requiredXp: 0 }))).toBe(0);
    expect(levelLine(activity())).toBe("Încă 800 XP până la nivelul 13");
    expect(levelLine(activity({ maxLevel: true }))).toContain("Nivel maxim");
  });

  it("scrie zilele din regat corect pe românește", () => {
    const now = Date.parse("2026-12-15T12:00:00Z");
    expect(daysInKingdom("2026-12-15T08:00:00Z", now)).toBe("În regat de azi");
    expect(daysInKingdom("2026-12-14T08:00:00Z", now)).toBe("În regat de o zi");
    expect(daysInKingdom("2026-12-10T08:00:00Z", now)).toBe("În regat de 5 zile");
    expect(daysInKingdom("2026-11-15T08:00:00Z", now)).toBe("În regat de 30 de zile");
    expect(daysInKingdom(null, now)).toBeNull();
  });

  it("spune cât mai e până la XP-ul zilnic", () => {
    const now = Date.parse("2026-12-15T12:00:00Z");
    expect(untilText("2026-12-15T17:20:00Z", now)).toBe("5 h 20 min");
    expect(untilText("2026-12-15T12:40:00Z", now)).toBe("40 min");
    expect(dailyLine({ streak: 3, bestStreak: 5, canClaim: true, nextAt: null }, now)).toContain("nu pierzi");
    expect(dailyLine({ streak: 3, bestStreak: 5, canClaim: false, nextAt: "2026-12-15T14:00:00Z" }, now)).toContain("2 h");
  });

  it("face linkul pozei, animate cu gif", () => {
    expect(profileAvatarUrl({ id: "585841275765522442", avatar: "a_" + "0".repeat(32) })).toContain(".gif");
    expect(profileAvatarUrl({ id: "585841275765522442", avatar: null })).toMatch(/embed\/avatars\/\d\.png$/);
  });
});

describe("mesaje, voice și grafic", () => {
  it("scrie timpul pe voice", () => {
    expect(formatVoice(45)).toBe("45 min");
    expect(formatVoice(200)).toBe("3 h 20 min");
    expect(formatVoice(120)).toBe("2 h");
    expect(formatVoice(128 * 60 + 5)).toBe("128 h");
  });

  it("etichete și înălțimi pentru bare", () => {
    expect(chartDayLabel("2026-12-16")).toEqual({ weekday: "Mi", date: "16" });
    expect(barHeights([0, 50, 100])).toEqual([0, 0.5, 1]);
    expect(barHeights([1, 1000])[0]).toBe(0.04);
    expect(barHeights([0, 0])).toEqual([0, 0]);
    expect(rankLine(3)).toBe("Locul 3 pe server");
    expect(rankLine(null)).toBeNull();
  });

  it("nu scrie nimic despre XP-ul zilnic pe profilul altcuiva", () => {
    expect(dailyLine({ streak: 2, bestStreak: 4, canClaim: null, nextAt: null })).toBeNull();
  });
});
