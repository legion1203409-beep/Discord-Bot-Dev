import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cleanDraft, rulebookProblem } from "./rulebook";
import { roman } from "./rulebook-text";

describe("regulamentul din panou", () => {
  it("se scrie după aceleași reguli ca pe Discord", () => {
    const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
    expect(read("./rulebook-text.ts")).toBe(read("../../../../../api-server/src/bot/rulebook-text.ts"));
  });
  it("numerotează roman și scoate rândurile goale", () => {
    expect([1, 4, 9, 14, 15].map(roman)).toEqual(["I", "IV", "IX", "XIV", "XV"]);
    expect(cleanDraft({ accept: { enabled: false, roleId: "" }, style: "text", channelId: "", chapters: [{ title: " Chat ", rules: ["a ", "", "  "], sanction: " mute " }], penalties: { enabled: false, steps: [], note: "" } }).chapters).toEqual([{ title: "Chat", rules: ["a"], sanction: "mute" }]);
  });
  it("spune ce nu e în regulă înainte de salvare", () => {
    const one = (title: string, rules: string[]) => ({ accept: { enabled: false, roleId: "" }, style: "text" as const, channelId: "", chapters: [{ title, rules, sanction: "" }], penalties: { enabled: false, steps: [], note: "" } });
    expect(rulebookProblem(one("", ["a"]))).toContain("titlu");
    expect(rulebookProblem(one("Chat", ["x".repeat(601)]))).toContain("600");
    expect(rulebookProblem(one("Chat", Array(7).fill("x".repeat(590))))).toContain("prea lung");
    expect(rulebookProblem(one("Chat", ["fii civilizat"]))).toBeNull();
    expect(rulebookProblem({ ...one("Chat", ["a"]), penalties: { enabled: true, note: "", steps: [{ when: " ", action: "warn", detail: "" }] } })).toContain("treaptă");
  });
});
