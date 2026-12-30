import { expect, it } from "vitest";
import { candleProblem, playableWord } from "./candle";

it("cere canalul și cuvinte care se pot juca", () => {
  expect(candleProblem({ enabled: true })).toContain("canalul");
  expect(candleProblem({ enabled: true, channelId: "1", words: ["cenușă | regatul"] })).toBe("");
  expect(candleProblem({ words: ["două vorbe"] })).toContain("două vorbe");
  expect(playableWord("abc")).toBe(false);
});
