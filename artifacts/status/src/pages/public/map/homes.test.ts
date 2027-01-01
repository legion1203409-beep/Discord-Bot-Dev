import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildRows, findHomes, giftText, homeText, mapHomes, residentsOf } from "./homes";
import { HOMES_MAX, MODEL_IDS, ISLANDS_MAX, ISLAND_NAMES, islandSpots } from "./village";

const home = (id: string, level: number, more = {}) => ({ id, name: id, level, theme: "gheata", boost: false, ...more });
describe("casele membrilor", () => {
  it("pune nivelurile mari pe prima insulă și umple insulele pe rând", () => {
    const list = residentsOf(Array.from({ length: HOMES_MAX + 1 }, (_, i) => home(`m${i}`, i + 1)));
    expect(list[0]).toMatchObject({ id: `m${HOMES_MAX}`, isle: 0, index: HOMES_MAX });
    expect(list.at(-1)).toMatchObject({ id: "m0", isle: 1 });
  });
  it("găsește o casă după nume, fără diacritice", () => {
    const list = residentsOf([home("a", 3, { name: "Ștefan" }), home("b", 2, { name: "Mara" })]);
    expect(findHomes(list, " stef").map((item) => item.id)).toEqual(["a"]);
    expect(findHomes(list, "  ")).toEqual([]);
  });
  it("spune ce casă are fiecare", () => {
    expect([20, 30, 40, 60, 80].map((level) => homeText({ level, boost: false }))).toEqual(["Cort", "Colibă", "Casă", "Conac", "Castel"]);
    expect(homeText({ level: 40, boost: true })).toBe("Casă, dă boost");
    expect(homeText({ level: 40, boost: false, star: true })).toBe("Casă, foarte vizitată");
    expect(mapHomes([home("x", 1, { theme: "necunoscută" })])[0]!.color).toBe("#c04a24");
  });
  it("culoarea aleasă trece peste cea de la /rank", () => {
    expect(mapHomes([home("x", 1, { roof: "#112233", flag: "#ffffff" })])[0]).toMatchObject({ color: "#112233", flag: "#ffffff", light: null });
  });
  it("arată la fiecare construcție următoarea îmbunătățire", () => {
    const item = (id: string, built: boolean, after?: string) => ({ id, label: id, cost: 1, built, after });
    const rows = buildRows([item("gard", true), item("gard2", false, "gard"), item("gard3", false, "gard2"), item("alee", false), item("turn", true), item("turn2", true, "turn")]);
    expect(rows.map(({ id, level, levels, now, next }) => [id, level, levels, now?.id, next?.id])).toEqual([["gard", 1, 3, "gard", "gard2"], ["alee", 0, 1, undefined, "alee"], ["turn", 2, 2, "turn2", undefined]]);
  });
  it("numără darurile pe românește", () => {
    expect(giftText({ torta: 1, floare: 2 })).toBe("La poartă: o torță și 2 flori.");
    expect(giftText({ torta: 21, floare: 0 })).toBe("La poartă: 21 de torțe.");
    expect(giftText(undefined)).toContain("n-a trecut nimeni");
  });
  it("insulele nu se ating și au mereu de unde să pornească podul", () => {
    const all = islandSpots(99);
    expect(all).toHaveLength(ISLANDS_MAX);
    expect(ISLAND_NAMES).toHaveLength(ISLANDS_MAX);
    expect(islandSpots(3)).toEqual(all.slice(0, 3));
    for (const [i, spot] of all.entries()) {
      expect(Math.hypot(spot.x, spot.z)).toBeGreaterThan(28);
      if (i) expect(spot.from).toBeLessThan(i); else expect(spot.from).toBe(-1);
      for (const other of all.slice(0, i)) expect(Math.hypot(spot.x - other.x, spot.z - other.z)).toBeGreaterThan(spot.r + other.r + 1);
    }
  });
});

describe("ce știe botul și ce știe harta", () => {
  const source = readFileSync(new URL("../../../../../api-server/src/bot/home-style.ts", import.meta.url), "utf8"), drawing = readFileSync(new URL("./village.js", import.meta.url), "utf8");
  it("fiecare model de casă și fiecare construcție de la bot e și desenată pe hartă", () => {
    const models = [...source.slice(source.indexOf("model: ["), source.indexOf("roof: [")).matchAll(/id: "(\w+)"/g)].map((m) => m[1]).filter((id) => id !== "clasica");
    expect(models).toEqual(expect.arrayContaining([...MODEL_IDS])); expect(models).toHaveLength(MODEL_IDS.length);
    const firsts = [...source.slice(source.indexOf("BUILDINGS = ["), source.indexOf("BRICKS_A_DAY =")).matchAll(/id: "([a-z]+)"/g)].map((m) => m[1]!);
    expect(firsts.length).toBeGreaterThan(15);
    for (const id of firsts) expect(drawing, id).toContain(`best('${id}')`);
  });
});
