import { describe, expect, it } from "vitest";
import {
  isWeeklyCheckTime, meets, periodKey, periodLabel, previousWeekDays, proposeChanges, rankIndexFor, requirementText,
  roleChanges, standingFor, type StaffRank,
} from "../staff-ranks-core";
import { ModerationConfigSchema as moderationConfigSchema } from "../../moderation/config";

const rank = (id: string, roleId: string, keep: [number, number, number], promote: [number, number, number] = [0, 0, 0]): StaffRank => ({
  id, name: id[0]!.toUpperCase() + id.slice(1), roleId,
  keepMessages: keep[0], keepVoiceMinutes: keep[1], keepActions: keep[2],
  promoteMessages: promote[0], promoteVoiceMinutes: promote[1], promoteActions: promote[2],
});

const LADDER = [
  rank("helper", "111111111111111111", [50, 120, 0], [200, 600, 0]),
  rank("moderator", "222222222222222222", [100, 180, 2], [400, 900, 10]),
  rank("admin", "333333333333333333", [0, 0, 0]),
];

describe("cerințele", () => {
  it("„sau” ajunge una, „și” le cere pe toate, fără cerințe = îndeplinit", () => {
    const req = { messages: 50, voiceMinutes: 120, actions: 0 };
    expect(meets({ messages: 60, voiceMinutes: 0, actions: 0 }, req, "any")).toBe(true);
    expect(meets({ messages: 60, voiceMinutes: 0, actions: 0 }, req, "all")).toBe(false);
    expect(meets({ messages: 60, voiceMinutes: 130, actions: 0 }, req, "all")).toBe(true);
    expect(meets({ messages: 0, voiceMinutes: 0, actions: 0 }, { messages: 0, voiceMinutes: 0, actions: 0 }, "all")).toBe(true);
  });

  it("le scrie pe românește", () => {
    expect(requirementText({ messages: 100, voiceMinutes: 180, actions: 0 }, "any")).toBe("100 mesaje sau 3 h pe voice");
    expect(requirementText({ messages: 1, voiceMinutes: 90, actions: 2 }, "all")).toBe("1 mesaj, 1 h 30 min pe voice și 2 acțiuni de moderare");
    expect(requirementText({ messages: 0, voiceMinutes: 0, actions: 0 }, "any")).toBe("nimic");
  });
});

describe("gradele", () => {
  it("găsește cel mai mare grad după roluri", () => {
    expect(rankIndexFor(LADDER, ["111111111111111111"])).toBe(0);
    expect(rankIndexFor(LADDER, ["111111111111111111", "222222222222222222"])).toBe(1);
    expect(rankIndexFor(LADDER, ["999"])).toBe(-1);
  });

  it("sub cerințe = coboară; peste pragul de urcare = urcă; altfel rămâne", () => {
    expect(standingFor(LADDER, 0, { messages: 10, voiceMinutes: 30, actions: 0 }, "any")).toBe("below");
    expect(standingFor(LADDER, 0, { messages: 80, voiceMinutes: 0, actions: 0 }, "any")).toBe("ok");
    expect(standingFor(LADDER, 0, { messages: 250, voiceMinutes: 0, actions: 0 }, "any")).toBe("promote");
    // ultimul grad nu are unde urca
    expect(standingFor(LADDER, 2, { messages: 9_999, voiceMinutes: 9_999, actions: 99 }, "any")).toBe("ok");
  });

  it("fără prag de urcare, nu urcă niciodată singur", () => {
    const ladder = [rank("helper", "1", [10, 0, 0]), rank("mod", "2", [0, 0, 0])];
    expect(standingFor(ladder, 0, { messages: 99_999, voiceMinutes: 0, actions: 0 }, "any")).toBe("ok");
  });

  it("face câte o propunere, cu motivul scris", () => {
    const proposals = proposeChanges({ ranks: LADDER, mode: "any" }, [
      { userId: "a", rankIndex: 0, stats: { messages: 3, voiceMinutes: 10, actions: 0 } },
      { userId: "b", rankIndex: 0, stats: { messages: 300, voiceMinutes: 0, actions: 0 } },
      { userId: "c", rankIndex: 1, stats: { messages: 20, voiceMinutes: 30, actions: 1 } },
      { userId: "d", rankIndex: 1, stats: { messages: 150, voiceMinutes: 0, actions: 0 } },
    ]);
    expect(proposals.map((p) => [p.userId, p.kind, p.fromRank, p.toRank])).toEqual([
      ["a", "demote", "helper", null],
      ["b", "promote", "helper", "moderator"],
      ["c", "demote", "moderator", "helper"],
    ]);
    expect(proposals[0]!.reason).toContain("Pentru Helper trebuia: 50 mesaje sau 2 h pe voice");
    expect(proposals[0]!.reason).toContain("3 mesaje");
    expect(proposals[1]!.reason).toContain("Pentru Moderator");
  });

  it("la aprobare: pune rolul nou și îl scoate pe cel vechi", () => {
    expect(roleChanges(LADDER, "helper", "moderator")).toEqual({ add: "222222222222222222", remove: "111111111111111111" });
    expect(roleChanges(LADDER, "moderator", "helper")).toEqual({ add: "111111111111111111", remove: "222222222222222222" });
    expect(roleChanges(LADDER, "helper", null)).toEqual({ add: null, remove: "111111111111111111" });
  });
});

