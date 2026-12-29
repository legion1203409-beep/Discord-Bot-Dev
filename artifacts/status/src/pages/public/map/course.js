/** Inelele prin care zbori cu dragonul. Cel care urmează strălucește, celelalte abia se văd. */
import * as T from 'three';
import { RINGS } from './quests';

/** Cât de departe de mijlocul inelului poți trece ca să conteze. */
const REACH = 5.8;

export function createCourse({ scene, glowMat }) {
  const curve = new T.CatmullRomCurve3(RINGS.map((p) => new T.Vector3(...p)), true, 'centripetal'), hot = new T.Color(), cold = new T.Color(), group = new T.Group(), a = new T.Vector3(), b = new T.Vector3();
  const rings = RINGS.map((p, i) => {
    const hoop = new T.Mesh(new T.TorusGeometry(4.9, .17, 8, 56), new T.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: .5 })), film = new T.Mesh(new T.CircleGeometry(4.75, 40), new T.MeshBasicMaterial({ color: 0xff9a40, transparent: true, opacity: 0, side: T.DoubleSide, depthWrite: false, blending: T.AdditiveBlending })), halo = new T.Sprite(new T.SpriteMaterial(glowMat(0xff8a30, 0)));
    const one = new T.Group(), before = RINGS[(i + RINGS.length - 1) % RINGS.length], after = RINGS[(i + 1) % RINGS.length]; one.position.set(...p); one.lookAt(p[0] + after[0] - before[0], p[1] + (after[1] - before[1]) * .5, p[2] + after[2] - before[2]); halo.scale.setScalar(19); one.add(hoop, film, halo); group.add(one); return { one, hoop, film, halo, pop: 0 };
  });
  group.visible = false; scene.add(group);
  return {
    curve,
    show(on) { group.visible = on; for (const q of rings) q.pop = 0; },
    place: (i) => rings[i % rings.length].one.position,
    /** Primul inel: cel mai apropiat din fața dragonului. */
    first(pos, dir) { let best = 0, gap = 1e9; rings.forEach((q, i) => { a.subVectors(q.one.position, pos); const far = a.length(), ahead = a.normalize().dot(dir), cost = far + (ahead < .35 ? 60 : 0) + (far < 9 ? 40 : 0); if (cost < gap) { gap = cost; best = i; } }); return best; },
    /** Ai trecut prin inelul `i` pe bucata de drum dintre `was` și `now`? */
    passed(i, was, now) { const c = rings[i % rings.length].one.position; b.subVectors(now, was); const len = b.lengthSq(), t = len ? Math.min(1, Math.max(0, a.subVectors(c, was).dot(b) / len)) : 0; if (a.copy(was).addScaledVector(b, t).distanceTo(c) > REACH) return false; rings[i % rings.length].pop = 1; return true; },
    step(dt, clock, next, last, day) {
      hot.setRGB(3 - day * .7, 1.55 - day * 1.05, .42 - day * .38); cold.setRGB(.42 - day * .1, .24 - day * .12, .2 - day * .02);
      rings.forEach((q, i) => {
        const now = i === next % rings.length, soon = !last && i === (next + 1) % rings.length; q.pop = Math.max(0, q.pop - dt * 1.7);
        q.hoop.material.color.copy(cold).lerp(hot, now ? .85 + .15 * Math.sin(clock * 6) : q.pop ? q.pop : soon ? .22 : 0); q.hoop.material.opacity = now ? 1 : soon ? .7 : Math.max(.3, q.pop); q.film.material.opacity = now ? .07 + .03 * Math.sin(clock * 6) : q.pop * .4; q.halo.material.opacity = now ? .3 : q.pop * .5;
        q.hoop.rotation.z = clock * (now ? .5 : .1); q.one.scale.setScalar(1 + q.pop * .35 + (now ? Math.sin(clock * 6) * .02 : 0));
      });
    },
  };
}
