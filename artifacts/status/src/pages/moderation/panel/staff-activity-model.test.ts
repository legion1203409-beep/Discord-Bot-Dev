import { describe, expect, it } from "vitest";
import { keepProgress, moveRank, newRank, periodLabel, rankIdFrom, requirementText, staffRanksProblem, staffSummary, voiceText } from "./staff-activity-model";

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
