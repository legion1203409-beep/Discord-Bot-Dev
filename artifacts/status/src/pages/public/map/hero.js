/**
 * Omulețul cu felinar care se plimbă pe insulă și scânteile pe care le adună.
 * Pe unde se poate călca și drumul cel mai scurt vin din paths.ts.
 */
import * as T from 'three';
import { findPath, nearest, slide } from './paths';

const SPEED = 4.3;
const gold = (k = 1) => new T.Color(2.5 * k, 1.35 * k, .42 * k);

/** `light` vine gata făcută din world.js: o lumină adăugată mai târziu ar opri harta o clipă. */
export function createHero({ scene, bag, add, mesh, blob, glowMat, light, footing, snow }) {
  // Se desenează după ce e în jur; unde îl ascunde o clădire rămâne silueta lui luminată.
  const skin = new T.MeshLambertMaterial({ vertexColors: true, transparent: true }), ghost = new T.MeshBasicMaterial({ color: 0xff9a45, transparent: true, opacity: .85, depthFunc: T.GreaterDepth, depthWrite: false }), E = new T.Euler(), group = new T.Group(), body = new T.Group(); let grid = null;
  const piece = (parts) => { const b = bag(); for (const [geo, color, x, y, z, rx = 0, rz = 0] of parts) add(b, geo, color, new T.Matrix4().makeRotationFromEuler(E.set(rx, 0, rz)).setPosition(x, y, z), 0); const m = mesh(b, skin), behind = new T.Mesh(m.geometry, ghost); m.renderOrder = 6; behind.renderOrder = 5; m.add(behind); return m; };
  body.add(piece([
    [new T.ConeGeometry(.29, .7, 10), '#c02a20', 0, .52, 0], [new T.CylinderGeometry(.285, .3, .07, 10), '#ffc64a', 0, .19, 0], [new T.CylinderGeometry(.15, .17, .07, 10), '#ffc64a', 0, .74, 0],
    [new T.SphereGeometry(.18, 10, 8), '#8e1c18', 0, .9, -.02], [new T.ConeGeometry(.13, .32, 8), '#8e1c18', 0, 1.05, -.12, -.75], [new T.SphereGeometry(.13, 10, 8), '#f4cfae', 0, .89, .07],
    [new T.BoxGeometry(.03, .045, .03), '#2a1616', -.05, .91, .195], [new T.BoxGeometry(.03, .045, .03), '#2a1616', .05, .91, .195],
    [new T.BoxGeometry(.08, .08, .3), '#c02a20', .22, .62, .14], [new T.BoxGeometry(.075, .075, .07), '#f4cfae', .22, .62, .31], [new T.BoxGeometry(.035, .035, .16), '#6a4634', .22, .66, .36],
    [new T.BoxGeometry(.13, .03, .13), '#6a4634', .22, .57, .43], [new T.BoxGeometry(.13, .03, .13), '#6a4634', .22, .35, .43],
  ]));
  const lamp = new T.Mesh(new T.CylinderGeometry(.05, .06, .18, 6), new T.MeshBasicMaterial({ color: gold(1.1) })), glow = new T.Sprite(new T.SpriteMaterial(glowMat(0xff9a40, .6))); lamp.position.set(.22, .46, .43); glow.position.copy(lamp.position); glow.scale.setScalar(1.25); body.add(lamp, glow);
  const legs = [-1, 1].map((s) => { const m = piece([[new T.BoxGeometry(.11, .22, .13), '#3a2630', 0, -.1, 0], [new T.BoxGeometry(.12, .07, .2), '#2a1a20', 0, -.2, .03]]); m.position.set(s * .09, .24, 0); group.add(m); return m; });
  const flat = (geo, color, opacity, on = false) => { const m = new T.Mesh(geo, new T.MeshBasicMaterial({ color, opacity, transparent: true, depthWrite: false, depthTest: on, blending: T.AdditiveBlending })); m.rotation.x = -Math.PI / 2; m.visible = false; scene.add(m); return m; };
  const shade = new T.Mesh(new T.PlaneGeometry(1.1, 1.1), new T.MeshBasicMaterial({ map: blob, color: 0x0a0510, transparent: true, opacity: .55, depthWrite: false })); shade.rotation.x = -Math.PI / 2; shade.position.y = .05; group.add(body, shade); group.visible = false; group.scale.setScalar(1.06); scene.add(group);
  const ring = flat(new T.RingGeometry(.4, .47, 32), 0xffc27a, .5), goal = flat(new T.RingGeometry(.36, .5, 32), 0xffb050, .9);
  /* Urme în zăpadă */
  const PRINTS = 140, prints = snow ? new T.InstancedMesh(new T.CircleGeometry(.075, 7).scale(1, 1.7, 1).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: 0x7f87b8, transparent: true, opacity: .5, depthWrite: false }), PRINTS) : null, M = new T.Matrix4(), Q = new T.Quaternion(), UP = new T.Vector3(0, 1, 0), V = new T.Vector3(), ONE = new T.Vector3(1, 1, 1); let print = 0, stride = 0;
  if (prints) { M.makeScale(0, 0, 0); for (let i = 0; i < PRINTS; i++) prints.setMatrixAt(i, M); prints.frustumCulled = false; scene.add(prints); }

  const hero = { pos: new T.Vector3(), on: false, route: [], busy: false }; let yaw = 0, want = 0, pace = 0, phase = 0, pushed = false;
  const travel = (x, z) => {
    const dx = x - hero.pos.x, dz = z - hero.pos.z, far = Math.hypot(dx, dz); if (far < 1e-4) return; want = Math.atan2(dx, dz); hero.pos.x = x; hero.pos.z = z; pace = 1;
    if (prints && (stride += far) > .34) { stride = 0; const side = print % 2 ? .1 : -.1; M.compose(V.set(x + Math.cos(yaw) * side, footing(x, z) + .035, z - Math.sin(yaw) * side), Q.setFromAxisAngle(UP, yaw), ONE); prints.setMatrixAt(print++ % PRINTS, M); prints.instanceMatrix.needsUpdate = true; }
  };
  /** Pornește de lângă locul dat, cu fața spre mijlocul insulei. */
  hero.enter = (paths, x, z) => { grid = paths; const [a, b] = nearest(grid, x, z, 40) ?? [x, z]; hero.pos.set(a, footing(a, b), b); yaw = want = Math.atan2(-a, -b); hero.route = []; hero.on = group.visible = ring.visible = true; };
  hero.leave = () => { hero.on = hero.busy = group.visible = ring.visible = goal.visible = false; hero.route = []; light.intensity = 0; };
  /** Merge singur până acolo; `false` = nu se poate ajunge. */
  hero.goTo = (x, z) => { hero.route = findPath(grid, [hero.pos.x, hero.pos.z], [x, z]); const end = hero.route.at(-1); goal.visible = Boolean(end); if (end) goal.position.set(end[0], footing(...end) + .08, end[1]); return Boolean(end); };
  /** Condus din săgeți sau cu degetul; puterea e între 0 și 1. */
  hero.push = (dx, dz, dt) => { hero.route = []; goal.visible = false; pushed = true; const [x, z] = slide(grid, [hero.pos.x, hero.pos.z], dx * SPEED * dt, dz * SPEED * dt); travel(x, z); };
  hero.step = (dt, clock) => {
    if (!pushed) pace = 0; pushed = false;
    for (let left = SPEED * dt; left > 1e-4 && hero.route.length;) { const [x, z] = hero.route[0], far = Math.hypot(x - hero.pos.x, z - hero.pos.z); if (far <= left) { travel(x, z); hero.route.shift(); left -= far; } else { travel(hero.pos.x + (x - hero.pos.x) / far * left, hero.pos.z + (z - hero.pos.z) / far * left); left = 0; } }
    if (!hero.route.length) goal.visible = false; hero.busy = pace > 0;
    yaw += Math.atan2(Math.sin(want - yaw), Math.cos(want - yaw)) * Math.min(1, dt * 12); hero.pos.y += (footing(hero.pos.x, hero.pos.z) - hero.pos.y) * Math.min(1, dt * 12);
    phase += dt * (pace ? 11 : 2.2); const swing = pace ? Math.sin(phase) : 0; legs[0].rotation.x = swing * .75; legs[1].rotation.x = -swing * .75;
    body.position.y = pace ? Math.abs(Math.cos(phase)) * .055 : Math.sin(phase) * .012; body.rotation.set(pace * .09, 0, swing * .05); glow.material.opacity = .55 + Math.sin(clock * 9) * .07 + Math.sin(clock * 17) * .05;
    group.position.copy(hero.pos); group.rotation.y = yaw; ring.position.set(hero.pos.x, hero.pos.y + .06, hero.pos.z); ring.material.opacity = .32 + .14 * Math.sin(clock * 3); if (goal.visible) { goal.scale.setScalar(1 + Math.sin(clock * 6) * .16); goal.material.opacity = .65 + .3 * Math.sin(clock * 6); }
    light.position.set(hero.pos.x + Math.sin(yaw) * .5, hero.pos.y + 1.1, hero.pos.z + Math.cos(yaw) * .5); light.intensity = 7 + Math.sin(clock * 9) * .8;
  };
  return hero;
}

