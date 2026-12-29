/**
 * Poarta Regatului, fundalul paginii de verificare: podul cu torțe, zidul și
 * poarta. `progress` aprinde torțele una câte una; `open` deschide poarta și
 * trece camera prin ea. Doar desen: verificarea nu depinde de nimic de aici.
 */
import * as T from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { createDragon } from '../map/dragon';

const TORCHES = 8, FLAME = 16;
/* Runele de pe pecete, ca linii: x0, y0, x1, y1 */
const RUNES = [
  [[-.3, -1, -.3, 1], [-.3, .55, .5, 1], [-.3, 0, .5, .45]], [[-.5, -1, -.5, 1], [-.5, 1, .5, .3], [.5, .3, .5, -1]], [[-.3, -1, -.3, 1], [-.3, .6, .45, .1], [.45, .1, -.3, -.4]], [[-.4, -1, -.4, 1], [-.4, 1, .4, .55], [.4, .55, -.4, .1], [-.4, .1, .45, -1]],
  [[.4, .9, -.4, 0], [-.4, 0, .4, -.9]], [[-.6, -.9, .6, .9], [-.6, .9, .6, -.9]], [[.45, 1, -.4, .35], [-.4, .35, .4, -.2], [.4, -.2, -.45, -1]], [[0, 1, .55, .35], [.55, .35, -.5, -1], [0, 1, -.55, .35], [-.55, .35, .5, -1]],
];

