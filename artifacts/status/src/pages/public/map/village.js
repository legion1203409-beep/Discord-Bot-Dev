/**
 * Cartierele membrilor: insule lângă regat, cu o casă pentru fiecare membru. Când
 * se umple una, apare singură următoarea, legată cu un pod de cea mai apropiată.
 * Casa crește cu nivelul, acoperișul are culoarea temei alese la /rank, iar cine
 * a dat boost are lumini aurii. Decorul (acoperiș, steag, lumină) îl alege omul,
 * iar torțele și florile de la poartă sunt de la cei care i-au trecut pe acasă.
 */
const R = 18, STEP = 39.4, FIRST = 38.8;
export const HOME_STEPS = [{ id: 'cort', name: 'Cort', level: 20 }, { id: 'coliba', name: 'Colibă', level: 30 }, { id: 'casa', name: 'Casă', level: 40 }, { id: 'conac', name: 'Conac', level: 60 }, { id: 'castel', name: 'Castel', level: 80 }];
export const homeStep = (level) => HOME_STEPS.reduce((best, step, i) => (level >= step.level ? i : best), 0);
/** Rândurile de case (câte, la ce distanță de piață) și strada rotundă dintre ele; porțile dau toate spre ea. */
const ROWS = [[5, 8.2], [10, 14.75]], SIZE = 1.12, STREET = [10.5, 12.45], LANE = .8, TOP = [1.1, 1.5, 2.1, 2.7, 3.7];
export const HOMES_MAX = ROWS.reduce((sum, [n]) => sum + n, 0);

/** Curtea, față de casă: jumătate din lățime și din adâncime. */
const YW = 2.85, YD = 1.95;
/** Unde stă în curte fiecare construcție de care te lovești la plimbare: x, z, rază. */
export const YARD = { fantana: [2.1, 1.15, .6], statuie: [-2.1, 1.1, .5], turn: [-2.25, -1.35, .5], moara: [2.2, -1.3, .55], copac: [-.85, -1.5, .25], fierarie: [-2.35, -.1, .4], portal: [2.4, -.05, .3], foc: [1.3, 1.5, .25] };

export const ISLAND_NAMES = ['Jarului', 'Stelelor', 'Lupilor', 'Corbilor', 'Furtunii', 'Lunii', 'Brazilor', 'Scânteilor', 'Cețurilor', 'Soarelui', 'Valurilor', 'Cristalului', 'Umbrelor', 'Vântului', 'Săbiilor', 'Merelor', 'Cântecului', 'Comorii', 'Cavalerilor', 'Zorilor'];
export const ISLANDS_MAX = ISLAND_NAMES.length;

/** Locurile insulelor, mereu aceleași: întâi cele de lângă regat, apoi tot mai departe. `from` e insula de care se leagă (-1 = regatul). */
export function islandSpots(count) {
  const all = [];
  for (let a = -7; a <= 7; a++) for (let b = -7; b <= 7; b++) {
    const x = FIRST + (a + b / 2) * STEP, z = -.4 + b * STEP * .866, d = Math.hypot(x, z);
    if (d < 38 || Math.hypot(x + 13.6, z - 22.6) < 24.4) continue;
    all.push({ x, z, r: R, y: -1.7 + Math.sin(a * 2.1 + b * 3.7) * (a || b ? 1.5 : 0), rank: d - (x * .81 - z * .3) * .28 });
  }
  const out = [all.splice(all.findIndex((p) => Math.hypot(p.x - FIRST, p.z + .4) < .1), 1)[0]]; out[0].from = -1;
  all.sort((p, q) => p.rank - q.rank);
  while (out.length < Math.min(count, ISLANDS_MAX)) { // doar una vecină cu ce există deja, ca să aibă pod
    const k = all.findIndex((p) => out.some((q) => Math.hypot(p.x - q.x, p.z - q.z) < STEP * 1.05)), p = all.splice(k, 1)[0];
    p.from = out.reduce((best, q, i) => (Math.hypot(p.x - q.x, p.z - q.z) < Math.hypot(p.x - out[best].x, p.z - out[best].z) ? i : best), 0); out.push(p);
  }
  return out;
}

/** Unghiul casei `i` dintr-un rând de `n`, măsurat de la strada principală, care rămâne liberă. */
function lotAt(i, n, r) { const free = (LANE + .5) / (r - 2.2); return free + (i + .5) / n * (6.2832 - free * 2); }

