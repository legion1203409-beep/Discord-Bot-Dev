/**
 * Dragonul regatului: zboară pe un traseu închis și scuipă foc. Același pe hartă
 * și la poarta de verificare. Uneltele de desen vin de la scena care îl cheamă.
 */
import * as T from 'three';

export function createDragon({ scene, path, armor, bag, add, mesh, col, clamp, smooth, cloud, moved }) {
  const V = new T.Vector3();
  /* Dragonul: coloana merge pe traseu, iar corpul, aripile și coada o urmează */
  const SKY = new T.CatmullRomCurve3(path.map((p) => new T.Vector3(...p)), true, 'centripetal');
  const SKYLEN = SKY.getLength(), BONES = 34, GAP = .3;
  const dragon = { u: .05, t: 0, fire: 0, next: 5, speed: 4, party: 0, pos: new T.Vector3(), mouth: new T.Vector3(), tail: new T.Vector3(), dir: new T.Vector3() };
  {
    const MAXT = 1100, P = new Float32Array(MAXT * 9), N = new Float32Array(MAXT * 9), C = new Float32Array(MAXT * 9), g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(P, 3)); g.setAttribute('normal', new T.BufferAttribute(N, 3)); g.setAttribute('color', new T.BufferAttribute(C, 3));
    const skin = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide, emissive: 0x3a0f12, emissiveIntensity: .8 });
    const body = new T.Mesh(g, skin); body.frustumCulled = false; scene.add(body);
    const RED1 = col('#b5383a'), RED2 = col('#8a2532'), BELLY = col('#eab271'), SKIN = col('#d9552f'), SKIN2 = col('#a8352c'), AU = col('#ffc64a'), BONE = armor > 0 ? AU : col('#f0dcc0'), PLATE = armor > 1 ? AU : BELLY, RIB = armor > 2 ? AU : RED2, CLAW = col('#3a2228');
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
    const HORN = armor > 0 ? '#ffc64a' : '#f0dcc0';
    /* Capul și falca, separate, ca să poată deschide gura */
    const headBag = bag(), jawBag = bag(), eyeBag = bag(), mx = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)), new T.Vector3(sx, sy, sz));
    add(headBag, new T.IcosahedronGeometry(.36, 1), '#b5383a', mx(0, .06, .1, 0, 0, 0, .95, .8, 1.25));
    add(headBag, new T.CylinderGeometry(.17, .3, .82, 6), '#c4443c', mx(0, .02, .72, Math.PI / 2, 0, 0, 1, 1, .62));
    add(headBag, new T.IcosahedronGeometry(.17, 0), '#a8303a', mx(0, .07, 1.12, 0, 0, 0, 1.05, .75, .9));
    for (const x of [-1, 1]) {
      add(headBag, new T.ConeGeometry(.1, .95, 5), HORN, mx(x * .23, .36, -.4, -1.95, 0, x * -.22)); add(headBag, new T.ConeGeometry(.065, .5, 5), HORN, mx(x * .33, .1, -.3, -1.9, 0, x * -.6));
      add(headBag, new T.ConeGeometry(.07, .3, 4), '#8a2532', mx(x * .2, .32, .32, -.9, 0, x * -.3)); add(headBag, new T.ConeGeometry(.035, .16, 4), '#fff3dc', mx(x * .12, -.13, .98, Math.PI)); add(headBag, new T.ConeGeometry(.03, .12, 4), '#fff3dc', mx(x * .17, -.12, .74, Math.PI));
      add(eyeBag, new T.IcosahedronGeometry(.075, 0), '#fff', mx(x * .27, .16, .36, 0, 0, 0, .6, .8, 1.5));
    }
    if (armor > 3) { add(headBag, new T.CylinderGeometry(.33, .3, .14, 8, 1, true), '#ffc64a', mx(0, .38, -.02, .12)); for (let i = 0; i < 6; i++) { const a = i / 6 * 6.2832; add(headBag, new T.ConeGeometry(.075, .3, 4), '#ffd76a', mx(Math.cos(a) * .31, .56, -.02 + Math.sin(a) * .31)); } }
    add(jawBag, new T.CylinderGeometry(.1, .22, .86, 6), '#eab271', mx(0, -.06, .5, Math.PI / 2, 0, 0, 1, 1, .4)); add(jawBag, new T.ConeGeometry(.05, .3, 4), '#f0dcc0', mx(0, -.2, .82, 2.5));
    const head = new T.Group(), flat = new T.MeshLambertMaterial({ vertexColors: true, emissive: 0x3a0f12, emissiveIntensity: .8 }), jaw = mesh(jawBag, flat), eyes = mesh(eyeBag, new T.MeshBasicMaterial({ color: 0xffd45e })); eyes.geometry.deleteAttribute('color');
    jaw.position.set(0, -.1, .12); head.add(mesh(headBag, flat), jaw, eyes); head.scale.setScalar(1.12); scene.add(head); dragon.parts = [body, head];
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
        const a = spine[i].ring, b = spine[i + 1].ring, j = (k + 1) % 8, c = k > 3 && k < 7 ? PLATE : armor > 1 && i > 7 && i < 15 && (k === 3 || k === 7) ? AU : armor > 1 && (i === 3 || i === 4) ? AU : (i + k) % 2 ? RED1 : RED2; tri(a[k], b[k], a[j], c); tri(a[j], b[k], b[j], c);
      }
      for (let i = 2; i < BONES - 2; i++) { const b = spine[i], r = girth(i), h = .2 + r * .55, x = out(b, 1, 0, r * 1.02 + h, -.3), f = out(b, 1, 0, r * .95, .17), q = out(b, 1, .07, r * .95, -.15), z = out(b, -1, .07, r * .95, -.15); tri(f, q, x, BONE); tri(z, f, x, BONE); tri(q, z, x, BONE); }
      { const b = spine[BONES - 1], tip = out(b, 1, 0, 0, -1.15), l = out(b, 1, .46, 0, -.25), q = out(b, -1, .46, 0, -.25), o = out(b, 1, 0, .1, .05), m = out(b, 1, 0, .12, -.45); tri(o, l, m, SKIN); tri(o, m, q, SKIN); tri(m, l, tip, SKIN2); tri(m, tip, q, SKIN2); }
      for (const side of [-1, 1]) {
        const b = spine[11], rear = out(spine[17], side, .3, .3, 0), root = out(b, side, .36, .42, 0);
        const pose = ([o, z], lag) => { const a = .22 + Math.sin(beat - lag - o * .24) * .62 * power - o * .016, fold = 1 - .1 * (1 + Math.cos(beat - o * .2)) * power; return out(b, side, .36 + Math.cos(a) * o * fold, .42 + Math.sin(a) * o, z - Math.max(0, Math.cos(beat)) * o * .05 * power); };
        const [elbow, wrist, f1, f2, f3, f4] = wing.map((w, i) => pose(w, i > 1 ? .28 : 0));
        const web = (a, q, k) => { const m = v3().addVectors(a, q).multiplyScalar(.5).lerp(wrist, .2); tri(wrist, a, m, k); tri(wrist, m, q, k); };
        web(f1, f2, SKIN); web(f2, f3, SKIN2); web(f3, f4, SKIN); { const m = v3().addVectors(f4, rear).multiplyScalar(.5).lerp(elbow, .25); tri(elbow, wrist, f4, SKIN2); tri(elbow, f4, m, SKIN); tri(elbow, m, rear, SKIN); } tri(root, elbow, rear, SKIN2);
        limb(root, elbow, .2, .14, RED1); limb(elbow, wrist, .14, .1, RED1); for (const f of [f1, f2, f3, f4]) limb(wrist, f, armor > 2 ? .09 : .07, .02, RIB); limb(wrist, v3().copy(wrist).addScaledVector(b.f, .5).addScaledVector(b.u, .12), .07, .005, BONE);
        for (const [i, w] of [[12, .85], [17, 1.05]]) { const q = spine[i], hip = out(q, side, .42, -.25, 0), knee = out(q, side, .68, -.62 * w, i === 12 ? -.35 : .1), foot = out(q, side, .55, -.72 * w, -1 * w); limb(hip, knee, .2 * w, .12, RED2); limb(knee, foot, .11, .07, RED2); for (const c of [-.12, 0, .12]) limb(foot, v3().copy(foot).addScaledVector(q.f, -.3).addScaledVector(q.s, c * 1.6).addScaledVector(q.u, -.1), .045, .004, CLAW); }
      }
      g.setDrawRange(0, n / 3); for (const a of ['position', 'normal', 'color']) g.attributes[a].needsUpdate = true;
      const h = spine[0], gaze = v3().copy(h.f).addScaledVector(UP, -.22 - dragon.fire * .2).normalize(), sx = v3().crossVectors(UP, gaze).normalize(), uy = v3().crossVectors(gaze, sx);
      basis.makeBasis(sx, uy, gaze); head.quaternion.setFromRotationMatrix(basis); head.position.copy(h.p).addScaledVector(gaze, .16).addScaledVector(uy, .05);
      jaw.rotation.x = .1 + .52 * Math.min(1, dragon.fire * 3) + (Math.sin(t * .9) > .93 ? .15 : 0);
      dragon.pos.copy(spine[12].p); dragon.tail.copy(spine[25].p); dragon.dir.copy(gaze); dragon.mouth.copy(head.position).addScaledVector(gaze, 1.35).addScaledVector(uy, -.12);
      moved?.(dragon.pos);
    };
  }
  /* Focul lui */
  const breath = new T.PointLight(armor > 4 ? 0x4aa0ff : 0xff7a2a, 0, 16, 1.5); scene.add(breath);
  const jets = (armor > 4 ? [[150, 2.7, 0x1450ff, .5], [190, 1.6, 0x38a8ff, .6], [120, .8, 0xd8f4ff, .95]] : [[150, 2.7, 0xff3d10, .42], [190, 1.6, 0xff8a22, .6], [120, .8, 0xffe39a, .95]]).map(([k, size, c, o]) => ({ m: cloud(k, size, c, o), f: Array.from({ length: k }, () => ({ life: 9, p: new T.Vector3(0, -500, 0), v: new T.Vector3() })), i: 0 }));
  dragon.blaze = (dt) => {
    dragon.next -= dt; if (dragon.next < 0 && !dragon.fire) dragon.fire = 1;
    if (dragon.fire) { dragon.fire = Math.max(0, dragon.fire - dt * .55); if (!dragon.fire) dragon.next = dragon.party-- > 0 ? .35 : 9 + Math.random() * 7; }
    const on = dragon.fire > .12;
    breath.position.copy(dragon.mouth).addScaledVector(dragon.dir, 1.8); breath.intensity += ((on ? 120 + Math.random() * 50 : 0) - breath.intensity) * Math.min(1, dt * 9);
    for (const j of jets) {
      const a = j.m.geometry.attributes.position;
      if (on) for (let k = 0; k < Math.ceil(j.f.length * dt * 1.5); k++) { const f = j.f[j.i++ % j.f.length]; f.life = 0; f.p.copy(dragon.mouth).addScaledVector(dragon.dir, Math.random() * .5); f.v.copy(dragon.dir).multiplyScalar(17 + Math.random() * 6).add(V.set(Math.random() - .5, Math.random() - .5, Math.random() - .5).multiplyScalar(3.4)); }
      j.f.forEach((f, i) => { f.life += dt * 1.25; if (f.life > 1) { a.setXYZ(i, 0, -500, 0); return; } f.v.multiplyScalar(1 - dt * 1.7); f.v.y += dt * 1.6; f.p.addScaledVector(f.v, dt); a.setXYZ(i, f.p.x, f.p.y, f.p.z); }); a.needsUpdate = true;
    }
  };
  return dragon;
}
