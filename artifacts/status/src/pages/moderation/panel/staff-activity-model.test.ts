import { describe, expect, it } from "vitest";
import { PROMOTE_TEXTS, nextText, agoText, missingText, promotions, keepProgress, moveRank, newRank, periodLabel, rankIdFrom, requirementText, staffRanksProblem, staffSummary, voiceText } from "./staff-activity-model";

const helper = { ...newRank("Helper", "111111111111111111", []), keepMessages: 100, keepVoiceMinutes: 180 };

describe("activitatea staffului", () => {
  it("face ID-uri curate și unice din nume", () => {
    expect(rankIdFrom("Moderator Șef", [])).toBe("moderator-sef");
    expect(rankIdFrom("Helper", ["helper"])).toBe("helper-2");
    expect(rankIdFrom("!!!", [])).toBe("grad");
  });

  it("scrie cerințele și timpul pe voice", () => {
    expect(requirementText({ messages: 100, voiceMinutes: 180, actions: 0 }, "any")).toBe("100 mesaje sau 3 h pe voice");
    expect(requirementText({ messages: 0, voiceMinutes: 0, actions: 3 }, "all")).toBe("3 acțiuni de moderare");
    expect(requirementText({ messages: 0, voiceMinutes: 0, actions: 0 }, "any")).toBe("nicio cerință");
    expect(voiceText(95)).toBe("1 h 35 min");
  });

  it("progresul spre cerință: cea mai bună cifră la „sau”, cea mai slabă la „și”", () => {
    const stats = { messages: 50, voiceMinutes: 180, actions: 0 };
    expect(keepProgress(stats, helper, "any")).toBe(1);
    expect(keepProgress(stats, helper, "all")).toBe(0.5);
    expect(keepProgress(stats, undefined, "any")).toBe(1);
  });

  it("mută gradele în scară", () => {
    const a = newRank("A", "1", []), b = newRank("B", "2", ["a"]);
    expect(moveRank([a, b], 0, 1).map((r) => r.name)).toEqual(["B", "A"]);
    expect(moveRank([a, b], 0, -1).map((r) => r.name)).toEqual(["A", "B"]);
  });

  it("prinde scara greșită și spune pe scurt cum stă", () => {
    expect(staffRanksProblem({ enabled: true, reportChannelId: null, mode: "any", ranks: [] })).toContain("măcar un grad");
    expect(staffRanksProblem({ enabled: false, reportChannelId: null, mode: "any", ranks: [{ ...helper, roleId: "" }] })).toContain("Alege rolul");
    expect(staffRanksProblem({ enabled: true, reportChannelId: null, mode: "any", ranks: [helper, { ...helper, id: "x", name: "X" }] })).toContain("folosit și la alt grad");
    expect(staffRanksProblem({ enabled: true, reportChannelId: null, mode: "any", ranks: [helper] })).toBe("");
    expect(staffSummary({ enabled: true, reportChannelId: "1", mode: "any", ranks: [helper] })).toContain("1 grad");
    expect(periodLabel("2026-12-07_2026-12-13")).toBe("7 – 13 decembrie");
  });
});

describe("detalii și urcări", () => {
  const now = new Date("2026-12-25T11:00:00Z");
  it("scrie cât timp a trecut", () => {
    expect(agoText({ at: "2026-12-25T10:55:00Z", day: null }, now)).toBe("acum 5 minute");
    expect(agoText({ at: "2026-12-25T10:00:00Z", day: null }, now)).toBe("acum o oră");
    expect(agoText({ at: null, day: "2026-12-24" }, now)).toBe("ieri");
    expect(agoText({ at: null, day: "2026-12-05" }, now)).toBe("acum 20 de zile");
    expect(agoText({ at: null, day: null }, now)).toBe("niciodată");
  });

  it("arată cine e gata de urcat și ce le lipsește celorlalți", () => {
    const ranks = [{ ...helper, id: "helper", promoteMessages: 200, promoteVoiceMinutes: 300 }, { ...newRank("Moderator", "222222222222222222", []), id: "moderator" }];
    const settings = { enabled: true, reportChannelId: null, mode: "any" as const, ranks };
    const row = (userId: string, rankId: string, messages: number, standing: "ok" | "below" | "promote") => ({
      userId, name: userId, avatarUrl: null, rankId, rankIndex: 0, stats: { messages, voiceMinutes: 0, actions: 0 }, standing,
    });
    const list = promotions([row("a", "helper", 20, "below"), row("b", "helper", 150, "ok"), row("c", "helper", 210, "promote"), row("d", "moderator", 999, "ok")], settings);
    expect(list.map((item) => item.row.userId)).toEqual(["c", "b", "a"]);
    expect(missingText(list[0]!, "any")).toBe("");
    expect(missingText(list[1]!, "any")).toBe("Mai trebuie 50 mesaje sau 5 h pe voice");
    expect(list[2]!.blocked).toBe(true);
  });
});

it("„Alt text” trece prin toate și se întoarce la primul", () => {
  expect(nextText(PROMOTE_TEXTS, "textul meu")).toBe(PROMOTE_TEXTS[0]);
  expect(nextText(PROMOTE_TEXTS, PROMOTE_TEXTS[0])).toBe(PROMOTE_TEXTS[1]);
  expect(nextText(PROMOTE_TEXTS, PROMOTE_TEXTS[2])).toBe(PROMOTE_TEXTS[0]);
});