describe("săptămâna", () => {
  it("ia cele 7 zile încheiate dinainte", () => {
    const days = previousWeekDays("2026-12-14");
    expect(days).toEqual(["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"]);
    expect(periodKey(days)).toBe("2026-12-07_2026-12-13");
    expect(periodLabel("2026-12-07_2026-12-13")).toBe("7 – 13 decembrie");
    expect(periodLabel("2026-11-30_2026-12-06")).toBe("30 noiembrie – 6 decembrie");
  });

  it("verificarea pornește luni de la 10, ora României", () => {
    expect(isWeeklyCheckTime(new Date("2026-12-14T08:30:00Z"))).toBe(true);  // luni 10:30 (iarna UTC+2)
    expect(isWeeklyCheckTime(new Date("2026-12-14T07:30:00Z"))).toBe(false); // luni 9:30
    expect(isWeeklyCheckTime(new Date("2026-12-14T08:00:00Z"))).toBe(true);  // luni 10:00
    expect(isWeeklyCheckTime(new Date("2026-12-15T08:00:00Z"))).toBe(false); // marți
  });
});

describe("setările", () => {
  it("scara de grade are valori implicite și refuză roluri sau ID-uri repetate", () => {
    const base = moderationConfigSchema.parse({}).staffRanks;
    expect(base).toMatchObject({ enabled: false, mode: "any", ranks: [] });
    const ok = moderationConfigSchema.safeParse({ staffRanks: { ranks: [{ id: "helper", name: "Helper", roleId: "111111111111111111" }] } });
    expect(ok.success).toBe(true);
    const twice = moderationConfigSchema.safeParse({ staffRanks: { ranks: [
      { id: "helper", name: "Helper", roleId: "111111111111111111" },
      { id: "mod", name: "Mod", roleId: "111111111111111111" },
    ] } });
    expect(twice.success).toBe(false);
  });
});

describe("rank announcement", () => {
  it("tags the member and names the ranks", async () => {
    const { rankAnnouncementText } = await import("../staff-ranks");
    const settings = { ranks: [{ id: "helper", name: "Helper" }, { id: "mod", name: "Moderator" }] as never, promoteMessage: "🎉 {membru} a urcat la **{grad}** (de la {gradVechi})", demoteMessage: "{membru} → {grad}" };
    expect(rankAnnouncementText(settings, { userId: "123", kind: "promote", fromRank: "helper", toRank: "mod" })).toBe("🎉 <@123> a urcat la **Moderator** (de la Helper)");
    expect(rankAnnouncementText(settings, { userId: "123", kind: "demote", fromRank: "helper", toRank: null })).toBe("<@123> → membru (fără grad de staff)");
    expect(rankAnnouncementText({ ...settings, demoteMessage: "" }, { userId: "1", kind: "demote", fromRank: "mod", toRank: "helper" })).toBeNull();
  });
});

describe("textele de anunț", () => {
  it("înlocuiesc textul vechi implicit, dar nu și pe cel scris de om", async () => {
    const { DEMOTE_MESSAGE, PROMOTE_MESSAGE, ModerationConfigSchema } = await import("../../moderation/config");
    const parse = (staffRanks: object) => ModerationConfigSchema.shape.staffRanks.parse(staffRanks) as { promoteMessage: string; demoteMessage: string };
    expect(parse({})).toMatchObject({ promoteMessage: PROMOTE_MESSAGE, demoteMessage: DEMOTE_MESSAGE });
    expect(parse({ promoteMessage: "🎉 {membru} a urcat la **{grad}**! Felicitări pentru activitate.", demoteMessage: "al meu" }))
      .toMatchObject({ promoteMessage: PROMOTE_MESSAGE, demoteMessage: "al meu" });
  });
});
