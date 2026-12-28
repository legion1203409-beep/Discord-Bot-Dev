/**
 * Cartierele membrilor: insule lângă regat, cu o casă pentru fiecare membru. Când
 * se umple una, apare singură următoarea, legată cu un pod de cea mai apropiată.
 * Casa crește cu nivelul, acoperișul are culoarea temei alese la /rank, iar cine
 * a dat boost are steag și lumini aurii.
 */
const R = 8.9, STEP = 20.4;
export const HOME_STEPS = [{ id: 'cort', name: 'Cort', level: 0 }, { id: 'coliba', name: 'Colibă', level: 5 }, { id: 'casa', name: 'Casă', level: 15 }, { id: 'conac', name: 'Conac', level: 30 }, { id: 'castel', name: 'Castel', level: 50 }];
export const homeStep = (level) => HOME_STEPS.reduce((best, step, i) => (level >= step.level ? i : best), 0);
const ROWS = [[7, 2.95, 1], [12, 5.15, .84], [17, 7.35, .78]], TOP = [1.1, 1.5, 2.1, 2.7, 3.7];
export const HOMES_MAX = ROWS.reduce((sum, [n]) => sum + n, 0);

export const ISLAND_NAMES = ['Jarului', 'Stelelor', 'Lupilor', 'Corbilor', 'Furtunii', 'Lunii', 'Brazilor', 'Scânteilor', 'Cețurilor', 'Soarelui', 'Valurilor', 'Cristalului', 'Umbrelor', 'Vântului', 'Săbiilor', 'Merelor', 'Cântecului', 'Comorii', 'Cavalerilor', 'Zorilor'];
export const ISLANDS_MAX = ISLAND_NAMES.length;

/** Locurile insulelor, mereu aceleași: întâi cele de lângă regat, apoi tot mai departe. `from` e insula de care se leagă (-1 = regatul). */
export function islandSpots(count) {
  const all = [];
  for (let a = -7; a <= 7; a++) for (let b = -7; b <= 7; b++) {
    const x = 29.4 + (a + b / 2) * STEP, z = -.4 + b * STEP * .866, d = Math.hypot(x, z);
    if (d < 29 || Math.hypot(x + 13.6, z - 22.6) < 15.5) continue;
    all.push({ x, z, r: R, y: -1.7 + Math.sin(a * 2.1 + b * 3.7) * (a || b ? 1.5 : 0), rank: d - (x * .81 - z * .3) * .28 });
  }
  const out = [all.splice(all.findIndex((p) => Math.hypot(p.x - 29.4, p.z + .4) < .1), 1)[0]]; out[0].from = -1;
  all.sort((p, q) => p.rank - q.rank);
  while (out.length < Math.min(count, ISLANDS_MAX)) { // doar una vecină cu ce există deja, ca să aibă pod
    const k = all.findIndex((p) => out.some((q) => Math.hypot(p.x - q.x, p.z - q.z) < STEP * 1.05)), p = all.splice(k, 1)[0];
    p.from = out.reduce((best, q, i) => (Math.hypot(p.x - q.x, p.z - q.z) < Math.hypot(p.x - out[best].x, p.z - out[best].z) ? i : best), 0); out.push(p);
  }
  return out;
}

