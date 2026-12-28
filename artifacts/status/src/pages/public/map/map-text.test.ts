import { describe, expect, it } from "vitest";
import { placeHint } from "../../moderation/panel/kingdom-map";
import { agoText, fullness, nowText } from "./map-text";
import { PLACE_NAMES } from "./places";

const place = (id: string, messages: number, people: number) => ({ id, channel: "#x", url: "u", messages, people, lastAt: null });
describe("harta", () => {
  it("spune cât de plin e un loc", () => {
    expect(fullness(place("taverna", 0, 0))).toBe(0);
    expect(fullness(place("taverna", 200, 9))).toBeGreaterThan(95);
    expect(fullness(place("hanul", 0, 9), true)).toBeGreaterThan(80);
  });
  it("scrie rândul de sub titlu", () => {
    const map = (places: ReturnType<typeof place>[]) => ({ enabled: true, boostAt: null, places });
    expect(nowText(map([place("taverna", 90, 5), place("hanul", 0, 1)]), false, PLACE_NAMES)).toBe("6 oameni sunt prin regat acum. Cel mai plin loc e Taverna.");
    expect(nowText(map([place("taverna", 0, 0)]), false, PLACE_NAMES)).toContain("liniște");
    expect(nowText(null, true, PLACE_NAMES)).toContain("Nu pot afla");
  });
  it("arată cât a trecut", () => {
    expect([agoText(null, 0), agoText(1_000, 31_000), agoText(1, 300_000), agoText(1, 9e6)]).toEqual(["–", "30 s", "5 min", "peste o oră"]);
  });
  it("explică în panou de ce lipsește un canal", () => {
    expect(placeHint({ id: "taverna", why: "hidden", channel: null }, false)).toContain("nu e văzut de membri");
    expect(placeHint({ id: "taverna", why: "auto", channel: "general" }, false)).toContain("#general");
  });
});