/** O insulă. `lite`: casele de departe au doar pereți, acoperiș și o fereastră, ca sute de case să nu îngreuneze telefonul. */
export function buildIsland({ T, scene, kit, out, win, S, rnd, col, bridgeFrom, colors, spot, people, lite }) {
  const { x: cx, y: cy, z: cz } = spot, { WOOD, WOOD2, STONE, STONE2, GOLD } = colors;
  /* Insula: iarbă sau zăpadă sus, stâncă dedesubt */
  const N = lite ? 28 : 48, P = [], C = [], tri = (a, b, c, h, j = .09) => { P.push(...a, ...b, ...c); const q = col(h).multiplyScalar(1 + rnd(-j, j)); for (let t = 0; t < 3; t++) C.push(q.r, q.g, q.b); };
  const ring = (r, y, wild) => Array.from({ length: N }, (_, i) => { const a = i / N * 6.2832, q = r * (1 + Math.sin(i * 1.7) * .02 * wild + rnd(-.02, .02) * wild); return [cx + Math.cos(a) * q, cy + y, cz + Math.sin(a) * q]; });
  const ground = S.grass[0], path = S.snow ? '#b9a9b4' : '#a08a74', tops = [[1.6, path], [2.4, path], [6.4, ground], [STREET[0], ground], [STREET[1], path], [15.4, ground], [R, ground]].map(([r, c]) => [ring(r, 0, r === R ? 1 : 0), c]);
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N; tri([cx, cy, cz], tops[0][0][j], tops[0][0][i], path, .03);
    for (let q = 1; q < tops.length; q++) { const [a, c] = tops[q], b = tops[q - 1][0]; tri(b[i], b[j], a[i], c, .035); tri(b[j], a[j], a[i], c, .035); }
  }
  let up = tops.at(-1)[0]; for (const [r, y, c] of [[R * .97, -1.1, '#8d7484'], [R * .74, -4.2, '#77607a'], [R * .42, -7.6, '#5f4a68'], [R * .12, -11, '#4a3858']]) { const down = ring(r, y, 2); for (let i = 0; i < N; i++) { const j = (i + 1) % N; tri(up[i], up[j], down[i], c); tri(up[j], down[j], down[i], c); } up = down; }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('color', new T.Float32BufferAttribute(C, 3)); g.computeVertexNormals();
  const land = new T.Mesh(g, new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })); land.receiveShadow = true; scene.add(land);
  /* Strada principală: de la pod până în piață, cu borduri; taie strada rotundă */
  const A0 = Math.atan2(bridgeFrom[2] - cz, bridgeFrom[0] - cx), lane = kit(cx, cy, cz, Math.PI / 2 - A0, out, win);
  lane.box(LANE * 2, .05, R - 2.6, 0, 0, (R + 1.8) / 2, path);
  if (!lite) {
    for (let z = 2.9, n = 0; z < R - .5; z += .62, n++) { lane.box(.5, .03, .34, n % 2 ? .3 : -.3, .045, z, n % 3 ? STONE : STONE2); if (z < STREET[0] - .1 || z > STREET[1] + .1) for (const s of [-1, 1]) lane.box(.16, .13, .6, s * (LANE + .08), 0, z, STONE2); }
    for (const r of STREET) { const n = Math.round(r * 7.2); for (let i = 0; i < n; i++) { const w = i / n * 6.2832; if (Math.abs(Math.atan2(Math.sin(w), Math.cos(w))) * r < LANE + .15) continue; lane.box(.16, .12, .82, Math.sin(w) * r, 0, Math.cos(w) * r, STONE2, w + Math.PI / 2); } }
    for (let i = 0; i < 30; i++) { const w = (i + .5) / 30 * 6.2832, r = 11.47 + (i % 2 ? .35 : -.35); lane.box(.5, .03, .34, Math.sin(w) * r, .01, Math.cos(w) * r, i % 3 ? STONE : STONE2, w); }
    const light = (x, z) => { lane.box(.1, 1.05, .1, x, 0, z, WOOD2); lane.box(.28, .05, .28, x, 1.05, z, WOOD2); for (const t of [0, Math.PI / 2]) lane.win(x, 1.2, z, .18, .24, t); lane.cone(.21, .18, x, 1.33, z, WOOD2, 4); };
    for (const z of [3.4, 6.6, 9.8, 13.2, 16]) for (const s of [-1, 1]) light(s * (LANE + .3), z);
    for (const [n, r] of [[5, STREET[0] - .25], [10, STREET[1] + .25]]) for (let i = 1; i < n; i++) { const w = lotAt(i - .5, n, r); light(Math.sin(w) * r, Math.cos(w) * r); }
    /* Poarta insulei */
    for (const s of [-1, 1]) { lane.box(.36, 2, .36, s * 1.15, 0, R - .75, STONE2); lane.box(.46, .1, .46, s * 1.15, 2, R - .75, STONE); } lane.box(2.9, .2, .2, 0, 2.1, R - .75, WOOD2); lane.roof(2.9, .45, .6, 0, 2.3, R - .75, '#a23f3a');
  }
  /* Piața cu fântâna */
  if (!lite) { const k = kit(cx, cy, cz, 0, out, win); k.tube(.8, .42, 0, 0, 0, STONE, .8, 10); k.tube(.6, .1, 0, .4, 0, '#6ab8d8', .6, 10); for (const s of [-.62, .62]) k.box(.1, 1.3, .1, s, .3, 0, WOOD2); k.roof(1, .5, 1.7, 0, 1.55, 0, '#a23f3a', Math.PI / 2); }
  /* Podul de frânghie spre regat */
  { const A = new T.Vector3(...bridgeFrom), a = Math.atan2(A.z - cz, A.x - cx), B = new T.Vector3(cx + Math.cos(a) * (R - .5), cy + .05, cz + Math.sin(a) * (R - .5)), n = 12; for (let i = 0; i <= n; i++) { const t = i / n, q = A.clone().lerp(B, t); q.y -= Math.sin(t * Math.PI) * .35; const b = kit(q.x, q.y, q.z, Math.atan2(B.x - A.x, B.z - A.z), out, null); b.box(1.2, .08, .3, 0, 0, 0, i % 2 ? WOOD : '#8f6650'); if (i % 3 === 0) for (const s of [-.58, .58]) b.box(.07, .6, .07, s, 0, 0, WOOD2); } }

  /* Casele: cele mai mari, spre mijloc */
  const spots = ROWS.flatMap(([n, r], row) => Array.from({ length: n }, (_, i) => A0 - lotAt(i % 2 ? n - 1 - (i - 1) / 2 : i / 2, n, r)).map((a) => [a, r, row]));
  const glass = (from, color) => { for (let i = from; i < win.c.length; i += 3) { win.c[i] = color.r; win.c[i + 1] = color.g; win.c[i + 2] = color.b; } }, usual = col('#ff8a3a').multiplyScalar(1.1); glass(0, usual);
  const homes = people.map((home, i) => {
    const done = build(home, i), lit = win.c.length; glass(done.from, home.light ? col(home.light).multiplyScalar(1.15) : usual); if (lite) return done.home;
    /* Darurile, de o parte și de alta a ușii; cel mult trei din fiecare */
    const { raw, q } = done, spotAt = (n, side) => side * (.46 + n * .28) * q, Z = 1.32 * q;
    for (let n = 0; n < Math.min(3, home.gifts?.torta ?? 0); n++) { const x = spotAt(n, -1); raw.box(.06, .5, .06, x, 0, Z, WOOD2); raw.win(x, .6, Z, .15, .22); raw.win(x, .74, Z, .08, .14); }
    glass(lit, col('#ff7a22').multiplyScalar(1.5));
    for (let n = 0; n < Math.min(3, home.gifts?.floare ?? 0); n++) { const x = spotAt(n, 1); raw.box(.035, .3, .035, x, 0, Z, '#4f9a4a'); raw.box(.2, .05, .05, x, .1, Z, '#5cae52', .6); raw.tube(.05, .13, x, .28, Z, ['#ff4f5e', '#ff9ac4', '#ffd24a'][n], .13, 6); }
    grow(home, done);
    return done.home;
  });
  /* Locurile libere: câteva tufe, ca insula să nu pară goală */
  if (!lite) for (const [a, r] of spots.slice(people.length)) for (let n = 0; n < 4; n++) { const A = a + rnd(-.16, .16), q = r + rnd(-1.3, 1.3), k = kit(cx + Math.cos(A) * q, cy, cz + Math.sin(A) * q, rnd(0, 6), out, null), h = rnd(.22, .42); k.tube(h * .8, h, 0, 0, 0, n % 2 ? '#4f8a4a' : '#5f9a52', h * .45, 7); if (n % 2) k.tube(.07, .12, .1, h, .05, ['#ff9ac4', '#ffd24a'][n >> 1], .13, 6); }
  /** Ce și-a construit omul din mesaje (id-urile din api-server/src/bot/home-style.ts), fiecare la locul lui în curte. `gard2` e gardul îmbunătățit și îl înlocuiește pe `gard`. */
  function grow(home, { k }) {
    const has = (id) => home.built?.includes(id), best = (id) => (has(`${id}3`) ? 3 : has(`${id}2`) ? 2 : has(id) ? 1 : 0), IRON = '#2b2430', LEAF = '#4f9a4a', FLOWERS = ['#ff5f7e', '#ffd24a', '#c98aff', '#ffffff', '#ff8a3a'];
    /* Lumina fiecărui lucru are culoarea ei */
    const lit = (color, draw) => { const from = win.c.length; draw(); glass(from, color); }, hot = col('#ff7a22').multiplyScalar(1.5), gold = col('#ffc65a').multiplyScalar(1.3);
    /** Merge pe marginea curții, fără poartă: bucăți drepte, cu mijlocul și lungimea lor. */
    const around = (draw) => { for (const s of [-1, 1]) { draw(s * YW, 0, YD * 2, true); draw(s * (YW + .55) / 2, YD, YW - .55, false); } draw(0, -YD, YW * 2, false); };
    const posts = (gap, draw) => around((x, z, far, deep) => { const n = Math.round(far / gap); for (let i = 0; i <= n; i++) { const at = -far / 2 + i / n * far; draw(deep ? x : x + at, deep ? z + at : z); } });
    const fence = best('gard');
    if (fence === 1) { around((x, z, far, deep) => { for (const y of [.14, .32]) k.box(deep ? .05 : far, .06, deep ? far : .05, x, y, z, WOOD); }); posts(.65, (x, z) => k.box(.09, .5, .09, x, 0, z, WOOD2)); }
    if (fence > 1) {
      const tall = fence === 2 ? .4 : .2; around((x, z, far, deep) => { k.box(deep ? .16 : far, tall, deep ? far : .16, x, 0, z, STONE); k.box(deep ? .22 : far, .05, deep ? far : .22, x, tall, z, STONE2); });
      if (fence === 3) { around((x, z, far, deep) => k.box(deep ? .04 : far, .04, deep ? far : .04, x, .52, z, GOLD)); posts(.28, (x, z) => { k.box(.045, .42, .045, x, .22, z, IRON); k.cone(.05, .12, x, .64, z, GOLD, 4); }); }
      for (const [x, z] of [[-YW, YD], [YW, YD], [-YW, -YD], [YW, -YD], [-.55, YD], [.55, YD]]) { k.box(.28, tall + .35, .28, x, 0, z, STONE2); k.box(.34, .07, .34, x, tall + .35, z, STONE); if (fence === 3) k.tube(.1, .18, x, tall + .42, z, GOLD, .06, 7); }
      if (fence === 3) { for (const s of [-.55, .55]) k.box(.09, 1.3, .09, s, .5, YD, GOLD); k.box(1.25, .1, .12, 0, 1.78, YD, GOLD); k.cone(.16, .3, 0, 1.88, YD, GOLD, 4); }
    }
    if (has('alee')) { for (let n = 0; n < 6; n++) k.box(.52, .05, .2, n % 2 ? .03 : -.03, 0, .86 + n * .24, n % 2 ? STONE : STONE2); for (const s of [-1, 1]) for (let n = 0; n < 5; n++) k.box(.22, .05, .3, s * (.45 + n * .27), 0, .98 + (n % 2 ? .03 : -.03), n % 2 ? STONE2 : STONE); }
    const green = best('gradina'); if (green) for (const s of [-1.6, 1.6]) { k.box(.42, .1, 1.15, s, 0, -.15, '#5a3d2e'); for (let n = 0; n < 5; n++) { const z = -.6 + n * .22, x = s + (n % 2 ? .09 : -.09); k.box(.16, .16, .16, x, .1, z, LEAF, n); k.tube(.05, .1, x, .25, z, FLOWERS[(n + (s > 0 ? 2 : 0)) % 5], .11, 6); } }
    if (green > 1) { // arcul de trandafiri de pe alee și tufele din spate
      for (const s of [-.5, .5]) { k.box(.08, 1.15, .08, s, 0, 1.45, LEAF); for (let n = 0; n < 4; n++) k.tube(.05, .09, s + (n % 2 ? .06 : -.06), .2 + n * .26, 1.5, n % 2 ? '#ff4f7e' : '#ffd0e0', .1, 6); }
      k.box(1.16, .14, .22, 0, 1.15, 1.45, LEAF); for (let n = 0; n < 5; n++) k.tube(.06, .1, -.46 + n * .23, 1.26, 1.5, n % 2 ? '#ffd0e0' : '#ff4f7e', .11, 6);
      for (const x of [-1.55, .1, 1.45]) { k.tube(.26, .34, x, 0, -1.72, LEAF, .16, 7); for (const o of [-.13, .1]) k.tube(.05, .09, x + o, .3, -1.62, FLOWERS[x > 1 ? 1 : x > 0 ? 2 : 0], .1, 6); }
    }
    const lamp = (x, z, c, h = 1.15) => { k.box(.1, h, .1, x, 0, z, c); k.box(.3, .05, .3, x, h, z, c); for (const t of [0, Math.PI / 2]) k.win(x, h + .18, z, .22, .28, t); k.cone(.24, .2, x, h + .33, z, c, 4); };
    const lamps = best('felinare'); if (lamps) lit(lamps > 1 ? gold : usual, () => { for (const s of [-.85, .85]) lamp(s, 1.7, lamps > 1 ? GOLD : IRON);
      if (lamps > 1) { for (const s of [-1, 1]) { lamp(s * 2.6, 1.72, GOLD); lamp(s * 2.6, -1.72, GOLD); for (let n = 1; n < 8; n++) k.win(s * (.85 + n / 8 * 1.75), 1.28 - Math.sin(n / 8 * Math.PI) * .3, 1.71, .08, .1); for (let n = 1; n < 12; n++) k.win(s * 2.6, 1.28 - Math.sin(n / 12 * Math.PI) * .4, 1.72 - n / 12 * 3.44, .08, .1, Math.PI / 2); } } });
    if (has('foc')) { const [X, Z] = YARD.foc; for (let n = 0; n < 7; n++) { const a = n / 7 * 6.2832; k.box(.1, .09, .1, X + Math.cos(a) * .22, 0, Z + Math.sin(a) * .22, STONE2, a); } k.box(.34, .07, .07, X, .05, Z, WOOD2, .7); k.box(.34, .07, .07, X, .08, Z, WOOD, -.7); lit(hot, () => { k.win(X, .26, Z, .2, .3, .4); k.win(X, .3, Z, .14, .4, 1.9); }); k.box(.5, .13, .14, X + .02, 0, Z - .42, WOOD); }
    const water = best('fantana'); if (water) { const [X, Z] = YARD.fantana, f = water > 1 ? 1.5 : 1, B = water > 1 ? '#e6dfe8' : STONE; k.tube(.36 * f, .24, X, 0, Z, B, .38 * f, 10); k.tube(.29 * f, .04, X, .23, Z, '#6ac8e8', .29 * f, 10); k.tube(.08 * f, .55, X, .1, Z, STONE2, .06 * f, 6); k.tube(.1 * f, .05, X, .6, Z, B, .2 * f, 8); k.tube(.05 * f, .14, X, .65, Z, '#a8e4f6', .02, 6);
      if (water > 1) { k.tube(.24, .03, X, .66, Z, '#6ac8e8', .24, 8); k.tube(.07, .4, X, .65, Z, B, .05, 6); k.tube(.07, .05, X, 1.05, Z, GOLD, .17, 8); k.tube(.06, .26, X, 1.1, Z, '#a8e4f6', .02, 6); for (let n = 0; n < 6; n++) { const a = n / 6 * 6.2832; k.box(.035, .42, .035, X + Math.cos(a) * .33, .24, Z + Math.sin(a) * .33, '#a8e4f6', a); } } }
    if (has('copac')) { const [X, Z] = YARD.copac; k.tube(.15, .95, X, 0, Z, WOOD2, .09, 6); for (const [x, y, z, r, c] of [[0, .75, 0, .52, '#f08ab4'], [-.34, .68, .12, .34, '#ffb0cf'], [.34, .8, -.06, .36, '#ffa0c4'], [.04, 1.12, .04, .36, '#ffc4da']]) { k.tube(r * .7, r * .6, X + x, y, Z + z, c, r, 7); k.tube(r, r * .6, X + x, y + r * .6, Z + z, c, r * .45, 7); } for (const [x, z] of [[-.5, .3], [.3, .4], [.55, .1], [-.2, .5]]) k.box(.07, .02, .07, X + x, 0, Z + z, '#ffc4da', x); }
    if (has('iaz')) { const X = .7, Z = -1.42; for (const [x, r] of [[-.2, .38], [.25, .42]]) { k.tube(r + .07, .07, X + x, 0, Z, STONE2, r + .04, 11); k.tube(r, .03, X + x, .06, Z, '#4fb4dc', r, 11); } k.tube(.1, .02, X - .3, .09, Z + .12, LEAF, .1, 7); k.tube(.09, .02, X + .42, .09, Z - .14, LEAF, .09, 7); k.tube(.03, .07, X + .42, .1, Z - .14, '#ff9ac4', .07, 6); k.box(.16, .09, .1, X + .2, .09, Z + .16, '#ffffff', .5); k.box(.08, .09, .08, X + .27, .15, Z + .12, '#ffffff', .5); k.box(.05, .03, .04, X + .33, .18, Z + .09, '#ffa53a', .5); }
    if (has('fierarie')) { const [X, Z] = YARD.fierarie; for (const x of [-.36, .36]) for (const z of [-.32, .32]) k.box(.08, .8, .08, X + x, 0, Z + z, WOOD2); k.roof(.98, .42, .92, X, .8, Z, '#4b4766'); k.box(.3, .42, .34, X - .2, 0, Z - .12, STONE2); k.box(.14, 1.25, .14, X - .2, .3, Z - .2, STONE2); lit(hot, () => { k.win(X - .2, .26, Z + .06, .18, .18); k.win(X - .2, .44, Z - .1, .24, .08); }); k.box(.12, .2, .12, X + .18, 0, Z + .14, WOOD); k.box(.3, .1, .13, X + .18, .2, Z + .14, IRON); }
    const tower = best('turn'); if (tower) { const [X, Z] = YARD.turn, f = tower > 1 ? 1.25 : 1, H = tower > 1 ? 2.9 : 1.75; k.tube(.31 * f, H, X, 0, Z, STONE, .25 * f, 8); k.tube(.35 * f, .14, X, H, Z, STONE2, .35 * f, 8); for (const x of [-.22, .22]) for (const z of [-.22, .22]) k.box(.07, .2, .07, X + x * f, H + .12, Z + z * f, WOOD2); k.cone(.42 * f, .62 * f, X, H + .3, Z, home.color, 8);
      if (tower > 1) { k.tube(.37, .1, X, 1.35, Z, STONE2, .37, 8); k.flag(X, H + .95, Z, home.flag ?? home.color); } lit(usual, () => { for (const y of tower > 1 ? [.9, 1.75, 2.45] : [1.3]) k.win(X, y, Z + .28 * f, .13, .26); k.win(X, H + .23, Z, .22 * f, .16); }); }
    if (has('moara')) { const [X, Z] = YARD.moara; k.tube(.44, 1.5, X, 0, Z, '#d8c4ae', .28, 8); k.tube(.47, .16, X, 0, Z, STONE2, .45, 8); k.cone(.38, .5, X, 1.5, Z, home.color, 8); k.box(.2, .36, .06, X, .1, Z + .42, WOOD2); k.box(.08, .08, .3, X, 1.48, Z + .36, WOOD2); for (let n = 0; n < 4; n++) { const a = .4 + n * Math.PI / 2; k.spin(.05, .95, .04, X, 1.52, Z + .5, WOOD2, a); k.spin(.24, .62, .025, X - Math.sin(a) * .3, 1.52 + Math.cos(a) * .3, Z + .51, '#f2ede4', a); } k.box(.13, .13, .08, X, 1.455, Z + .53, GOLD); lit(usual, () => k.win(X, .95, Z + .36, .16, .2)); }
    const wyrm = best('statuie'); if (wyrm) { const [X, Z] = YARD.statuie, f = wyrm > 1 ? 1.65 : 1, H = wyrm > 1 ? .3 : .4, at = (y) => H + (y - .4) * f; k.box(.56 * f, .3, .56 * f, X, 0, Z, STONE2); if (wyrm === 1) k.box(.44, .1, .44, X, .3, Z, STONE); k.cone(.2 * f, .62 * f, X, H, Z, GOLD, 7); k.box(.11 * f, .34 * f, .12 * f, X, at(.82), Z + .05 * f, GOLD); k.box(.15 * f, .13 * f, .3 * f, X, at(1.1), Z + .14 * f, GOLD); for (const s of [-1, 1]) { k.box(.36 * f, .34 * f, .04 * f, X + s * .27 * f, at(.68), Z - .08 * f, GOLD, s * .5); k.box(.05 * f, .14 * f, .05 * f, X + s * .05 * f, at(1.2), Z + .02 * f, GOLD); } k.box(.08 * f, .08 * f, .4 * f, X, at(.42), Z - .26 * f, GOLD);
      if (wyrm > 1) { for (const s of [-1, 1]) { k.box(.3, .42, .06, X + s * .78, at(.86), Z - .2, GOLD, s * .8); k.cone(.07, .3, X + s * .34, .3, Z + .34, GOLD, 5); } lit(hot, () => { for (const s of [-.09, .09]) k.win(X + s, at(1.17), Z + .48, .06, .06); k.win(X, at(1.06), Z + .6, .14, .1); }); } }
    if (has('portal')) { const [X, Z] = YARD.portal; k.tube(.5, .1, X, 0, Z, STONE2, .44, 9); for (const s of [-.36, .36]) { k.box(.17, 1.15, .22, X + s, .1, Z, STONE2); k.box(.11, .11, .26, X + s, .5, Z, GOLD); k.cone(.1, .26, X + s, 1.42, Z, '#b478ff', 5); } k.box(.95, .18, .26, X, 1.24, Z, STONE); k.box(.2, .2, .3, X, 1.24, Z, GOLD); lit(col('#9a4aff').multiplyScalar(1.35), () => k.win(X, .67, Z, .56, 1.1)); lit(col('#e0b8ff').multiplyScalar(1.4), () => { k.win(X, .67, Z, .3, .7, .0); k.win(X, .67, Z + .03, .14, .36); k.win(X, .67, Z - .03, .14, .36); }); }
  }
  function build(home, i) {
    const from = win.c.length;
    const [a, r, row] = spots[i], size = SIZE, step = homeStep(home.level), x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r, roof = home.color, wall = ['#d8c4ae', '#c9b3a2', '#cdbfca', '#d9cdb8'][home.index % 4];
    const turn = Math.atan2(Math.cos(a), Math.sin(a)) + (row ? Math.PI : 0), raw = kit(x, cy, z, turn, out, win), q = size, k = { // aceeași trusă, micșorată cât încape în rând
      box: (w, h, d, X, y, Z, c, t) => raw.box(w * q, h * q, d * q, X * q, y * q, Z * q, c, t), tube: (R1, h, X, y, Z, c, r2 = R1, n) => raw.tube(R1 * q, h * q, X * q, y * q, Z * q, c, r2 * q, n), cone: (R1, h, X, y, Z, c, n) => raw.cone(R1 * q, h * q, X * q, y * q, Z * q, c, n),
      roof: (w, h, d, X, y, Z, c, t) => raw.roof(w * q, h * q, d * q, X * q, y * q, Z * q, c, t), spin: (w, h, d, X, y, Z, c, a) => raw.spin(w * q, h * q, d * q, X * q, y * q, Z * q, c, a), win: (X, y, Z, w = .24, h = .3, t) => raw.win(X * q, y * q, Z * q, w * q, h * q, t), crown: (R1, X, y, Z, c, n) => raw.crown(R1 * q, X * q, y * q, Z * q, c, n), flag: (X, y, Z, c) => raw.flag(X * q, y * q, Z * q, c) };
    if (lite) {
      const [w, h, d] = [[0, 0, 0], [1.15, .75, 1], [1.4, .95, 1.15], [1.85, 1.75, 1.3], [1.8, 2, 1.3]][step];
      if (step) { k.box(w, h, d, 0, 0, 0, step === 1 ? WOOD : step === 4 ? STONE : wall); k.win(-.35, h * .6, d / 2 + .02, .24, .32); if (step > 1) k.win(.35, h * .6, d / 2 + .02, .24, .32); }
      if (step < 4) k.roof((w || .95) + .35, h ? .95 : 1.05, (d || .95) + .35, 0, h, 0, roof); else for (const [X, Z, H] of [[-.9, .5, 2.4], [.9, .5, 2.4], [0, -.6, 3.1]]) { k.box(.6, H, .6, X, 0, Z, STONE2); k.cone(.46, .95, X, H, Z, roof, 6); }
      return { from, raw, q, home: { ...home, step, x, y: cy, z, q, turn, top: TOP[step] * q } };
    }
    raw.box(.55, .03, 1.5 * q, 0, 0, 1.3 * q, path); // cărarea de la ușă la stradă
    const door = (y0 = 0, Z = .6) => k.box(.34, .58, .08, 0, y0, Z, WOOD2);
    if (step === 0) { k.roof(1.25, 1.05, 1.3, 0, 0, 0, roof); k.box(.4, .62, .06, 0, 0, .65, '#2a1c24'); k.box(.06, 1.25, .06, 0, 0, .68, WOOD2); k.tube(.2, .08, .75, 0, .8, STONE2, .2, 6); k.win(.75, .16, .8, .16, .16); }
    if (step === 1) { k.box(1.15, .75, 1, 0, 0, 0, WOOD); k.roof(1.5, .75, 1.35, 0, .75, 0, roof); door(0, .52); k.win(.38, .45, .52, .2, .24); k.box(.2, .55, .2, -.4, 1, -.2, STONE2); }
    if (step === 2) { k.box(1.4, .95, 1.15, 0, 0, 0, wall); k.roof(1.75, .95, 1.5, 0, .95, 0, roof); door(0, .6); for (const s of [-.45, .45]) k.win(s, .56, .6, .24, .3); k.win(0, 1.28, .76, .2, .24); k.box(.24, .8, .24, .5, 1.05, -.2, STONE2); k.box(.5, .26, .06, -.95, 0, .72, WOOD); }
    if (step === 3) { k.box(1.75, .9, 1.2, 0, 0, 0, STONE); k.box(1.85, .85, 1.3, 0, .9, 0, wall); k.roof(1.6, 1, 2.1, 0, 1.75, 0, roof, Math.PI / 2); k.tube(.42, 2.1, .95, 0, .25, STONE, .4, 8); k.cone(.55, .95, .95, 2.1, .25, roof, 8); door(0, .62); for (const s of [-.5, .1, .45]) k.win(s, 1.32, .67, .22, .34); for (const s of [-.5, .45]) k.win(s, .5, .62, .22, .3); k.win(.95, 1.6, .67, .18, .3); }
    if (step === 4) { k.box(1.7, 1.7, 1.2, 0, 0, 0, STONE); k.crown(.7, 0, 1.7, 0, STONE, 8); for (const [X, Z, h] of [[-.95, .5, 2.2], [.95, .5, 2.2], [-.8, -.6, 2.8], [.7, -.6, 3.1]]) { k.tube(.38, h, X, 0, Z, STONE2, .34, 8); k.crown(.32, X, h, Z, STONE, 6); k.cone(.42, .95, X, h + .05, Z, roof, 8); k.win(X, h - .5, Z + .37, .16, .3); } k.box(.5, .85, .1, 0, 0, .6, '#1f1722'); for (const s of [-.42, 0, .42]) k.win(s, 1.25, .62, .18, .36); }
    if (home.flag) k.flag(step === 4 ? .7 : 0, [1.05, 1.45, 1.85, 2.7, 4][step], step === 4 ? -.6 : 0, home.flag);
    if (home.boost) { for (const s of [-.75, .75]) { k.box(.07, .5, .07, s, 0, .95, GOLD); k.win(s, .6, .95, .18, .18); } }
    return { from, raw, q, k, home: { ...home, step, x, y: cy, z, q, turn, top: TOP[step] * q + (home.flag ? .5 : 0) } };
  }
  /* Brazi pe margine */
  for (let i = 0; i < (lite ? 16 : 34); i++) { const a = rnd(0, 6.2832), r = rnd(17.35, 17.7), k = kit(cx + Math.cos(a) * r, cy, cz + Math.sin(a) * r, 0, out, null), h = rnd(.6, .95); if (Math.cos(a - A0) > .985) continue; k.tube(.09, .3, 0, 0, 0, WOOD2, .08, 5); k.cone(.42 * h, 1 * h, 0, .25, 0, S.snow ? '#3f5a58' : '#3f6a48', 6); k.cone(.3 * h, .8 * h, 0, .25 + .55 * h, 0, S.snow ? '#4a6864' : '#4a7a50', 6); }
  return { homes, land };
}
