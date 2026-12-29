import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LAPS, RINGS, RING_COUNT, SPARKS, dayKey, readProgress, saveProgress, timeText, unpaid } from "./quests";

const store = new Map<string, string>();
beforeEach(() => { store.clear(); vi.stubGlobal("localStorage", { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => void store.set(key, value) }); });
afterEach(() => vi.unstubAllGlobals());

describe("jocurile de pe hartă", () => {
  it("ține minte ce ai făcut azi și uită ce a fost ieri", () => {
    saveProgress({ day: "2026-12-29", got: [1, 1, 4, 99], paid: [], flight: 41_200 });
    expect(readProgress("2026-12-29")).toEqual({ day: "2026-12-29", got: [1, 4], paid: [], flight: 41_200 });
    expect(readProgress("2026-12-30")).toEqual({ day: "2026-12-30", got: [], paid: [], flight: null });
    store.set("harta-azi", "{stricat");
    expect(readProgress("2026-12-29").got).toEqual([]);
  });
  it("spune ce premii mai sunt de luat", () => {
    const all = Array.from({ length: SPARKS }, (_, i) => i);
    expect(unpaid({ day: "", got: all.slice(1), paid: [], flight: null })).toEqual([]);
    expect(unpaid({ day: "", got: all, paid: [], flight: 30_000 })).toEqual(["scantei", "zbor"]);
    expect(unpaid({ day: "", got: all, paid: ["scantei"], flight: null })).toEqual([]);
  });
  it("scrie timpul pe românește", () => {
    expect([41_240, 9_960, 60_000, 65_300].map(timeText)).toEqual(["41,2\u00a0s", "10,0\u00a0s", "1:00,0", "1:05,3"]);
  });
  it("ziua e cea din România", () => {
    expect(dayKey(new Date("2026-12-29T21:59:00Z"))).toBe("2026-12-29");
    expect(dayKey(new Date("2026-12-29T22:01:00Z"))).toBe("2026-12-30");
  });
  it("cel mai scurt timp primit de bot nu e mai mare decât cel mai bun zbor cu putință", () => {
    const bot = readFileSync(new URL("../../../../../api-server/src/bot/map-quests.ts", import.meta.url), "utf8");
    const dragon = readFileSync(new URL("./dragon.js", import.meta.url), "utf8");
    const least = Number(/MIN_FLIGHT_MS = ([\d_]+)/.exec(bot)![1]!.replaceAll("_", "")), top = Number(/FAST = ([\d.]+)/.exec(dragon)![1]);
    const lap = RINGS.reduce((sum, ring, i) => { const next = RINGS[(i + 1) % RINGS.length]!; return sum + Math.hypot(next[0] - ring[0], next[1] - ring[1], next[2] - ring[2]); }, 0);
    // Inelele se iau și pe margine, deci drumul poate fi ceva mai scurt decât linia dintre centre.
    expect(least).toBeLessThan((lap * LAPS - RING_COUNT * 6) / top * 1000);
    expect(least).toBeGreaterThan(8_000);
  });
  it("inelele sunt în jurul insulei, destul de departe unul de altul", () => {
    for (const [i, [x, y, z]] of RINGS.entries()) {
      const next = RINGS[(i + 1) % RINGS.length]!;
      expect(Math.hypot(x, z)).toBeLessThan(30);
      expect(y).toBeGreaterThan(4);
      expect(Math.hypot(next[0] - x, next[1] - y, next[2] - z)).toBeGreaterThan(9);
    }
  });
});
