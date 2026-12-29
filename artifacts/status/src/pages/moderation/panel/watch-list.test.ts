import { expect, it } from "vitest";
import { timeLeft } from "./watch-list";
it("spune cât mai ține observația", () => {
  const now = Date.parse("2026-12-29T12:00:00Z"), at = (hours: number) => timeLeft(new Date(now + hours * 3_600_000).toISOString(), now);
  expect([at(-1), at(0.5), at(5), at(21), at(24), at(72)]).toEqual(["se termină acum", "încă o oră", "încă 5 ore", "încă 21 de ore", "încă o zi", "încă 3 zile"]);
});