export function createGate(host, look) {
  const calm = matchMedia('(prefers-reduced-motion:reduce)').matches, snow = look.season === 'iarna', xmas = look.holiday === 'craciun';
  const gl = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  gl.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75)); gl.toneMapping = T.ACESFilmicToneMapping; gl.toneMappingExposure = 1.2;
  gl.shadowMap.enabled = true; gl.shadowMap.type = T.PCFSoftShadowMap; gl.shadowMap.autoUpdate = false;
  host.prepend(gl.domElement); gl.domElement.setAttribute('aria-hidden', 'true');
  let seed = 11; const rnd = (a = 0, b = 1) => { seed = (seed * 16807) % 2147483647; return a + (b - a) * (seed / 2147483647); };
  const col = (h) => new T.Color(h), clamp = (v, a, b) => Math.min(b, Math.max(a, v)), ease = (t) => t * t * (3 - 2 * t);
  const scene = new T.Scene(); scene.fog = new T.Fog(0x2a1c36, 38, 120);
  const cam = new T.PerspectiveCamera(44, 1, .1, 300);
  scene.add(new T.HemisphereLight(0x9f97e0, 0x3a2430, 1.05));
  const moon = new T.DirectionalLight(0xbfc6ff, 1.9); moon.position.set(-22, 34, 26); moon.castShadow = true; moon.shadow.mapSize.set(2048, 2048); Object.assign(moon.shadow.camera, { left: -30, right: 30, top: 30, bottom: -20, near: 5, far: 90 }); moon.shadow.bias = -.001; moon.shadow.normalBias = .08; scene.add(moon);

  const bag = () => ({ p: [], n: [], c: [] }), M = (x, y, z, ry = 0, rx = 0, rz = 0) => new T.Matrix4().makeRotationFromEuler(new T.Euler(rx, ry, rz)).setPosition(x, y, z);
  const add = (out, geo, color, m, jitter = .06) => {
    const g = geo.index ? geo.toNonIndexed() : geo; g.applyMatrix4(m); g.computeVertexNormals(); const P = g.attributes.position.array, N = g.attributes.normal.array, c = col(color), k = 1 + rnd(-jitter, jitter);
    for (let i = 0; i < P.length; i++) { out.p.push(P[i]); out.n.push(N[i]); } for (let i = 0; i < P.length / 3; i++) { const q = k * (.56 + .44 * clamp((P[i * 3 + 1] + 1.4) / 8, 0, 1)); out.c.push(c.r * q, c.g * q, c.b * q); }
  };
  const lambert = new T.MeshLambertMaterial({ vertexColors: true });
  const mesh = (b, mat = lambert) => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(b.p, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(b.n, 3)); g.setAttribute('color', new T.Float32BufferAttribute(b.c, 3)); return new T.Mesh(g, mat); };
  const box = (out, w, h, d, x, y, z, c, ry = 0) => add(out, new T.BoxGeometry(w, h, d), c, M(x, y + h / 2, z, ry));
  const tube = (out, r, h, x, y, z, c, r2 = r, n = 10) => add(out, new T.CylinderGeometry(r2, r, h, n), c, M(x, y + h / 2, z, .2));
  const cone = (out, r, h, x, y, z, c, n = 10) => { add(out, new T.ConeGeometry(r, h, n), c, M(x, y + h / 2, z, .2)); if (snow) add(out, new T.ConeGeometry(r * .7, h * .66, n), SNOW, M(x, y + h * .67 + .06, z, .2)); };
  const SNOW = '#edf1ff', S1 = '#8a7e9a', S2 = '#6d6282', S3 = '#584e6c', WOOD = '#5d3b30', IRON = '#2c2836', GOLD = '#d9a549', RED = '#9c3634', GROUND = snow ? '#c4cce6' : '#56505f';
  const still = bag(), glass = bag();
  /* Blocuri de piatră pe un perete drept */
  const bricks = (x0, x1, y0, y1, z, skip) => { let row = 0; for (let y = y0; y < y1 - .1; y += 1.05, row++) for (let x = x0 - (row % 2) * .9; x < x1; x += 1.8) { const a = Math.max(x, x0), b = Math.min(x + 1.8, x1); if (b - a < .3 || skip?.((a + b) / 2, y + .5)) continue; box(still, b - a - .07, .98, .34 + rnd(0, .12), (a + b) / 2, y, z, [S1, S2, S1, '#7c7190'][Math.floor(rnd(0, 4))]); } };
  const crown = (x0, x1, y, z) => { for (let x = x0; x <= x1; x += 1.7) { box(still, .95, 1.1, .8, x, y, z, S1); if (snow) box(still, 1, .16, .86, x, y + 1.1, z, SNOW); } };

  /* Zidul, cu arcul porții */
  const inside = (x, y) => Math.abs(x) < 3.35 && (y < 6 || Math.hypot(x, y - 6) < 3.35);
  for (const s of [-1, 1]) { box(still, 30, 9.4, 2, s * 24, 0, -1.2, S3); bricks(s < 0 ? -39 : 9, s < 0 ? -9 : 39, 0, 9.4, -.1); crown(s < 0 ? -38.4 : 9.6, s < 0 ? -9.6 : 38.4, 9.4, -.6); }
  { const s = new T.Shape(); s.moveTo(-6, 0); s.lineTo(-3.2, 0); s.lineTo(-3.2, 6); s.absarc(0, 6, 3.2, Math.PI, 0, true); s.lineTo(3.2, 0); s.lineTo(6, 0); s.lineTo(6, 12.4); s.lineTo(-6, 12.4); add(still, new T.ExtrudeGeometry(s, { depth: 3, bevelEnabled: false, curveSegments: 14 }), S3, M(0, 0, -3.1)); }
  bricks(-5.2, 5.2, 0, 12.4, -.02, inside); crown(-4.9, 5, 12.4, -.5);
  for (let i = 0; i <= 12; i++) { const a = i / 12 * Math.PI; box(still, .78, 1.05, .6, Math.cos(a) * 3.65, 6 + Math.sin(a) * 3.65 - .5, .22, i === 6 ? GOLD : i % 2 ? '#a498b6' : '#94889f'); }
  for (const s of [-1, 1]) for (let y = 0; y < 5.6; y += 1.1) box(still, .8, 1.02, .6, s * 3.65, y, .22, y % 2.2 < 1 ? '#a498b6' : '#94889f');
  /* Turnurile porții */
  for (const s of [-1, 1]) {
    const x = s * 7.6; tube(still, 3.1, 1.4, x, 0, .4, S3, 2.9, 12); tube(still, 2.75, 14.6, x, 1.2, .4, S2, 2.5, 12); tube(still, 3, 1.1, x, 15.4, .4, S1, 3.1, 12);
    for (let r = 0; r < 12; r++) for (let i = 0; i < 12; i++) { const a = (i + r % 2 * .5) / 12 * 6.283; if (Math.sin(a) < -.35 || rnd() < .3) continue; const q = 2.72 - r * .018; box(still, 1.25, 1.02, .22, x + Math.cos(a) * q, 1.5 + r * 1.13, .4 + Math.sin(a) * q, rnd() < .5 ? S1 : '#7a6f8e', -a + Math.PI / 2); }
    for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283; box(still, .85, 1, .5, x + Math.cos(a) * 2.95, 16.5, .4 + Math.sin(a) * 2.95, S1, -a + Math.PI / 2); } tube(still, 2.2, 1.6, x, 16.4, .4, S2, 2.2, 10); cone(still, 2.9, 5.6, x, 17.8, .4, RED, 12);
    for (const y of [5.4, 9.2, 12.8]) { add(glass, new T.BoxGeometry(.62, 1.35, .1), '#fff', M(x - s * .3, y, 3.12)); box(still, .95, .2, .34, x - s * .3, y - .92, 3.12, S1); }
    /* Steagul cu flacăra */
    box(still, 1.7, .12, .12, s * 4.55, 11.4, .5, WOOD);
    add(still, new T.ExtrudeGeometry(new T.Shape([[-.7, 0], [.7, 0], [.7, -3.4], [0, -4.1], [-.7, -3.4]].map(([a, b]) => new T.Vector2(a, b))), { depth: .06, bevelEnabled: false }), RED, M(s * 4.55, 11.4, .46), .02);
    { const f = new T.Shape(); f.moveTo(0, -.42); f.bezierCurveTo(-.62, -.42, -.5, .3, -.05, 1); f.bezierCurveTo(-.02, .6, .2, .55, .28, .3); f.bezierCurveTo(.6, -.05, .45, -.42, 0, -.42); add(still, new T.ExtrudeGeometry(f, { depth: .05, bevelEnabled: false }), GOLD, M(s * 4.55, 9.5, .54), .02); }
  }
  /* Podul și prăpastia */
  box(still, 8.4, 1.2, 44, 0, -1.2, 22, S3); for (let z = .6; z < 44; z += 1.15) for (let i = 0; i < 5; i++) box(still, 1.5, .12, 1.06, -3.1 + i * 1.55 + (Math.round(z / 1.15) % 2) * .22 - .1, -.02 + rnd(0, .035), z, snow && rnd() < .55 ? '#b9c1dc' : ['#7d728e', '#6b617c', '#877b95'][Math.floor(rnd(0, 3))]);
  for (const s of [-1, 1]) for (let z = 2; z < 44; z += 2) { box(still, .55, .95, 1.5, s * 4.05, 0, z, S1); if (snow) box(still, .62, .14, 1.56, s * 4.05, .95, z, SNOW); }
  for (const s of [-1, 1]) for (let i = 0; i < 60; i++) { const x = s * (13 + rnd(0, 30)), z = rnd(1, 26) - 1; if (Math.abs(x) < 12) continue; const k = rnd(.8, 1.9), y = -1.4 - Math.max(0, (Math.abs(x) - 12) * -.02); tube(still, .16 * k, .8 * k, x, y, z, '#4a332c', .13 * k, 5); for (const [r, h, b] of [[1.05, 1.9, .5], [.82, 1.7, 1.4], [.55, 1.4, 2.3]]) cone(still, r * k, h * k, x, y + b * k, z, rnd() < .5 ? '#3a5552' : '#424c66', 7); }
  for (const s of [-1, 1]) { const g = new T.PlaneGeometry(46, 46, 18, 18).rotateX(-Math.PI / 2), a = g.attributes.position; for (let i = 0; i < a.count; i++) a.setY(i, rnd(-.25, .25) + Math.max(0, Math.abs(a.getX(i)) - 14) * .12 - (a.getX(i) * s < -14 ? 5 : 0)); add(still, g, GROUND, M(s * 34, -1.4, 21), .02); }
  /* Ce se vede dincolo: castelul și vulcanul, în ceață */
  const far = bag(); for (const [x, y, r, h, c] of [[-4, 4, 2.4, 22, S2], [3, 4, 2, 17, S2], [8, 3, 1.7, 13, S3], [-10, 3, 1.8, 14, S3]]) { tube(far, r, h, x, y, -46, c, r * .9, 9); cone(far, r * 1.3, r * 2.8, x, y + h, -46, '#5a2f48', 9); for (let q = 0; q < 4; q++) add(glass, new T.BoxGeometry(.6, 1, .1), '#fff', M(x + (q % 2 ? .5 : -.4), y + h - 2 - q * 2.6, -46 + r + .1)); } box(far, 20, 10, 6, -1, 2, -48, S3);
  tube(far, 26, 26, 40, -4, -80, '#2c2230', 5, 9); tube(far, 34, 18, -48, -4, -84, '#30273c', 7, 9); scene.add(mesh(far));
  const w = mesh(still); w.castShadow = w.receiveShadow = true; scene.add(w);
  const pane = new T.MeshBasicMaterial({ color: 0xffb765 }); { const m = mesh(glass, pane); m.geometry.deleteAttribute('color'); scene.add(m); }

  /* Aripile porții, prinse de balamale */
  const leaves = [-1, 1].map((s) => {
    const b = bag(), arch = (x) => 6 + Math.sqrt(Math.max(0, 3.12 ** 2 - x * x)); // marginea de sus urmează arcul
    for (let i = 0; i < 6; i++) { const x0 = i * .52, mid = 3.12 - x0 - .26, h = arch(mid); add(b, new T.BoxGeometry(.49, h, .34), ['#6a4436', '#5d3b30', '#744c3b'][i % 3], M(-s * (x0 + .26), h / 2, 0)); }
    for (const y of [1.2, 3.6, 6]) { add(b, new T.BoxGeometry(3.02, .36, .46), IRON, M(-s * 1.53, y, 0)); for (let i = 0; i < 6; i++) add(b, new T.IcosahedronGeometry(.11, 0), '#8a8296', M(-s * (.3 + i * .5), y, .25)); }
    add(b, new T.TorusGeometry(.42, .075, 6, 14), GOLD, M(-s * 2.55, 3.1, .34)); add(b, new T.IcosahedronGeometry(.17, 0), GOLD, M(-s * 2.55, 3.55, .3));
    const g = new T.Group(), m = mesh(b); m.castShadow = true; g.add(m); g.position.set(s * 3.12, 0, -.75); scene.add(g); return g;
  });

  const blob = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.25, 'rgba(255,255,255,.45)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new T.CanvasTexture(c); })();
  const glow = (c, o, x, y, z, k, ky = k) => { const s = new T.Sprite(new T.SpriteMaterial({ map: blob, color: c, opacity: o, transparent: true, blending: T.AdditiveBlending, depthWrite: false, fog: false })); s.position.set(x, y, z); s.scale.set(k, ky, 1); scene.add(s); return s; };
  const cloud = (n, size, color, blending = T.AdditiveBlending) => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(n * 3).fill(-900), 3)); const m = new T.Points(g, new T.PointsMaterial({ size, map: blob, color, transparent: true, depthWrite: false, blending, fog: false })); m.frustumCulled = false; scene.add(m); return m; };

  /* Cerul */
  { const c = document.createElement('canvas'); c.width = 4; c.height = 256; const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 256); for (const [t, k] of [[0, '#120d1c'], [.42, '#241935'], [.62, '#4a2f4e'], [.78, '#86484c'], [1, '#3a2438']]) g.addColorStop(t, k); x.fillStyle = g; x.fillRect(0, 0, 4, 256); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; scene.background = t; }
  { const s = cloud(260, .8, 0xe6dcff), a = s.geometry.attributes.position; for (let i = 0; i < 260; i++) a.setXYZ(i, rnd(-120, 120), rnd(22, 90), -110); }
  glow(0xcfd6ff, .5, -30, 44, -100, 46); { const m = new T.Mesh(new T.CircleGeometry(5.4, 40), new T.MeshBasicMaterial({ color: 0xf2efff, fog: false })); m.position.set(-30, 44, -99); scene.add(m); }
  glow(0xff5a24, .6, 40, 23, -78, 34);

  /* Torțele: stau stinse până ajunge flacăra la ele */
  const posts = bag(), torch = Array.from({ length: TORCHES }, (_, i) => {
    const s = i % 2 ? 1 : -1, z = 24.5 - Math.floor(i / 2) * 6.4, x = s * 4.05; tube(posts, .3, .5, x, .9, z, S2, .26, 8); tube(posts, .13, 1.9, x, 1.3, z, IRON, .11, 6); tube(posts, .22, .42, x, 3.1, z, IRON, .46, 8); if (snow) add(posts, new T.TorusGeometry(.44, .05, 5, 10), '#8a8296', M(x, 3.52, z, 0, Math.PI / 2));
    const light = new T.PointLight(0xff8a3a, 0, 17, 1.6); light.position.set(x - s * .5, 4.3, z + .4); scene.add(light); return { x, z, light, heat: 0, halo: glow(0xff7a2a, 0, x, 4.1, z, 5) };
  }); { const m = mesh(posts); m.castShadow = true; scene.add(m); }
  /* Vatra de deasupra porții se aprinde la final */
  const hearth = { x: 0, z: .6, heat: 0, light: new T.PointLight(0xffa04a, 0, 26, 1.5), halo: glow(0xffa04a, 0, 0, 14.6, .8, 11), big: true }; hearth.light.position.set(0, 14.6, 3); scene.add(hearth.light);
  { const b = bag(); tube(b, .7, 1, 0, 12.6, .6, GOLD, 1.35, 10); scene.add(mesh(b)); }
  const fires = [...torch, hearth], flames = [cloud(fires.length * FLAME, 1.15, 0xff5a1c), cloud(fires.length * FLAME, .62, 0xffd27a)], bits = Array.from({ length: fires.length * FLAME }, () => ({ t: rnd(), v: rnd(.9, 1.7), a: rnd(0, 6.28) }));

  /* Dragonul dă ocol cetății și trece prin fața porții */
  const smooth = (a, b, v) => ease(clamp((v - a) / (b - a), 0, 1)), sky = new T.Group(); sky.scale.setScalar(1.45); scene.add(sky);
  const inSky = (n, size, color, opacity = 1) => { const m = cloud(n, size * 1.5, color); m.material.opacity = opacity; sky.add(m); return m; };
  const plain = (out, geo, color, m, jitter = .05) => { const g = geo.index ? geo.toNonIndexed() : geo; if (m) g.applyMatrix4(m); g.computeVertexNormals(); const P = g.attributes.position.array, N = g.attributes.normal.array, c = col(color), k = 1 + rnd(-jitter, jitter); for (let i = 0; i < P.length; i++) { out.p.push(P[i]); out.n.push(N[i]); } for (let i = 0; i < P.length / 3; i++) out.c.push(c.r * k, c.g * k, c.b * k); };
  const dragon = createDragon({ scene: sky, armor: look.armor, bag, add: plain, mesh, col, clamp, smooth, cloud: inSky, path: [[17, 9.4, -6], [9, 10.4, 5], [0, 10.9, 8.4], [-9, 10.6, 5], [-17, 9.6, -6], [-13, 12, -20], [0, 13.5, -26], [13, 11.5, -19]] });
  dragon.speed = 3.4; dragon.u = .93; dragon.t = 1.1; dragon.step(0);
  /* Doi dragoni de piatră păzesc podul */
  const stone = new T.MeshLambertMaterial({ color: snow ? 0xa9a4bd : 0x8a8098, side: T.DoubleSide }), eyes = [];
  { const at = dragon.pos.clone(), turn = Math.atan2(dragon.dir.x, dragon.dir.z), f = dragon.parts[0].geometry.clone();
    for (const s of [-1, 1]) {
      const g = new T.Group(), body = new T.Mesh(f, stone), head = dragon.parts[1].clone(), hold = new T.Group(); head.traverse((q) => { if (q.isMesh) q.material = stone; }); hold.add(body, head); for (const c of [body, head]) c.position.sub(at); hold.rotation.y = -turn; g.add(hold); g.scale.set(.56 * s, .56, .56); g.position.set(s * 7.9, 4.35, 11.5); g.rotation.y = -s * .42; body.castShadow = true; scene.add(g);
      g.updateMatrixWorld(true); const p = head.getWorldPosition(new T.Vector3()); eyes.push(glow(0xff8a2a, 0, p.x, p.y + .12, p.z + .35, 1.5));
      const b = bag(); tube(b, 1.7, 6, s * 7.9, -4, 11.5, S3, 1.35, 8); tube(b, 1.65, .5, s * 7.9, 2, 11.5, S1, 1.7, 8); if (snow) tube(b, 1.6, .16, s * 7.9, 2.5, 11.5, SNOW, 1.55, 8); tube(b, .8, .9, s * 7.9, 2.6, 11.5, S2, .6, 8); const m = mesh(b); m.castShadow = m.receiveShadow = true; scene.add(m);
    } }

  /* Pecetea de pe poartă: câte o rună pentru fiecare torță */
  const seal = new T.Group(); seal.position.set(0, 4.5, .02); scene.add(seal);
  const ringMat = new T.MeshBasicMaterial({ color: 0xffb04a, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, fog: false }); for (const r of [1.35, 2.45, 2.62]) seal.add(new T.Mesh(new T.RingGeometry(r, r + (r > 2.5 ? .035 : .06), 64), ringMat)); for (const a of [0, 1]) { const t = new T.Mesh(new T.RingGeometry(1.24, 1.3, 4), ringMat); t.rotation.z = a * Math.PI / 4; seal.add(t); }
  const runes = RUNES.map((lines, i) => { const a = Math.PI / 2 - (i + .5) / 8 * 6.2832, b = bag(); for (const [x0, y0, x1, y1] of lines) plain(b, new T.BoxGeometry(Math.hypot(x1 - x0, y1 - y0) * .32 + .06, .075, .03), '#fff', M((x0 + x1) * .16, (y0 + y1) * .16, 0, 0, 0, Math.atan2(y1 - y0, x1 - x0))); const m = mesh(b, new T.MeshBasicMaterial({ transparent: true, toneMapped: false, fog: false })); m.geometry.deleteAttribute('color'); m.position.set(Math.cos(a) * 1.9, Math.sin(a) * 1.9, 0); m.rotation.z = a - Math.PI / 2; seal.add(m); return { m, heat: 0 }; });
  const RUNE0 = col('#4a3a58'), RUNE1 = col('#ffb648').multiplyScalar(2.2);

  /* Aurora, doar iarna */
  let aurora = null;
  if (snow) { aurora = new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: { t: { value: 0 }, o: { value: 1 } }, vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: `uniform float t,o;varying vec2 u;
    float h(float p){return fract(sin(p*91.7)*4375.5);}float n(float p){float i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(h(i),h(i+1.),f);}
    void main(){vec3 c=vec3(0.);for(int i=0;i<3;i++){float k=float(i),w=n(u.x*3.+k*7.+t*.05)*.34+n(u.x*8.+k*3.-t*.08)*.1+.14+k*.12,y=u.y-w,e=smoothstep(0.,.025,y)*exp(-y*(4.6+k));e*=.45+.55*n(u.x*70.+k*19.+t*.6);e*=.35+.9*n(u.x*5.+k*11.+t*.12);c+=e*mix(vec3(.16,1.,.62),vec3(.55,.3,1.),clamp(y*3.2+k*.22,0.,1.));}
    float s=smoothstep(0.,.12,u.x)*smoothstep(1.,.88,u.x);gl_FragColor=vec4(c*s*o*.58,1.);}` }); const m = new T.Mesh(new T.PlaneGeometry(250, 84), aurora); m.position.set(0, 44, -106); scene.add(m); }
  /* Ceață joasă peste prăpastie */
  const fog = Array.from({ length: 16 }, (_, i) => { const s = new T.Sprite(new T.SpriteMaterial({ map: blob, color: i % 2 ? 0x9a86b4 : 0xb88a9c, opacity: .2, transparent: true, depthWrite: false, fog: false })); s.scale.set(rnd(12, 20), rnd(2.5, 4.5), 1); s.position.set((i % 2 ? 1 : -1) * rnd(6, 24), rnd(-1.5, 1.2), rnd(2, 28)); s.userData.x = s.position.x; scene.add(s); return s; });

  /* Lumina din spatele porții */
  const dawn = new T.PointLight(0xffc070, 0, 46, 1.2); dawn.position.set(0, 5, -7); scene.add(dawn);
  const slit = glow(0xffc070, 0, 0, 4.6, -.3, 1.4, 13), flood = glow(0xffdca0, 0, 0, 5, -5, 22), wall = new T.Mesh(new T.PlaneGeometry(9, 11), new T.MeshBasicMaterial({ color: 0xffc678, transparent: true, opacity: 0, fog: false, depthWrite: false })); wall.position.set(0, 5, -3.4); scene.add(wall);
  const rays = Array.from({ length: 7 }, (_, i) => { const m = new T.Mesh(new T.PlaneGeometry(.9 + i % 3 * .5, 26).translate(0, -13, 0), new T.MeshBasicMaterial({ map: blob, color: 0xffcf8a, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, fog: false })); m.position.set((i - 3) * .8, 7.4, -3); m.rotation.set(-1.32, 0, (i - 3) * .14); scene.add(m); return m; });

  const FALL = 420, flakes = cloud(FALL, snow ? .26 : .2, snow ? 0xffffff : 0xffa860, snow ? T.NormalBlending : T.AdditiveBlending), drift = Array.from({ length: FALL }, () => [rnd(-24, 24), rnd(0, 26), rnd(-6, 38), rnd(.6, 1.4), rnd(0, 6)]);
  let bulbs = null; if (xmas) { const pts = []; for (let i = 0; i < 60; i++) { const t = i / 59, x = -38 + 76 * t; if (Math.abs(x) > 10.4) pts.push([x, 9.1 - Math.abs(Math.sin(t * Math.PI * 14)) * .9, .5]); } for (let i = 0; i <= 26; i++) { const a = i / 26 * Math.PI; pts.push([Math.cos(a) * 4.45, 6 + Math.sin(a) * 4.45, .75]); }
    bulbs = new T.InstancedMesh(new T.IcosahedronGeometry(.13, 1), new T.MeshBasicMaterial({ toneMapped: false, fog: false }), pts.length); const tones = ['#ff5a4a', '#ffd35a', '#5ac8ff', '#6aff8a', '#ff8ad0'].map(col); pts.forEach(([x, y, z], i) => { bulbs.setMatrixAt(i, M(x, y, z)); bulbs.setColorAt(i, tones[i % 5]); }); scene.add(bulbs);
    pts.forEach(([x, y, z], i) => { if (i % 2) glow(tones[i % 5], .3, x, y, z, 1); }); }

  /* Camera */
  let goal = 0, now = 0, opening = 0, W = 1, H = 1, px = 0, py = 0, lx = 0, ly = 0, limit = 1, dead = false, raf = 0, last = 0, clock = 0, opened = null, lit = false, cheered = false, was = 0;
  const stop = new AbortController(); addEventListener('pointermove', (e) => { px = e.clientX / innerWidth - .5; py = e.clientY / innerHeight - .5; }, { signal: stop.signal, passive: true });
  const sizer = new ResizeObserver(() => { W = host.clientWidth || 1; H = host.clientHeight || 1; gl.setSize(W, H, false); composer.setPixelRatio(gl.getPixelRatio()); composer.setSize(W, H); wake(); }); 
  const wake = () => { if (!raf && !dead) raf = requestAnimationFrame(frame); };
  function frame(ts) {
    raf = 0; if (dead) return; const dt = Math.min(.05, (ts - last) / 1000 || .016); last = ts; clock += dt;
    now += (goal - now) * (calm ? 1 : Math.min(1, dt * 5)); if (opening) opening = Math.min(limit, opening + dt / (calm ? .01 : 3.3)); lx += (px - lx) * Math.min(1, dt * 2.5); ly += (py - ly) * Math.min(1, dt * 2.5);
    const tall = clamp((1.15 - W / H) / .6, 0, 1), swing = ease(clamp(opening / .5, 0, 1)), go = clamp((opening - .28) / .72, 0, 1) ** 2.1, z0 = 34 + tall * 17 - now * 3.4;
    cam.fov = 44 + tall * 6 + go * 14; cam.aspect = W / H; cam.position.set((calm ? 0 : lx * 2.2) * (1 - go), 4.6 - go * .6 - ly * .8 * (1 - go), z0 + (-3 - z0) * go); cam.lookAt(lx * .8 * (1 - go), 7.4 - go * 2.6, -10 * go); cam.setViewOffset(W, H, 0, H * (.17 + tall * .05) * (1 - go), W, H);
    fires.forEach((f, i) => {
      const on = f.big ? now > .985 : now >= (i + .8) / (TORCHES + 1) ; f.heat += ((on ? 1 : 0) - f.heat) * Math.min(1, dt * (on ? 4 : 6)); const flick = calm ? 1 : .86 + Math.sin(clock * 11 + i * 2) * .08 + Math.sin(clock * 23 + i) * .06; f.light.intensity = f.heat * flick * (f.big ? 150 : 62); f.halo.material.opacity = f.heat * flick * (f.big ? .5 : .42);
      for (let k = 0; k < FLAME; k++) { const n = i * FLAME + k, b = bits[n]; b.t += dt * b.v; if (b.t > 1) { b.t = 0; b.a = Math.random() * 6.28; } const s = f.big ? 2.3 : 1, r = (1 - b.t) * .24 * s * (1 + Math.sin(b.a * 3) * .4), y = (f.big ? 13.5 : 3.55) + b.t * 1.25 * s; for (const [q, m] of flames.entries()) m.geometry.attributes.position.setXYZ(n, f.heat < .04 ? -900 : f.x + Math.cos(b.a + b.t * 2) * r, y - (q ? .1 : 0) - (1 - f.heat) * .7, f.z + Math.sin(b.a) * r); }
    }); for (const m of flames) m.geometry.attributes.position.needsUpdate = true;
    leaves[0].rotation.y = swing * 1.72; leaves[1].rotation.y = -swing * 1.72;
    const seep = now * .5 + (now > .985 ? .35 : 0); slit.material.opacity = seep * (1 - swing); slit.scale.x = 1.1 + seep * 1.6; dawn.intensity = seep * 30 + swing * 260; wall.material.opacity = clamp(seep + swing, 0, 1) * (1 - go * .3); flood.material.opacity = swing * .85; flood.scale.setScalar(14 + swing * 20 + go * 40); rays.forEach((m, i) => { m.material.opacity = swing * (.16 + .06 * Math.sin(clock * 1.3 + i)) * (1 - go); });
    if (swing > 0 || !lit) { gl.shadowMap.needsUpdate = true; lit = true; }
    const a = flakes.geometry.attributes.position; drift.forEach(([x, y, z, v, ph], i) => { const y1 = snow ? 26 - ((26 - y + clock * v * 1.7) % 28) : (y + clock * v * 1.1) % 26; a.setXYZ(i, x + Math.sin(clock * .7 + ph) * .8, y1, z + Math.cos(clock * .5 + ph) * .5); }); a.needsUpdate = true;
    if (bulbs) bulbs.material.color.setScalar(.85 + Math.sin(clock * 2.6) * .25);
    /* Pecetea se aprinde rună cu rună, apoi se sparge când se deschide poarta */
    runes.forEach((q, i) => { q.heat += ((now >= (i + .8) / (TORCHES + 1) ? 1 : 0) - q.heat) * Math.min(1, dt * 5); q.m.material.color.copy(RUNE0).lerp(RUNE1, q.heat * (.85 + Math.sin(clock * 3 + i) * .15)); q.m.material.opacity = (.55 + q.heat * .45) * (1 - clamp(opening * 7, 0, 1)); });
    ringMat.opacity = (.1 + now * .62) * (1 - clamp(opening * 7, 0, 1)); seal.scale.setScalar(1 + clamp(opening * 7, 0, 1) ** 2 * .9); seal.children.forEach((m, i) => { if (i === 3 || i === 4) m.rotation.z += dt * (i === 3 ? .25 : -.25) * (calm ? 0 : 1); });
    if (!calm) { dragon.step(dt * (1 - go)); dragon.blaze(dt); } eyes.forEach((s) => { s.material.opacity = hearth.heat * (.8 + Math.sin(clock * 2) * .2); });
    if (aurora) { aurora.uniforms.t.value = clock; aurora.uniforms.o.value = 1 - go; } fog.forEach((s, i) => { s.position.x = s.userData.x + Math.sin(clock * .12 + i) * 3; });
    if (now > .985 && !cheered) { cheered = true; dragon.fire = 1; } bloom.strength = .42 + swing * .5;
    if (!calm && fancy && ts - was < 400) { slow = Math.max(0, slow + (ts - was > 42 ? 1 : -1)); if (slow > 40) fancy = false; } was = ts;
    if (fancy) composer.render(dt); else gl.render(scene, cam);
    if (opening >= .93 && opened) { const done = opened; opened = null; done(); }
    if (!calm || opening) wake();
  }
  const composer = new EffectComposer(gl, new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, samples: 4 })), bloom = new UnrealBloomPass(new T.Vector2(4, 4), .42, .7, .86);
  // Un singur pixel stricat (NaN sau infinit) ar fi întins de strălucire într-un pătrat negru; aici e lăsat afară.
  const bright = bloom.materialHighPassFilter;
  bright.fragmentShader = bright.fragmentShader.replace('vec4 texel = texture2D( tDiffuse, vUv );', 'vec4 texel = texture2D( tDiffuse, vUv );if(any(isnan(texel))||any(isinf(texel)))texel=vec4(0.);texel=clamp(texel,0.,64.);');
  composer.addPass(new RenderPass(scene, cam)); composer.addPass(bloom); composer.addPass(new OutputPass()); let slow = 0, fancy = true;
  sizer.observe(host); wake();
  return {
    progress(value) { goal = clamp(value, 0, 1); wake(); },
    /** Deschide poarta și trece prin ea; `done` vine când lumina umple ecranul. */
    /** Poarta se deschide, dar privirea rămâne pe pod (pagina de contestație acceptată). */
    ajar() { limit = .5; this.open(null); },
    open(done) { if (opening) return; goal = 1; now = Math.max(now, .99); opening = .0001; opened = done; wake(); },
    destroy() { dead = true; cancelAnimationFrame(raf); stop.abort(); sizer.disconnect(); scene.traverse((o) => { o.geometry?.dispose(); for (const m of [o.material].flat()) m?.dispose?.(); }); scene.background?.dispose(); composer.dispose(); bloom.dispose(); blob.dispose(); gl.dispose(); gl.domElement.remove(); },
  };
}
