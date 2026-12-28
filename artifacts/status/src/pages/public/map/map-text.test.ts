import { describe, expect, it } from "vitest";
import { placeHint } from "../../moderation/panel/kingdom-map";
import { ARMORS, armorFor, dateLook, dragonState } from "./growth";
import { agoText, boostText, fullness, growthText, nowText, visitText } from "./map-text";
import { PLACE_NAMES } from "./places";

const place = (id: string, messages: number, people: number) => ({ id, channel: "#x", url: "u", messages, people, lastAt: null });
describe("vizitele", () => {
  it("spune de când a trecut cineva", () => {
    const now = 1_000 * 3_600_000, ago = (hours: number) => visitText(now - hours * 3_600_000, now);
    expect([0.5, 1, 5, 22, 25, 70].map(ago)).toEqual(["acum", "acum o oră", "acum 5 ore", "acum 22 de ore", "acum o zi", "acum 2 zile"]);
  });
});
describe("harta", () => {
  it("spune cât de plin e un loc", () => {
    expect(fullness(place("taverna", 0, 0))).toBe(0);
    expect(fullness(place("taverna", 200, 9))).toBeGreaterThan(95);
    expect(fullness(place("hanul", 0, 9), true)).toBeGreaterThan(80);
  });
  it("scrie rândul de sub titlu", () => {
    const map = (places: ReturnType<typeof place>[]) => ({ enabled: true, boostAt: null, members: 0, boosts: 0, places });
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
  it("spune nivelul regatului și ce urmează", () => {
    expect(growthText(0)).toMatchObject({ title: "Regatul, nivelul 0 din 10", done: 0 });
    expect(growthText(175)).toEqual({ title: "Regatul, nivelul 1 din 10", done: 50, next: "Urmează Ferma, la 250 de membri. Mai lipsesc 75." });
    expect(growthText(12_000)).toMatchObject({ title: "Regatul, nivelul 10 din 10", done: 100, next: "S-a construit tot ce se putea." });
  });
  it("crește dragonul după boosturi", () => {
    expect(dragonState(0)).toMatchObject({ level: 0, name: "Dragon tânăr", missing: 1, done: 0 });
    expect(dragonState(10)).toMatchObject({ level: 4, name: "Dragon mare", missing: 2, done: 50 });
    expect(dragonState(99)).toMatchObject({ level: 10, name: "Dragonul Legendar", next: null, done: 100 });
    expect(ARMORS.map((item) => armorFor(item.boosts))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect([0, 1, 7, 20, 101].map(boostText)).toEqual(["0 boosturi", "1 boost", "7 boosturi", "20 de boosturi", "101 boosturi"]);
  });
  it("ia anotimpul, sărbătoarea și ora din România", () => {
    const look = (iso: string) => dateLook(new Date(iso));
    expect(look("2026-12-28T11:30:00Z")).toEqual({ season: "iarna", holiday: "craciun", hour: 13.5 });
    expect(look("2027-01-07T22:30:00Z")).toMatchObject({ season: "iarna", holiday: null });
    expect(look("2027-03-31T21:30:00Z")).toMatchObject({ season: "primavara", hour: .5 });
    expect(look("2027-07-10T00:00:00Z")).toMatchObject({ season: "vara", holiday: null });
    expect(look("2027-10-31T12:00:00Z")).toMatchObject({ season: "toamna", holiday: "halloween" });
  });
});
