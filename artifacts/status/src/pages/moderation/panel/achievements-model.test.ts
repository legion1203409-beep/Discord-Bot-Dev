import { describe, expect, it } from "vitest";
import { ACHIEVEMENTS, ACHIEVEMENT_GROUPS, achievementImage, achievementsProblem, achievementsSummary, customImages, duplicateRoles, rolesSet } from "./achievements-model";

const config = (patch: Partial<Parameters<typeof achievementsSummary>[0] & object> = {}) => ({
  enabled: true, announceChannelId: null, dmMember: false, roles: {}, ...patch,
});

describe("setările realizărilor", () => {
  it("fiecare realizare are o grupă care există", () => {
    const groups = new Set(ACHIEVEMENT_GROUPS.map((group) => group.id));
    for (const item of ACHIEVEMENTS) expect(groups.has(item.group)).toBe(true);
    expect(new Set(ACHIEVEMENTS.map((item) => item.id)).size).toBe(ACHIEVEMENTS.length);
  });

  it("numără rolurile puse și le găsește pe cele puse de două ori", () => {
    expect(rolesSet({})).toBe(0);
    expect(rolesSet({ nivel_5: "1", podium: "2", inexistent: "3" })).toBe(2);
    expect(duplicateRoles({ nivel_5: "1", nivel_10: "1", podium: "2" })).toEqual(["1"]);
    expect(duplicateRoles({ nivel_5: "1", nivel_10: "2" })).toEqual([]);
  });

  it("spune pe scurt cum stau setările", () => {
    expect(achievementsSummary(config({ enabled: false }))).toContain("Oprite");
    expect(achievementsSummary(config())).toContain("fără anunț");
    expect(achievementsSummary(config({ announceChannelId: "123", roles: { nivel_5: "9" } }))).toContain("1 realizare dă");
    expect(achievementsSummary(config({ roles: { nivel_5: "9", podium: "8" } }))).toContain("2 realizări dau");
  });

  it("prinde un ID de rol greșit", () => {
    expect(achievementsProblem(config())).toBe("");
    expect(achievementsProblem(config({ roles: { nivel_5: "585841275765522442" } }))).toBe("");
    expect(achievementsProblem(config({ roles: { nivel_5: "abc" } }))).toContain("Ucenic");
  });
});

describe("pozele realizărilor", () => {
  it("insigna desenată, sau poza ta dacă e bună", () => {
    expect(achievementImage("nivel_5", {})).toBe("/api/assets/achievement-nivel_5.png");
    expect(achievementImage("nivel_5", { nivel_5: "https://x.ro/a.gif" })).toBe("https://x.ro/a.gif");
    expect(achievementImage("nivel_5", { nivel_5: "/api/storage/objects/uploads/abc-1" })).toBe("/api/storage/objects/uploads/abc-1");
    expect(achievementImage("nivel_5", { nivel_5: "http://x.ro/a.gif" })).toBe("/api/assets/achievement-nivel_5.png");
    expect(customImages({ nivel_5: "https://x.ro/a.gif", inexistent: "https://y" })).toBe(1);
  });

  it("nu lasă o poză cu link greșit", () => {
    expect(achievementsProblem({ enabled: true, announceChannelId: null, dmMember: false, roles: {}, images: { nivel_5: "ftp://x" } })).toContain("Ucenic");
    expect(achievementsProblem({ enabled: true, announceChannelId: null, dmMember: false, roles: {}, images: { nivel_5: "https://x.ro/p.png" } })).toBe("");
  });

  it("fiecare realizare are o treaptă; secretele au treapta lor și un indiciu", () => {
    for (const item of ACHIEVEMENTS) expect(item.secret ? [6] : [1, 2, 3, 4, 5]).toContain(item.tier);
    const secrets = ACHIEVEMENTS.filter((item) => item.secret);
    expect(secrets.length).toBe(8);
    for (const item of secrets) {
      expect(item.group).toBe("secrete");
      expect(item.hint?.length).toBeGreaterThan(3);
    }
  });
});
