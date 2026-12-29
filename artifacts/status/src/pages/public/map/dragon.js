/**
 * Dragonul regatului: zboară pe un traseu închis și scuipă foc. Același pe hartă
 * și la poarta de verificare. Corpul, aripile și picioarele se calculează la
 * fiecare cadru pe o plasă netedă; solzii, crăpăturile de lavă și lumina de pe
 * margini le face materialul. Înfățișarea ține de nivel (`armor`, din growth.ts).
 */
import * as T from 'three';

/* Aceeași ordine ca ARMORS din growth.ts */
const RANKS = ['coarne', 'scantei', 'platosa', 'mare', 'aripi', 'coroana', 'albastru', 'negru', 'flacari', 'legendar'];
const SIZES = [.86, .94, 1, 1.08, 1.3, 1.36, 1.42, 1.48, 1.54, 1.6, 1.85];
/* spate, laturi, burtă, membrana (lângă os, la margine), lumina de pe contur, focul */
const LOOKS = {
  rosu: { back: '#6d1220', side: '#c22a2c', belly: '#e9a566', web: '#7c1420', tip: '#f0592c', rim: '#ff8a4a', fire: ['#ff3d10', '#ff8a22', '#ffe39a'], eye: '#ffd45e' },
  aur: { back: '#8a1c12', side: '#e2521c', belly: '#ffc861', web: '#a3200f', tip: '#ffb02e', rim: '#ffc061', fire: ['#ff4a10', '#ff9a22', '#fff0b0'], eye: '#fff0a0' },
  safir: { back: '#0c1f5c', side: '#1f62d8', belly: '#9fe4ff', web: '#12307f', tip: '#3fd0ff', rim: '#7adcff', fire: ['#1450ff', '#38a8ff', '#d8f4ff'], eye: '#d8fbff' },
  negru: { back: '#0d0a12', side: '#2c2433', belly: '#6a3b2c', web: '#1a0c12', tip: '#c2301a', rim: '#ff5a2a', fire: ['#ff2a08', '#ff7a1a', '#ffe08a'], eye: '#ff6a2a' },
  legendar: { back: '#1a0d1c', side: '#3a1220', belly: '#ffcf62', web: '#6e0c1c', tip: '#ff8a22', rim: '#ffb45a', fire: ['#ff2a4a', '#ff8a1a', '#fff2b8'], eye: '#ffffff' },
};

/* Cât de repede zboară când îl conduci: normal și cu avânt. */
const CRUISE = 9.5, FAST = 14.5;

