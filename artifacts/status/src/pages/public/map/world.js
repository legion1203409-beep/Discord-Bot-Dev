/**
 * Harta Regatului: insula 3D, dragonul și drumurile. Doar desen: ce canal e la
 * fiecare loc și cât se vorbește vine din `update()`. Tipurile sunt în world.d.ts.
 */
import * as T from 'three';
import { createDragon } from './dragon';
import { HOMES_MAX, ISLANDS_MAX, YARD, buildIsland, islandSpots } from './village';
import { BUILDINGS } from './growth';
import { KINGDOM } from './places';
import { createSky } from './sky';
import { createCourse } from './course';
import { createCrowd } from './crowd';
import { createHero, createSparks } from './hero';
import { cutBox, cutCircle, keepReachable, makeGrid, nearest, sparkSpots } from './paths';
import { RING_COUNT, SPARKS } from './quests';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

/* Culorile fiecărui anotimp: pământul (trei nuanțe), drumul, copacii și ce cade din cer. */
const SEASONS = {
  iarna: { grass: ['#c3cbe6', '#aebbdc', '#dbe1f2'], road: '#a08f92', pines: ['#3f5a58', '#48506a', '#35504c', '#4f5a78'], leafy: null, snow: true, fall: ['#ffffff', .62, 1.5, .7] },
  primavara: { grass: ['#79a35f', '#5f8f5f', '#97b56c'], road: '#b89a80', pines: ['#3f6a4e', '#4a7a58'], leafy: ['#f3a9c6', '#f9cddb', '#e88fb4', '#8fbf6a'], share: .55, fall: ['#ffb8d2', .55, .8, 1.6] },
  vara: { grass: ['#7f9f4c', '#5f8f4a', '#a3b058'], road: '#c4a57e', pines: ['#35654a', '#437a50'], leafy: ['#4f924c', '#6aa84f', '#3f8250', '#8ab652'], share: .5, fall: null },
  toamna: { grass: ['#94804c', '#7c7048', '#ab8748'], road: '#a88a70', pines: ['#4a5f4a', '#5a6a4a'], leafy: ['#e07a2c', '#c94f28', '#e8ab3c', '#9a5a34'], share: .62, fall: ['#f0913a', .62, 1, 1.9] },
};
/* Când răsare și apune soarele. */
const SUN = { iarna: [7.7, 17.2], primavara: [6.6, 19.8], vara: [5.7, 21.2], toamna: [7, 18.6] };

/** Unghiul camerei; distanțele sunt gândite la 26 de grade, deci `NEAR` le potrivește. */
const LENS = 40, NEAR = Math.tan(13 * Math.PI / 180) / Math.tan(LENS / 2 * Math.PI / 180);

/* Zidurile locurilor: dreptunghiuri (mijloc, jumătate de lățime, de adâncime) și stâlpi (mijloc, rază), față de mijlocul locului; apoi unde e ușa. */
const WALLS = { castel: [[0, 0, 3.95, 3.4]], taverna: [[.6, .1, 2.45, 1.5]], galeria: [[0, 0, 1.75, 1.35]], hanul: [[.4, .1, 2.2, 1.45]], solia: [[.3, -.1, 1.6, 1.2]], poarta: [[-2.7, 0, 1.45, .45], [2.7, 0, 1.45, .45]] };
const POSTS = {
  piata: [[0, 0, .95], ...Array.from({ length: 6 }, (_, i) => [Math.cos(i / 6 * 6.2832 + .3) * 1.9, Math.sin(i / 6 * 6.2832 + .3) * 1.9, .72])], turnul: [[0, 0, 1.55]], sfatul: [[0, 0, 1.95]], poarta: [[-1.25, 0, .86], [1.25, 0, .86]],
  arena: Array.from({ length: 18 }, (_, i) => i).filter((i) => i !== 4 && i !== 5).map((i) => [Math.cos(i / 18 * 6.2832) * 2.4, Math.sin(i / 18 * 6.2832) * 2.4, .66]),
};
const DOORS = { castel: [0, 4.1], taverna: [0, 2.2], piata: [0, 3.1], galeria: [0, 2], arena: [0, 1], hanul: [-.4, 2.1], poarta: [0, -1.7], turnul: [0, 2.2], sfatul: [0, 2.6], solia: [0, 1.8] };
const TURNS = { castel: .12, taverna: .35, piata: .2, galeria: -.25, arena: 0, hanul: .5, poarta: .35, turnul: .3, sfatul: 0, solia: .45 };
/* Plimbarea pornește de lângă Poartă, dintr-un loc deschis; apoi de unde te-ai oprit ultima dată. */
const START = [12.8, 9.2];
let leftAt = null;

