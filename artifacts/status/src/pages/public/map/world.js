/**
 * Harta Regatului: insula 3D, dragonul și drumurile. Doar desen: ce canal e la
 * fiecare loc și cât se vorbește vine din `update()`. Tipurile sunt în world.d.ts.
 */
import * as T from 'three';
import { KINGDOM } from './places';

/** Pornește harta în `host`; aruncă o eroare dacă browserul nu are WebGL. */
export function createWorld(host, pinHost, { onChoose, onFollow }) {
  const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const gl = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  const stop = new AbortController(), on = (target, type, fn, options) => target.addEventListener(type, fn, { ...options, signal: stop.signal });
  const PLACES = KINGDOM.map((p) => ({ ...p, open: false, n: 0, people: 0, last: null, heat: 0, pulse: 0 }));
  const heatOf = (p) => !p.open ? 0 : 1 - Math.exp(-(p.voice ? p.people / 4.5 : p.n / 42));
  let chosen = null;
  const pins = PLACES.map((p) => {
    const el = document.createElement('button'), name = document.createElement('b'), channel = document.createElement('span');
    el.type = 'button'; el.className = 'kmap-pin'; el.tabIndex = -1; el.dataset.off = '1'; name.textContent = p.name; el.append(name, channel);
    on(el, 'click', () => onChoose(p.id)); pinHost.append(el); return el;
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
  const cam = new T.PerspectiveCamera(26, 1, 1, 260);
  scene.add(new T.HemisphereLight(0xa99be0, 0x4a2a30, 1.15));
  const moon = new T.DirectionalLight(0xc3c4ff, 2.3);
  moon.position.set(-24, 34, 8); moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048); Object.assign(moon.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 5, far: 90 });
  moon.shadow.bias = -.0012; moon.shadow.normalBias = .14; scene.add(moon);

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
  function ground(x, z) {
    let y = .7 + noise(x, z) * .45;
    y += 3.8 * Math.exp(-((x - 1) ** 2 + (z + 12) ** 2) / 34) + 1.6 * Math.exp(-((x + 13) ** 2 + (z - 2) ** 2) / 26);
    const dv = Math.hypot(x + 12.4, z + 10.6);
    if (dv < 9) y += Math.max(0, 8.6 * (1 - dv / 7.4) ** 1.5 || 0) + Math.sin(Math.atan2(z + 10.6, x + 12.4) * 7) * .28 * smooth(7, 3, dv);
    if (dv < 1.7) y = Math.min(y, 5.6 - (1.7 - dv) * .8);
    for (const p of PLACES) { const t = 1 - smooth(p.r * .75, p.r * 1.5, Math.hypot(x - p.x, z - p.z)); y += (p.y - y) * t; }
    const w = near(riverPts, x, z); if (dv > 1.4 && w < 1.9) y -= (1 - smooth(.5, 1.9, w)) * .75;
    return y;
  }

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
    const grass = [col('#5a4f6d'), col('#4c5a5c'), col('#6b5c70')], road = col('#a88a78'), burnt = col('#2a1c20'), rock = col('#544a5c'), dark = col('#33293a');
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
    const cliff = [col('#4a3a4c'), col('#3a2c40'), col('#2a1f33'), col('#1e1628')];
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
      gl_FragColor=vec4(k*(.45+.75*e),1.);}`,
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
      cone: (r, h, x, y, z, c, n = 9) => put(new T.ConeGeometry(r, h, n), c, x, y + h / 2, z, n === 4 ? Math.PI / 4 : .2),
      roof: (w, h, d, x, y, z, c, ry = 0) => { const s = new T.Shape([new T.Vector2(-w / 2, 0), new T.Vector2(w / 2, 0), new T.Vector2(0, h)]); const g = new T.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }); g.translate(0, 0, -d / 2); put(g, c, x, y, z, ry); },
      win: (x, y, z, w = .24, h = .36, ry = 0) => put(new T.BoxGeometry(w, h, .07), '#fff', x, y, z, ry, 0, 0, win),
      flag: (x, y, z, c) => { put(new T.CylinderGeometry(.03, .03, 1.1, 4), '#c9b08d', x, y + .55, z); put(new T.BoxGeometry(.62, .34, .03), c, x + .33, y + .9, z, 0, 0, -.12); },
      crown: (r, x, y, z, c, n = 8) => { for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; put(new T.BoxGeometry(.2, .28, .2), c, x + Math.cos(a) * r, y + .14, z + Math.sin(a) * r, -a); } },
    };
    k.house = (w, h, d, x, z, wall, roof, ry = 0) => { k.box(w, h, d, x, 0, z, wall, ry); k.roof(w + .3, h * .75, d + .3, x, h, z, roof, ry); };
    return k;
  };
  const STONE = '#8d8098', STONE2 = '#6f6480', WOOD = '#7c5646', WOOD2 = '#543a36', PLASTER = '#c9b3a2', RED = '#a23f3a', SLATE = '#4b4766', GOLD = '#d7a45a';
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
    const win = bag(), turn = { castel: .12, taverna: .35, piata: .2, galeria: -.25, arena: 0, hanul: .5, poarta: .35, turnul: .3, sfatul: 0, solia: .45 }[p.id];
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
  const free = (x, z, r) => Math.hypot(x, z) < edge(Math.atan2(z, x)) - 1.2 && near(riverPts, x, z) > r + 1.2 && Math.hypot(x + 12.4, z + 10.6) > 6.4 && PLACES.every((p) => Math.hypot(p.x - x, p.z - z) > p.r + r);
  const homes = []; const homeWin = bag();
  for (let i = 0; i < 900 && homes.length < 34; i++) {
    const x = rnd(-13, 18), z = rnd(-9, 17), g = roadGap(x, z);
    if (g < 1 || g > 2.3 || !free(x, z, 1) || homes.some(([a, b]) => Math.hypot(a - x, b - z) < 1.7)) continue;
    homes.push([x, z]); const s = rnd(.75, 1.1), k = kit(x, ground(x, z) - .15, z, rnd(-.6, .9), still, homeWin);
    k.house(1.05 * s, .85 * s, 1.1 * s, 0, 0, [PLASTER, '#a68f8f', '#b59a86'][i % 3], [RED, SLATE, '#7a4a3c', '#5d5a86'][i % 4]); k.win(-.2 * s, .45 * s, .57 * s, .2, .24); if (i % 2) k.win(.24 * s, .45 * s, .57 * s, .2, .24); k.box(.16, .5, .16, .3 * s, 1.1 * s, -.2, STONE2);
  }
  const homeGlass = new T.MeshBasicMaterial(); { const w = mesh(homeWin, homeGlass); w.geometry.deleteAttribute('color'); scene.add(w); }
  let trees = 0;
  for (let i = 0; i < 4000 && trees < 330; i++) {
    const a = rnd(0, Math.PI * 2), r = 19 * Math.sqrt(rnd(.02, 1)), x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (!free(x, z, .5) || roadGap(x, z) < .95 || homes.some(([h, q]) => Math.hypot(h - x, q - z) < 1.1) || noise(x * 1.2, z * 1.2) < -.12) continue;
    trees++; const s = rnd(.65, 1.25), y = ground(x, z), c = ['#3f5a58', '#48506a', '#35504c', '#5a4a6a'][i % 4], k = kit(x, y - .1, z, rnd(0, 6), town, null);
    k.tube(.08 * s, .4 * s, 0, 0, 0, WOOD2, .07 * s, 5); k.cone(.55 * s, .95 * s, 0, .3 * s, 0, c, 6); k.cone(.4 * s, .85 * s, 0, .85 * s, 0, c, 6);
  }
  for (let i = 0; i < 90; i++) { const a = rnd(0, 6.28), r = rnd(3, 18.4), x = Math.cos(a) * r, z = Math.sin(a) * r; if (roadGap(x, z) < .8 || !PLACES.every((p) => Math.hypot(p.x - x, p.z - z) > p.r)) continue; add(town, new T.DodecahedronGeometry(rnd(.1, .32), 0), '#6d6078', new T.Matrix4().makeRotationY(a).setPosition(x, ground(x, z), z)); }
  for (const b of [still, town]) { const m = mesh(b, new T.MeshLambertMaterial({ vertexColors: true })); m.castShadow = m.receiveShadow = true; scene.add(m); }

  /* Lumina vulcanului, ceața de sub insulă, stelele */
  const volcano = new T.PointLight(0xff5a24, 90, 17, 1.7); volcano.position.set(-12.4, 8.4, -10.6); scene.add(volcano);
  const plume = new T.Sprite(new T.SpriteMaterial(glowMat(0xff5a2a, .55))); plume.position.set(-12.4, 7, -10.6); plume.scale.setScalar(9); scene.add(plume);
  for (let i = 0; i < 7; i++) { const l = new T.PointLight(0xff5320, 9, 5.5, 1.8), p = RIVER.getPointAt(.16 + i * .115); l.position.set(p.x, ground(p.x, p.z) + 1, p.z); if (i % 2) scene.add(l); const s = new T.Sprite(new T.SpriteMaterial(glowMat(0xff4a1c, .2))); s.position.copy(l.position); s.scale.setScalar(4.6); scene.add(s); }
  const mist = Array.from({ length: 16 }, (_, i) => { const s = new T.Sprite(new T.SpriteMaterial({ map: blob, color: i % 3 ? 0x8a6a94 : 0xb0707c, opacity: .34, transparent: true, depthWrite: false })); const a = i / 16 * 6.283; s.userData = { a, r: rnd(15, 27), y: rnd(-13, -6.5) }; s.scale.set(rnd(20, 32), rnd(6, 10), 1); scene.add(s); return s; });
  const cloud = (n, size, color, opacity) => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(n * 3), 3)); const m = new T.Points(g, new T.PointsMaterial({ size, map: blob, color, opacity, transparent: true, depthWrite: false, blending: T.AdditiveBlending })); m.frustumCulled = false; scene.add(m); return m; };
  { const s = cloud(420, .9, 0xe8dcff, .85), a = s.geometry.attributes.position; for (let i = 0; i < 420; i++) { const t = rnd(0, 6.283), r = rnd(70, 110); a.setXYZ(i, Math.cos(t) * r, rnd(-34, 50), Math.sin(t) * r); } }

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

  /* Camera: tragi, apropii, zbori la un loc */
  const HOME = { a: .62, p: .62, d: 80, x: 0, y: .9, z: 0 }, goal = { ...HOME }, eye = { ...HOME, a: calm ? .62 : .95, d: calm ? 80 : 112 };
  let W = 1, H = 1, fit = 1, shift = 0, idle = 0;
  const fly = (p) => { idle = 0; if (follow) { follow = false; onFollow(false); } if (p) Object.assign(goal, { x: p.x, y: p.y + p.top * .3, z: p.z, d: p.top > 8 ? 34 : 25, p: .5 }); else Object.assign(goal, HOME, { a: goal.a }); wake(); };
  /* Dragonul: coloana merge pe traseu, iar corpul, aripile și coada o urmează */
  const SKY = new T.CatmullRomCurve3([[16, 9.6, 1], [11, 10.6, 11], [0, 9, 14.5], [-11, 9.4, 10.5], [-17, 11, -1], [-17, 12.6, -11], [-9, 13.6, -18], [2, 15.6, -19], [12, 13.6, -13]].map((p) => new T.Vector3(...p)), true, 'centripetal');
  const SKYLEN = SKY.getLength(), BONES = 34, GAP = .3;
  const dragon = { u: .05, t: 0, fire: 0, next: 5, speed: 4, party: 0, pos: new T.Vector3(), mouth: new T.Vector3(), tail: new T.Vector3(), dir: new T.Vector3() };
  {
    const MAXT = 1100, P = new Float32Array(MAXT * 9), N = new Float32Array(MAXT * 9), C = new Float32Array(MAXT * 9), g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(P, 3)); g.setAttribute('normal', new T.BufferAttribute(N, 3)); g.setAttribute('color', new T.BufferAttribute(C, 3));
    const skin = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide, emissive: 0x3a0f12, emissiveIntensity: .8 });
    const body = new T.Mesh(g, skin); body.frustumCulled = false; scene.add(body);
    const RED1 = col('#b5383a'), RED2 = col('#8a2532'), BELLY = col('#eab271'), SKIN = col('#d9552f'), SKIN2 = col('#a8352c'), BONE = col('#f0dcc0'), CLAW = col('#3a2228');
    let n = 0; const e1 = new T.Vector3(), e2 = new T.Vector3();
    const tri = (a, b, c, k) => {
      if (n >= MAXT * 9) return; e1.subVectors(b, a); e2.subVectors(c, a); e1.cross(e2).normalize();
      for (const p of [a, b, c]) { P[n] = p.x; P[n + 1] = p.y; P[n + 2] = p.z; N[n] = e1.x; N[n + 1] = e1.y; N[n + 2] = e1.z; C[n] = k.r; C[n + 1] = k.g; C[n + 2] = k.b; n += 3; }
    };
    const v3 = () => new T.Vector3(), spine = Array.from({ length: BONES }, () => ({ p: v3(), f: v3(), s: v3(), u: v3(), ring: Array.from({ length: 8 }, v3) }));
    const PROFILE = [[0, .24], [3, .22], [7, .3], [10, .56], [13, .66], [16, .54], [20, .32], [26, .17], [31, .08], [33, .03]];
    const girth = (i) => { let k = 0; while (k < PROFILE.length - 2 && PROFILE[k + 1][0] < i) k++; const [a, x] = PROFILE[k], [b, y] = PROFILE[k + 1]; return x + (y - x) * smooth(a, b, i); };
    const out = (b, side, x, y, z, to = v3()) => to.copy(b.p).addScaledVector(b.s, x * side).addScaledVector(b.u, y).addScaledVector(b.f, z);
    const limb = (a, b, r1, r2, k) => {
      const d = v3().subVectors(b, a).normalize(), q = v3().crossVectors(d, Math.abs(d.y) > .9 ? v3().set(1, 0, 0) : v3().set(0, 1, 0)).normalize(), w = v3().crossVectors(d, q), A = [], B = [];
      for (let i = 0; i < 4; i++) { const c = Math.cos(i * 1.5708), t = Math.sin(i * 1.5708); A.push(a.clone().addScaledVector(q, c * r1).addScaledVector(w, t * r1)); B.push(b.clone().addScaledVector(q, c * r2).addScaledVector(w, t * r2)); }
      for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; tri(A[i], B[i], A[j], k); tri(A[j], B[i], B[j], k); }
    };
    /* Capul și falca, separate, ca să poată deschide gura */
    const headBag = bag(), jawBag = bag(), eyeBag = bag(), mx = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)), new T.Vector3(sx, sy, sz));
    add(headBag, new T.IcosahedronGeometry(.36, 1), '#b5383a', mx(0, .06, .1, 0, 0, 0, .95, .8, 1.25));
    add(headBag, new T.CylinderGeometry(.17, .3, .82, 6), '#c4443c', mx(0, .02, .72, Math.PI / 2, 0, 0, 1, 1, .62));
    add(headBag, new T.IcosahedronGeometry(.17, 0), '#a8303a', mx(0, .07, 1.12, 0, 0, 0, 1.05, .75, .9));
    for (const x of [-1, 1]) {
      add(headBag, new T.ConeGeometry(.1, .95, 5), '#f0dcc0', mx(x * .23, .36, -.4, -1.95, 0, x * -.22)); add(headBag, new T.ConeGeometry(.065, .5, 5), '#f0dcc0', mx(x * .33, .1, -.3, -1.9, 0, x * -.6));
      add(headBag, new T.ConeGeometry(.07, .3, 4), '#8a2532', mx(x * .2, .32, .32, -.9, 0, x * -.3)); add(headBag, new T.ConeGeometry(.035, .16, 4), '#fff3dc', mx(x * .12, -.13, .98, Math.PI)); add(headBag, new T.ConeGeometry(.03, .12, 4), '#fff3dc', mx(x * .17, -.12, .74, Math.PI));
      add(eyeBag, new T.IcosahedronGeometry(.075, 0), '#fff', mx(x * .27, .16, .36, 0, 0, 0, .6, .8, 1.5));
    }
    add(jawBag, new T.CylinderGeometry(.1, .22, .86, 6), '#eab271', mx(0, -.06, .5, Math.PI / 2, 0, 0, 1, 1, .4)); add(jawBag, new T.ConeGeometry(.05, .3, 4), '#f0dcc0', mx(0, -.2, .82, 2.5));
    const head = new T.Group(), flat = new T.MeshLambertMaterial({ vertexColors: true, emissive: 0x3a0f12, emissiveIntensity: .8 }), jaw = mesh(jawBag, flat), eyes = mesh(eyeBag, new T.MeshBasicMaterial({ color: 0xffd45e })); eyes.geometry.deleteAttribute('color');
    jaw.position.set(0, -.1, .12); head.add(mesh(headBag, flat), jaw, eyes); head.scale.setScalar(1.12); scene.add(head);
    const shade = new T.Mesh(new T.PlaneGeometry(9, 9), new T.MeshBasicMaterial({ map: blob, color: 0x0a0510, transparent: true, opacity: .5, depthWrite: false })); shade.rotation.x = -Math.PI / 2; shade.renderOrder = 1; scene.add(shade);
    const basis = new T.Matrix4(), UP = v3().set(0, 1, 0), ahead = v3(), wing = [[1.75, .55], [3.2, 1.05], [6.1, .1], [5.4, -1.75], [3.9, -2.7], [2.1, -2.9]];

    dragon.step = (dt) => {
      dragon.u = (dragon.u + dt * dragon.speed / SKYLEN) % 1; dragon.t += dt;
      const t = dragon.t, power = .62 + .38 * Math.sin(t * .55), beat = t * 4.6;
      SKY.getPointAt((dragon.u + .035) % 1, ahead);
      for (let i = 0; i < BONES; i++) {
        const b = spine[i], w = (dragon.u - i * GAP / SKYLEN + 1) % 1; SKY.getPointAt(w, b.p); SKY.getTangentAt(w, b.f);
        b.s.crossVectors(b.f, UP).normalize();
        const tail = smooth(14, BONES, i), neck = 1 - smooth(0, 9, i);
        b.p.y += Math.sin(beat) * -.2 * (1 - tail) + neck * .75 + Math.sin(t * 1.7 - i * .34) * .5 * tail; b.p.addScaledVector(b.s, Math.sin(t * 1.35 - i * .3) * (.55 * tail + .16 * neck));
      }
      /* Se înclină în viraje */
      const bank = clamp(v3().subVectors(ahead, spine[0].p).normalize().dot(spine[6].s) * 1.5, -.75, .75);
      n = 0;
      for (let i = 0; i < BONES; i++) {
        const b = spine[i]; b.f.subVectors(spine[Math.max(0, i - 1)].p, spine[Math.min(BONES - 1, i + 1)].p).normalize();
        b.s.crossVectors(b.f, UP).normalize().applyAxisAngle(b.f, bank * (1 - smooth(16, 30, i) * .7) * smooth(0, 6, i)); b.u.crossVectors(b.s, b.f);
        const r = girth(i); for (let k = 0; k < 8; k++) { const a = k / 8 * 6.2832 + .3927; out(b, 1, Math.cos(a) * r, Math.sin(a) * r * 1.08, 0, b.ring[k]); }
      }
      for (let i = 0; i < BONES - 1; i++) for (let k = 0; k < 8; k++) {
        const a = spine[i].ring, b = spine[i + 1].ring, j = (k + 1) % 8, c = k > 3 && k < 7 ? BELLY : (i + k) % 2 ? RED1 : RED2; tri(a[k], b[k], a[j], c); tri(a[j], b[k], b[j], c);
      }
      for (let i = 2; i < BONES - 2; i++) { const b = spine[i], r = girth(i), h = .2 + r * .55, x = out(b, 1, 0, r * 1.02 + h, -.3), f = out(b, 1, 0, r * .95, .17), q = out(b, 1, .07, r * .95, -.15), z = out(b, -1, .07, r * .95, -.15); tri(f, q, x, BONE); tri(z, f, x, BONE); tri(q, z, x, BONE); }
      { const b = spine[BONES - 1], tip = out(b, 1, 0, 0, -1.15), l = out(b, 1, .46, 0, -.25), q = out(b, -1, .46, 0, -.25), o = out(b, 1, 0, .1, .05), m = out(b, 1, 0, .12, -.45); tri(o, l, m, SKIN); tri(o, m, q, SKIN); tri(m, l, tip, SKIN2); tri(m, tip, q, SKIN2); }
      for (const side of [-1, 1]) {
        const b = spine[11], rear = out(spine[17], side, .3, .3, 0), root = out(b, side, .36, .42, 0);
        const pose = ([o, z], lag) => { const a = .22 + Math.sin(beat - lag - o * .24) * .62 * power - o * .016, fold = 1 - .1 * (1 + Math.cos(beat - o * .2)) * power; return out(b, side, .36 + Math.cos(a) * o * fold, .42 + Math.sin(a) * o, z - Math.max(0, Math.cos(beat)) * o * .05 * power); };
        const [elbow, wrist, f1, f2, f3, f4] = wing.map((w, i) => pose(w, i > 1 ? .28 : 0));
        const web = (a, q, k) => { const m = v3().addVectors(a, q).multiplyScalar(.5).lerp(wrist, .2); tri(wrist, a, m, k); tri(wrist, m, q, k); };
        web(f1, f2, SKIN); web(f2, f3, SKIN2); web(f3, f4, SKIN); { const m = v3().addVectors(f4, rear).multiplyScalar(.5).lerp(elbow, .25); tri(elbow, wrist, f4, SKIN2); tri(elbow, f4, m, SKIN); tri(elbow, m, rear, SKIN); } tri(root, elbow, rear, SKIN2);
        limb(root, elbow, .2, .14, RED1); limb(elbow, wrist, .14, .1, RED1); for (const f of [f1, f2, f3, f4]) limb(wrist, f, .07, .02, RED2); limb(wrist, v3().copy(wrist).addScaledVector(b.f, .5).addScaledVector(b.u, .12), .07, .005, BONE);
        for (const [i, w] of [[12, .85], [17, 1.05]]) { const q = spine[i], hip = out(q, side, .42, -.25, 0), knee = out(q, side, .68, -.62 * w, i === 12 ? -.35 : .1), foot = out(q, side, .55, -.72 * w, -1 * w); limb(hip, knee, .2 * w, .12, RED2); limb(knee, foot, .11, .07, RED2); for (const c of [-.12, 0, .12]) limb(foot, v3().copy(foot).addScaledVector(q.f, -.3).addScaledVector(q.s, c * 1.6).addScaledVector(q.u, -.1), .045, .004, CLAW); }
      }
      g.setDrawRange(0, n / 3); for (const a of ['position', 'normal', 'color']) g.attributes[a].needsUpdate = true;
      const h = spine[0], look = v3().copy(h.f).addScaledVector(UP, -.22 - dragon.fire * .2).normalize(), sx = v3().crossVectors(UP, look).normalize(), uy = v3().crossVectors(look, sx);
      basis.makeBasis(sx, uy, look); head.quaternion.setFromRotationMatrix(basis); head.position.copy(h.p).addScaledVector(look, .16).addScaledVector(uy, .05);
      jaw.rotation.x = .1 + .52 * Math.min(1, dragon.fire * 3) + (Math.sin(t * .9) > .93 ? .15 : 0);
      dragon.pos.copy(spine[12].p); dragon.tail.copy(spine[25].p); dragon.dir.copy(look); dragon.mouth.copy(head.position).addScaledVector(look, 1.35).addScaledVector(uy, -.12);
      const x = dragon.pos.x, z = dragon.pos.z, over = Math.hypot(x, z) < edge(Math.atan2(z, x) + (z < 0 ? Math.PI * 2 : 0)) - 1.5; shade.visible = over; if (over) shade.position.set(x + 2, Math.max(ground(x + 2, z), .4) + .5, z);
    };
  }
  /* Focul lui */
  const breath = new T.PointLight(0xff7a2a, 0, 16, 1.5); scene.add(breath);
  const jets = [[150, 2.7, 0xff3d10, .42], [190, 1.6, 0xff8a22, .6], [120, .8, 0xffe39a, .95]].map(([k, size, c, o]) => ({ m: cloud(k, size, c, o), f: Array.from({ length: k }, () => ({ life: 9, p: new T.Vector3(0, -500, 0), v: new T.Vector3() })), i: 0 }));
  function blaze(dt) {
    dragon.next -= dt; if (dragon.next < 0 && !dragon.fire) dragon.fire = 1;
    if (dragon.fire) { dragon.fire = Math.max(0, dragon.fire - dt * .55); if (!dragon.fire) dragon.next = dragon.party-- > 0 ? .35 : 9 + Math.random() * 7; }
    const on = dragon.fire > .12;
    breath.position.copy(dragon.mouth).addScaledVector(dragon.dir, 1.8); breath.intensity += ((on ? 120 + Math.random() * 50 : 0) - breath.intensity) * Math.min(1, dt * 9);
    for (const j of jets) {
      const a = j.m.geometry.attributes.position;
      if (on) for (let k = 0; k < Math.ceil(j.f.length * dt * 1.5); k++) { const f = j.f[j.i++ % j.f.length]; f.life = 0; f.p.copy(dragon.mouth).addScaledVector(dragon.dir, Math.random() * .5); f.v.copy(dragon.dir).multiplyScalar(17 + Math.random() * 6).add(V.set(Math.random() - .5, Math.random() - .5, Math.random() - .5).multiplyScalar(3.4)); }
      j.f.forEach((f, i) => { f.life += dt * 1.25; if (f.life > 1) { a.setXYZ(i, 0, -500, 0); return; } f.v.multiplyScalar(1 - dt * 1.7); f.v.y += dt * 1.6; f.p.addScaledVector(f.v, dt); a.setXYZ(i, f.p.x, f.p.y, f.p.z); }); a.needsUpdate = true;
    }
  }
  let follow = false;
  const track = (go) => { follow = go; onFollow(go); if (go) { if (chosen) { onChoose(null); follow = true; onFollow(true); } dragon.next = Math.min(dragon.next, 1.2); Object.assign(goal, { d: W / H < .8 ? 44 : 31, p: .3 }); wake(); } else Object.assign(goal, HOME, { a: goal.a }); };

  const zoom = (k) => { goal.d = clamp(goal.d * k, 16, 92); idle = 0; wake(); };
  const cv = gl.domElement, touch = new Map(); let moved = 0, pinch = 0;
  on(cv, 'pointerdown', (e) => { cv.setPointerCapture(e.pointerId); touch.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; pinch = 0; });
  on(cv, 'pointermove', (e) => {
    const was = touch.get(e.pointerId); if (!was) return;
    const dx = e.clientX - was[0], dy = e.clientY - was[1]; touch.set(e.pointerId, [e.clientX, e.clientY]); moved += Math.abs(dx) + Math.abs(dy); idle = 0;
    if (touch.size > 1) { const [a, b] = [...touch.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoom(pinch / d); pinch = d; return; }
    goal.a -= dx * .0055; goal.p = clamp(goal.p + dy * .003, .3, 1.15); wake();
  });
  const lift = (e) => {
    if (!touch.delete(e.pointerId) || e.type !== 'pointerup' || moved > 8) return;
    const r = cv.getBoundingClientRect(); let best = null, d = 64;
    for (const p of PLACES) { if (!p.open) continue; V.set(p.x, p.y + p.top * .3, p.z).project(cam); const q = Math.hypot((V.x * .5 + .5) * r.width - e.clientX + r.left, (-V.y * .5 + .5) * r.height - e.clientY + r.top); if (q < d) { d = q; best = p; } }
    V.copy(dragon.pos).project(cam); const dx = (V.x * .5 + .5) * r.width - e.clientX + r.left, dy = (-V.y * .5 + .5) * r.height - e.clientY + r.top;
    if (Math.hypot(dx, dy) < (follow ? 150 : 46)) { dragon.fire = 1; if (!follow) track(true); return; }
    if (follow && !best) return track(false);
    onChoose(best?.id ?? null);
  };
  on(cv, 'pointerup', lift); on(cv, 'pointercancel', lift);
  on(cv, 'wheel', (e) => { e.preventDefault(); zoom(Math.exp(clamp(e.deltaY, -120, 120) * .0016)); }, { passive: false });
  const sizer = new ResizeObserver(() => { W = host.clientWidth || 1; H = host.clientHeight || 1; gl.setSize(W, H, false); fit = Math.max(1, (W / H < .8 ? 1.16 : 1.42) / (W / H)); const tall = W / H < .8; if (goal.p === HOME.p) goal.p = tall ? .95 : .62; HOME.p = tall ? .95 : .62; shift = W > 820 ? 130 : 0; wake(); }); sizer.observe(host);

  function place() {
    const d = eye.d * (1 + (fit - 1) * smooth(20, 80, eye.d)), q = Math.cos(eye.p) * d;
    cam.position.set(eye.x + Math.sin(eye.a) * q, eye.y + Math.sin(eye.p) * d, eye.z + Math.cos(eye.a) * q); cam.lookAt(eye.x, eye.y, eye.z);
    cam.aspect = W / H; cam.far = d + 140; cam.setViewOffset(W, H, shift, W > 820 ? -14 : 18, W, H); cam.updateMatrixWorld();
  }
  const sizes = pins.map(() => [0, 0]);
  function label() {
    const boxes = [], order = PLACES.map((p, i) => i).sort((a, b) => (PLACES[b] === chosen) - (PLACES[a] === chosen) || PLACES[b].n - PLACES[a].n);
    const pass = [dragon.mouth, dragon.pos, dragon.tail].map((p) => { V.copy(p).project(cam); return [(V.x * .5 + .5) * W, (-V.y * .5 + .5) * H]; }), wide = Math.max(28, 2300 / eye.d * H / 760 / fit * 1.1);
    for (const i of order) {
      const p = PLACES[i], el = pins[i]; if (!p.open) { el.dataset.off = 1; continue; } if (!sizes[i][0]) sizes[i] = [el.offsetWidth, el.offsetHeight];
      const [w, h] = sizes[i]; V.set(p.x, p.y + p.top + .5, p.z).project(cam);
      const x = Math.round((V.x * .5 + .5) * W - w / 2), top = Math.round((-V.y * .5 + .5) * H - h), y = top < 14 && top > -h * 1.6 ? 14 : top;
      const hit = boxes.some(([a, b, c, e]) => x < a + c + 6 && x + w + 6 > a && y < b + e + 4 && y + h + 4 > b), out = (p !== chosen && pass.some(([a, b]) => a > x - wide && a < x + w + wide && b > y - wide && b < y + h + wide)) || x < 4 || y < 4 || x + w > W - (W > 820 ? 292 : 4) || y + h > H - (W > 820 ? 70 : 130) || (y < 134 && !chosen && x < Math.min(W, 470)) || follow || (chosen && x < 390 && y + h > H - (W > 820 ? 366 : 380));
      el.dataset.off = hit || out ? 1 : 0; if (!hit && !out) { boxes.push([x, y, w, h]); el.style.transform = `translate(${x}px,${y}px)`; }
    }
  }
  if (document.fonts) document.fonts.ready.then(() => { sizes.forEach((s) => { s[0] = 0; }); wake(); });

  let last = 0, raf = 0, clock = 0, slow = 0; const tint = new T.Color();
  const wake = () => { if (!raf && !dead) raf = requestAnimationFrame(frame); };
  function frame(now) {
    raf = 0; if (dead) return; if (last && now - last < 400) { slow += now - last > 38 ? 1 : -1; slow = Math.max(0, slow); if (slow > 45 && gl.getPixelRatio() > 1) { gl.setPixelRatio(1); gl.setSize(W, H, false); slow = 0; } } const dt = Math.min(.05, (now - last) / 1000 || .016); last = now; clock += dt; idle += dt;
    const ease = calm ? 1 : 1 - Math.exp(-dt * 3.2);
    dragon.step(calm ? 0 : dt); blaze(calm ? 0 : dt);
    if (follow) Object.assign(goal, { x: dragon.pos.x, y: dragon.pos.y, z: dragon.pos.z });
    if (!calm && !chosen && idle > 3) goal.a += dt * (follow ? .12 : .022);
    for (const k in eye) eye[k] += (goal[k] - eye[k]) * ease;
    place();
    let all = 0;
    for (const p of PLACES) {
      const h = p.heat += (heatOf(p) - p.heat) * (calm ? 1 : 1 - Math.exp(-dt * 1.8)); p.pulse = Math.max(0, p.pulse - dt * 1.1); all += h;
      const flick = calm ? 1 : 1 + Math.sin(clock * 7 + p.x * 3) * .03 + Math.sin(clock * 13 + p.z) * .02, b = clamp(h + p.pulse * .16, 0, 1.1);
      tint.copy(COLD).lerp(WARM, smooth(0, .35, b)).lerp(HOT, smooth(.3, 1, b)); p.glass.color.copy(tint).multiplyScalar(flick);
      p.light.intensity = (b ** 1.5) * 34 * flick;
      p.pool.material.opacity = b * .3; p.pool.scale.setScalar(p.r * (2.6 + b * 2.4));
      p.halo.material.opacity = b ** 1.5 * .26; p.halo.scale.setScalar(p.r * (2 + b * 2.2));
      p.ring.material.opacity = calm ? 0 : p.pulse * .32; p.ring.scale.setScalar(p.r * (.7 + (1 - p.pulse) * .9));
    }
    all /= PLACES.length; dragon.speed = 3.6 + all * 2.6; homeGlass.color.copy(COLD).lerp(WARM, clamp(.15 + all * 1.5, 0, 1));
    volcano.intensity = 90 + Math.sin(clock * 2.1) * 12; lava.uniforms.t.value = calm ? 1 : clock;
    for (const s of mist) { const u = s.userData, a = u.a + (calm ? 0 : clock * .012); s.position.set(Math.cos(a) * u.r, u.y, Math.sin(a) * u.r); }
    const q = embers.geometry.attributes.position;
    em.forEach((e, i) => { if ((e.life += dt * e.speed) > 1) born(e); q.setXYZ(i, e.x + Math.sin(e.life * 6 + e.s) * .5, e.y + e.life * 5.5, e.z + Math.cos(e.life * 5 + e.s) * .4); }); q.needsUpdate = true;
    walk(calm ? 0 : dt); gl.render(scene, cam); label();
    if (!calm) wake();
  }
  gl.shadowMap.needsUpdate = true; wake();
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
    choose(id) { chosen = PLACES.find((p) => p.id === id) ?? null; if (chosen || !follow) fly(chosen); },
    follow: track,
    zoom(step) { if (step) zoom(step > 0 ? .8 : 1.25); else { if (follow) track(false); Object.assign(goal, HOME); idle = 0; wake(); } },
    /** Trei jeturi de foc, când cineva dă boost. */
    celebrate() { dragon.party = 2; dragon.fire = 1; wake(); },
    destroy() {
      dead = true; cancelAnimationFrame(raf); stop.abort(); sizer.disconnect(); pinHost.replaceChildren();
      scene.traverse((o) => { o.geometry?.dispose(); for (const m of [o.material].flat()) m?.dispose(); }); blob.dispose(); gl.dispose(); gl.domElement.remove();
    },
  };
}
