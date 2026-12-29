import { describe, expect, it } from "vitest";
import { canStand, cutBox, cutCircle, findPath, keepReachable, makeGrid, nearest, slide, sparkSpots, straight, type Spot } from "./paths";

/** O insulă rotundă, tăiată de un râu cu un singur pod. */
const island = () => keepReachable(makeGrid(0.4, 100, (x, z) => Math.hypot(x, z) < 18 && (Math.abs(x) > 1 || Math.abs(z - 3) < 0.7)), 10, 0);
const walk = (from: Spot, path: Spot[]) => { let far = 0, at = from; for (const next of path) { far += Math.hypot(next[0] - at[0], next[1] - at[1]); at = next; } return far; };

describe("plimbarea pe hartă", () => {
  it("găsește podul ca să treacă râul și nu calcă în lavă", () => {
    const grid = island(), from: Spot = [10, -8], to: Spot = [-10, -8], path = findPath(grid, from, to);
    expect(path.at(-1)).toEqual(to);
    let at = from;
    for (const next of path) { expect(straight(grid, at, next)).toBe(true); at = next; }
    expect(walk(from, path)).toBeGreaterThan(24);
    expect(walk(from, path)).toBeLessThan(34);
  });
  it("ocolește o casă și merge drept când are loc", () => {
    const grid = island();
    expect(findPath(grid, [5, 0], [12, 0])).toEqual([[12, 0]]);
    cutBox(grid, 8, 0, 0.6, 1.5, 1);
    const path = findPath(grid, [5, 0], [12, 0]);
    expect(path.length).toBeGreaterThan(1);
    expect(path.every(([x, z]) => canStand(grid, x, z))).toBe(true);
  });
  it("un loc de unde nu se poate ajunge nu e un drum, iar o apăsare pe un copac duce lângă el", () => {
    const grid = island();
    cutCircle(grid, 9, 9, 1);
    const near = nearest(grid, 9, 9)!;
    expect(Math.hypot(near[0] - 9, near[1] - 9)).toBeLessThan(1.7);
    expect(keepReachable(makeGrid(0.4, 40, (x) => Math.abs(x) > 1), 4, 0).free.some((on, at) => on === 1 && at % 40 < 15)).toBe(false);
    expect(findPath(makeGrid(0.4, 40, () => false), [0, 0], [3, 3])).toEqual([]);
  });
  it("alunecă pe lângă zid în loc să se oprească", () => {
    const grid = makeGrid(0.4, 60, (x) => x < 5);
    const [x, z] = slide(grid, [4.7, 0], 0.3, 0.3);
    expect(x).toBeLessThan(5);
    expect(z).toBeGreaterThan(0.1);
    expect(slide(makeGrid(0.4, 60, () => false), [0, 0], 1, 0)).toEqual([0, 0]);
  });
  it("împrăștie aceleași scântei la toată lumea, altele mâine", () => {
    const grid = island(), today = sparkSpots(grid, "2026-12-29", 10);
    expect(today).toHaveLength(10);
    expect(sparkSpots(grid, "2026-12-29", 10)).toEqual(today);
    expect(sparkSpots(grid, "2026-12-30", 10)).not.toEqual(today);
    for (const [i, a] of today.entries()) { expect(canStand(grid, ...a)).toBe(true); for (const b of today.slice(0, i)) expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeGreaterThan(3); }
  });
});