/** Pornește harta în `host`; aruncă o eroare dacă browserul nu are WebGL. */
export function createWorld(host, pinHost, { onChoose, onFollow, onHome, onTreasure, onMode, onNear, onSpark, onRide, onDoor }, look) {
  const S = SEASONS[look.season], xmas = look.holiday === 'craciun', spooky = look.holiday === 'halloween', has = (id) => BUILDINGS.findIndex((item) => item.id === id) < look.built;
  const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const gl = new T.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  const stop = new AbortController(), on = (target, type, fn, options) => target.addEventListener(type, fn, { ...options, signal: stop.signal });
  const PLACES = KINGDOM.map((p) => ({ ...p, open: false, n: 0, people: 0, last: null, heat: 0, pulse: 0 }));
  const heatOf = (p) => !p.open ? 0 : 1 - Math.exp(-(p.voice ? p.people / 4.5 : p.n / 42));
  let chosen = null;
  const pins = PLACES.map((p) => {
    const el = document.createElement('button'), name = document.createElement('b'), channel = document.createElement('span');
    el.type = 'button'; el.className = 'kmap-pin'; el.tabIndex = -1; el.dataset.off = '1'; name.textContent = p.name; el.append(name, channel);
    on(el, 'click', () => (walking ? goTo(p.id) : onChoose(p.id))); pinHost.append(el); return el;
  });
  let dead = false;
  let seed = 7;
  const rnd = (a = 0, b = 1) => { seed = (seed * 16807) % 2147483647; return a + (b - a) * (seed / 2147483647); };
  const col = (h) => new T.Color(h);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  gl.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75));
  gl.toneMapping = T.ACESFilmicToneMapping; gl.toneMappingExposure = 1.25;
  gl.shadowMap.enabled = true; gl.shadowMap.type = T.PCFSoftShadowMap; gl.shadowMap.autoUpdate = false;
  host.prepend(gl.domElement);
  gl.domElement.setAttribute('role', 'img'); gl.domElement.setAttribute('aria-label', 'Harta 3D a regatului; locurile sunt și în listă');
  const scene = new T.Scene();
  const cam = new T.PerspectiveCamera(LENS, 1, 1.5, 900);
  const hemi = new T.HemisphereLight(0xa99be0, 0x4a2a30, 1.15); scene.add(hemi);
  const moon = new T.DirectionalLight(0xc3c4ff, 2.3);
  moon.position.set(-24, 34, 8); moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048); Object.assign(moon.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 5, far: 90 });
  moon.shadow.bias = -.0016; moon.shadow.normalBias = .32; scene.add(moon);

  /* Drumuri și râul de lavă */
  const at = (id) => { const p = PLACES.find((q) => q.id === id); return [p.x, p.z]; };
  const FORK = [-8.4, 6.2], CROSS = [7.6, 2.6], BRIDGE = [[-2.6, 4.2], [-6.6, 5.2]];
  const line = (...pts) => new T.CatmullRomCurve3(pts.map(([x, z]) => new T.Vector3(x, 0, z)), false, 'catmullrom', .6);
  const ROADS = [
    ['taverna', 'cross', line(at('taverna'), [5.4, 2.6], CROSS)], ['cross', 'piata', line(CROSS, [8.6, -1], at('piata'))],
    ['cross', 'arena', line(CROSS, [10.2, 3.2], at('arena'))], ['cross', 'hanul', line(CROSS, [7, 6], at('hanul'))],
    ['hanul', 'poarta', line(at('hanul'), [7.4, 10], at('poarta'))], ['piata', 'galeria', line(at('piata'), [11.4, -5.4], at('galeria'))],
    ['piata', 'castel', line(at('piata'), [6.6, -8.4], [3.6, -8.6], [1, -9])], ['castel', 'solia', line([1, -9], [-1, -7.4], at('solia'))],
    ['taverna', 'fork', line(at('taverna'), [-.4, 3.2], ...BRIDGE, FORK)], ['fork', 'turnul', line(FORK, [-10.6, 5.4], at('turnul'))],
    ['fork', 'sfatul', line(FORK, [-9.6, 8.4], at('sfatul'))], ['arena', 'poarta', line(at('arena'), [13.4, 9], at('poarta'))],
  ].map(([a, b, curve]) => ({ a, b, curve, len: curve.getLength(), pts: curve.getSpacedPoints(26) }));
  const RIVER = line([-12, -10.4], [-10.6, -6.4], [-7.2, -2.6], [-5.2, 1.2], [-4.6, 4.8], [-5.2, 9], [-4.2, 13], [-4.6, 21]);
  const riverPts = RIVER.getSpacedPoints(70);
  const near = (pts, x, z) => { let d = 1e9; for (const p of pts) d = Math.min(d, (p.x - x) ** 2 + (p.z - z) ** 2); return Math.sqrt(d); };
  const roadGap = (x, z) => ROADS.reduce((d, r) => Math.min(d, near(r.pts, x, z)), 1e9);
  const noise = (x, z) => Math.sin(x * .7 + z * .31) * .5 + Math.sin(x * .23 - z * .83 + 2) * .5 + Math.sin(x * 1.9 + z * 1.4) * .16;
  const edge = (a) => 19 + Math.sin(a * 3 + 1) * 1.1 + Math.sin(a * 7) * .7 + Math.sin(a * 17 + 2) * .35;
  const MILL = [16.2, 8.4], STATUE = [.2, 11], TREE = [6.1, 4.3], FARM = [10.9, -10.9], LIGHT = [17.4, 1.1], GEMS = [-16.4, -3], GATE = [-5.2, -14.4], TAKEN = [has('moara') && [...MILL, 1.6], has('ferma') && [...FARM, 2.7], has('farul') && [...LIGHT, 1.3], has('cristalele') && [...GEMS, 1.6], has('portalul') && [...GATE, 2.4], has('statuia') && [...STATUE, 1.7], xmas && [...TREE, 1.1], has('portul') && [6.2, 16.6, 1.6]].filter(Boolean);
  const pads = [];
  function ground(x, z) {
    let y = .7 + noise(x, z) * .45;
    y += 3.8 * Math.exp(-((x - 1) ** 2 + (z + 12) ** 2) / 34) + 1.6 * Math.exp(-((x + 13) ** 2 + (z - 2) ** 2) / 26);
    const dv = Math.hypot(x + 12.4, z + 10.6);
    if (dv < 9) y += Math.max(0, 8.6 * (1 - dv / 7.4) ** 1.5 || 0) + Math.sin(Math.atan2(z + 10.6, x + 12.4) * 7) * .28 * smooth(7, 3, dv);
    if (dv < 1.7) y = Math.min(y, 5.6 - (1.7 - dv) * .8);
    for (const p of PLACES) { const t = 1 - smooth(p.r * .75, p.r * 1.5, Math.hypot(x - p.x, z - p.z)); y += (p.y - y) * t; }
    for (const [px, pz, q, level] of pads) { const d = Math.hypot(x - px, z - pz); if (d < q * 1.6) y += (level - y) * (1 - smooth(q * .85, q * 1.6, d)); }
    const w = near(riverPts, x, z); if (dv > 1.4 && w < 1.9) y -= (1 - smooth(.5, 1.9, w)) * .75;
    return y;
  }

  /* Clădirile noi stau pe loc drept */
  for (const [x, z, q] of TAKEN) if (x !== 6.2) pads.push([x, z, q, ground(x, z)]);

  /* Un singur obiect mare din toate formele: se desenează dintr-un foc. */
  const bag = () => ({ p: [], n: [], c: [] });
  function add(out, geo, color, m, jitter = .05) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (m) g.applyMatrix4(m);
    g.computeVertexNormals();
    const P = g.attributes.position.array, N = g.attributes.normal.array, c = col(color), k = 1 + rnd(-jitter, jitter);
    for (let i = 0; i < P.length; i++) { out.p.push(P[i]); out.n.push(N[i]); }
    for (let i = 0; i < P.length / 3; i++) out.c.push(c.r * k, c.g * k, c.b * k);
  }
  function mesh(out, mat) {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(out.p, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(out.n, 3)); g.setAttribute('color', new T.Float32BufferAttribute(out.c, 3));
    return new T.Mesh(g, mat);
  }
  const still = bag(), town = bag();

  { /* Pământul, pe cercuri, ca marginea să se lege cu stânca */
    const R = 84, A = 150, v = [], c = [];
    const grass = S.grass.map(col), road = col(S.road), burnt = col('#2a1c20'), rock = col(S.snow ? '#a9b0cc' : '#6b6070'), dark = col('#33293a');
    const pt = (i, j) => { const a = j / A * Math.PI * 2, r = edge(a) * Math.pow(i / R, .8), x = Math.cos(a) * r, z = Math.sin(a) * r; return [x, ground(x, z), z]; };
    const grid = Array.from({ length: R + 1 }, (_, i) => Array.from({ length: A }, (_, j) => pt(i, j)));
    const shade = (x, y, z) => {
      const n = noise(x * 1.4 + 3, z * 1.4), out = grass[0].clone().lerp(n > 0 ? grass[1] : grass[2], Math.min(1, Math.abs(n) * .9));
      out.multiplyScalar(1 + rnd(-.07, .07));
      if (y > 3.4 && z < 0) out.lerp(rock, smooth(3.4, 5, y));
      const dv = Math.hypot(x + 12.4, z + 10.6); if (dv < 8) out.lerp(dark, 1 - smooth(4, 8, dv));
      out.lerp(burnt, .9 * (1 - smooth(.9, 2.3, near(riverPts, x, z))));
      out.lerp(road, .85 * (1 - smooth(.34, .66, roadGap(x, z))));
      for (const p of PLACES) out.lerp(road, .5 * (1 - smooth(p.r * .55, p.r * .95, Math.hypot(x - p.x, z - p.z))));
      return out;
    };
    const tri = (a, b, d) => { v.push(...a, ...b, ...d); const s = shade((a[0] + b[0] + d[0]) / 3, (a[1] + b[1] + d[1]) / 3, (a[2] + b[2] + d[2]) / 3); for (let k = 0; k < 3; k++) c.push(s.r, s.g, s.b); };
    for (let i = 0; i < R; i++) for (let j = 0; j < A; j++) {
      const k = (j + 1) % A;
      if (i) tri(grid[i][j], grid[i][k], grid[i + 1][j]);
      tri(grid[i][k], grid[i + 1][k], grid[i + 1][j]);
    }
    const cliff = [col('#8d7484'), col('#77607a'), col('#5f4a68'), col('#4a3858')];
    let up = grid[R];
    [[-1.6, .97], [-4.6, .86], [-8.4, .62], [-13, .2]].forEach(([y, k], q) => {
      const low = up.map(([, , ], j) => { const a = j / A * Math.PI * 2, r = edge(a) * k * (1 + Math.sin(j * 1.7 + q) * .035 + rnd(-.03, .03)); return [Math.cos(a) * r, y + rnd(-.6, .6), Math.sin(a) * r]; });
      for (let j = 0; j < A; j++) for (const [a, b, d] of [[up[j], up[(j + 1) % A], low[j]], [up[(j + 1) % A], low[(j + 1) % A], low[j]]]) {
        v.push(...a, ...b, ...d); const s = cliff[q].clone().multiplyScalar(1 + rnd(-.16, .16)); for (let t = 0; t < 3; t++) c.push(s.r, s.g, s.b);
      }
      up = low;
    });
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(v, 3)); g.setAttribute('color', new T.Float32BufferAttribute(c, 3)); g.computeVertexNormals();
    const m = new T.Mesh(g, new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })); m.receiveShadow = m.castShadow = true; scene.add(m);
  }

  /* Lava curge: panglică din vulcan până cade peste margine */
  const lava = new T.ShaderMaterial({
    uniforms: { t: { value: 0 } },
    vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `uniform float t;varying vec2 u;
      float h(vec2 p){return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5);}
      float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
      void main(){vec2 p=vec2(u.x*3.,u.y*2.-t*.55);float a=n(p*2.+n(p*3.+t*.2)*1.6),c=smoothstep(.35,.75,a);
      float e=1.-pow(abs(u.x*2.-1.),4.);vec3 k=mix(vec3(.55,.07,.02),mix(vec3(1.,.32,.05),vec3(1.,.82,.36),smoothstep(.6,1.,a)),c);
      k*=.45+.75*e;gl_FragColor=vec4(k*k*(1.+1.5*c),1.);}`,
  });
  {
    const v = [], u = [], N = 110, pts = RIVER.getSpacedPoints(N), row = [];
    pts.forEach((p, i) => {
      const q = pts[Math.min(N, i + 1)], o = pts[Math.max(0, i - 1)], d = new T.Vector2(q.x - o.x, q.z - o.z).normalize(), w = .72 + Math.sin(i * .5) * .1;
      const out = Math.hypot(p.x, p.z) - edge(Math.atan2(p.z, p.x) + (p.z < 0 ? Math.PI * 2 : 0));
      let y = ground(p.x, p.z) + .3; if (out > -.3) y -= (out + .3) ** 2 * 5;
      row.push([[p.x - d.y * w, y, p.z + d.x * w], [p.x + d.y * w, y, p.z - d.x * w], i * .2]);
    });
    for (let i = 0; i < N; i++) {
      if (row[i][0][1] < -13) break;
      const [a, b, s] = row[i], [c, d, e] = row[i + 1];
      v.push(...a, ...b, ...c, ...b, ...d, ...c); u.push(0, s, 1, s, 0, e, 1, s, 1, e, 0, e);
    }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(v, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(u, 2));
    lava.side = T.DoubleSide; scene.add(new T.Mesh(g, lava));
    const pool = new T.Mesh(new T.CircleGeometry(1.75, 24), lava); pool.rotation.x = -Math.PI / 2; pool.position.set(-12.4, 5.35, -10.6); scene.add(pool);
  }

  /* Trusa de construit. w = ferestre, în culoarea locului */
  const kit = (px, py, pz, turn, out, win) => {
    const base = new T.Matrix4().makeRotationY(turn).setPosition(px, py, pz);
    const put = (geo, color, x, y, z, ry = 0, rx = 0, rz = 0, to = out) => add(to, geo, color, base.clone().multiply(new T.Matrix4().makeRotationFromEuler(new T.Euler(rx, ry, rz)).setPosition(x, y, z)));
    const k = {
      box: (w, h, d, x, y, z, c, ry = 0) => put(new T.BoxGeometry(w, h, d), c, x, y + h / 2, z, ry),
      tube: (r, h, x, y, z, c, r2 = r, n = 9) => put(new T.CylinderGeometry(r2, r, h, n), c, x, y + h / 2, z, .2),
      cone: (r, h, x, y, z, c, n = 9) => { put(new T.ConeGeometry(r, h, n), c, x, y + h / 2, z, .2); if (S.snow) put(new T.ConeGeometry(r * .66, h * .62, n), SNOW, x, y + h * .69 + .03, z, .2); },
      roof: (w, h, d, x, y, z, c, ry = 0) => { const s = new T.Shape([new T.Vector2(-w / 2, 0), new T.Vector2(w / 2, 0), new T.Vector2(0, h)]); const g = new T.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }); g.translate(0, 0, -d / 2); put(g, c, x, y, z, ry); if (S.snow) { const q = new T.ExtrudeGeometry(new T.Shape([new T.Vector2(-w * .34, h * .32), new T.Vector2(w * .34, h * .32), new T.Vector2(0, h)]), { depth: d * .98, bevelEnabled: false }); q.translate(0, .06, -d * .49); put(q, SNOW, x, y, z, ry); } },
      spin: (w, h, d, x, y, z, c, rz) => put(new T.BoxGeometry(w, h, d).translate(0, h / 2, 0), c, x, y, z, 0, 0, rz),
      win: (x, y, z, w = .24, h = .36, ry = 0) => put(new T.BoxGeometry(w, h, .07), '#fff', x, y, z, ry, 0, 0, win),
      flag: (x, y, z, c) => { put(new T.CylinderGeometry(.03, .03, 1.1, 4), '#c9b08d', x, y + .55, z); put(new T.BoxGeometry(.62, .34, .03), c, x + .33, y + .9, z, 0, 0, -.12); },
      crown: (r, x, y, z, c, n = 8) => { for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; put(new T.BoxGeometry(.2, .28, .2), c, x + Math.cos(a) * r, y + .14, z + Math.sin(a) * r, -a); } },
    };
    k.house = (w, h, d, x, z, wall, roof, ry = 0) => { k.box(w, h, d, x, 0, z, wall, ry); k.roof(w + .3, h * .75, d + .3, x, h, z, roof, ry); };
    return k;
  };
  const SNOW = '#eef2ff', STONE = '#8d8098', STONE2 = '#6f6480', WOOD = '#7c5646', WOOD2 = '#543a36', PLASTER = '#c9b3a2', RED = '#a23f3a', SLATE = '#4b4766', GOLD = '#d7a45a';
  const DRAW = {
    castel(k) {
      for (const [x, z] of [[-3, 2.4], [3, 2.4], [-3, -2.4], [3, -2.4]]) { k.tube(.8, 3, x, 0, z, STONE, .72); k.crown(.72, x, 3, z, STONE); k.cone(.78, 1.5, x, 3.1, z, SLATE); k.win(x, 2, z + .78); }
      for (const [w, d, x, z] of [[5, .5, 0, -2.4], [.5, 4.2, -3, 0], [.5, 4.2, 3, 0], [1.9, .5, -1.8, 2.4], [1.9, .5, 1.8, 2.4]]) k.box(w, 1.8, d, x, 0, z, STONE2);
      k.box(1.9, 2.4, .8, 0, 0, 2.4, STONE); k.box(.9, 1.4, .9, 0, 0, 2.42, '#1f1722'); k.crown(.85, 0, 2.4, 2.4, STONE, 6);
      k.box(3, 3.4, 2.6, 0, 0, -.8, STONE); k.roof(3.3, 1.5, 2.9, 0, 3.4, -.8, SLATE);
      k.tube(.95, 6, -1.1, 0, -1.4, STONE, .85); k.cone(1.12, 2.4, -1.1, 6, -1.4, RED); k.flag(-1.1, 8.3, -1.4, '#ff7a3c');
      k.tube(.62, 5, 1.4, 0, -1.2, STONE, .56); k.cone(.78, 1.8, 1.4, 5, -1.2, RED);
      for (const x of [-.9, 0, .9]) { k.win(x, 2.5, .52, .3, .6); k.win(x, 1.2, .52, .3, .5); }
      for (const y of [2.4, 3.8, 5.2]) k.win(-1.1, y, -.5, .24, .44); k.win(1.4, 4.2, -.62, .22, .4);
    },
    taverna(k) {
      k.box(3.2, 1.3, 2.2, 0, 0, 0, STONE2); k.box(3.4, 1.1, 2.4, 0, 1.3, 0, PLASTER); k.roof(2.9, 1.5, 3.8, 0, 2.4, 0, RED, Math.PI / 2);
      for (const x of [-1.6, -.5, .5, 1.6]) k.box(.12, 1.1, .1, x, 1.3, 1.22, WOOD2);
      k.house(1.5, 1.2, 1.6, 2.1, .4, PLASTER, RED); k.box(.5, 3.1, .5, -1.2, 0, -.7, STONE); k.box(.6, .95, .12, 0, 0, 1.12, WOOD2);
      for (const x of [-1.05, 0, 1.05]) k.win(x, 1.85, 1.24, .42, .5); for (const x of [-1, 1]) k.win(x, .75, 1.13, .46, .42); k.win(2.1, .7, 1.24, .4, .4);
      for (const z of [-.5, .5]) k.win(-1.74, 1.85, z, .4, .46, Math.PI / 2);
      for (const [x, z] of [[-1.5, 2], [.8, 2.3]]) { k.tube(.4, .42, x, 0, z, WOOD, .4, 8); k.box(.24, .26, .24, x + .6, 0, z, WOOD2); }
      k.box(.08, 1.7, .08, 1.3, 0, 1.9, WOOD2); k.box(.6, .42, .07, 1.3, 1.15, 1.95, GOLD);
    },
    piata(k) {
      k.tube(.75, .4, 0, 0, 0, STONE, .75, 10); k.tube(.16, 1.2, 0, 0, 0, STONE); k.cone(.4, .4, 0, 1.2, 0, STONE);
      const cloth = [RED, GOLD, '#6a5a9e', '#4f8074', '#c2683d', '#8c4a78'];
      for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + .3, x = Math.cos(a) * 1.9, z = Math.sin(a) * 1.9; k.box(1, .5, .6, x, 0, z, WOOD, -a + Math.PI / 2); for (const s of [-.42, .42]) k.box(.07, 1.25, .07, x - Math.sin(a) * s, 0, z + Math.cos(a) * s, WOOD2); k.roof(1.3, .45, 1, x, 1.2, z, cloth[i], -a + Math.PI / 2); k.win(x, .72, z, .5, .2, -a + Math.PI / 2); }
    },
    galeria(k) {
      k.box(3, .3, 2.2, 0, 0, 0, STONE); k.box(2.3, 1.7, 1.3, 0, .3, -.2, PLASTER);
      for (let i = 0; i < 5; i++) k.tube(.13, 1.7, -1.2 + i * .6, .3, .8, '#d9cbd6', .11, 7);
      k.box(3, .24, 2.2, 0, 2, 0, STONE); k.roof(3, .95, 2.2, 0, 2.24, 0, SLATE); for (const x of [-.75, 0, .75]) k.win(x, 1.15, .48, .4, .8); k.win(0, 2.6, 1.13, .34, .3);
    },
    arena(k) {
      for (let i = 0; i < 18; i++) { const a = i / 18 * Math.PI * 2; if (i === 4 || i === 5) continue; const x = Math.cos(a), z = Math.sin(a); k.box(.98, 1.7, .5, x * 2.6, 0, z * 2.6, STONE, -a + Math.PI / 2); k.box(.86, 1, .55, x * 2.1, 0, z * 2.1, STONE2, -a + Math.PI / 2); k.win(x * 2.88, .95, z * 2.88, .34, .62, -a + Math.PI / 2); if (i % 3 === 0) k.flag(x * 2.6, 1.7, z * 2.6, i % 2 ? RED : GOLD); }
      k.tube(1.8, .12, 0, 0, 0, '#c79a72', 1.8, 18); for (const s of [-.5, .5]) k.box(.1, .7, .1, s, .1, 0, WOOD);
      k.box(1.1, .08, .1, 0, .6, 0, GOLD, .6); k.win(0, .9, 0, .5, .3);
    },
    hanul(k) {
      k.box(2.5, 2.7, 1.9, -.4, 0, 0, PLASTER); k.roof(2.3, 1.3, 2.9, -.4, 2.7, 0, '#5d5a86', Math.PI / 2); k.box(1.7, 1.6, 2.4, 1.5, 0, .2, WOOD); k.roof(2, 1, 2.7, 1.5, 1.6, .2, '#5d5a86');
      k.box(2.6, .1, .5, -.4, 1.35, 1.1, WOOD2); for (const x of [-1.6, -.8, 0, .8]) k.box(.07, .4, .07, x, 1.4, 1.3, WOOD2);
      for (const x of [-1.2, -.4, .4]) { k.win(x, 2, .97, .34, .5); k.win(x, .75, .97, .34, .5); } for (const x of [1.15, 1.85]) k.win(x, .85, 1.42, .34, .5); k.box(.4, 3.9, .4, -1.2, 0, -.6, STONE2);
    },
    poarta(k) {
      for (const x of [-1.25, 1.25]) { k.tube(.72, 3, x, 0, 0, STONE, .66); k.crown(.62, x, 3, 0, STONE); k.cone(.72, 1.2, x, 3.1, 0, RED); k.win(x, 1.9, .7, .22, .42); }
      k.box(2, .9, .7, 0, 1.9, 0, STONE2); k.box(.16, 1.9, .5, -.6, 0, 0, WOOD2, .7); k.box(.16, 1.9, .5, .6, 0, 0, WOOD2, -.7); k.win(0, 2.35, .37, .7, .24);
      for (const x of [-2.9, 2.9]) k.box(2.1, 1.3, .45, x, 0, 0, STONE2);
    },
    turnul(k) {
      k.tube(1.35, 1, 0, 0, 0, STONE2, 1.15, 8); k.tube(.95, 5, 0, 1, 0, '#7a6d94', .72, 8); k.tube(1.15, .5, 0, 6, 0, STONE, 1.2, 8); k.tube(.85, 1, 0, 6.5, 0, '#7a6d94', .85, 8); k.cone(1.25, 2.2, 0, 7.4, 0, '#5b3f86', 8);
      for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; k.win(Math.cos(a) * .84, 7, Math.sin(a) * .84, .4, .6, -a + Math.PI / 2); }
      for (const [y, a] of [[2.2, 1.3], [3.6, .7], [4.9, 1.6]]) k.win(Math.cos(a) * .9, y, Math.sin(a) * .9, .26, .46, -a + Math.PI / 2);
    },
    sfatul(k) {
      k.tube(1.75, .3, 0, 0, 0, STONE, 1.7, 8); for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2 + .4; k.tube(.12, 1.6, Math.cos(a) * 1.4, .3, Math.sin(a) * 1.4, PLASTER, .1, 6); }
      k.cone(2.05, 1.5, 0, 1.9, 0, '#4f7f79', 8); k.cone(.3, .6, 0, 3.3, 0, GOLD, 8); k.tube(.6, .5, 0, .3, 0, WOOD, .6, 8); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + .4; k.win(Math.cos(a) * 1.2, 1.55, Math.sin(a) * 1.2, .26, .32, -a); }
    },
    solia(k) {
      k.house(2, 1.7, 1.7, 0, 0, STONE, '#4f5f8c'); k.tube(.5, 3, 1.15, 0, -.4, STONE2, .46); k.cone(.66, 1.2, 1.15, 3, -.4, '#4f5f8c');
      for (const x of [-.55, .1]) k.win(x, 1.05, .87, .32, .56); k.win(1.15, 2.3, .08, .2, .4); k.flag(-1.1, 1.5, .9, GOLD); k.flag(-1.1, .8, 1.3, '#8fb3e8');
    },
  };
  const COLD = col('#3a2c40'), WARM = col('#ff8a3a').multiplyScalar(1.1), HOT = col('#ffe0a0').multiplyScalar(1.35);
  const blob = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.25, 'rgba(255,255,255,.45)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new T.CanvasTexture(c); })();
  const glowMat = (c, o) => ({ map: blob, color: c, opacity: o, transparent: true, blending: T.AdditiveBlending, depthWrite: false });
  for (const p of PLACES) {
    const win = bag(), turn = TURNS[p.id];
    DRAW[p.id](kit(p.x, p.y - .06, p.z, turn, still, win));
    p.glass = new T.MeshBasicMaterial({ color: 0xffffff }); const w = mesh(win, p.glass); w.geometry.deleteAttribute('color'); scene.add(w);
    p.light = new T.PointLight(0xff9a50, 0, p.r * 4.4, 1.6); p.light.position.set(p.x + .9, p.y + 2.1, p.z + p.r * .85); scene.add(p.light);
    p.pool = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial(glowMat(0xff7a35, 0))); p.pool.rotation.x = -Math.PI / 2; p.pool.position.set(p.x, p.y + .22, p.z); scene.add(p.pool);
    p.halo = new T.Sprite(new T.SpriteMaterial(glowMat(0xff9a55, 0))); p.halo.position.set(p.x, p.y + p.top * .38, p.z); scene.add(p.halo);
    p.ring = new T.Mesh(new T.RingGeometry(.94, 1, 48), new T.MeshBasicMaterial({ color: 0xffc27a, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, depthTest: false })); p.ring.rotation.x = -Math.PI / 2; p.ring.position.set(p.x, p.y + .3, p.z); scene.add(p.ring);
  }
  /* Podul */
  { const [a, b] = BRIDGE, x = (a[0] + b[0]) / 2, z = (a[1] + b[1]) / 2, k = kit(x, .75, z, -Math.atan2(b[1] - a[1], b[0] - a[0]), still, null); k.box(4.4, .22, 1.2, 0, 0, 0, STONE); for (const s of [-.58, .58]) { k.box(4.4, .3, .14, 0, .22, s, STONE2); for (const q of [-2, 0, 2]) k.box(.24, .6, .24, q, .2, s, STONE); } }
  /* Căsuțe și brazi, departe de drumuri și lavă */
  const free = (x, z, r) => Math.hypot(x, z) < edge(Math.atan2(z, x)) - 1.2 && near(riverPts, x, z) > r + 1.2 && Math.hypot(x + 12.4, z + 10.6) > 6.4 && PLACES.every((p) => Math.hypot(p.x - x, p.z - z) > p.r + r) && TAKEN.every(([a, b, q]) => Math.hypot(a - x, b - z) > q + r);
  const homes = []; const homeWin = bag();
  for (let i = 0; i < 900 && homes.length < 34; i++) {
    const x = rnd(-13, 18), z = rnd(-9, 17), g = roadGap(x, z);
    if (g < 1 || g > 2.3 || !free(x, z, 1) || homes.some(([a, b]) => Math.hypot(a - x, b - z) < 1.7)) continue;
    homes.push([x, z]); const s = rnd(.75, 1.1), k = kit(x, ground(x, z) - .15, z, rnd(-.6, .9), still, homeWin);
    k.house(1.05 * s, .85 * s, 1.1 * s, 0, 0, [PLASTER, '#a68f8f', '#b59a86'][i % 3], [RED, SLATE, '#7a4a3c', '#5d5a86'][i % 4]); k.win(-.2 * s, .45 * s, .57 * s, .2, .24); if (i % 2) k.win(.24 * s, .45 * s, .57 * s, .2, .24); k.box(.16, .5, .16, .3 * s, 1.1 * s, -.2, STONE2);
  }
  const homeGlass = new T.MeshBasicMaterial(); { const w = mesh(homeWin, homeGlass); w.geometry.deleteAttribute('color'); scene.add(w); }
  const bulbs = [], grove = []; let trees = 0;
  for (let i = 0; i < 4000 && trees < 330; i++) {
    const a = rnd(0, Math.PI * 2), r = 19 * Math.sqrt(rnd(.02, 1)), x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (look.homes?.length && x > 12 && Math.abs(z + .3) < 1.6) continue; // drumul spre podul membrilor
    if (!free(x, z, .5) || roadGap(x, z) < .95 || homes.some(([h, q]) => Math.hypot(h - x, q - z) < 1.1) || noise(x * 1.2, z * 1.2) < -.12) continue;
    trees++; const s = rnd(.65, 1.25); grove.push([x, z, .36 * s + .1]); const y = ground(x, z), c = S.pines[i % S.pines.length], k = kit(x, y - .1, z, rnd(0, 6), town, null);
    if (S.leafy && rnd() < S.share) { const f = S.leafy[Math.floor(rnd(0, 4))]; k.tube(.09 * s, .8 * s, 0, 0, 0, WOOD2, .07 * s, 5); for (const [q, h, dx, dz] of [[.5, 1.1, 0, 0], [.36, .9, .3, .12], [.34, 1, -.27, -.14]]) add(town, new T.IcosahedronGeometry(q * s, 0), f, new T.Matrix4().makeRotationY(i).setPosition(x + dx * s, y + h * s, z + dz * s), .1); continue; }
    if (xmas && trees % 3 === 0) for (let q = 0; q < 6; q++) { const t = q / 6, w = ((1 - t) * .62 + .07) * s; bulbs.push([x + Math.cos(q * 2.4) * w, y + (.45 + t * 1.05) * s, z + Math.sin(q * 2.4) * w]); }
    k.tube(.08 * s, .4 * s, 0, 0, 0, WOOD2, .07 * s, 5); k.cone(.55 * s, .95 * s, 0, .3 * s, 0, c, 6); k.cone(.4 * s, .85 * s, 0, .85 * s, 0, c, 6);
  }
  for (let i = 0; i < 90; i++) { const a = rnd(0, 6.28), r = rnd(3, 18.4), x = Math.cos(a) * r, z = Math.sin(a) * r; if (roadGap(x, z) < .8 || !PLACES.every((p) => Math.hypot(p.x - x, p.z - z) > p.r)) continue; add(town, new T.DodecahedronGeometry(rnd(.1, .32), 0), '#6d6078', new T.Matrix4().makeRotationY(a).setPosition(x, ground(x, z), z)); }
  const pumpkin = bag();
  if (spooky) for (let i = 0, n = 0; i < 900 && n < 46; i++) {
    const x = rnd(-14, 18), z = rnd(-9, 17), g = roadGap(x, z); if (g < .75 || g > 1.15 || !free(x, z, .1)) continue; n++;
    const s = rnd(.2, .34), y = ground(x, z), a = rnd(0, 6), m = (dx, dy, dz, q) => new T.Matrix4().makeRotationY(a).multiply(new T.Matrix4().compose(new T.Vector3(dx, dy, dz), new T.Quaternion(), q)).premultiply(new T.Matrix4().makeTranslation(x, y, z));
    add(still, new T.IcosahedronGeometry(s, 1), '#e8742a', m(0, s * .75, 0, new T.Vector3(1.15, .85, 1.15))); add(still, new T.CylinderGeometry(.02, .04, .14, 4), '#4a5a34', m(0, s * 1.65, 0, new T.Vector3(1, 1, 1)));
    for (const e of [-.4, .4]) add(pumpkin, new T.ConeGeometry(s * .22, s * .3, 3), '#fff', m(e * s, s * .95, s * 1.02, new T.Vector3(1, 1, .5))); add(pumpkin, new T.BoxGeometry(s * .95, s * .17, .05), '#fff', m(0, s * .5, s * 1.05, new T.Vector3(1, 1, 1)));
  }
  if (spooky) { const m = mesh(pumpkin, new T.MeshBasicMaterial({ color: 0xffd36a })); m.geometry.deleteAttribute('color'); scene.add(m); }
  if (xmas) { /* Bradul mare din mijloc */
    const [x, z] = TREE, y = ground(x, z), k = kit(x, y - .1, z, .4, town, null); k.tube(.2, .7, 0, 0, 0, WOOD2, .18, 7);
    [[1.25, 1.5, .5], [1.02, 1.4, 1.25], [.78, 1.25, 2], [.5, 1, 2.75]].forEach(([r, h, b]) => k.cone(r, h, 0, b, 0, '#2f6a4a', 9));
    add(town, new T.OctahedronGeometry(.26, 0), '#ffd76a', new T.Matrix4().makeTranslation(x, y + 3.95, z));
    for (let i = 0; i < 110; i++) { const t = i / 110, a = i * 2.4, w = (1 - t) * 1.42 + .14; bulbs.push([x + Math.cos(a) * w, y + .75 + t * 2.75, z + Math.sin(a) * w]); }
    for (const [i, c] of [[0, '#c93a3a'], [1, '#3a7ac9'], [2, '#e0b04a'], [3, '#5aa06a']]) k.box(.34, .28, .3, Math.cos(i * 1.6 + .5) * 1.25, .08, Math.sin(i * 1.6 + .5) * 1.25, c, i);
  }
  /* Ce s-a construit pe măsură ce a crescut serverul */
  const grow = bag(), growWin = bag(), turning = [], floating = [], plain = new T.MeshLambertMaterial({ vertexColors: true });
  /* O corabie cu balon; elicea se învârte singură */
  const sailing = (cloth) => {
    const b = bag(), w = bag(), ship = kit(0, 0, 0, 0, b, w), hull = (sz, sx, y0, c) => add(b, new T.CylinderGeometry(.62, .3, .8, 6).scale(sx, 1, sz), c, new T.Matrix4().makeTranslation(0, y0, 0));
    hull(2.6, 1.05, .1, '#8a5636'); ship.box(1.05, .1, 2.9, 0, .48, 0, '#b98556'); ship.box(.8, .62, .85, 0, .55, -.85, PLASTER); ship.roof(1, .34, 1.05, 0, 1.17, -.85, RED); ship.win(0, .9, -.4, .5, .22); for (const s of [-1, 1]) { ship.win(s * .42, .88, -.85, .3, .22, Math.PI / 2); for (const q of [-1, .9]) add(b, new T.CylinderGeometry(.025, .025, 1.55, 4), WOOD2, new T.Matrix4().makeRotationZ(s * -.18).setPosition(s * .52, 1.35, q)); }
    add(b, new T.IcosahedronGeometry(1, 2).scale(1, .92, 2.05), cloth, new T.Matrix4().makeTranslation(0, 2.75, 0)); for (const q of [-.95, 0, .95]) add(b, new T.TorusGeometry(Math.sqrt(1 - (q / 2.05) ** 2) * .97, .055, 5, 16), GOLD, new T.Matrix4().makeTranslation(0, 2.75, q));
    for (const [x, y1, ax] of [[0, 3.55, 0], [.62, 2.75, 1], [-.62, 2.75, 1]]) add(b, new T.BoxGeometry(ax ? .75 : .06, ax ? .06 : .75, .8), GOLD, new T.Matrix4().makeTranslation(x, y1, -1.85));
    const g = new T.Group(), prop = bag(); add(prop, new T.BoxGeometry(1.1, .12, .05), WOOD2); const pm = mesh(prop, plain); pm.position.set(0, .7, -1.72); const wm = mesh(w, new T.MeshBasicMaterial({ color: 0xffc877 })); wm.geometry.deleteAttribute('color'); const bm = mesh(b, plain); bm.castShadow = false; g.add(bm, wm, pm); g.scale.setScalar(1.25); scene.add(g); turning.push([pm, 'z', 9]); return g;
  };
  if (has('moara')) {
    const [x, z] = MILL, y = ground(x, z), k = kit(x, y - .1, z, .55, grow, growWin);
    k.tube(1.05, 2.7, 0, 0, 0, PLASTER, .72, 8); k.cone(.95, 1.05, 0, 2.7, 0, RED, 8); k.box(.5, .85, .1, 0, 0, 1, WOOD2); k.win(0, 1.75, .86, .3, .4); k.box(.14, .14, .5, 0, 2.62, .85, WOOD2);
    const b = bag(); for (let i = 0; i < 4; i++) { const m = new T.Matrix4().makeRotationZ(i * Math.PI / 2); add(b, new T.BoxGeometry(2.1, .07, .07).translate(1.05, 0, 0), WOOD2, m.clone()); add(b, new T.BoxGeometry(1.5, .46, .03).translate(1.3, .24, 0), '#efe2cc', m.clone()); }
    const m = mesh(b, plain), holder = new T.Group(); m.castShadow = false; holder.add(m); holder.position.set(x + Math.sin(.55) * 1.14, y + 2.6, z + Math.cos(.55) * 1.14); holder.rotation.y = .55; scene.add(holder); turning.push([m, 'z', .7]);
  }
  if (has('portul')) {
    const a = 1.24, R = edge(a), dx = Math.cos(a), dz = Math.sin(a), y = ground(dx * (R - 1), dz * (R - 1)), turn = Math.atan2(dx, dz), k = kit(dx * (R - .6), y, dz * (R - .6), turn, grow, growWin);
    k.box(1.3, .14, 4.6, 0, .02, 1.5, WOOD); for (const q of [-.4, 1.4, 3.4]) for (const s of [-.6, .6]) k.box(.13, .75, .13, s, .1, q, WOOD2); k.box(2.8, .14, 1.4, 0, .02, 3.6, WOOD);
    k.house(1.25, 1.1, 1.1, -1.7, -.9, PLASTER, '#3f6f8a'); k.win(-1.7, .6, -.32, .3, .36); k.box(.42, .4, .42, 1.1, .1, 3.4, '#a8744a'); k.box(.34, .32, .34, -1, .1, 3.9, '#c98f56'); k.box(.09, 1.7, .09, .95, 0, 4.1, WOOD2); k.win(.95, 1.72, 4.1, .2, .26);
    const g = sailing('#d9543c');
    g.position.set(dx * (R + 3.6) + dz * 2.2, y + .3, dz * (R + 3.6) - dx * 2.2); g.rotation.y = turn; floating.push([g, g.position.y, .28, 0]);
  }
  if (has('ferma')) {
    const [x, z] = FARM, y = ground(x, z), k = kit(x, y - .1, z, .6, grow, growWin); k.house(1.7, 1.25, 1.5, -1.1, -.5, '#a8443a', '#6a4a3a'); k.box(.6, .8, .08, -1.1, .02, .28, '#f0e2cc'); k.win(-1.1, 1.45, .28, .3, .3); k.tube(.42, 1.9, .15, 0, -1.2, STONE, .42, 9); k.cone(.48, .6, .15, 1.9, -1.2, RED, 9);
    const crop = S.snow ? '#e8ecfa' : look.season === 'toamna' ? '#e0b04a' : look.season === 'vara' ? '#d9c04a' : '#8fc05a'; for (let i = 0; i < 6; i++) k.box(2.1, .2, .24, 1.25, .05, -1.1 + i * .48, crop); for (const [q, w] of [[-1.5, 2.4], [1.75, 2.4]]) k.box(w, .07, .07, 1.25, .38, q, WOOD); for (const [q, e] of [[.05, -1.5], [2.45, -1.5], [.05, 1.75], [2.45, 1.75]]) k.box(.1, .5, .1, q, 0, e, WOOD2); for (const [q, e] of [[-.3, 1.1], [-1.2, 1.4], [-.8, .8]]) { k.box(.4, .24, .24, q, .12, e, '#f4efe6', q * 3); k.box(.14, .16, .16, q + .22, .2, e, '#3a3038', q * 3); }
  }
  let beam = null;
  if (has('farul')) {
    const [x, z] = LIGHT, y = ground(x, z), k = kit(x, y - .1, z, .3, grow, null); k.tube(1.05, .5, 0, 0, 0, STONE2, .95, 10); for (let i = 0; i < 5; i++) k.tube(.74 - i * .07, .92, 0, .5 + i * .92, 0, i % 2 ? '#c8433c' : '#f0e8e0', .67 - i * .07, 10); k.tube(.62, .14, 0, 5.1, 0, STONE2, .62, 10); k.cone(.52, .7, 0, 5.95, 0, RED, 10);
    const lamp = new T.Mesh(new T.CylinderGeometry(.32, .32, .7, 8), new T.MeshBasicMaterial({ color: 0xffe9a8 })); lamp.position.set(x, y + 5.5, z); scene.add(lamp);
    beam = new T.Group(); for (const a of [0, Math.PI]) { const c = new T.Mesh(new T.ConeGeometry(2.1, 17, 20, 1, true).translate(0, -8.5, 0).rotateZ(Math.PI / 2), new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending, uniforms: { o: { value: 1 } }, vertexShader: 'varying float d;void main(){d=length(position)/17.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'uniform float o;varying float d;void main(){gl_FragColor=vec4(1.,.86,.55,pow(max(0.,1.-d),1.6)*.3*o);}' })); c.rotation.y = a; c.rotation.z = -.05; beam.add(c); } beam.position.copy(lamp.position); scene.add(beam); turning.push([beam, 'y', .45]);
  }
  if (has('cristalele')) {
    const [x, z] = GEMS, y = ground(x, z), b = bag(); for (const [dx, dz, h, r, t, c] of [[0, 0, 3.1, .5, .05, '#7af0ff'], [.7, .25, 2.1, .36, -.28, '#5ac8ff'], [-.65, .3, 2.3, .38, .3, '#a88aff'], [.2, .8, 1.4, .27, -.12, '#8affea'], [-.35, -.7, 1.7, .3, .2, '#5aa8ff'], [.95, -.55, 1.3, .25, -.4, '#c89aff']]) add(b, new T.CylinderGeometry(r * .72, r, h * .72, 6).translate(0, h * .36, 0), c, new T.Matrix4().makeRotationZ(t).setPosition(x + dx, y - .1, z + dz)), add(b, new T.ConeGeometry(r * .72, h * .28, 6).translate(0, h * .86, 0), c, new T.Matrix4().makeRotationZ(t).setPosition(x + dx, y - .1, z + dz));
    const m = mesh(b, new T.MeshLambertMaterial({ vertexColors: true, emissive: 0x2a7ab8, emissiveIntensity: .9 })); m.castShadow = true; scene.add(m); for (const [w, o] of [[8, .34], [4, .3]]) { const h = new T.Sprite(new T.SpriteMaterial(glowMat(0x5ad0ff, o))); h.position.set(x, y + 1.3, z); h.scale.setScalar(w); scene.add(h); }
  }
  const fleet = has('flota') ? ['#4a7ac0', '#e0a83c'].map(sailing) : [];
  let swirl = null;
  if (has('portalul')) {
    const [x, z] = GATE, y = ground(x, z), k = kit(x, y - .15, z, .5, grow, null); k.box(4.4, .4, 1.6, 0, 0, 0, STONE2); k.box(3.4, .3, 1.2, 0, .4, 0, STONE);
    const b = bag(); for (let i = 0; i < 16; i++) { const a = i / 16 * 6.2832; add(b, new T.BoxGeometry(.78, .46, .62), i % 4 ? '#8a7ea8' : GOLD, new T.Matrix4().makeRotationZ(a + Math.PI / 2).setPosition(Math.cos(a) * 1.85, Math.sin(a) * 1.85, 0)); } const m = mesh(b, plain); m.castShadow = true;
    swirl = new T.ShaderMaterial({ side: T.DoubleSide, uniforms: { t: { value: 0 } }, vertexShader: 'varying vec2 u;void main(){u=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'uniform float t;varying vec2 u;void main(){float r=length(u),a=atan(u.y,u.x);float s=sin(a*3.+r*9.-t*3.)*.5+.5,q=sin(a*5.-r*14.+t*2.)*.5+.5;vec3 c=mix(vec3(.24,.05,.5),vec3(.7,.3,1.),s);c=mix(c,vec3(1.,.8,1.),pow(q*s,3.));c+=vec3(.7,.5,1.)*pow(max(0.,1.-r),2.5);gl_FragColor=vec4(c,1.);}' });
    const g = new T.Group(); g.add(m, new T.Mesh(new T.CircleGeometry(1.7, 32), swirl)); g.position.set(x, y + 2.6, z); g.rotation.y = .5; scene.add(g); const h = new T.Sprite(new T.SpriteMaterial(glowMat(0xb070ff, .4))); h.position.copy(g.position); h.scale.setScalar(8.5); scene.add(h);
  }
  if (has('cetatea')) {
    const [cx, cy, cz] = [-13.6, -1.6, 22.6], N = 26, v = (i, r, y) => [cx + Math.cos(i / N * 6.2832) * r, y, cz + Math.sin(i / N * 6.2832) * r], P = [], C = [], tri3 = (a, b, c, h, j = .1) => { P.push(...a, ...b, ...c); const q = col(h).multiplyScalar(1 + rnd(-j, j)); for (let t = 0; t < 3; t++) C.push(q.r, q.g, q.b); };
    const rings = [[4.4, 0, 0], [4.1, -1, 1], [2.9, -2.8, 1], [1.2, -5, 1]].map(([r, y]) => Array.from({ length: N }, (_, i) => v(i, r * (1 + Math.sin(i * 1.9 + r) * .06 + rnd(-.04, .04)), cy + y)));
    for (let i = 0; i < N; i++) { const j = (i + 1) % N; tri3([cx, cy + .25, cz], rings[0][j], rings[0][i], S.grass[0], .035); for (let q = 0; q < 3; q++) { const c = ['#4a3a4c', '#3a2c40', '#2a1f33'][q]; tri3(rings[q][i], rings[q][j], rings[q + 1][i], c); tri3(rings[q][j], rings[q + 1][j], rings[q + 1][i], c); } }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('color', new T.Float32BufferAttribute(C, 3)); g.computeVertexNormals(); const m = new T.Mesh(g, new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })); m.receiveShadow = true; scene.add(m);
    const k = kit(cx, cy + .1, cz, .5, grow, growWin), W1 = '#c9bcd6', W2 = '#a99cbc';
    for (const [x, z, h] of [[-1.7, 1.2, 2.6], [1.7, 1.2, 2.6], [0, -1.8, 3.4]]) { k.tube(.58, h, x, 0, z, W1, .5, 8); k.crown(.5, x, h, z, W1, 7); k.cone(.62, 1.35, x, h + .1, z, '#4a74a8', 8); k.win(x, h - .7, z + .54, .2, .36); }
    k.box(3.1, 1.3, .36, 0, 0, 1.2, W2); k.box(.8, 1.05, .5, 0, 0, 1.24, '#1f1722'); k.box(1.9, 2.3, 1.7, 0, 0, -.5, W1); k.roof(2.1, 1.1, 1.9, 0, 2.3, -.5, '#4a74a8'); k.tube(.42, 4.4, .75, 0, -.9, W1, .38, 8); k.cone(.56, 1.6, .75, 4.4, -.9, GOLD, 8); k.flag(.75, 5.9, -.9, '#7fb2ff'); for (const x of [-.5, .3]) k.win(x, 1.5, .37, .26, .5);
    /* Podul de frânghie */
    const A = new T.Vector3(-9.6, ground(-9.4, 15.4) + .05, 15.9), B = new T.Vector3(cx + 1.7, cy + .3, cz - 3.4), n = 20; for (let i = 0; i <= n; i++) { const t = i / n, q = A.clone().lerp(B, t); q.y -= Math.sin(t * Math.PI) * .7; const b = kit(q.x, q.y, q.z, Math.atan2(B.x - A.x, B.z - A.z), grow, null); b.box(.95, .07, .26, 0, 0, 0, i % 2 ? WOOD : '#8f6650'); if (i % 4 === 0) for (const s of [-.46, .46]) b.box(.06, .55, .06, s, 0, 0, WOOD2); }
  }
  if (grow.p.length) { const m = mesh(grow, plain); m.castShadow = m.receiveShadow = true; scene.add(m); }
  const growGlass = new T.MeshBasicMaterial({ color: 0xffb765 }); if (growWin.p.length) { const m = mesh(growWin, growGlass); m.geometry.deleteAttribute('color'); scene.add(m); }
  /* Cartierele: casele cu nivel mare stau pe insulele de lângă regat. De departe casele sunt simple; insula pe care ești se construiește întreagă. */
  const settled = (look.homes ?? []).map((q, index) => ({ ...q, index })).sort((p, q) => q.level - p.level).slice(0, HOMES_MAX * ISLANDS_MAX), isles = settled.length ? islandSpots(Math.ceil(settled.length / HOMES_MAX)) : [];
  const isleGlass = new T.MeshBasicMaterial({ vertexColors: true });
  /* Podul fiecărei insule: de unde pleacă și unde ajunge */
  const spans = isles.map((spot) => {
    const from = spot.from < 0 ? null : isles[spot.from], d = from && Math.hypot(spot.x - from.x, spot.z - from.z), a = from ? [from.x + (spot.x - from.x) / d * (from.r - .5), from.y + .05, from.z + (spot.z - from.z) / d * (from.r - .5)] : [18.6, ground(18, -.2) + .05, -.3];
    const w = Math.atan2(a[2] - spot.z, a[0] - spot.x); return [a, [spot.x + Math.cos(w) * (spot.r - .5), spot.y + .05, spot.z + Math.sin(w) * (spot.r - .5)]];
  });
  const settle = (i, lite) => {
    const spot = isles[i], group = new T.Group(), out = bag(), win = bag(), [start] = spans[i]; seed = 31 + i * 97;
    const built = buildIsland({ T, scene: group, kit, out, win, S, rnd, col, bridgeFrom: start, colors: { WOOD, WOOD2, STONE, STONE2, GOLD }, spot, people: settled.slice(i * HOMES_MAX, (i + 1) * HOMES_MAX), lite });
    const m = mesh(out, plain); m.castShadow = m.receiveShadow = true; group.add(m, mesh(win, isleGlass)); scene.add(group);
    for (const q of built.homes) if (q.star) { const s = new T.Sprite(new T.SpriteMaterial(glowMat(0xffc24a, .5))); s.position.set(q.x, q.y + q.top * .5, q.z); s.scale.setScalar(4.4 + q.step * .5); group.add(s); }
    return { group, homes: built.homes };
  };
  const far = isles.map((_, i) => settle(i, true)), villagers = far.flatMap((isle, i) => isle.homes.map((q) => ({ ...q, isle: i }))); let close = null;
  const shadeAt = (spot) => { const { x, y, z } = spot ?? { x: 0, y: 0, z: 0 }; moon.target.position.set(x, y, z); moon.target.updateMatrixWorld(); moon.position.set(x - 24, y + 34, z + 8); gl.shadowMap.needsUpdate = true; };
  const drop = (group) => { scene.remove(group); group.traverse((o) => { o.geometry?.dispose(); if (o.isSprite) o.material.dispose(); }); };
  /** Pune insula întreagă în locul celei simple. */
  const approach = (i) => { if (close?.i === i) return; if (close) { far[close.i].group.visible = true; drop(close.group); close = null; } if (i !== null) { close = { i, ...settle(i, false) }; far[i].group.visible = false; } shadeAt(i === null ? null : isles[i]); };
  for (const b of [still, town]) { const m = mesh(b, new T.MeshLambertMaterial({ vertexColors: true })); m.castShadow = m.receiveShadow = true; scene.add(m); }

  /* Felinarul omulețului stă stins până pleci la plimbare */
  const heroLight = new T.PointLight(0xffa04a, 0, 9.5, 1.6); scene.add(heroLight);
  /* Lumina vulcanului */
  const volcano = new T.PointLight(0xff5a24, 90, 17, 1.7); volcano.position.set(-12.4, 8.4, -10.6); scene.add(volcano);
  const plume = new T.Sprite(new T.SpriteMaterial(glowMat(0xff5a2a, .55))); plume.position.set(-12.4, 7, -10.6); plume.scale.setScalar(11); scene.add(plume);
  for (let i = 0; i < 7; i++) { const l = new T.PointLight(0xff5320, 9, 5.5, 1.8), p = RIVER.getPointAt(.16 + i * .115); l.position.set(p.x, ground(p.x, p.z) + 1, p.z); if (i % 2) scene.add(l); const s = new T.Sprite(new T.SpriteMaterial(glowMat(0xff4a1c, .2))); s.position.copy(l.position); s.scale.setScalar(4.6); scene.add(s); }
  const cloud = (n, size, color, opacity) => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(n * 3), 3)); const m = new T.Points(g, new T.PointsMaterial({ size, map: blob, color, opacity, transparent: true, depthWrite: false, blending: T.AdditiveBlending })); m.frustumCulled = false; scene.add(m); return m; };

  /* Beculețele de Crăciun, în două rânduri care clipesc pe rând */
  const strings = [0, 1].map((half) => {
    const mine = bulbs.filter((_, i) => i % 2 === half); if (!mine.length) return null;
    const m = cloud(mine.length, 1.15, 0xffffff, 1), a = m.geometry.attributes.position, tones = ['#ff5a4a', '#ffd35a', '#5ac8ff', '#6aff8a', '#ff8ad0'].map(col), c = new Float32Array(mine.length * 3);
    mine.forEach(([x, y, z], i) => { a.setXYZ(i, x, y, z); const t = tones[(i * 3 + half) % 5]; c.set([t.r, t.g, t.b], i * 3); }); m.geometry.setAttribute('color', new T.BufferAttribute(c, 3)); m.material.vertexColors = true;
    const dots = new T.InstancedMesh(new T.IcosahedronGeometry(.085, 0), new T.MeshBasicMaterial({ toneMapped: false }), mine.length), q = new T.Matrix4(); mine.forEach(([x, y, z], i) => { dots.setMatrixAt(i, q.makeTranslation(x, y, z)); dots.setColorAt(i, tones[(i * 3 + half) % 5]); }); dots.frustumCulled = false; scene.add(dots); m.userData.dots = dots; return m;
  }).filter(Boolean);
  /* Ninsoare, petale sau frunze */
  const FALL = 620, flakes = S.fall ? cloud(FALL, S.fall[1], S.fall[0], .95) : null, drift = Array.from({ length: S.fall ? FALL : 0 }, () => [rnd(-23, 23), rnd(-9, 21), rnd(-23, 23), rnd(.7, 1.3), rnd(0, 6)]);
  if (flakes) flakes.material.blending = T.NormalBlending;
  /* Licurici în nopțile de vară, lilieci de Halloween */
  const flies = look.season === 'vara' ? cloud(90, .5, 0xd8ff7a, 0) : null, home = Array.from({ length: flies ? 90 : 0 }, () => { const a = rnd(0, 6.28), r = rnd(3, 17), x = Math.cos(a) * r, z = Math.sin(a) * r; return [x, ground(x, z) + rnd(.5, 1.7), z, rnd(0, 6)]; });
  const bats = spooky ? new T.InstancedMesh((() => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute([0, 0, .22, -.62, .1, .05, -.18, 0, -.2, 0, 0, .22, .18, 0, -.2, .62, .1, .05, 0, 0, .3, -.1, 0, -.22, .1, 0, -.22], 3)); return g; })(), new T.MeshBasicMaterial({ color: 0x120a18, side: T.DoubleSide }), 18) : null;
  if (bats) { bats.frustumCulled = false; scene.add(bats); }

  /* Scântei peste lavă și peste locurile pline */
  const EM = 260, embers = cloud(EM, .34, 0xffa860, .95), em = Array.from({ length: EM }, () => ({ life: Math.random(), speed: rnd(.1, .3), x: 0, y: -500, z: 0, s: rnd(0, 6) }));
  function born(e) {
    e.life = 0; const roll = Math.random();
    if (roll < .3) { const a = Math.random() * 6.28, r = Math.random() * 1.4; Object.assign(e, { x: -12.4 + Math.cos(a) * r, y: 5.6, z: -10.6 + Math.sin(a) * r }); }
    else if (roll < .5) { const p = riverPts[Math.floor(Math.random() * 56)]; Object.assign(e, { x: p.x, y: ground(p.x, p.z) + .3, z: p.z }); }
    else { const p = PLACES[Math.floor(Math.random() * PLACES.length)]; if (Math.random() > p.heat ** 2) { e.y = -500; return; } Object.assign(e, { x: p.x + (Math.random() - .5) * p.r * 1.3, y: p.y + 1.4, z: p.z + (Math.random() - .5) * p.r * 1.3 }); }
  }

  /* Oameni cu felinare pe drumuri */
  const MAXW = 110, walkers = Array.from({ length: MAXW }, () => { const r = ROADS[Math.floor(rnd(0, ROADS.length))]; return { r, t: rnd(), dir: rnd() < .5 ? 1 : -1, v: rnd(.45, .85), side: rnd(-.26, .26), step: rnd(0, 6) }; });
  const bodies = new T.InstancedMesh(new T.ConeGeometry(.13, .5, 6).translate(0, .25, 0), new T.MeshLambertMaterial({ color: 0xffffff }), MAXW), heads = new T.InstancedMesh(new T.SphereGeometry(.085, 6, 5).translate(0, .55, 0), new T.MeshLambertMaterial({ color: 0xe9c3a4 }), MAXW);
  bodies.frustumCulled = heads.frustumCulled = false; for (let i = 0; i < MAXW; i++) bodies.setColorAt(i, col(['#b5483f', '#6d74b8', '#c99a55', '#5f9488', '#9a6bb0', '#d8c7bd'][i % 6]));
  scene.add(bodies, heads); const lamps = cloud(MAXW, 1.15, 0xffb765, .9);
  const deckY = (x, z) => { const [a, b] = BRIDGE; return x < a[0] + .3 && x > b[0] - .3 && Math.abs(z - (a[1] + (x - a[0]) * (b[1] - a[1]) / (b[0] - a[0]))) < 1 ? Math.max(1, ground(x, z)) : ground(x, z); };
  const onDeck = (x, z, wide) => { const [a, b] = BRIDGE, dx = b[0] - a[0], dz = b[1] - a[1], far = Math.hypot(dx, dz), k = ((x - a[0]) * dx + (z - a[1]) * dz) / far; return k > -.3 && k < far + .3 && Math.abs((x - a[0]) * dz - (z - a[1]) * dx) / far < wide; };
  /** Înălțimea podului spre insule în punctul dat; `null` = nu e pod acolo. */
  const spanY = (x, z, wide) => {
    for (const [a, b] of spans) { const dx = b[0] - a[0], dz = b[2] - a[2], far = Math.hypot(dx, dz), t = ((x - a[0]) * dx + (z - a[2]) * dz) / far / far; if (t < -1.4 / far || t > 1 + 1.4 / far || Math.abs((x - a[0]) * dz - (z - a[2]) * dx) / far > wide) continue; const k = clamp(t, 0, 1); return a[1] + (b[1] - a[1]) * k - Math.sin(k * Math.PI) * .35 + .09; }
    return null;
  };
  const isleAt = (x, z, extra = 0) => isles.findIndex((q) => Math.hypot(q.x - x, q.z - z) < q.r + extra);
  const footing = (x, z) => {
    const span = spanY(x, z, .75), home = Math.hypot(x, z) < edge(Math.atan2(z, x)); if (!home) { const i = isleAt(x, z); return i < 0 ? span ?? -9 : Math.max(isles[i].y, span ?? -99); }
    const y = onDeck(x, z, .62) ? Math.max(.98, ground(x, z)) : ground(x, z); return span === null ? y : Math.max(y, span);
  };
  /** Un punct de lângă un loc, dat față de clădirea lui. */
  const beside = (p, x, z) => { const c = Math.cos(TURNS[p.id]), s = Math.sin(TURNS[p.id]); return [p.x + x * c + z * s, p.z - x * s + z * c]; };
  /** Pe unde poate merge omulețul: nu prin lavă, ziduri și copaci, nu pe pante prea mari. Se socotește o dată, când e nevoie. */
  const GATEWAY = beside(PLACES.find((p) => p.id === 'poarta'), 0, -1.7), REACH_ISLES = isles.filter((q) => Math.hypot(q.x, q.z) < 82);
  /** Ce e în fața casei unui membru. */
  const doorOf = (q, x = 0, z = 2.35) => { const c = Math.cos(q.turn), s = Math.sin(q.turn); return [q.x + (x * c + z * s) * q.q, q.z + (z * c - x * s) * q.q]; };
  const plot = (size) => {
    const g = makeGrid(.36, size, (x, z) => {
      if (Math.hypot(x, z) > edge(Math.atan2(z, x)) - .7) return size > 112 && (REACH_ISLES.some((q) => Math.hypot(q.x - x, q.z - z) < q.r - .9) || spanY(x, z, .46) !== null); if (size > 112 && spanY(x, z, .46) !== null) return true; if (onDeck(x, z, .47)) return true; if (near(riverPts, x, z) < 1.2) return false;
      const y = ground(x, z); return Math.hypot(ground(x + .4, z) - y, ground(x, z + .4) - y) < .5;
    });
    for (const p of PLACES) { for (const [x, z, w, d] of WALLS[p.id] ?? []) cutBox(g, ...beside(p, x, z), TURNS[p.id], w, d); for (const [x, z, q] of POSTS[p.id] ?? []) cutCircle(g, ...beside(p, x, z), q); }
    for (const [x, z] of homes) cutCircle(g, x, z, .82); for (const [x, z, q] of grove) cutCircle(g, x, z, q); for (const [x, z, q] of TAKEN) cutCircle(g, x, z, x === TREE[0] ? 1.35 : q * .9);
    if (size > 112) for (const [i, spot] of isles.entries()) if (REACH_ISLES.includes(spot)) {
      cutCircle(g, spot.x, spot.z, 1.05);
      for (const q of far[i].homes) {
        cutBox(g, q.x, q.z, q.turn, 1.05 * q.q, .85 * q.q); const has = (id) => q.built?.includes(id);
        // Gardurile sunt joase și casele dese: peste ele se trece, altfel n-ai ajunge pe nicio stradă.
        for (const [id, [x, z, r]] of Object.entries(YARD)) if (has(id)) cutCircle(g, ...doorOf(q, x, z), r * q.q);
      }
    }
    return keepReachable(g, ...GATEWAY);
  };
  /** Doar regatul: de aici vin locurile scânteilor, aceleași la toată lumea. */
  let paths = null, homeland = null;
  const mainland = () => homeland ??= plot(112);
  /** Regatul, podurile și insulele membrilor. */
  const walkable = () => paths ??= REACH_ISLES.length ? plot(Math.ceil((Math.max(...REACH_ISLES.map((q) => Math.hypot(q.x, q.z))) + 18.5) * 2 / .36 / 2) * 2) : mainland();
  const nextRoad = (node, not) => {
    const open = ROADS.filter((r) => r !== not && (r.a === node || r.b === node)); if (!open.length) return not;
    const pull = open.map((r) => { const p = PLACES.find((q) => q.id === (r.a === node ? r.b : r.a)); return .25 + (p ? p.heat : .5); });
    let k = Math.random() * pull.reduce((a, b) => a + b, 0); return open[pull.findIndex((w) => (k -= w) <= 0)] || open[0];
  };
  const M = new T.Matrix4(), V = new T.Vector3();
  function walk(dt) {
    const busy = Math.min(MAXW, 6 + Math.round(PLACES.reduce((s, p) => s + p.people, 0) * 1.05)), a = lamps.geometry.attributes.position;
    walkers.forEach((w, i) => {
      if (i >= busy) { M.makeScale(0, 0, 0); bodies.setMatrixAt(i, M); heads.setMatrixAt(i, M); a.setXYZ(i, 0, -900, 0); return; }
      w.t += w.dir * w.v * dt / w.r.len;
      if (w.t > 1 || w.t < 0) { const node = w.t > 1 ? w.r.b : w.r.a, r = nextRoad(node, w.r); w.dir = r === w.r ? -w.dir : r.a === node ? 1 : -1; w.r = r; w.t = w.dir > 0 ? 0 : 1; }
      w.r.curve.getPoint(clamp(w.t, 0, 1), V); const x = V.x + w.side, z = V.z + w.side, y = deckY(x, z) + Math.abs(Math.sin(w.step += dt * 9)) * .05;
      M.makeTranslation(x, y, z); bodies.setMatrixAt(i, M); heads.setMatrixAt(i, M); a.setXYZ(i, x + .14, y + .38, z + .1);
    });
    bodies.instanceMatrix.needsUpdate = heads.instanceMatrix.needsUpdate = a.needsUpdate = true;
  }

  /* Comoara ascunsă: un cufăr mic, care sclipește din când în când */
  let chest = null; const glint = new T.Sprite(new T.SpriteMaterial(glowMat(0xffd76a, 0)));
  const hideChest = () => { if (!chest) return; scene.remove(chest); chest.traverse((o) => { if (o.isMesh) o.geometry.dispose(); }); chest = null; };
  const putChest = (at) => {
    hideChest(); if (!at) return wake(); const [x, z] = at, b = bag(), k = kit(0, 0, 0, 0, b, null);
    k.box(.74, .34, .46, 0, 0, 0, '#8a5230'); add(b, new T.CylinderGeometry(.23, .23, .74, 10, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2), '#a4633a', new T.Matrix4().makeTranslation(0, .34, 0));
    for (const s of [-.27, .27]) k.box(.08, .37, .49, s, 0, 0, '#f0b53a'); k.box(.78, .06, .5, 0, .31, 0, '#f0b53a'); k.box(.14, .17, .06, 0, .24, .25, '#ffe08a');
    chest = new T.Group(); chest.add(mesh(b, plain), glint); glint.position.set(0, .5, 0); chest.position.set(x, ground(x, z) + .02, z); chest.rotation.y = .5; chest.scale.setScalar(1.15); scene.add(chest); wake();
  };
  /** Îl vezi de unde ești? Prin ziduri nu se poate lua. */
  const chestInSight = () => {
    const to = chest.position.clone().setY(chest.position.y + .35), far = to.distanceTo(cam.position), solid = [];
    scene.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && o.visible && o.parent !== chest && [o.material].flat().every((m) => !m.transparent)) solid.push(o); });
    const hit = new T.Raycaster(cam.position.clone(), to.sub(cam.position).normalize(), 0, far - .7).intersectObjects(solid, false); return !hit.length;
  };
  /* Camera: tragi, apropii, zbori la un loc */
  const wideView = villagers.length ? { d: Math.min(150, (has('cetatea') ? 116 : 110) + (isles.length - 1) * 9), x: has('cetatea') ? 2.4 : 6.4, y: -.6, z: has('cetatea') ? 1.6 : -.6 } : {}, HOME = { a: .62, p: .3, d: (has('cetatea') ? 92 : 80) * (look.hello ? 1.1 : 1), x: has('cetatea') ? -3.7 : 0, y: has('cetatea') ? .1 : .9, z: has('cetatea') ? 2.7 : 0, ...wideView }, goal = { ...HOME }, eye = { ...HOME, a: calm ? .62 : 1.9, p: calm ? HOME.p : .1, d: calm ? HOME.d : 190 };
  let W = 1, H = 1, fit = 1, idle = 0;
  let quarter = false, visited = null;
  /* Etichetele caselor: 36 de butoane, refolosite pe fiecare insulă */
  let resident = [];
  const tags = villagers.slice(0, HOMES_MAX).map((_, i) => { const el = document.createElement('button'), name = document.createElement('b'), level = document.createElement('span'); el.type = 'button'; el.className = 'kmap-pin kmap-home'; el.tabIndex = -1; el.dataset.off = '1'; el.append(name, level); on(el, 'click', () => resident[i] && (walking ? goHome(resident[i].index) : onHome?.(resident[i].index, close?.i ?? 0))); pinHost.append(el); return el; }), tagSize = tags.map(() => [0, 0]);
  const enter = (i) => { approach(i); resident = i === null ? [] : close.homes; tags.forEach((el, k) => { const q = resident[k]; el.dataset.off = 1; tagSize[k][0] = 0; if (q) { el.firstChild.textContent = q.star ? `★ ${q.name}` : q.name; el.lastChild.textContent = `nivel ${q.level}`; el.dataset.mine = q.mine ? 1 : 0; } }); };
  const near2 = (a) => a + Math.round((goal.a - a) / 6.28319) * 6.28319; // drumul scurt al camerei
  const visit = (go, i = null, isle = 0) => {
    if (playing()) { stopPlay(); onMode?.('map'); }
    quarter = go; visited = null; idle = 0; if (!go || !isles.length) return; if (follow) { follow = false; onFollow(false); } chosen = null;
    const who = i === null ? null : villagers.find((q) => q.index === i), at = Math.min(who?.isle ?? isle, isles.length - 1), spot = isles[at], tall = W / H < .8; enter(at); visited = who ? resident.find((q) => q.index === i) : null;
    Object.assign(goal, visited ? { x: visited.x, y: visited.y + visited.top * .4, z: visited.z, d: 21, p: .7, a: near2(visited.turn) } : { x: spot.x, y: spot.y, z: spot.z, d: tall ? 72 : 60, p: tall ? .95 : .74 }); wake();
  };
  const leave = () => { if (quarter) shadeAt(null); quarter = false; visited = null; };
  const fly = (p) => { idle = 0; leave(); if (follow) { follow = false; onFollow(false); } if (p) Object.assign(goal, { x: p.x, y: p.y + p.top * .3, z: p.z, d: p.top > 8 ? 34 : 25, p: .5 }); else Object.assign(goal, HOME, { a: goal.a }); wake(); };
  /* Dragonul și umbra lui pe pământ */
  const shade = new T.Mesh(new T.PlaneGeometry(9, 9), new T.MeshBasicMaterial({ map: blob, color: 0x0a0510, transparent: true, opacity: .5, depthWrite: false })); shade.rotation.x = -Math.PI / 2; shade.renderOrder = 1; scene.add(shade);
  const dragon = createDragon({
    scene, armor: look.armor, big: true, bag, add, mesh, col, clamp, smooth, cloud,
    path: [[16, 9.6, 1], [11, 10.6, 11], [0, 9, 14.5], [-11, 9.4, 10.5], [-17, 11, -1], [-17, 12.6, -11], [-9, 13.6, -18], [2, 15.6, -19], [12, 13.6, -13]],
    keep: (q, dt) => { // nu intră în pământ, în turnuri sau în nori și nu pleacă prea departe
      const { p } = q, far = Math.hypot(p.x, p.z), over = far < edge(Math.atan2(p.z, p.x)) + 1; let low = over ? ground(p.x, p.z) + 2.7 * dragon.size : -8;
      if (over) { for (const c of PLACES) if (Math.hypot(p.x - c.x, p.z - c.z) < c.r + 1.6) low = Math.max(low, c.y + c.top + 1.4); if (Math.hypot(p.x + 12.4, p.z + 10.6) < 4.5) low = Math.max(low, 11.5); }
      for (const c of isles) if (Math.hypot(p.x - c.x, p.z - c.z) < 21) low = Math.max(low, c.y + 6);
      if (walking) low = 24 + dragon.size * 4; // cât te plimbi, stă deasupra camerei
      if (p.y < low) { p.y += (low - p.y) * Math.min(1, dt * 4); q.pitch += Math.max(0, .15 - q.pitch) * Math.min(1, dt * 7); } if (p.y > 29 && !walking) { p.y += (29 - p.y) * Math.min(1, dt * 4); q.pitch = Math.min(q.pitch, 0); }
      const end = Math.max(42, LIMIT + 4); if (far > end) q.yaw += clamp(wrap(Math.atan2(-p.x, -p.z) - q.yaw), -1, 1) * dt * Math.min(2.4, (far - end) * .4);
    },
    moved: ({ x, z }) => { const over = Math.hypot(x, z) < edge(Math.atan2(z, x) + (z < 0 ? Math.PI * 2 : 0)) - 1.5; shade.visible = over; if (over) shade.position.set(x + 2, Math.max(ground(x + 2, z), .4) + .5, z); },
  });
  /* Statuia: dragonul de acum, încremenit în aur */
  if (has('statuia')) {
    dragon.u = .2; dragon.t = 1.1; dragon.step(0);
    const [x, z] = STATUE, y = ground(x, z), g = new T.Group(), gold = new T.MeshLambertMaterial({ color: 0xffc247, emissive: 0x6a3a08, emissiveIntensity: .7, side: T.DoubleSide }), at = dragon.pos.clone();
    for (const o of dragon.parts) { const c = o.clone(); if (o === dragon.parts[0]) c.geometry = o.geometry.clone(); c.traverse((q) => { if (q.isMesh) q.material = gold; }); c.position.sub(at); g.add(c); }
    g.scale.setScalar(.42 / dragon.size); g.position.set(x, y + 2.75, z); scene.add(g);
    const b = bag(), k = kit(x, y - .1, z, .5, b, null); k.tube(1.35, .4, 0, 0, 0, STONE2, 1.25, 8); k.tube(.95, 1.5, 0, .4, 0, STONE, .75, 8); k.tube(1, .22, 0, 1.9, 0, '#e0a93c', .95, 8); const m = mesh(b, plain); m.castShadow = true; scene.add(m); dragon.u = .05;
  }
  /* Dragonul de gheață zboară mereu de partea cealaltă */
  let twin = null;
  if (has('gheata')) {
    const ice = new T.MeshLambertMaterial({ color: 0x8fd4ff, emissive: 0x1a4a8a, emissiveIntensity: .75, side: T.DoubleSide }), [skin, skull] = dragon.parts, g = new T.Group(), body = new T.Mesh(skin.geometry, ice), head = skull.clone(); body.frustumCulled = false; head.traverse((q) => { if (q.isMesh) q.material = ice; });
    g.add(body, head); g.rotation.y = Math.PI; g.position.y = 2.2; scene.add(g); twin = head;
  }
  let follow = false;
  /* Eticheta care zboară cu dragonul; apăsată, îl urmărești */
  const wyrm = document.createElement('button'), wyrmName = document.createElement('b'), wyrmText = document.createElement('span'); let wyrmSize = [0, 0];
  wyrm.type = 'button'; wyrm.className = 'kmap-pin kmap-wyrm-tag'; wyrm.tabIndex = -1; wyrm.dataset.off = '1'; wyrmName.textContent = 'Dragonul'; wyrm.append(wyrmName, wyrmText); on(wyrm, 'click', () => track(true)); pinHost.append(wyrm);
  const track = (go) => { if (playing()) { stopPlay(); onMode?.('map'); } leave(); follow = go; onFollow(go); if (go) { if (chosen) { onChoose(null); follow = true; onFollow(true); } dragon.next = Math.min(dragon.next, 1.2); Object.assign(goal, { d: (W / H < .8 ? 40 : 29) * Math.max(1, dragon.size * .92), p: .26 }); wake(); } else Object.assign(goal, HOME, { a: goal.a }); };

  /* Mișcarea: cu un deget muți harta (sau conduci), cu două o învârți și o apropii; la fel cu mouse-ul, rotița și tastele */
  const cv = gl.domElement, touch = new Map(), held = new Set(), lens = { x: 0, y: 0 }, stick = { x: 0, y: 0, ox: 0, oy: 0, id: null }; let moved = 0, pinch = null, sweep = [0, 0], spin = true, lastTap = [0, 0, 0];
  const playing = () => walking || riding, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const stickEl = document.createElement('div'); stickEl.className = 'kmap-stick'; stickEl.dataset.off = '1'; stickEl.append(document.createElement('i')); pinHost.append(stickEl);
  const LIMIT = isles.length ? Math.max(...isles.map((q) => Math.hypot(q.x, q.z))) + 8 : 20;
  /** Mută privirea; `now` = pe loc, altfel alunecă până acolo. */
  const roam = (X, Z, now) => {
    const c = quarter && close ? isles[close.i] : { x: 0, z: 0 }, lim = quarter ? 17.5 : LIMIT, k = Math.min(1, lim / Math.max(1e-3, Math.hypot(goal.x + X - c.x, goal.z + Z - c.z))), x = c.x + (goal.x + X - c.x) * k, z = c.z + (goal.z + Z - c.z) * k;
    if (now) { eye.x += x - goal.x; eye.z += z - goal.z; } goal.x = x; goal.z = z; visited = null;
    if (!quarter) { const low = smooth(66, 28, goal.d), over = Math.hypot(x, z) < 18.5; goal.y = HOME.y + ((over ? ground(x, z) : 0) - HOME.y) * low; }
  };
  /** Locul de pe planul hărții care se vede într-un punct al ecranului; `null` = e cer acolo. */
  const under = (px, py) => { const o = cam.position; V.set(px / W * 2 - 1, 1 - py / H * 2, .5).unproject(cam).sub(o).normalize(); return V.y > -.1 ? null : [o.x - V.x * (o.y - eye.y) / V.y, o.z - V.z * (o.y - eye.y) / V.y]; };
  const reach = (d) => d * (1 + (fit - 1) * smooth(20, 80, d));
  /** Trage harta cu atâția pixeli, până în (px, py); ce era sub deget rămâne sub deget. */
  const pan = (dx, dy, now, px = W / 2, py = H / 2) => { let a = under(px - dx, py - dy), b = under(px, py); if (!a || !b) { a = under(W / 2 - lens.x - dx, H / 2 - lens.y - dy); b = under(W / 2 - lens.x, H / 2 - lens.y); } if (a && b) roam(a[0] - b[0], a[1] - b[1], now); idle = 0; wake(); };
  const twist = (dx, dy) => { goal.a -= dx * .0055; if (Math.abs(dy) > 1) byHand = true; if (!riding) goal.p = clamp(goal.p + dy * .003, .12, 1.15); idle = 0; wake(); };
  /** Apropie de `k` ori și învârte cu `turn` în jurul punctului (px, py); ce era în `from` ajunge acolo. */
  const zoom = (k, px, py, turn = 0, from = [px, py]) => {
    goal.d = walking ? clamp(goal.d * k, 15, 60) : clamp(goal.d * k, 13, isles.length > 3 ? 260 : 170); goal.a += turn; idle = 0; spin = false; wake(); if (px === undefined || playing() || follow || look.hello) return;
    const a = under(...from), b = under(px, py), t = reach(goal.d) / reach(eye.d), c = Math.cos(turn) * t, n = Math.sin(turn) * t; if (a && b) roam(a[0] - (b[0] - eye.x) * c - (b[1] - eye.z) * n - goal.x, a[1] - (b[1] - eye.z) * c + (b[0] - eye.x) * n - goal.z, false);
  };
  const stickTo = (x, y) => { const dx = x - stick.ox, dy = y - stick.oy, far = Math.hypot(dx, dy), k = far > 58 ? 58 / far : 1; stick.x = far < 7 ? 0 : dx * k / 58; stick.y = far < 7 ? 0 : -dy * k / 58; stick.ox += dx * (1 - k); stick.oy += dy * (1 - k); const q = cv.getBoundingClientRect(); stickEl.dataset.off = 0; stickEl.style.transform = `translate(${stick.ox - q.left}px,${stick.oy - q.top}px)`; stickEl.firstChild.style.transform = `translate(${stick.x * 40}px,${-stick.y * 40}px)`; wake(); };
  const freeStick = () => { stick.id = null; stick.x = stick.y = 0; stickEl.dataset.off = 1; };
  /** Două degete: dacă merg împreună în sus sau în jos, înclină; altfel apropie și învârte. Se hotărăște din primii pixeli. */
  const fingers = () => {
    const [a, b] = [...touch.values()], box = cv.getBoundingClientRect(), now = { d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), a: Math.atan2(b.y - a.y, b.x - a.x), x: (a.x + b.x) / 2 - box.left, y: (a.y + b.y) / 2 - box.top };
    if (!pinch) { pinch = { ...now, how: null }; for (const k of ['x', 'z', 'a', 'd']) goal[k] = eye[k]; return; }
    const up = now.y - pinch.y, turn = wrap(now.a - pinch.a), open = Math.abs(now.d - pinch.d) + Math.abs(turn) * now.d;
    if (!pinch.how) { if (Math.max(Math.abs(up), open) < 14) return; pinch.how = Math.abs(up) > open * 1.4 ? 'tilt' : 'zoom'; }
    if (pinch.how === 'tilt') { byHand = true; goal.p = clamp(goal.p + up * .005, .12, 1.15); idle = 0; wake(); }
    else { zoom(pinch.d / now.d, now.x, now.y, turn, [pinch.x, pinch.y]); for (const k of ['x', 'z', 'a', 'd']) eye[k] = goal[k]; place(); }
    Object.assign(pinch, now);
  };
  on(cv, 'contextmenu', (e) => e.preventDefault());
  on(cv, 'pointerdown', (e) => {
    cv.setPointerCapture(e.pointerId); touch.set(e.pointerId, { x: e.clientX, y: e.clientY, turn: e.button === 2 || e.shiftKey }); pinch = null; sweep = [0, 0]; spin = false; entry = 0;
    if (touch.size === 1) { moved = 0; Object.assign(stick, { id: e.pointerId, ox: e.clientX, oy: e.clientY }); } else { moved = 99; if (!riding) freeStick(); }
  });
  on(cv, 'pointermove', (e) => {
    const was = touch.get(e.pointerId); if (!was) return;
    const dx = e.clientX - was.x, dy = e.clientY - was.y; was.x = e.clientX; was.y = e.clientY; moved += Math.abs(dx) + Math.abs(dy); idle = 0;
    if (touch.size > 1 && !riding) return void fingers();
    if (moved < 6) return; if (was.turn) return twist(dx, dy); if (playing()) return void (e.pointerId === stick.id && stickTo(e.clientX, e.clientY));
    if (follow || look.hello) return twist(dx, dy); sweep = [sweep[0] * .6 + dx * .4, sweep[1] * .6 + dy * .4]; pan(dx, dy, true, ...inside(e));
  });
  const inside = (e) => { const q = cv.getBoundingClientRect(); return [e.clientX - q.left, e.clientY - q.top]; };
  const onScreen = (x, y, z) => { V.set(x, y, z).project(cam); return [(V.x * .5 + .5) * W, (-V.y * .5 + .5) * H]; };
  /** Locul de pe pământ de sub deget. */
  const groundAt = (px, py) => {
    const from = cam.position, dir = new T.Vector3(px / W * 2 - 1, 1 - py / H * 2, .5).unproject(cam).sub(from).normalize(), q = new T.Vector3();
    for (let s = 2; s < 170; s += .25) { q.copy(from).addScaledVector(dir, s); if (q.y < -6) return null; if (q.y < 9 && q.y < footing(q.x, q.z)) return [q.x, q.z]; } return null;
  };
  const lift = (e) => {
    const was = touch.get(e.pointerId); if (!touch.delete(e.pointerId)) return; pinch = null; if (e.pointerId === stick.id) freeStick();
    if (e.type !== 'pointerup') return; if (moved > 8) { if (!touch.size && !playing() && !follow && !look.hello && !was.turn && Math.hypot(...sweep) > 1.5) pan(sweep[0] * 8, sweep[1] * 8, false, ...inside(e)); return; }
    const [px, py] = inside(e), gap = (x, y, z) => { const [a, b] = onScreen(x, y, z); return Math.hypot(a - px, b - py); };
    if (riding) { dragon.fire = 1; return; }
    if (walking) {
      if (chest && gap(chest.position.x, chest.position.y + .35, chest.position.z) < 34) return void hero.goTo(chest.position.x, chest.position.z);
      const to = groundAt(px, py), p = PLACES.map((q) => [gap(q.x, q.y + q.top * .3, q.z), q]).filter(([, q]) => q.open).sort((a, b) => a[0] - b[0])[0]; if (to && !(p && p[0] < 26)) hero.goTo(...to); else if (p && p[0] < 60) goTo(p[1].id); return wake();
    }
    if (performance.now() - lastTap[0] < 330 && Math.hypot(px - lastTap[1], py - lastTap[2]) < 34) { lastTap = [0, 0, 0]; return zoom(.55, px, py); } lastTap = [performance.now(), px, py];
    let best = null, d = 64;
    if (chest && !quarter && gap(chest.position.x, chest.position.y + .35, chest.position.z) < Math.max(20, 900 / eye.d) && chestInSight()) return onTreasure?.();
    for (const p of quarter ? [] : PLACES) { if (!p.open) continue; const q = gap(p.x, p.y + p.top * .3, p.z); if (q < d) { d = q; best = p; } }
    if (isles.length && (quarter || !best)) {
      if (quarter) { const [w, q] = resident.map((q) => [gap(q.x, q.y + q.top * .4, q.z), q]).sort((a, b) => a[0] - b[0])[0]; if (w < 46) return onHome?.(q.index, close.i); }
      const [w, i] = isles.map((q, i) => [gap(q.x, q.y, q.z), i]).sort((a, b) => a[0] - b[0])[0]; if (!(quarter && i === close.i) && w < 7800 / eye.d) return onHome?.(null, i);
    }
    if (gap(dragon.pos.x, dragon.pos.y, dragon.pos.z) < (follow ? 150 : 46)) { dragon.fire = 1; if (!follow) track(true); return; }
    if (follow && !best) return track(false);
    if (!best) { const lamp = sky.touch(cam, px, py, W, H); if (lamp) burst(...lamp, 46, 3.2); else if (gap(-12.4, 6.6, -10.6) < 50) sky.erupt(); }
    onChoose(best?.id ?? null);
  };
  on(cv, 'pointerup', lift); on(cv, 'pointercancel', lift);
  on(cv, 'wheel', (e) => { e.preventDefault(); entry = 0; zoom(Math.exp(clamp(e.deltaY, -120, 120) * .0016), ...inside(e)); }, { passive: false });
  /* Tastele, după locul lor pe tastatură: merg la fel și pe cele franțuzești */
  const KEYS = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', KeyQ: 'turnLeft', KeyE: 'turnRight', ShiftLeft: 'fast', ShiftRight: 'fast', Space: 'fire' };
  if (!look.hello) {
    on(window, 'keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.target?.closest?.('input, textarea, select, [contenteditable]')) return; const key = KEYS[e.code];
      if (!riding && (e.key === '+' || e.key === '=' || e.key === '-')) return zoom(e.key === '-' ? 1.2 : 1 / 1.2); if (!key || (key === 'fire' && !riding) || (key === 'fast' && !playing())) return;
      if (key !== 'fast') e.preventDefault(); if (key === 'fire') { dragon.fire ||= 1; return; } held.add(key); spin = false; entry = 0; wake();
    });
    on(window, 'keyup', (e) => held.delete(KEYS[e.code])); on(window, 'blur', () => { held.clear(); boost = false; });
  }
  /** Încotro împinge omul: dreapta și în sus sunt cu plus. */
  const axis = () => { const x = held.has('right') - held.has('left') + stick.x, y = held.has('up') - held.has('down') + stick.y, k = Math.max(1, Math.hypot(x, y)); return [x / k, y / k]; };

  /* Scântei aruncate în jur: la o scânteie luată, la un inel, la un felinar atins */
  const SPRAY = 240, spray = cloud(SPRAY, .5, 0xffb055, 1), drops = Array.from({ length: SPRAY }, () => ({ life: 1, x: 0, y: 0, z: 0, v: new T.Vector3() })); let spilt = 0;
  const burst = (x, y, z, count, force) => { for (let i = 0; i < count; i++) { const q = drops[spilt++ % SPRAY], a = Math.random() * 6.283, h = Math.random() * 2 - .6; Object.assign(q, { life: 0, x, y, z }); q.v.set(Math.cos(a), h, Math.sin(a)).multiplyScalar(force * (.4 + Math.random() * .8)); } };
  const splash = (dt) => { const a = spray.geometry.attributes.position; drops.forEach((q, i) => { if (q.life < 1) { q.life += dt * 1.1; q.v.y -= dt * 4; q.v.multiplyScalar(1 - dt * 1.4); q.x += q.v.x * dt; q.y += q.v.y * dt; q.z += q.v.z * dt; } a.setXYZ(i, q.x, q.life < 1 ? q.y : -900, q.z); }); a.needsUpdate = true; };

  /* Plimbarea */
  const hero = look.hello ? null : createHero({ scene, bag, add, mesh, blob, glowMat, light: heroLight, footing, snow: S.snow }), tagged = (name, text) => { const el = document.createElement('div'); el.className = name; el.dataset.off = '1'; if (text) el.textContent = text; pinHost.append(el); return el; };
  const crowd = look.hello ? null : createCrowd({ scene, blob, footing, pins: pinHost }); let waved = 0;
  const me = tagged('kmap-me', 'Tu'), arrow = tagged('kmap-arrow'); let walking = false, nearby = null, sparks = null, today = null, tried = false, dig = null, street = -1, door = null;
  /* Clădirile înalte, ca niște cilindri: mijloc, rază, vârf. Dacă îl ascund pe omuleț, camera se ridică singură. */
  const TALL = { castel: [3.9, 5.4], taverna: [2.2, 3.4], piata: [1.9, 1.5], galeria: [1.8, 3], arena: [2.8, 1.8], hanul: [2.1, 3.7], poarta: [2.3, 3.6], turnul: [1.4, 8.6], sfatul: [2, 3.3], solia: [1.6, 3] };
  const bulk = [...PLACES.map((p) => [p.x, p.z, TALL[p.id][0], p.y + TALL[p.id][1]]), ...(has('moara') ? [[...MILL, 1.4, 4.6]] : []), ...(has('farul') ? [[...LIGHT, 1, 7]] : []), ...(has('ferma') ? [[...FARM, 1.9, 3]] : [])]; let tilt = .6, tiltAge = 0, byHand = false;
  const covered = (p) => bulk.some(([x, z, r, top]) => { const dx = x - hero.pos.x, dz = z - hero.pos.z, n = Math.sin(goal.a), c = Math.cos(goal.a), on = dx * n + dz * c, off = Math.abs(dx * c - dz * n); return on > 0 && off < r && Math.hypot(dx, dz) > r && hero.pos.y + .6 + (on - Math.sqrt(r * r - off * off)) * Math.tan(p) < top; });
  const lookOver = (dt) => { if (byHand) return; const want = [.6, .72, .84, .96, 1.08].find((p) => !covered(p)) ?? 1.08; tiltAge = want < tilt ? tiltAge + dt : 0; if (want > tilt || tiltAge > .7) { tilt = want; tiltAge = 0; } goal.p = tilt; };
  const goTo = (id) => { const p = PLACES.find((q) => q.id === id); if (p && walking) { hero.goTo(...beside(p, ...DOORS[id])); wake(); } };
  /** Merge pe jos până la casa unui membru. */
  const goHome = (index) => { const q = far.flatMap((isle) => isle.homes).find((h) => h.index === index); if (!q || !walking) return false; const ok = hero.goTo(...doorOf(q)); wake(); return ok; };
  /* Insula pe care mergi se desenează cu tot ce au casele; la întoarcere, umbrele revin în regat. */
  const street1 = (i) => { if (i === street) return; street = i; if (i >= 0) enter(i); else shadeAt(null); };
  const stopPlay = () => {
    freeStick(); held.clear(); boost = false; arrow.dataset.off = me.dataset.off = 1;
    if (walking) { walking = false; leftAt = [hero.pos.x, hero.pos.z]; hero.leave(); sparks?.rays(false); if (nearby) { nearby = null; onNear?.(null); } street1(-1); if (door !== null) { door = null; onDoor?.(null); } }
    if (riding) { riding = null; dragon.dismount(); course.show(false); }
  };
  const begin = () => { if (follow) { follow = false; onFollow(false); } leave(); chosen = null; spin = false; entry = 0; idle = 0; document.activeElement?.blur?.(); };
  const back = () => Object.assign(goal, HOME, { a: near2(HOME.a) });
  const goWalking = (go) => {
    if (!hero || go === walking) return; stopPlay(); if (go) { begin(); walking = true; hero.enter(walkable(), ...(leftAt ?? START)); sparks?.rays(true); goal.a = near2(Math.atan2(hero.pos.x, hero.pos.z)); goal.d = W / H < .8 ? 31 : 27; byHand = false; tilt = goal.p = .6; } else back();
    onMode?.(go ? 'walk' : 'map'); wake();
  };
  const stroll = (dt, ix, iy) => {
    if (ix || iy) { const c = Math.cos(eye.a), n = Math.sin(eye.a); hero.push(c * ix - n * iy, -n * ix - c * iy, dt); goal.a -= ix * dt * .8; }
    hero.step(dt, clock); const { x, y, z } = hero.pos; Object.assign(goal, { x, y: y + .8, z }); lookOver(dt);
    const got = sparks?.at(x, z) ?? -1; if (got >= 0) { const q = sparks.list[got]; burst(q.x, q.y + .6, q.z, 60, 3.4); onSpark?.(got); if (!sparks.left()) { dragon.party = 2; dragon.fire = 1; sky.erupt(); } }
    let best = null, gap = 1.3; for (const p of PLACES) { const d = Math.hypot(p.x - x, p.z - z) - p.r; if (p.open && d < gap) { gap = d; best = p; } } if (best !== nearby) { nearby = best; onNear?.(best?.id ?? null); }
    const isle = isleAt(x, z, 1.5); if (isle >= 0 || Math.hypot(x, z) < 19) street1(isle);
    let house = null, close1 = 1.7; if (isle >= 0) for (const q of far[isle].homes) { const [a, b] = doorOf(q, 0, 1.7), d = Math.hypot(a - x, b - z); if (d < close1) { close1 = d; house = q.index; } } if (house !== door) { door = house; onDoor?.(house); }
    // O singură încercare de fiecare dată când ajungi la cufăr.
    if (chest) dig ??= nearest(walkable(), chest.position.x, chest.position.z) ?? [chest.position.x, chest.position.z]; // cel mai aproape de cufăr se poate ajunge aici
    const left = chest ? Math.hypot(dig[0] - x, dig[1] - z) : 9; if (left > 2.5) tried = false; else if (left < 1.25 && !tried) { tried = true; onTreasure?.(); }
  };
  /** Scânteile zilei; `got` = cele adunate deja, `null` = fără joc. */
  const quest = (day, got) => {
    if (!hero) return; if (!got) { sparks?.show(false); sparks?.rays(false); return; }
    if (!sparks || today !== day) { if (sparks) sparks.mark(sparks.list.map((_, i) => i)); today = day; sparks = createSparks({ scene, blob, footing, spots: sparkSpots(mainland(), day, SPARKS) }); }
    sparks.mark(got); sparks.show(true); sparks.rays(walking); wake();
  };

  /* Zborul pe dragon */
  const course = look.hello ? null : createCourse({ scene, glowMat }); let riding = null, boost = false, power = 1, told = 0;
  const goRiding = (go) => {
    if (!course || (!go && !riding)) return; stopPlay();
    if (go) { begin(); const r = dragon.mount(); riding = { next: course.first(r.p, r.dir), done: -1, ms: 0, was: r.p.clone(), over: false }; power = 1; course.show(true); told = 0; } else back();
    onMode?.(go ? 'ride' : 'map'); wake();
  };
  const tell = (at) => onRide?.({ at, ring: Math.max(0, riding.done), ms: riding.ms, power });
  const steer = (dt, ix, iy) => { const r = dragon.ride; if (!r) return; r.turn = ix; r.climb = iy; r.fast = (boost || held.has('fast')) && power > .02; power = clamp(power + dt * (r.fast ? -.34 : .06), 0, 1); };
  const race = (dt) => {
    const q = riding, r = dragon.ride;
    if (r && !q.over) {
      if (q.done >= 0) q.ms += dt * 1000;
      if (course.passed(q.next, q.was, r.p)) { const c = course.place(q.next); burst(c.x, c.y, c.z, 80, 11); power = Math.min(1, power + .3); q.next++; q.done++; if (q.done === RING_COUNT) { q.over = true; dragon.party = 2; dragon.fire = 1; course.show(false); dragon.dismount(); tell('done'); } else told = 0; }
      q.was.copy(r.p); if (!q.over && (told -= dt) < 0) { told = .09; tell(q.done < 0 ? 'wait' : 'race'); }
    }
    course.step(dt, clock, q.next, q.done === RING_COUNT - 1, day);
    const f = dragon.heading, far = Math.hypot(f.x, f.z) || 1; Object.assign(goal, { x: dragon.pos.x + f.x * 7, y: dragon.pos.y + 1.6 + f.y * 5, z: dragon.pos.z + f.z * 7, a: near2(Math.atan2(-f.x / far, -f.z / far)), p: clamp(.3 - f.y * .4, .08, .62), d: (W / H < .8 ? 52 : 40) * Math.max(1, dragon.size * .85) });
  };
  /** Săgeata de la marginea ecranului, când ce cauți nu se vede. */
  const point = (x, y, z, edge) => {
    V.set(x, y, z).project(cam); const behind = V.z > 1 ? -1 : 1, a = V.x * behind, b = -V.y * behind, px = (a * .5 + .5) * W, py = (b * .5 + .5) * H; if (behind > 0 && px > edge && px < W - edge && py > edge && py < H - edge) { arrow.dataset.off = 1; return; }
    const w = Math.atan2(b * H, a * W), m = W > 820 ? 90 : 44; arrow.dataset.off = 0; arrow.style.transform = `translate(${W / 2 + Math.cos(w) * (W / 2 - m)}px,${H / 2 + Math.sin(w) * (H / 2 - (W > 820 ? 100 : 150))}px) rotate(${w}rad)`;
  };

  const size = () => { gl.setSize(W, H, false); composer.setPixelRatio(gl.getPixelRatio()); composer.setSize(W, H); };
  const sizer = new ResizeObserver(() => { W = host.clientWidth || 1; H = host.clientHeight || 1; size(); fit = Math.max(1, (W / H < .8 ? 1.16 : 1.42) / (W / H)); sizes.forEach((s) => { s[0] = 0; }); const tall = W / H < .8; if (goal.p === HOME.p) goal.p = tall ? .37 : .3; HOME.p = tall ? .37 : .3; if (villagers.length && !look.hello) { const was = HOME.d, d = tall ? Math.max(150, wideView.d) : wideView.d; HOME.x = tall ? 9.5 : wideView.x; HOME.d = d; if (goal.d === was) Object.assign(goal, { d, x: HOME.x }); } wake(); }); sizer.observe(host);

  /** Cât se dă imaginea la o parte, ca lista, cardul și butoanele să nu acopere ce te interesează. */
  const aside = () => [W > 820 && !look.hello && !playing() ? (follow ? -46 : 130) : 0, look.hello ? H * (W > 820 ? .19 : .17) : riding ? -H * (W > 820 ? .1 : .03) : walking ? H * (W > 820 ? 0 : .04) : W > 820 ? (quarter || chosen || follow ? -14 : -H * .13) : quarter ? H * (visited ? .2 : .1) : follow ? H * .2 : 18];
  function place() {
    const d = NEAR * eye.d * (1 + (fit - 1) * smooth(20, 80, eye.d)), q = Math.cos(eye.p) * d;
    cam.position.set(eye.x + Math.sin(eye.a) * q, eye.y + Math.sin(eye.p) * d, eye.z + Math.cos(eye.a) * q); cam.lookAt(eye.x, eye.y, eye.z);
    cam.aspect = W / H; cam.setViewOffset(W, H, lens.x, lens.y, W, H); cam.updateMatrixWorld();
  }
  const sizes = pins.map(() => [0, 0]);
  function label() {
    const side = W > 820 && !playing() ? 292 : 4, boxes = [], order = PLACES.map((p, i) => i).sort((a, b) => (PLACES[b] === chosen) - (PLACES[a] === chosen) || PLACES[b].n - PLACES[a].n);
    const pass = [dragon.mouth, dragon.pos, dragon.tail].map((p) => { V.copy(p).project(cam); return [(V.x * .5 + .5) * W, (-V.y * .5 + .5) * H]; }), wide = Math.max(28, 2300 / eye.d * H / 760 / fit * 1.1);
    for (const i of order) {
      const p = PLACES[i], el = pins[i]; if (!p.open || quarter || riding) { el.dataset.off = 1; continue; } if (!sizes[i][0]) sizes[i] = [el.offsetWidth, el.offsetHeight];
      const [w, h] = sizes[i]; V.set(p.x, p.y + p.top + .5, p.z).project(cam);
      const x = Math.round((V.x * .5 + .5) * W - w / 2), top = Math.round((-V.y * .5 + .5) * H - h), y = top < 14 && top > -h * 1.6 ? 14 : top;
      const hit = boxes.some(([a, b, c, e]) => x < a + c + 6 && x + w + 6 > a && y < b + e + 4 && y + h + 4 > b), out = (p !== chosen && pass.some(([a, b]) => a > x - wide && a < x + w + wide && b > y - wide && b < y + h + wide)) || x < 4 || y < 4 || x + w > W - side || y + h > H - (W > 820 ? 70 : 130) || (y < 134 && !chosen && x < Math.min(W, 470)) || follow || (chosen && x < 390 && y + h > H - (W > 820 ? 366 : 380));
      el.dataset.off = hit || out ? 1 : 0; if (!hit && !out) { boxes.push([x, y, w, h]); el.style.transform = `translate(${x}px,${y}px)`; }
    }
    { if (!wyrmSize[0]) wyrmSize = [wyrm.offsetWidth, wyrm.offsetHeight]; const [w, h] = wyrmSize; V.copy(dragon.pos).setY(dragon.pos.y + 2.6 * dragon.size).project(cam); const x = Math.round((V.x * .5 + .5) * W - w / 2), y = Math.round((-V.y * .5 + .5) * H - h);
      const off = !wyrmText.textContent || quarter || follow || playing() || look.hello || chosen || x < 4 || y < 4 || x + w > W - side || y + h > H - 130 || (y < 190 && x < Math.min(W, 470)); wyrm.dataset.off = off ? 1 : 0; if (!off) wyrm.style.transform = `translate(${x}px,${y}px)`; }
    if (walking) { const [x, y] = onScreen(hero.pos.x, hero.pos.y + 1.55, hero.pos.z); me.dataset.off = 0; me.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px) translate(-50%,-100%)`; const q = sparks?.nearestTo(hero.pos.x, hero.pos.z); if (q) point(q.x, q.y + 1, q.z, 40); else arrow.dataset.off = 1; }
    if (walking) me.textContent = waved > 0 ? 'Tu 👋' : 'Tu'; crowd?.label((x, y, z) => { V.set(x, y, z).project(cam); return V.z > 1 ? null : [(V.x * .5 + .5) * W, (-V.y * .5 + .5) * H]; }, W, H, riding || quarter ? 0 : walking ? 26 : eye.d < 62 ? 99 : 0, walking ? hero.pos : null);
    if (riding) { const c = course.place(riding.next); if (riding.over) arrow.dataset.off = 1; else point(c.x, c.y, c.z, -30); }
    for (const i of tags.map((_, k) => k).sort((a, b) => (resident[b] === visited) - (resident[a] === visited))) {
      const el = tags[i], q = resident[i]; if (!q) { el.dataset.off = 1; continue; } if (!(quarter || (walking && street >= 0 && Math.hypot(q.x - hero.pos.x, q.z - hero.pos.z) < 10)) || eye.d > 84) { el.dataset.off = 1; continue; } if (!tagSize[i][0]) tagSize[i] = [el.offsetWidth, el.offsetHeight];
      const [w, h] = tagSize[i]; V.set(q.x, q.y + q.top + .15, q.z).project(cam); const x = Math.round((V.x * .5 + .5) * W - w / 2), y = Math.round((-V.y * .5 + .5) * H - h);
      const hit = boxes.some(([a, b, c, e]) => x < a + c + 3 && x + w + 3 > a && y < b + e + 2 && y + h + 2 > b) || x < 4 || y < 4 || x + w > W - side || y + h > H - 80 || (visited && q !== visited);
      el.dataset.off = hit ? 1 : 0; if (!hit) { boxes.push([x, y, w, h]); el.style.transform = `translate(${x}px,${y}px)`; }
    }
  }
  if (document.fonts) document.fonts.ready.then(() => { [...sizes, ...tagSize, wyrmSize].forEach((s) => { s[0] = 0; }); wake(); });

  const keep = seed; seed = 4711;
  const small = Math.min(innerWidth, innerHeight) < 620, sky = createSky({ scene, blob, rnd, winter: S.snow, small, crater: [-12.4, 5.6, -10.6], fall: [-4.6, -13, 21], clear: (x, z) => isles.every((q) => Math.hypot(q.x - x, q.z - z) > q.r + 3) && Math.hypot(x + 4.6, z - 21) > 4 && (!has('portul') || Math.hypot(x - 6, z - 22) > 7) }); seed = keep;
  const composer = new EffectComposer(gl, new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, samples: small ? 2 : 4 })), bloom = new UnrealBloomPass(new T.Vector2(4, 4), .4, .75, .8), bright = bloom.materialHighPassFilter;
  // Un singur pixel stricat (NaN sau infinit) ar fi întins de strălucire într-un pătrat negru; aici e lăsat afară.
  bright.fragmentShader = bright.fragmentShader.replace('vec4 texel = texture2D( tDiffuse, vUv );', 'vec4 texel = texture2D( tDiffuse, vUv );if(any(isnan(texel))||any(isinf(texel)))texel=vec4(0.);texel=clamp(texel,0.,24.);');
  composer.addPass(new RenderPass(scene, cam)); composer.addPass(bloom); composer.addPass(new OutputPass());

  /* Ora: cerul, soarele sau luna, stelele și cât de tare se văd luminile */
  const SKY3 = { night: ['#6b3a45', '#3f2946', '#211730', '#17111f'], day: ['#e3e6e4', '#9fcbe8', '#5399d6', '#2c6cb8'], dusk: ['#ff9f5e', '#c65f5c', '#643a66', '#2c1f42'] };
  let day = 0;
  function setHour(h) {
    const [rise, set] = SUN[look.season], bump = (c, w) => Math.exp(-(((h - c) / w) ** 2)); day = smooth(rise - .7, rise + 1.3, h) * (1 - smooth(set - 1.4, set + .7, h));
    const dusk = clamp(bump(rise + .2, .95) + bump(set - .15, 1), 0, 1), mixed = (n, d, k) => col(n).lerp(col(d), day).lerp(col(k), dusk * .82);
    const tones = SKY3.night.map((n, i) => mixed(n, SKY3.day[i], SKY3.dusk[i])); tones.forEach((tone, i) => host.style.setProperty(`--sky${i}`, '#' + tone.getHexString())); sky.set(tones, day, dusk);
    moon.color.copy(mixed('#c3c4ff', '#fff1d6', '#ff9d62')); moon.intensity = 2.3 + day * .75 - (S.snow ? .45 : 0) * day; hemi.color.copy(mixed('#a99be0', '#cfe6ff', '#c98a9c')); hemi.groundColor.copy(mixed('#4a2a30', '#b3aebd', '#5a3038')); hemi.intensity = 1.15 + day * (S.snow ? .35 : .7);
    gl.toneMappingExposure = 1.25 - day * .22 - (S.snow ? .14 : 0);
    dragon.daylight(day > .5); if (flakes) flakes.material.opacity = .95; host.dataset.day = day > .5 ? 1 : 0; wake();
  }

  let last = 0, raf = 0, clock = 0, slow = 0, entry = calm ? 0 : 5; const tint = new T.Color();
  const wake = () => { if (!raf && !dead) raf = requestAnimationFrame(frame); };
  function frame(now) {
    raf = 0; if (dead) return; if (last && now - last < 400) { slow += now - last > 38 ? 1 : -1; slow = Math.max(0, slow); if (slow > 45) { if (gl.getPixelRatio() > 1) { gl.setPixelRatio(1); size(); } else if (bloom.enabled) bloom.enabled = false; else sky.lite(); slow = 0; } } const dt = Math.min(.05, (now - last) / 1000 || .016); last = now; clock += dt; idle += dt;
    // Intrarea: camera vine lin din zare; orice atingere o scurtează.
    if (chosen || quarter || follow) entry = 0; entry = Math.max(0, entry - dt); const ease = calm ? 1 : 1 - Math.exp(-dt * (entry ? .95 : 3.2));
    const [ix, iy] = axis(); if (walking) stroll(dt, ix, iy); else if (riding) steer(dt, ix, iy); else if (ix || iy) pan(-ix * 620 * dt, iy * 620 * dt, true); if (held.has('turnLeft') || held.has('turnRight')) goal.a += (held.has('turnRight') - held.has('turnLeft')) * dt * 1.5;
    dragon.step(calm && !riding ? 0 : dt); dragon.blaze(calm && !riding ? 0 : dt); if (riding) race(dt); if (sparks) sparks.step(calm ? 1 : clock); crowd?.step(dt, clock); waved -= dt; splash(dt);
    if (follow) Object.assign(goal, { x: dragon.pos.x, y: dragon.pos.y, z: dragon.pos.z });
    if (!calm && !chosen && idle > 3 && (follow || (spin && !playing()))) goal.a += dt * (follow ? .12 : .022);
    for (const k in eye) eye[k] += (goal[k] - eye[k]) * ease; { const [x, y] = aside(), k = lens.set ? ease : 1; lens.x += (x - lens.x) * k; lens.y += (y - lens.y) * k; lens.set = true; }
    place();
    let all = 0;
    for (const p of PLACES) {
      const h = p.heat += (heatOf(p) - p.heat) * (calm ? 1 : 1 - Math.exp(-dt * 1.8)); p.pulse = Math.max(0, p.pulse - dt * 1.1); all += h;
      const flick = calm ? 1 : 1 + Math.sin(clock * 7 + p.x * 3) * .03 + Math.sin(clock * 13 + p.z) * .02, b = clamp(h + p.pulse * .16, 0, 1.1);
      tint.copy(COLD).lerp(WARM, smooth(0, .35, b)).lerp(HOT, smooth(.3, 1, b)); p.glass.color.copy(tint).multiplyScalar(flick);
      p.light.intensity = (b ** 1.5) * 34 * flick * (1 - day * .5) * (S.snow ? .72 : 1);
      p.pool.material.opacity = b * .3 * (1 - day * .45); p.pool.scale.setScalar(p.r * (2.6 + b * 2.4));
      p.halo.material.opacity = b ** 1.5 * .26; p.halo.scale.setScalar(p.r * (2 + b * 2.2));
      p.ring.material.opacity = calm ? 0 : p.pulse * .32; p.ring.scale.setScalar(p.r * (.7 + (1 - p.pulse) * .9));
    }
    if (chest) { const t = calm ? .5 : (clock * .4) % 1; glint.material.opacity = .25 + .75 * Math.max(0, 1 - Math.abs(t - .5) * 7); glint.scale.setScalar(1 + glint.material.opacity * 1.5); }
    all /= PLACES.length; dragon.speed = 3.6 + all * 2.6; homeGlass.color.copy(COLD).lerp(WARM, clamp(.15 + all * 1.5, 0, 1) * (1 - day * .6)); growGlass.color.copy(WARM).lerp(COLD, day * .5); isleGlass.color.setScalar(1 - day * .35); lamps.material.opacity = .9 * (1 - day * .85); plume.material.opacity = (.26 + sky.power * .3) * (1 - day * .5); dragon.lift += ((walking ? 15 + dragon.size * 4 : 0) - dragon.lift) * Math.min(1, dt * (walking ? 1.8 : .8)); if (flakes) flakes.material.size = S.fall[1] * (walking ? .5 : 1);
    const T0 = calm ? 1 : clock; if (twin) { const h = dragon.parts[1]; twin.position.copy(h.position); twin.quaternion.copy(h.quaternion); } if (swirl) swirl.uniforms.t.value = T0; if (beam) for (const c of beam.children) c.material.uniforms.o.value = 1 - day;
    fleet.forEach((g, i) => { const a = T0 * (i ? .05 : .065) + i * 2.6 + 1, w = 23.5 + i * 2.5; g.position.set(Math.cos(a) * w, 6 + i * 3.5 + Math.sin(T0 * .6 + i) * .5, Math.sin(a) * w); g.rotation.y = -a; });
    for (const [m, axis, v] of turning) m.rotation[axis] = T0 * v; for (const [g, y, a, ph] of floating) { g.position.y = y + Math.sin(T0 * .9 + ph) * a; g.rotation.z = Math.sin(T0 * .7) * .025; }
    strings.forEach((m, i) => { const on = .55 + .45 * Math.sin(T0 * 2.4 + i * Math.PI); m.material.opacity = on * (1 - day * .5); m.userData.dots.material.color.setScalar(.45 + on * .65); });
    if (flakes) { const a = flakes.geometry.attributes.position, [, , v, sway] = S.fall; drift.forEach(([x, y, z, k, ph], i) => a.setXYZ(i, x + Math.sin(T0 * .8 + ph) * sway, 21 - ((21 - y + T0 * v * k) % 30), z + Math.cos(T0 * .6 + ph) * sway * .7)); a.needsUpdate = true; }
    if (flies) { flies.material.opacity = 1 - day; const a = flies.geometry.attributes.position; home.forEach(([x, y, z, ph], i) => { const on = Math.sin(T0 * 1.6 + ph * 3) > -.1; a.setXYZ(i, x + Math.sin(T0 * .5 + ph) * .7, on ? y + Math.sin(T0 * .9 + ph) * .25 : -900, z + Math.cos(T0 * .4 + ph) * .7); }); a.needsUpdate = true; }
    if (bats) { for (let i = 0; i < 18; i++) { const w = T0 * (.5 + i % 5 * .06) + i * 1.7, r = 3.4 + i % 4 * 1.1, c = i % 2 ? [1, 10.5, -12] : [-12.6, 9, 3]; M.compose(V.set(c[0] + Math.cos(w) * r, c[1] + Math.sin(w * 2.3) * .9, c[2] + Math.sin(w) * r), new T.Quaternion().setFromEuler(new T.Euler(0, -w, Math.sin(T0 * 13 + i) * .25)), new T.Vector3(1, .35 + Math.sin(T0 * 14 + i) * 1.6, 1).multiplyScalar(1.15)); bats.setMatrixAt(i, M); } bats.instanceMatrix.needsUpdate = true; }
    volcano.intensity = 90 + Math.sin(clock * 2.1) * 12 + sky.power * 260; lava.uniforms.t.value = calm ? 1 : clock;
    const q = embers.geometry.attributes.position;
    em.forEach((e, i) => { if ((e.life += dt * e.speed) > 1) born(e); q.setXYZ(i, e.x + Math.sin(e.life * 6 + e.s) * .5, e.y + e.life * 5.5, e.z + Math.cos(e.life * 5 + e.s) * .4); }); q.needsUpdate = true;
    walk(calm ? 0 : dt); sky.step(calm ? 0 : dt, calm ? 1 : clock, cam, ground); composer.render(dt); label();
    if (!calm || playing() || held.size) wake();
  }
  gl.shadowMap.needsUpdate = true; setHour(look.hour); wake();
  on(document, 'visibilitychange', () => { last = performance.now(); });

  return {
    /** Ce se întâmplă acum pe canale; un mesaj nou aprinde un cerc la locul lui. */
    update(live) {
      for (const [i, p] of PLACES.entries()) {
        const now = live.find((item) => item.id === p.id), fresh = now?.lastAt && p.last && now.lastAt > p.last;
        p.open = Boolean(now); p.n = now?.messages ?? 0; p.people = now?.people ?? 0; p.last = now?.lastAt ?? p.last ?? 1;
        if (fresh) setTimeout(() => { p.pulse = 1; wake(); }, Math.random() * 4000);
        const text = now?.channel ?? ''; if (pins[i].lastChild.textContent !== text) { pins[i].lastChild.textContent = text; sizes[i][0] = 0; }
        pins[i].dataset.hot = heatOf(p) > .55 ? 1 : 0;
      }
      wake();
    },
    /** Plimbă-te pe jos, zboară pe dragon; la schimbare vine `onMode`. */
    walk: goWalking, ride: goRiding, goTo, goHome, crowd(list) { crowd?.set(list); wake(); },
    /** Unde e omulețul. */
    where: () => (walking ? [hero.pos.x, hero.pos.z] : null), wave() { waved = 4; wake(); }, quest, boost(go) { boost = go; wake(); }, fire() { dragon.fire ||= 1; },
    turn(step) { goal.a += step * .55; idle = 0; spin = false; wake(); },
    choose(id) { if (playing()) { if (!id) return; stopPlay(); onMode?.('map'); } chosen = PLACES.find((p) => p.id === id) ?? null; if (chosen || !follow) fly(chosen); },
    follow: track,
    /** Cartierul membrilor; cu un număr, casa aceea de aproape. Al treilea număr e insula. */
    isles: isles.length,
    /** Mergi acolo. */
    visit,
    dragonTag(text) { wyrmText.textContent = text ?? ''; wyrmSize = [0, 0]; wake(); },
    treasure(at, won) { if (won) { dragon.party = 2; dragon.fire = 1; } dig = null; tried = false; putChest(at); },
    /** Schimbă decorul sau darurile unei case, fără să refacă toată harta. */
    restyle(index, patch) {
      const at = settled.findIndex((q) => q.index === index), i = Math.floor(at / HOMES_MAX); if (at < 0) return; Object.assign(settled[at], patch);
      paths = null; drop(far[i].group); far[i] = { ...settle(i, true) };
      if (close?.i === i) { drop(close.group); close = null; const was = visited?.index; enter(i); visited = resident.find((q) => q.index === was) ?? null; } gl.shadowMap.needsUpdate = true; wake();
    },
    zoom(step) { if (step) zoom(step > 0 ? .75 : 1.33); else { leave(); if (follow) track(false); back(); spin = true; idle = 0; wake(); } },
    setHour,
    /** Trei jeturi de foc, când cineva dă boost. */
    celebrate() { dragon.party = 2; dragon.fire = 1; wake(); },
    destroy() {
      if (walking) leftAt = [hero.pos.x, hero.pos.z]; dead = true; cancelAnimationFrame(raf); stop.abort(); sizer.disconnect(); pinHost.replaceChildren();
      scene.traverse((o) => { o.geometry?.dispose(); for (const m of [o.material].flat()) m?.dispose(); }); sky.destroy(); composer.dispose(); bloom.dispose(); blob.dispose(); gl.dispose(); gl.domElement.remove();
    },
  };
}
