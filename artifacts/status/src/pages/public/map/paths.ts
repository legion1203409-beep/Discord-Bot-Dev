/**
 * Pe unde se poate merge pe insulă: o plasă de pătrățele, drumul cel mai scurt
 * și locurile scânteilor. Fără desen, ca să se poată proba singură.
 */
export interface Grid { cell: number; size: number; free: Uint8Array }
export type Spot = readonly [number, number];

const middle = (grid: Grid, index: number) => (index - grid.size / 2 + 0.5) * grid.cell;
const spotOf = (grid: Grid, at: number): Spot => [middle(grid, at % grid.size), middle(grid, Math.floor(at / grid.size))];
const cellOf = (grid: Grid, x: number, z: number): number => {
  const i = Math.floor(x / grid.cell + grid.size / 2), j = Math.floor(z / grid.cell + grid.size / 2);
  return i < 0 || j < 0 || i >= grid.size || j >= grid.size ? -1 : j * grid.size + i;
};

export function makeGrid(cell: number, size: number, open: (x: number, z: number) => boolean): Grid {
  const grid: Grid = { cell, size, free: new Uint8Array(size * size) };
  for (let at = 0; at < grid.free.length; at++) { const [x, z] = spotOf(grid, at); if (open(x, z)) grid.free[at] = 1; }
  return grid;
}

export const canStand = (grid: Grid, x: number, z: number): boolean => grid.free[cellOf(grid, x, z)] === 1;

/** Închide pătrățelele de la care `inside` spune că sunt în obstacol; `reach` = cât de departe de centru se caută. */
export function cut(grid: Grid, x: number, z: number, reach: number, inside: (dx: number, dz: number) => boolean): void {
  const from = (v: number) => Math.max(0, Math.floor((v - reach) / grid.cell + grid.size / 2)), to = (v: number) => Math.min(grid.size - 1, Math.floor((v + reach) / grid.cell + grid.size / 2));
  for (let j = from(z); j <= to(z); j++) for (let i = from(x); i <= to(x); i++) if (inside(middle(grid, i) - x, middle(grid, j) - z)) grid.free[j * grid.size + i] = 0;
}
export const cutCircle = (grid: Grid, x: number, z: number, r: number): void => cut(grid, x, z, r, (dx, dz) => dx * dx + dz * dz < r * r);
/** Un dreptunghi întors cu `turn` în jurul axei verticale, ca în three.js. */
export const cutBox = (grid: Grid, x: number, z: number, turn: number, halfX: number, halfZ: number): void => {
  const c = Math.cos(turn), s = Math.sin(turn);
  cut(grid, x, z, Math.hypot(halfX, halfZ), (dx, dz) => Math.abs(dx * c - dz * s) < halfX && Math.abs(dx * s + dz * c) < halfZ);
};

/** Cel mai apropiat loc liber. */
export function nearest(grid: Grid, x: number, z: number, reach = 9): Spot | null {
  if (canStand(grid, x, z)) return [x, z];
  let best = -1, gap = reach * reach;
  const steps = Math.ceil(reach / grid.cell), i0 = Math.floor(x / grid.cell + grid.size / 2), j0 = Math.floor(z / grid.cell + grid.size / 2);
  for (let j = Math.max(0, j0 - steps); j <= Math.min(grid.size - 1, j0 + steps); j++) for (let i = Math.max(0, i0 - steps); i <= Math.min(grid.size - 1, i0 + steps); i++) {
    if (!grid.free[j * grid.size + i]) continue;
    const d = (middle(grid, i) - x) ** 2 + (middle(grid, j) - z) ** 2;
    if (d < gap) { gap = d; best = j * grid.size + i; }
  }
  return best < 0 ? null : spotOf(grid, best);
}

const STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;
/** Vecinii pe care poți călca; pe diagonală doar dacă nu tai colțul unui zid. */
function around(grid: Grid, at: number, visit: (next: number, cost: number) => void): void {
  const i = at % grid.size, j = Math.floor(at / grid.size), open = (a: number, b: number) => a >= 0 && b >= 0 && a < grid.size && b < grid.size && grid.free[b * grid.size + a] === 1;
  for (const [a, b] of STEPS) if (open(i + a, j + b) && (!a || !b || (open(i + a, j) && open(i, j + b)))) visit((j + b) * grid.size + i + a, a && b ? Math.SQRT2 : 1);
}

/** Rămâne liber doar ce se poate atinge pe jos din locul dat. */
export function keepReachable(grid: Grid, x: number, z: number): Grid {
  const start = nearest(grid, x, z), seen = new Uint8Array(grid.free.length);
  if (start) {
    const queue = [cellOf(grid, start[0], start[1])];
    seen[queue[0]!] = 1;
    for (let at = queue.pop(); at !== undefined; at = queue.pop()) around(grid, at, (next) => { if (!seen[next]) { seen[next] = 1; queue.push(next); } });
  }
  return { ...grid, free: seen };
}

