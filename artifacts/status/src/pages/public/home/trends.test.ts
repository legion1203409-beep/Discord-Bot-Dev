import { describe, expect, it } from "vitest";
import { hourRange, monthName, peakIndex, plural, shortDay } from "./trends";

describe("trends helpers", () => {
  it("formats days, months and hours in Romanian", () => {
    expect(shortDay("2026-12-08")).toBe("8 dec");
    expect(monthName("2026-12", 2026)).toBe("decembrie");
    expect(monthName("2025-11", 2026)).toBe("noiembrie 2025");
    expect(hourRange(23)).toBe("23:00–00:00");
  });
  it("finds the busiest slot and ignores empty data", () => {
    expect(peakIndex([0, 4, 9, 9])).toBe(2);
    expect(peakIndex([0, 0])).toBe(-1);
    expect(plural(1, "mesaj", "mesaje")).toBe("1 mesaj");
  });
});