export function createDragon({ scene, path, armor, big = false, col, clamp, smooth, cloud, moved, keep }) {
  const has = (id) => armor > RANKS.indexOf(id), SZ = big ? SIZES[Math.min(armor, 10)] : 1;
  const L = LOOKS[has('legendar') ? 'legendar' : has('negru') ? 'negru' : has('albastru') ? 'safir' : has('aripi') ? 'aur' : 'rosu'];
  const V = new T.Vector3(), v3 = () => new T.Vector3(), GOLD = '#ffc64a', BONE = has('coarne') ? GOLD : '#f0dcc0';
  const SKY = new T.CatmullRomCurve3(path.map((p) => new T.Vector3(...p)), true, 'centripetal'), SKYLEN = SKY.getLength();
  const dragon = { size: SZ, u: .05, t: 0, fire: 0, next: 5, speed: 4, party: 0, pos: v3(), mouth: v3(), tail: v3(), tips: [], dir: v3(), /** Cu cât zboară mai sus decât drumul lui. */ lift: 0 };

  /* Materialul: solzi, plăci pe burtă, vinișoare în aripi, crăpături care pulsează și contur luminat */
  const uniforms = { uT: { value: 0 }, uRim: { value: col(L.rim) }, uRimK: { value: has('legendar') ? .8 : has('albastru') ? 1.1 : has('platosa') ? .85 : .6 }, uHeat: { value: has('legendar') ? 1.5 : has('negru') ? 1.25 : has('albastru') ? .45 : 0 }, uHot: { value: col(has('negru') ? '#ff6a1c' : '#6ae0ff') }, uEdge: { value: has('legendar') ? 1.1 : has('flacari') ? 1.7 : has('albastru') ? .7 : has('aripi') ? .4 : .12 }, uTip: { value: col(L.tip) }, uSit: { value: has('platosa') ? 1 : 0 } };
  const skin = new T.MeshPhongMaterial({ vertexColors: true, side: T.DoubleSide, shininess: 46, specular: new T.Color(has('platosa') ? '#8a6a4a' : '#5a3a34') });
  skin.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 k;varying vec3 vK;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvK=k;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vK;uniform float uT,uRimK,uHeat,uEdge,uSit;uniform vec3 uRim,uHot,uTip;
      float hh(vec2 p){return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5);}
      float nn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hh(i),hh(i+vec2(1,0)),f.x),mix(hh(i+vec2(0,1)),hh(i+vec2(1,1)),f.x),f.y);}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      float sheen=0.;
      if(vK.z<.5){vec2 g=vec2(vK.x*74.,vK.y*18.);g.x+=.5*mod(floor(g.y),2.);vec2 f=fract(g)-.5;float d=length(f-vec2(-.12,0.));float c=smoothstep(.68,.12,d);diffuseColor.rgb*=.5+.78*c;sheen=c*c;}
      else if(vK.z<1.5){float b=fract(vK.x*46.);diffuseColor.rgb*=.55+.6*smoothstep(0.,.35,b)*smoothstep(1.,.75,b);sheen=smoothstep(.2,.6,b)*uSit;}
      else if(vK.z<2.5){float w=nn(vec2(vK.x*9.,vK.y*26.)),v=smoothstep(.1,.0,abs(nn(vec2(vK.x*7.+3.,vK.y*17.))-.5));diffuseColor.rgb*=.78+.4*w;diffuseColor.rgb*=1.-.4*v;}`)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nif(!(dot(normal,normal)>.5))normal=vec3(0.,0.,1.);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      // max(0): pe telefoane rotunjirea trece puțin sub zero, iar pow() dă atunci un pixel „imposibil”, pe care strălucirea îl face pătrat negru.
      float fr=pow(max(0.,1.-abs(dot(normal,normalize(vViewPosition)))),2.6);
      totalEmissiveRadiance+=diffuseColor.rgb*(vK.z>1.5&&vK.z<2.5?.34:.13)+uRim*fr*uRimK*(vK.z>1.5&&vK.z<2.5?.35:1.);
      if(vK.z<.5&&uHeat>0.){vec2 q=vec2(vK.x*30.,vK.y*7.);float n=nn(q)*.65+nn(q*2.3+7.)*.35;float c=smoothstep(.07,.0,abs(n-.5));float run=.55+.75*pow(max(0.,.5+.5*sin(vK.x*26.-uT*4.2)),3.);totalEmissiveRadiance+=uHot*c*run*uHeat*2.4;}
      if(vK.z>1.5&&vK.z<2.5){float e=pow(max(0.,vK.x),2.4),n=nn(vec2(vK.x*8.-uT*1.6,vK.y*20.));totalEmissiveRadiance+=uTip*e*uEdge*(.45+1.2*n);}`);
  };

  /* Constructorul plasei: la primul cadru scrie și culorile, și triunghiurile; apoi doar pozițiile */
  const net = () => {
    const pos = [], color = [], kind = [], index = []; let P = null, n = 0, q = null;
    const tint = new T.Color();
    return {
      begin() { n = 0; },
      v(p, c, a = 0, b = 0, z = 0) { if (P) { P[n * 3] = p.x; P[n * 3 + 1] = p.y; P[n * 3 + 2] = p.z; } else { tint.set(c); pos.push(p.x, p.y, p.z); color.push(tint.r, tint.g, tint.b); kind.push(a, b, z); } return n++; },
      tri(a, b, c) { if (!P) index.push(a, b, c); },
      quad(a, b, c, d) { if (!P) index.push(a, b, c, c, b, d); },
      /** Leagă două rânduri de câte `m` vârfuri. */
      sew(a, b, m, closed) { if (!P) for (let i = 0; i < (closed ? m : m - 1); i++) { const j = (i + 1) % m; index.push(a + i, b + i, a + j, a + j, b + i, b + j); } },
      done() {
        if (!q) { q = new T.BufferGeometry(); q.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); q.setAttribute('color', new T.Float32BufferAttribute(color, 3)); q.setAttribute('k', new T.Float32BufferAttribute(kind, 3)); q.setIndex(index); P = q.attributes.position.array; }
        q.attributes.position.needsUpdate = true; q.computeVertexNormals(); return q;
      },
    };
  };
  const ax = v3(), ay = v3(), az = v3(), tmp = v3();
  /** Un tub care se subțiază, printr-un șir de puncte: oase, coarne, gheare. */
  const tube = (B, pts, radii, m, c, z = 3, squash = 1) => {
    let last = -1;
    pts.forEach((p, i) => {
      az.subVectors(pts[Math.min(pts.length - 1, i + 1)], pts[Math.max(0, i - 1)]).normalize(); ax.set(0, 1, 0); if (Math.abs(az.y) > .92) ax.set(1, 0, 0); ax.cross(az).normalize(); ay.crossVectors(az, ax);
      let first = -1; for (let j = 0; j < m; j++) { const a = j / m * 6.2832, id = B.v(tmp.copy(p).addScaledVector(ax, Math.cos(a) * radii[i]).addScaledVector(ay, Math.sin(a) * radii[i] * squash), typeof c === 'function' ? c(i / (pts.length - 1)) : c, i / (pts.length - 1), j / m, z); if (!j) first = id; }
      if (last >= 0) B.sew(last, first, m, true); last = first;
    });
  };

  /* ---------------- Capul ---------------- */
  const mixHex = (a, b, t) => '#' + col(a).lerp(col(b), clamp(t, 0, 1)).getHexString();
  const head = new T.Group(), jaw = new T.Group();
  {
    const H = net(), J = net(), p = (x, y, z) => new T.Vector3(x, y, z); H.begin(); J.begin();
    /* z, centrul pe înălțime, lățime, sus, jos */
    const SKULL = [[-.62, .02, .23, .24, .24], [-.34, .07, .33, .3, .27], [-.05, .11, .4, .33, .24], [.2, .11, .37, .31, .2], [.42, .07, .27, .22, .16], [.7, .03, .215, .16, .13], [.98, .03, .2, .16, .12], [1.2, .02, .17, .16, .11], [1.34, -.01, .08, .08, .07]], M = 18;
    let last = -1;
    SKULL.forEach(([z, y, w, up, down], i) => { let first = -1; for (let j = 0; j < M; j++) { const a = j / M * 6.2832, s = Math.sin(a), brow = i === 3 || i === 4 ? Math.max(0, 1 - Math.abs(a % 3.1416 - (a < 3.1416 ? (a < 1.57 ? .75 : 2.39) : 9)) * 2.4) * .09 : 0; const id = H.v(p(Math.cos(a) * (w + brow), y + s * (s > 0 ? up : down) + brow, z), mixHex(L.side, L.back, s * 1.1), .1 + i * .018, j / M, 0); if (!j) first = id; } if (last >= 0) H.sew(last, first, M, true); last = first; });
    const JAW = [[-.18, -.13, .27, .05, .14], [.12, -.15, .25, .04, .13], [.45, -.15, .17, .03, .1], [.8, -.13, .14, .03, .09], [1.08, -.11, .1, .03, .07], [1.2, -.1, .03, .02, .03]]; last = -1;
    JAW.forEach(([z, y, w, up, down], i) => { let first = -1; for (let j = 0; j < 12; j++) { const a = j / 12 * 6.2832, s = Math.sin(a), id = J.v(p(Math.cos(a) * w, y + s * (s > 0 ? up : down), z), s > .2 ? '#7a1a1c' : mixHex(L.side, L.belly, .55), i * .03, j / 12, s > .2 ? 3 : 1); if (!j) first = id; } if (last >= 0) J.sew(last, first, 12, true); last = first; });
    const dark = (c) => (t) => mixHex(c, '#3a2018', .55 - t * .75);
    const king = has('coroana') ? 1.25 : 1, horn = has('coarne') ? 1.25 : .8;
    for (const s of [-1, 1]) {
      const curve = (list) => new T.CatmullRomCurve3(list.map(([x, y, z]) => p(x * s, y, z))).getPoints(8), taper = (r) => Array.from({ length: 9 }, (_, i) => r * (1 - (i / 8) ** 1.4) + .004);
      tube(H, curve([[.2, .3, -.22], [.36, .56, -.62], [.42, .6 * horn, -1.05 * horn], [.3, .84 * horn, -1.5 * horn]]), taper(.115 * king), 9, dark(BONE));
      tube(H, curve([[.32, .12, -.28], [.56, .16, -.6], [.66, .3, -.95 * horn]]), taper(.075), 7, dark(BONE));
      tube(H, curve([[.28, -.12, -.2], [.46, -.22, -.48], [.5, -.16, -.75]]), taper(.055), 6, dark(BONE));
      if (has('negru')) tube(H, curve([[.12, .36, -.02], [.2, .62, -.2], [.2, .9, -.56]]), taper(.07), 7, dark(BONE));
      tube(H, curve([[.07, .15, 1.1], [.09, .27, 1.02], [.1, .32, .9]]), taper(.045), 6, dark(BONE));
      /* Colți și dinți */
      tube(H, curve([[.14, -.04, 1.12], [.15, -.17, 1.13], [.13, -.28, 1.1]]), taper(.034), 6, '#fff6e2');
      for (let i = 0; i < 7; i++) { const z = .98 - i * .1, x = .17 + i * .008; tube(H, [p(x * s, -.05, z), p(x * s, -.13 - (i % 2) * .03, z)], [.022, .003], 5, '#fff3dc'); if (i < 6) tube(J, [p((x - .05) * s, -.12, z + .03), p((x - .05) * s, -.02, z + .04)], [.02, .003], 5, '#fff3dc'); }
      /* Creasta de pe obraz */
      for (let i = 0; i < 3; i++) { const a = p(.3 * s, .02 - i * .1, -.3), b = p((.62 - i * .06) * s, .06 - i * .17, -.72 - i * .02), c = p(.3 * s, -.08 - i * .1, -.3), A = H.v(a, L.web, .1, i / 3, 2), Q = H.v(b, L.tip, 1, i / 3, 2), C = H.v(c, L.web, .1, (i + 1) / 3, 2); H.tri(A, Q, C); }
    }
    tube(J, new T.CatmullRomCurve3([p(0, -.2, .95), p(0, -.36, .9), p(0, -.48, .74)]).getPoints(6), [.05, .045, .038, .03, .02, .01, .003], 6, dark(BONE));
    if (has('coroana')) { /* Coroana: cerc cu șapte vârfuri și pietre */
      const ring = (r, y) => { let f = -1; for (let j = 0; j < 21; j++) { const a = j / 21 * 6.2832, up = y > .5 && j % 3 === 0 ? .2 : 0, id = H.v(p(Math.cos(a) * r, y + up, -.12 + Math.sin(a) * r), j % 3 === 0 && y > .5 ? '#fff0b0' : GOLD, 0, 0, 3); if (!j) f = id; } return f; };
      const a = ring(.335, .37), b = ring(.35, .54); H.sew(a, b, 21, true); for (let j = 0; j < 7; j++) { const w = j / 7 * 6.2832; tube(H, [p(Math.cos(w) * .35, .42, -.12 + Math.sin(w) * .35), p(Math.cos(w) * .39, .45, -.12 + Math.sin(w) * .39)], [.045, .004], 6, j % 2 ? '#ff3a4a' : '#5ad0ff'); }
    }
    const eyes = new T.Mesh(new T.IcosahedronGeometry(.085, 1), new T.MeshBasicMaterial({ color: L.eye })); eyes.scale.set(.55, .72, 1.35);
    for (const s of [-1, 1]) { const e = eyes.clone(); e.position.set(s * .335, .2, .24); head.add(e); }
    jaw.add(new T.Mesh(J.done(), skin)); jaw.position.set(0, -.03, .02); head.add(new T.Mesh(H.done(), skin), jaw); head.scale.setScalar(1.22 * SZ); scene.add(head);
  }

  /* ---------------- Corpul ---------------- */
  const BONES = 64, M = 16, LEN = 11.6 * SZ, B = net();
  const PROFILE = [[0, .25], [.06, .23], [.16, .27], [.25, .4], [.33, .66], [.4, .72], [.48, .58], [.56, .5], [.62, .36], [.74, .21], [.88, .1], [1, .03]];
  const girth = (w) => { let k = 0; while (k < PROFILE.length - 2 && PROFILE[k + 1][0] < w) k++; const [a, x] = PROFILE[k], [b, y] = PROFILE[k + 1]; return x + (y - x) * smooth(a, b, w); };
  const spine = Array.from({ length: BONES }, (_, i) => ({ w: i / (BONES - 1), r: girth(i / (BONES - 1)), p: v3(), f: v3(), s: v3(), u: v3() }));
  const boneAt = (w) => spine[Math.round(clamp(w, 0, 1) * (BONES - 1))];
  const out = (b, side, x, y, z, to = v3()) => to.copy(b.p).addScaledVector(b.s, x * side * SZ).addScaledVector(b.u, y * SZ).addScaledVector(b.f, z * SZ);
  const UP = new T.Vector3(0, 1, 0), ahead = v3(), basis = new T.Matrix4();
  /* Degetele aripii: cât de departe, cât în față */
  const FINGERS = [[7.4, .5], [7, -1.5], [5.5, -3], [3.6, -3.7]], ELBOW = [1.7, .75], WRIST = [3.4, 1.25];
  let body = null;
  const paintBody = Array.from({ length: BONES * M }, (_, q) => { const j = q % M, a = j / M * 6.2832 + .2, s = Math.sin(a), i = Math.floor(q / M); return s < -.38 ? (has('platosa') ? GOLD : L.belly) : has('platosa') && (i === 7 || i === 8 || i === 36 || i === 37 || i === 48) ? GOLD : mixHex(L.side, L.back, s * .95 + (i % 9 < 2 ? .3 : 0)); });
  const bellyKind = Array.from({ length: M }, (_, j) => (Math.sin(j / M * 6.2832 + .2) < -.38 ? 1 : 0));

  function sculpt(t, beat, power) {
    B.begin(); let last = -1;
    spine.forEach((b, i) => { let first = -1; for (let j = 0; j < M; j++) { const a = j / M * 6.2832 + .2, s = Math.sin(a), id = B.v(out(b, 1, Math.cos(a) * b.r * .92, s * b.r * (s < 0 ? 1.1 : 1.02), 0, tmp), paintBody[i * M + j], b.w, j / M, bellyKind[j]); if (!j) first = id; } if (last >= 0) B.sew(last, first, M, true); last = first; });
    /* Țepii de pe spate: mari la ceafă și umeri, mici spre coadă */
    for (let i = 2; i < BONES - 5; i += 2) {
      const b = spine[i], h = (.2 + b.r * .75) * (has('coarne') ? 1.25 : 1) * (1 - b.w * .35), w = .055 + b.r * .07, y = b.r * .96, l = B.v(out(b, 1, w, y, 0, tmp), mixHex(BONE, '#5a2a1a', .5), 0, 0, 3), r = B.v(out(b, -1, w, y, 0, tmp), mixHex(BONE, '#5a2a1a', .5), 0, 0, 3), f = B.v(out(b, 1, 0, y, .2, tmp), mixHex(BONE, '#5a2a1a', .3), 0, 0, 3), q = B.v(out(b, 1, 0, y, -.16, tmp), BONE, 0, 0, 3), tip = B.v(out(b, 1, 0, y + h, -.34, tmp), mixHex(BONE, '#ffffff', .35), 0, 0, 3);
      B.tri(f, l, tip); B.tri(l, q, tip); B.tri(q, r, tip); B.tri(r, f, tip);
    }
    /* Vârful cozii: o lamă */
    { const b = spine[BONES - 3], A = B.v(out(b, 1, 0, .05, .2, tmp), L.web, .1, 0, 2), l = B.v(out(b, 1, .62, 0, -.45, tmp), L.tip, .8, 0, 2), r = B.v(out(b, -1, .62, 0, -.45, tmp), L.tip, .8, 1, 2), m = B.v(out(b, 1, 0, .1, -.6, tmp), L.web, .4, .5, 2), e = B.v(out(b, 1, 0, 0, -1.75, tmp), L.tip, 1, .5, 2); B.tri(A, l, m); B.tri(A, m, r); B.tri(l, e, m); B.tri(m, e, r); }
    for (const side of [-1, 1]) {
      const b = boneAt(.34), hip = boneAt(.56), root = out(b, side, .42, .42, 0), rear = out(hip, side, .34, .2, 0);
      /* Aripa bate din umăr; vârful rămâne în urmă și se îndoaie */
      const pose = (o, z, lag, lift = 0) => { const a = .26 + Math.sin(beat - lag - o * .2) * .6 * power - o * .02, fold = 1 - .1 * (1 + Math.cos(beat - o * .2)) * power; return out(b, side, .42 + Math.cos(a) * o * fold, .42 + Math.sin(a) * o + lift, z - Math.max(0, Math.cos(beat)) * o * .06 * power); };
      const elbow = pose(...ELBOW, 0, .12), wrist = pose(...WRIST, .05, .16), S = 7;
      const finger = ([o, z], bend) => Array.from({ length: S + 1 }, (_, i) => { const u = i / S; return pose(WRIST[0] + (o - WRIST[0]) * u, WRIST[1] + (z - WRIST[1]) * u + Math.sin(u * 3.14) * bend, .05 + u * .32, .16 * (1 - u) + Math.sin(u * 3.14) * .22); });
      const F = FINGERS.map((f, i) => finger(f, .42 - i * .1));
      F.forEach((f, i) => { dragon.tips[(side > 0 ? 4 : 0) + i] = f[S]; });
      const arm = [root, tmp.copy(root).lerp(elbow, .5).addScaledVector(b.u, .08 * SZ).clone(), elbow, elbow.clone().lerp(wrist, .5), wrist], boneInk = has('aripi') ? GOLD : L.side;
      tube(B, arm, [.27, .24, .19, .15, .15].map((r) => r * SZ), 9, L.side, 0); F.forEach((f, i) => tube(B, f, f.map((_, j) => (.095 - i * .008) * (1 - j / S * .86) * SZ), 6, boneInk, 3));
      { const c = wrist.clone().addScaledVector(b.f, .32 * SZ).addScaledVector(b.u, .2 * SZ), e = c.clone().addScaledVector(b.f, .28 * SZ).addScaledVector(b.u, -.1 * SZ); tube(B, [wrist, c, e], [.09 * SZ, .06 * SZ, .004], 6, BONE); }
      /* Membrana: o plasă între două degete, scobită la margine și umflată de aer */
      const web = (a, q, id, dip) => {
        const N = 5; let was = -1;
        for (let i = 0; i <= S; i++) { let first = -1; for (let j = 0; j <= N; j++) { const v = j / N, u = i / S, w = Math.sin(v * 3.14), pt = tmp.copy(a[i]).lerp(q[i], v); if (i) pt.lerp(a[0], w * dip * u * u); pt.addScaledVector(b.u, w * Math.sin(u * 2.6) * (.3 - Math.cos(beat) * .24 * power) * SZ); const n = B.v(pt, mixHex(L.web, L.tip, u ** 1.6 * .8), u, (id + v) / 5, 2); if (!j) first = n; } if (was >= 0) B.sew(was, first, N + 1, false); was = first; }
      };
      for (let i = 0; i < 3; i++) web(F[i], F[i + 1], i, .2);
      { const inner = Array.from({ length: S + 1 }, (_, i) => elbow.clone().lerp(rear, i / S)); web(F[3], inner, 3, .14); const near = Array.from({ length: S + 1 }, (_, i) => root.clone().lerp(rear, i / S)), arm2 = Array.from({ length: S + 1 }, (_, i) => elbow.clone().lerp(rear, i / S)); web(arm2, near, 4, .04);
        const lead = B.v(tmp.copy(out(boneAt(.24), side, .28, .22, 0)), L.web, .2, .9, 2), e1 = B.v(elbow, L.web, .3, .95, 2), w1 = B.v(wrist, L.tip, .7, 1, 2); B.tri(lead, e1, w1); }
      /* Picioarele, strânse sub burtă */
      for (const [w, k] of [[.36, .85], [.57, 1.1]]) {
        const q = boneAt(w), a = out(q, side, .38, -.18, .1), n = out(q, side, .74 * k, -.72 * k, w < .5 ? .3 : .38), h = out(q, side, .62 * k, -1.02 * k, w < .5 ? -.42 : -.55), f = out(q, side, .6 * k, -1.2 * k, w < .5 ? -.2 : -.95);
        tube(B, [a, a.clone().lerp(n, .5), n, n.clone().lerp(h, .5), h, f], [.34, .32, .18, .13, .1, .1].map((r) => r * k * SZ), 9, mixHex(L.side, L.back, .3), 0);
        for (const c of [-.17, 0, .17]) { const m = f.clone().addScaledVector(q.s, c * SZ).addScaledVector(q.f, (w < .5 ? .26 : -.24) * SZ), e = m.clone().addScaledVector(q.f, (w < .5 ? .16 : -.2) * SZ).addScaledVector(q.u, -.14 * SZ); tube(B, [f, m, e], [.075 * SZ, .055 * SZ, .004], 5, (x) => (x > .6 ? BONE : L.back)); }
      }
    }
    const g = B.done(); if (!body) { body = new T.Mesh(g, skin); body.frustumCulled = false; scene.add(body); dragon.parts = [body, head]; }
  }

  /* Condus de om: capul merge unde îl duci, iar corpul vine pe urma lui, la fiecare GAP. După zbor își caută singur drumul obișnuit. */
  const GAP = .3, trail = []; let ride = null, wing = 0;
  const onTrail = (far, p, f) => {
    if (far < ride.lead) { p.lerpVectors(ride.p, trail[0], far / ride.lead); f.subVectors(trail[0], trail[1]).normalize(); return; }
    const q = (far - ride.lead) / GAP, i = Math.min(trail.length - 2, Math.floor(q)); p.lerpVectors(trail[i], trail[i + 1], Math.min(1, q - i)); f.subVectors(trail[i], trail[i + 1]).normalize();
  };
  const homeward = () => {
    for (let k = 0; k < 60; k++) { SKY.getPointAt(ride.at, ahead); if (ahead.distanceTo(ride.p) > 9) break; ride.at = (ride.at + .004) % 1; }
    const off = Math.atan2(ahead.x - ride.p.x, ahead.z - ride.p.z) - ride.yaw; ride.turn = clamp(-Math.atan2(Math.sin(off), Math.cos(off)) * 1.5, -1, 1); ride.climb = clamp((ahead.y + dragon.lift - ride.p.y) * .22, -1, 1);
  };
  const glide = (dt) => {
    if (ride.home) homeward();
    ride.speed += ((ride.home ? dragon.speed * 1.15 : ride.fast ? FAST : CRUISE) - ride.speed) * Math.min(1, dt * 1.8);
    ride.spin += (ride.turn * 1.4 - ride.spin) * Math.min(1, dt * 4); ride.yaw -= ride.spin * dt; ride.pitch += (ride.climb * .72 - ride.pitch) * Math.min(1, dt * 2.6);
    ride.dir.set(Math.sin(ride.yaw) * Math.cos(ride.pitch), Math.sin(ride.pitch), Math.cos(ride.yaw) * Math.cos(ride.pitch)); ride.p.addScaledVector(ride.dir, ride.speed * dt); keep?.(ride, dt);
    for (ride.lead += ride.speed * dt; ride.lead >= GAP;) { ride.lead -= GAP; trail.unshift(trail.pop().copy(ride.p).addScaledVector(ride.dir, -ride.lead)); }
  };
  /** Urci pe el: întoarce ce poți schimba, `turn` și `climb` între -1 și 1 și `fast`. */
  dragon.mount = () => {
    if (!ride) {
      for (let i = 0; i <= Math.ceil((LEN + 1) / GAP); i++) { const p = SKY.getPointAt((dragon.u - i * GAP / SKYLEN + 1) % 1, v3()); p.y += dragon.lift; trail.push(p); }
      const f = SKY.getTangentAt(dragon.u, v3()); ride = { p: trail[0].clone(), dir: f, lead: 0, yaw: Math.atan2(f.x, f.z), pitch: Math.asin(clamp(f.y, -1, 1)), spin: 0, speed: dragon.speed, at: dragon.u };
    }
    return dragon.ride = Object.assign(ride, { turn: 0, climb: 0, fast: false, home: false });
  };
  dragon.dismount = () => {
    if (!ride) return; let gap = 1e9; dragon.ride = null; Object.assign(ride, { home: true, fast: false });
    for (let i = 0; i < 100; i++) { const d = SKY.getPointAt(i / 100, ahead).distanceTo(ride.p); if (d < gap) { gap = d; ride.at = i / 100; } }
  };

  /** Încotro merge corpul, nu capul. */
  Object.defineProperty(dragon, 'heading', { get: () => (ride ? ride.dir : dragon.dir) });

  dragon.step = (dt) => {
    dragon.t += dt; uniforms.uT.value = dragon.t; if (ride) glide(dt); else dragon.u = (dragon.u + dt * dragon.speed / SKYLEN) % 1;
    const pace = 4.5 / Math.sqrt(SZ); wing += dragon.ride ? dt * pace * (ride.fast ? .9 : .25 + Math.max(0, ride.climb) * .4) : 0;
    const t = dragon.t, power = .66 + .34 * Math.sin(t * .55), beat = t * pace + wing;
    if (!ride) { SKY.getPointAt((dragon.u + .035) % 1, ahead); ahead.y += dragon.lift; }
    for (const b of spine) {
      if (ride) onTrail(b.w * LEN, b.p, b.f); else { const w = (dragon.u - b.w * LEN / SKYLEN + 1) % 1; SKY.getPointAt(w, b.p); b.p.y += dragon.lift; SKY.getTangentAt(w, b.f); } b.s.crossVectors(b.f, UP).normalize();
      const i = b.w * 33, tail = smooth(16, 33, i), neck = 1 - smooth(0, 9, i);
      b.p.y += (Math.sin(beat) * -.2 * (1 - tail) + neck * .95 + Math.sin(t * 1.7 - i * .3) * .55 * tail) * SZ; b.p.addScaledVector(b.s, Math.sin(t * 1.35 - i * .28) * (.6 * tail + .18 * neck) * SZ);
    }
    /* Se înclină în viraje */
    const bank = ride ? clamp(ride.spin * .6, -.85, .85) : clamp(V.subVectors(ahead, spine[0].p).normalize().dot(spine[12].s) * 1.5, -.75, .75);
    spine.forEach((b, i) => { b.f.subVectors(spine[Math.max(0, i - 1)].p, spine[Math.min(BONES - 1, i + 1)].p).normalize(); b.s.crossVectors(b.f, UP).normalize().applyAxisAngle(b.f, bank * (1 - smooth(16, 30, b.w * 33) * .7) * smooth(0, 6, b.w * 33)); b.u.crossVectors(b.s, b.f); });
    sculpt(t, beat, power);
    const h = spine[0], gaze = v3().copy(h.f).addScaledVector(UP, -.24 - dragon.fire * .2).normalize(), sx = v3().crossVectors(UP, gaze).normalize(), uy = v3().crossVectors(gaze, sx);
    basis.makeBasis(sx, uy, gaze); head.quaternion.setFromRotationMatrix(basis); head.position.copy(h.p).addScaledVector(gaze, .42 * SZ).addScaledVector(uy, .03 * SZ);
    jaw.rotation.x = .08 + .6 * Math.min(1, dragon.fire * 3) + (Math.sin(t * .9) > .93 ? .18 : 0);
    dragon.pos.copy(boneAt(.38).p); dragon.tail.copy(boneAt(.94).p); dragon.dir.copy(gaze); dragon.mouth.copy(head.position).addScaledVector(gaze, 1.5 * SZ).addScaledVector(uy, -.14 * SZ);
    moved?.(dragon.pos);
  };

  /* ---------------- Focul și lumina ---------------- */
  const hex = (c) => col(c).getHex(), breath = new T.PointLight(hex(L.fire[1]), 0, 16 * SZ, 1.5); scene.add(breath);
  const jets = [[190, 2.9 * SZ, .45], [230, 1.7 * SZ, .62], [150, .9 * SZ, .95]].map(([k, size, o], i) => ({ m: cloud(k, size, hex(L.fire[i]), o), f: Array.from({ length: k }, () => ({ life: 9, p: new T.Vector3(0, -500, 0), v: v3() })), i: 0 }));
  /* Ce rămâne în urma lui: scântei din coadă și din aripi, apoi flăcări pe toată marginea aripilor */
  const flaming = has('flacari'), tip = () => dragon.tips[Math.floor(Math.random() * 8)], anywhere = () => (Math.random() < .5 ? dragon.tail : tip());
  const trails = [has('scantei') && [has('legendar') ? 280 : 180, .8 * SZ, hex(has('albastru') && !has('negru') ? '#8adcff' : '#ffd76a'), 2, anywhere], flaming && [360, 2 * SZ, hex(L.fire[0]), .8, tip], flaming && [240, 1.1 * SZ, hex('#ffb347'), .6, tip]]
    .filter(Boolean).map(([k, size, color, life, from]) => ({ m: cloud(k, size, color, .9), life, from, f: Array.from({ length: k }, () => ({ left: Math.random() * life, p: new T.Vector3(0, -500, 0), v: v3() })) }));
  const shine = has('platosa') ? new T.PointLight(hex(L.rim), has('legendar') ? 190 : has('albastru') ? 120 : 60, 17 * SZ, 1.7) : null; if (shine) scene.add(shine);
  const aura = [has('albastru') && cloud(1, 7 * SZ, hex(L.rim), .22), has('legendar') && cloud(1, 19 * SZ, hex('#ff4a14'), .2)].filter(Boolean);
  const rings = has('legendar') ? [4.2, 5.2].map((r, i) => { const m = new T.Mesh(new T.TorusGeometry(r * SZ, .05 * SZ, 5, 96), new T.MeshBasicMaterial({ color: i ? 0xff6a1c : 0xffd76a, transparent: true, opacity: .8, blending: T.AdditiveBlending, depthWrite: false })); m.frustumCulled = false; scene.add(m); return m; }) : [];
  const follow = (dt) => {
    for (const { m, life, from, f } of trails) {
      const a = m.geometry.attributes.position;
      f.forEach((q, i) => { q.left -= dt; if (q.left <= 0) { const at = from(); if (!at) return; q.left = life * (.5 + Math.random() * .5); q.p.copy(at).add(V.set(Math.random() - .5, Math.random() - .5, Math.random() - .5).multiplyScalar(.5 * SZ)); q.v.set((Math.random() - .5) * .8, .3 + Math.random() * .9, (Math.random() - .5) * .8); } q.p.addScaledVector(q.v, dt); a.setXYZ(i, q.p.x, q.p.y, q.p.z); });
      a.needsUpdate = true;
    }
    for (const m of aura) { m.geometry.attributes.position.setXYZ(0, dragon.pos.x, dragon.pos.y, dragon.pos.z); m.geometry.attributes.position.needsUpdate = true; }
    shine?.position.copy(dragon.pos); rings.forEach((m, i) => { m.position.copy(dragon.pos); m.rotation.set(1.35 + Math.sin(dragon.t * .9 + i * 2) * .5, 0, dragon.t * (i ? -.8 : 1.1)); });
  };
  /** Ziua focul se vede ca focul, nu ca o pată de lumină peste cer. */
  for (const { m } of [...jets, ...trails]) m.userData.full = m.material.opacity;
  dragon.daylight = (on) => { for (const { m } of [...jets, ...trails]) { m.material.blending = on ? T.NormalBlending : T.AdditiveBlending; m.material.opacity = m.userData.full * (on ? .55 : 1); m.material.needsUpdate = true; } for (const m of aura) m.visible = !on; };
  dragon.blaze = (dt) => {
    follow(dt);
    dragon.next -= dt; if (dragon.next < 0 && !dragon.fire) dragon.fire = 1;
    if (dragon.fire) { dragon.fire = Math.max(0, dragon.fire - dt * .5); if (!dragon.fire) dragon.next = dragon.party-- > 0 ? .35 : 8 + Math.random() * 6; }
    const on = dragon.fire > .12;
    breath.position.copy(dragon.mouth).addScaledVector(dragon.dir, 1.8 * SZ); breath.intensity += ((on ? 150 * SZ + Math.random() * 60 : 0) - breath.intensity) * Math.min(1, dt * 9);
    for (const j of jets) {
      const a = j.m.geometry.attributes.position;
      if (on) for (let k = 0; k < Math.ceil(j.f.length * dt * 1.5); k++) { const f = j.f[j.i++ % j.f.length]; f.life = 0; f.p.copy(dragon.mouth).addScaledVector(dragon.dir, Math.random() * .5); f.v.copy(dragon.dir).multiplyScalar((17 + Math.random() * 6) * Math.sqrt(SZ)).add(V.set(Math.random() - .5, Math.random() - .5, Math.random() - .5).multiplyScalar(3.6 * SZ)); }
      j.f.forEach((f, i) => { f.life += dt * 1.2; if (f.life > 1) { a.setXYZ(i, 0, -500, 0); return; } f.v.multiplyScalar(1 - dt * 1.7); f.v.y += dt * 1.6; f.p.addScaledVector(f.v, dt); a.setXYZ(i, f.p.x, f.p.y, f.p.z); }); a.needsUpdate = true;
    }
  };
  return dragon;
}