/** Se poate merge drept de la un punct la altul? */
export function straight(grid: Grid, [ax, az]: Spot, [bx, bz]: Spot): boolean {
  const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / (grid.cell * 0.4));
  for (let i = 1; i < steps; i++) if (!canStand(grid, ax + (bx - ax) * i / steps, az + (bz - az) * i / steps)) return false;
  return true;
}

/** Drumul cel mai scurt, cu colțurile îndreptate; gol dacă nu se poate ajunge. */
export function findPath(grid: Grid, from: Spot, to: Spot): Spot[] {
  const start = nearest(grid, from[0], from[1]), end = nearest(grid, to[0], to[1], 30);
  if (!start || !end) return [];
  if (straight(grid, start, end)) return [end];
  const a = cellOf(grid, start[0], start[1]), b = cellOf(grid, end[0], end[1]), n = grid.free.length, bi = b % grid.size, bj = Math.floor(b / grid.size);
  const cost = new Float32Array(n).fill(Infinity), came = new Int32Array(n).fill(-1), done = new Uint8Array(n), heap: number[] = [], rank = new Float32Array(n);
  const swap = (p: number, q: number) => { const t = heap[p]!; heap[p] = heap[q]!; heap[q] = t; };
  const push = (at: number) => { heap.push(at); for (let p = heap.length - 1; p > 0;) { const q = (p - 1) >> 1; if (rank[heap[q]!]! <= rank[heap[p]!]!) break; swap(p, q); p = q; } };
  const pop = () => {
    const top = heap[0]!, last = heap.pop()!;
    if (heap.length) { heap[0] = last; for (let p = 0; ;) { const l = p * 2 + 1, r = l + 1; let m = p; if (l < heap.length && rank[heap[l]!]! < rank[heap[m]!]!) m = l; if (r < heap.length && rank[heap[r]!]! < rank[heap[m]!]!) m = r; if (m === p) break; swap(p, m); p = m; } }
    return top;
  };
  const guess = (at: number) => { const dx = Math.abs(at % grid.size - bi), dz = Math.abs(Math.floor(at / grid.size) - bj); return Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz); };
  cost[a] = 0; rank[a] = guess(a); push(a);
  while (heap.length) {
    const at = pop();
    if (at === b) break;
    if (done[at]) continue;
    done[at] = 1;
    around(grid, at, (next, step) => { const c = cost[at]! + step; if (c < cost[next]!) { cost[next] = c; came[next] = at; rank[next] = c + guess(next); push(next); } });
  }
  if (came[b] === -1) return [];
  const raw: Spot[] = [end];
  for (let at = came[b]!; at !== a && at !== -1; at = came[at]!) raw.push(spotOf(grid, at));
  raw.push(start); raw.reverse();
  const out: Spot[] = [];
  for (let at = 0; at < raw.length - 1;) { let far = Math.min(raw.length - 1, at + 60); while (far > at + 1 && !straight(grid, raw[at]!, raw[far]!)) far--; out.push(raw[far]!); at = far; }
  return out;
}

/** Un pas; dacă în față e zid, alunecă pe lângă el. */
export function slide(grid: Grid, [x, z]: Spot, dx: number, dz: number): Spot {
  const step = Math.hypot(dx, dz), a = Math.atan2(dz, dx);
  if (step) for (const turn of [0, 0.45, -0.45, 0.9, -0.9, 1.3, -1.3]) { const far = step * Math.cos(turn), nx = x + Math.cos(a + turn) * far, nz = z + Math.sin(a + turn) * far; if (canStand(grid, nx, nz)) return [nx, nz]; }
  return [x, z];
}

/** Același șir de numere pentru aceeași zi, la toată lumea. */
export function dice(text: string): () => number {
  let seed = 2166136261;
  for (let i = 0; i < text.length; i++) seed = Math.imul(seed ^ text.charCodeAt(i), 16777619);
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Locurile scânteilor de azi: împrăștiate, cu loc liber în jur. */
export function sparkSpots(grid: Grid, day: string, count: number): Spot[] {
  const roll = dice(`scantei:${day}`), free: number[] = [], out: Spot[] = [];
  grid.free.forEach((on, at) => { let near = 0; if (on) around(grid, at, () => { near++; }); if (near === 8) free.push(at); });
  for (let gap = 7; out.length < count && gap > 0.5; gap *= 0.8) for (let turn = 0; turn < 400 && out.length < count && free.length; turn++) {
    const [x, z] = spotOf(grid, free[Math.floor(roll() * free.length)]!);
    if (out.every(([a, b]) => Math.hypot(a - x, b - z) > gap)) out.push([x, z]);
  }
  return out;
}
