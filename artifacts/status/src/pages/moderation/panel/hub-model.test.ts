import { describe, expect, it } from "vitest";
import { filterHalls, hallsFor, hubCardCount } from "./hub-model";

describe("module hall model", () => {
  it("filters Romanian text without diacritics and counts only visible cards", () => {
    const halls = filterHalls("tichet");
    expect(halls.some((hall) => hall.id === "comunitate")).toBe(true);
    expect(hubCardCount(halls)).toBeGreaterThan(0);
    expect(filterHalls("nu-exista")).toEqual([]);
  });
  it("shows activation codes only to the bot owner", () => {
    expect(hallsFor(false).flatMap((hall) => hall.cards).some((card) => card.id === "licenses")).toBe(false);
    expect(hallsFor(true).flatMap((hall) => hall.cards).some((card) => card.id === "licenses")).toBe(true);
  });
});
