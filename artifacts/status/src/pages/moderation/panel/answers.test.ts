import { describe, expect, it } from "vitest";
import { answersProblem, withQuestion } from "./answers";
import { reportsProblem } from "./reports";

describe("răspunsuri și raportări", () => {
  it("cere canalul înainte de pornire", () => {
    expect(answersProblem({ enabled: true, channelIds: [] })).toContain("canal");
    expect(answersProblem({ enabled: true, channelIds: ["1"], notes: "a" })).toBe("");
    expect(reportsProblem({ enabled: true })).toContain("canalul");
    expect(reportsProblem({ enabled: false })).toBe("");
  });
  it("pune întrebarea ratată la finalul notițelor", () => {
    expect(withQuestion("Salut  ", "Când?")).toBe("Salut\n\nÎntrebare: Când?\nRăspuns: ");
    expect(withQuestion("", "Când?")).toBe("Întrebare: Când?\nRăspuns: ");
  });
});