/** Scânteile de azi: o piatră aprinsă, lumina din jur și o rază care se vede de departe. */
export function createSparks({ scene, blob, footing, spots }) {
  const n = spots.length, list = spots.map(([x, z], i) => ({ x, z, y: footing(x, z), on: true, ph: i * 1.7 })), M = new T.Matrix4(), Q = new T.Quaternion(), E = new T.Euler(), V = new T.Vector3(), Z = new T.Vector3();
  const gems = new T.InstancedMesh(new T.OctahedronGeometry(.2, 0).scale(1, 1.45, 1), new T.MeshBasicMaterial({ color: gold(1.15) }), n); gems.frustumCulled = false;
  const near = new T.Points(new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(new Float32Array(n * 3).fill(-900), 3)), new T.PointsMaterial({ size: 2.4, map: blob, color: 0xff9a38, transparent: true, opacity: .8, depthWrite: false, blending: T.AdditiveBlending })); near.frustumCulled = false;
  const shaft = new T.CylinderGeometry(.05, .2, 5.5, 8, 8, true).translate(0, 2.75, 0), c = []; for (let i = 0; i < shaft.attributes.position.count; i++) { const k = Math.max(0, 1 - shaft.attributes.position.getY(i) / 5.5) ** 1.5; c.push(k, k * .56, k * .16); } shaft.setAttribute('color', new T.Float32BufferAttribute(c, 3));
  const rays = new T.InstancedMesh(shaft, new T.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: .5, side: T.DoubleSide, depthWrite: false, blending: T.AdditiveBlending }), n); rays.frustumCulled = false; scene.add(gems, near, rays);
  return {
    list,
    /** Care sunt deja adunate. */
    mark(got) { list.forEach((q, i) => { q.on = !got.includes(i); }); },
    left: () => list.filter((q) => q.on).length,
    /** Scânteia de la picioarele omulețului, dacă e vreuna. */
    at(x, z) { const i = list.findIndex((q) => q.on && Math.hypot(q.x - x, q.z - z) < .8); if (i >= 0) list[i].on = false; return i; },
    nearestTo(x, z) { return list.filter((q) => q.on).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0] ?? null; },
    show(on) { gems.visible = near.visible = on; }, rays(on) { rays.visible = on; },
    step(clock) {
      const p = near.geometry.attributes.position; list.forEach((q, i) => {
        const y = q.y + .55 + Math.sin(clock * 2 + q.ph) * .1; M.compose(V.set(q.x, y, q.z), Q.setFromEuler(E.set(0, clock * 1.6 + q.ph, .15)), Z.setScalar(q.on ? 1 : 0)); gems.setMatrixAt(i, M);
        M.compose(V.set(q.x, q.y, q.z), Q.identity(), Z.setScalar(q.on ? 1 : 0)); rays.setMatrixAt(i, M); p.setXYZ(i, q.x, q.on ? y : -900, q.z);
      }); gems.instanceMatrix.needsUpdate = rays.instanceMatrix.needsUpdate = p.needsUpdate = true;
    },
  };
}