/** O insulă. `lite`: casele de departe au doar pereți, acoperiș și o fereastră, ca sute de case să nu îngreuneze telefonul. */
export function buildIsland({ T, scene, kit, out, win, S, rnd, col, bridgeFrom, colors, spot, people, lite }) {
  const { x: cx, y: cy, z: cz } = spot, { WOOD, WOOD2, STONE, STONE2, GOLD } = colors;
  /* Insula: iarbă sau zăpadă sus, stâncă dedesubt */
  const N = lite ? 26 : 40, P = [], C = [], tri = (a, b, c, h, j = .09) => { P.push(...a, ...b, ...c); const q = col(h).multiplyScalar(1 + rnd(-j, j)); for (let t = 0; t < 3; t++) C.push(q.r, q.g, q.b); };
  const ring = (r, y, wild) => Array.from({ length: N }, (_, i) => { const a = i / N * 6.2832, q = r * (1 + Math.sin(i * 1.7) * .02 * wild + rnd(-.02, .02) * wild); return [cx + Math.cos(a) * q, cy + y, cz + Math.sin(a) * q]; });
  const ground = S.grass[0], path = S.snow ? '#b9a9b4' : '#a08a74', tops = [[1.5, path], [1.95, path], [3.65, ground], [4.35, path], [5.9, ground], [6.55, path], [8.3, ground], [R, ground]].map(([r, c]) => [ring(r, 0, r === R ? 1 : 0), c]);
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N; tri([cx, cy, cz], tops[0][0][j], tops[0][0][i], path, .03);
    for (let q = 1; q < tops.length; q++) { const [a, c] = tops[q], b = tops[q - 1][0]; tri(b[i], b[j], a[i], c, .035); tri(b[j], a[j], a[i], c, .035); }
  }
  let up = tops.at(-1)[0]; for (const [r, y, c] of [[R * .97, -1.1, '#4a3a4c'], [R * .74, -3.4, '#3a2c40'], [R * .42, -6, '#2a1f33'], [R * .12, -8.6, '#2a1f33']]) { const down = ring(r, y, 2); for (let i = 0; i < N; i++) { const j = (i + 1) % N; tri(up[i], up[j], down[i], c); tri(up[j], down[j], down[i], c); } up = down; }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('color', new T.Float32BufferAttribute(C, 3)); g.computeVertexNormals();
  const land = new T.Mesh(g, new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })); land.receiveShadow = true; scene.add(land);
  /* Piața cu fântâna și felinarele */
  if (!lite) { const k = kit(cx, cy, cz, 0, out, win); k.tube(.8, .42, 0, 0, 0, STONE, .8, 10); k.tube(.6, .1, 0, .4, 0, '#6ab8d8', .6, 10); for (const s of [-.62, .62]) k.box(.1, 1.3, .1, s, .3, 0, WOOD2); k.roof(1, .5, 1.7, 0, 1.55, 0, '#a23f3a', Math.PI / 2);
    for (let i = 0; i < 12; i++) { const a = (i + .5) / 12 * 6.2832, r = i % 2 ? 4 : 6.22, x = Math.cos(a) * r, z = Math.sin(a) * r; k.box(.08, .95, .08, x, 0, z, WOOD2); k.win(x, 1.04, z, .2, .22); } }
  /* Podul de frânghie spre regat */
  { const A = new T.Vector3(...bridgeFrom), a = Math.atan2(A.z - cz, A.x - cx), B = new T.Vector3(cx + Math.cos(a) * (R - .5), cy + .05, cz + Math.sin(a) * (R - .5)), n = 12; for (let i = 0; i <= n; i++) { const t = i / n, q = A.clone().lerp(B, t); q.y -= Math.sin(t * Math.PI) * .35; const b = kit(q.x, q.y, q.z, Math.atan2(B.x - A.x, B.z - A.z), out, null); b.box(1.2, .08, .3, 0, 0, 0, i % 2 ? WOOD : '#8f6650'); if (i % 3 === 0) for (const s of [-.58, .58]) b.box(.07, .6, .07, s, 0, 0, WOOD2); } }

  /* Casele: cele mai mari, spre mijloc */
  const spots = []; ROWS.forEach(([n, r, size], row) => { for (let i = 0; i < n; i++) spots.push([(i + (row % 2 ? .5 : .15)) / n * 6.2832, r, size]); });
  const homes = people.map((home, i) => {
    const [a, r, size] = spots[i], step = homeStep(home.level), x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r, roof = home.color, wall = ['#d8c4ae', '#c9b3a2', '#cdbfca', '#d9cdb8'][home.index % 4];
    const raw = kit(x, cy, z, Math.atan2(-Math.cos(a), -Math.sin(a)) + Math.PI, out, win), q = size, k = { // aceeași trusă, micșorată cât încape în rând
      box: (w, h, d, X, y, Z, c, t) => raw.box(w * q, h * q, d * q, X * q, y * q, Z * q, c, t), tube: (R1, h, X, y, Z, c, r2 = R1, n) => raw.tube(R1 * q, h * q, X * q, y * q, Z * q, c, r2 * q, n), cone: (R1, h, X, y, Z, c, n) => raw.cone(R1 * q, h * q, X * q, y * q, Z * q, c, n),
      roof: (w, h, d, X, y, Z, c, t) => raw.roof(w * q, h * q, d * q, X * q, y * q, Z * q, c, t), win: (X, y, Z, w = .24, h = .3, t) => raw.win(X * q, y * q, Z * q, w * q, h * q, t), crown: (R1, X, y, Z, c, n) => raw.crown(R1 * q, X * q, y * q, Z * q, c, n), flag: (X, y, Z, c) => raw.flag(X * q, y * q, Z * q, c) };
    if (lite) {
      const [w, h, d] = [[0, 0, 0], [1.15, .75, 1], [1.4, .95, 1.15], [1.85, 1.75, 1.3], [1.8, 2, 1.3]][step];
      if (step) { k.box(w, h, d, 0, 0, 0, step === 1 ? WOOD : step === 4 ? STONE : wall); k.win(-.35, h * .6, d / 2 + .02, .24, .32); if (step > 1) k.win(.35, h * .6, d / 2 + .02, .24, .32); }
      if (step < 4) k.roof((w || .95) + .35, h ? .95 : 1.05, (d || .95) + .35, 0, h, 0, roof); else for (const [X, Z, H] of [[-.9, .5, 2.4], [.9, .5, 2.4], [0, -.6, 3.1]]) { k.box(.6, H, .6, X, 0, Z, STONE2); k.cone(.46, .95, X, H, Z, roof, 6); }
      return { ...home, step, x, y: cy, z, top: TOP[step] * q };
    }
    const door = (y0 = 0, Z = .6) => k.box(.34, .58, .08, 0, y0, Z, WOOD2);
    if (step === 0) { k.roof(1.25, 1.05, 1.3, 0, 0, 0, roof); k.box(.4, .62, .06, 0, 0, .65, '#2a1c24'); k.box(.06, 1.25, .06, 0, 0, .68, WOOD2); k.tube(.2, .08, .75, 0, .8, STONE2, .2, 6); k.win(.75, .16, .8, .16, .16); }
    if (step === 1) { k.box(1.15, .75, 1, 0, 0, 0, WOOD); k.roof(1.5, .75, 1.35, 0, .75, 0, roof); door(0, .52); k.win(.38, .45, .52, .2, .24); k.box(.2, .55, .2, -.4, 1, -.2, STONE2); }
    if (step === 2) { k.box(1.4, .95, 1.15, 0, 0, 0, wall); k.roof(1.75, .95, 1.5, 0, .95, 0, roof); door(0, .6); for (const s of [-.45, .45]) k.win(s, .56, .6, .24, .3); k.win(0, 1.28, .76, .2, .24); k.box(.24, .8, .24, .5, 1.05, -.2, STONE2); k.box(.5, .26, .06, -.95, 0, .72, WOOD); }
    if (step === 3) { k.box(1.75, .9, 1.2, 0, 0, 0, STONE); k.box(1.85, .85, 1.3, 0, .9, 0, wall); k.roof(1.6, 1, 2.1, 0, 1.75, 0, roof, Math.PI / 2); k.tube(.42, 2.1, .95, 0, .25, STONE, .4, 8); k.cone(.55, .95, .95, 2.1, .25, roof, 8); door(0, .62); for (const s of [-.5, .1, .45]) k.win(s, 1.32, .67, .22, .34); for (const s of [-.5, .45]) k.win(s, .5, .62, .22, .3); k.win(.95, 1.6, .67, .18, .3); }
    if (step === 4) { k.box(1.7, 1.7, 1.2, 0, 0, 0, STONE); k.crown(.7, 0, 1.7, 0, STONE, 8); for (const [X, Z, h] of [[-.95, .5, 2.2], [.95, .5, 2.2], [-.8, -.6, 2.8], [.7, -.6, 3.1]]) { k.tube(.38, h, X, 0, Z, STONE2, .34, 8); k.crown(.32, X, h, Z, STONE, 6); k.cone(.42, .95, X, h + .05, Z, roof, 8); k.win(X, h - .5, Z + .37, .16, .3); } k.box(.5, .85, .1, 0, 0, .6, '#1f1722'); for (const s of [-.42, 0, .42]) k.win(s, 1.25, .62, .18, .36); }
    if (home.boost) { k.flag(step === 4 ? .7 : 0, [1.05, 1.45, 1.85, 2.7, 4][step], step === 4 ? -.6 : 0, '#ffcf3a'); for (const s of [-.75, .75]) { k.box(.07, .5, .07, s, 0, .95, GOLD); k.win(s, .6, .95, .18, .18); } }
    return { ...home, step, x, y: cy, z, top: TOP[step] * q + (home.boost ? .5 : 0) };
  });
  /* Brazi pe margine */
  for (let i = 0; i < (lite ? 12 : 26); i++) { const a = rnd(0, 6.2832), r = rnd(8.25, 8.55), k = kit(cx + Math.cos(a) * r, cy, cz + Math.sin(a) * r, 0, out, null), h = rnd(.6, .95); if (Math.abs(Math.cos(a) + 1) < .06) continue; k.tube(.09, .3, 0, 0, 0, WOOD2, .08, 5); k.cone(.42 * h, 1 * h, 0, .25, 0, S.snow ? '#3f5a58' : '#3f6a48', 6); k.cone(.3 * h, .8 * h, 0, .25 + .55 * h, 0, S.snow ? '#4a6864' : '#4a7a50', 6); }
  return { homes, land };
}
