/** Ceilalți oameni care se plimbă acum pe hartă: vin de la server cam o dată pe secundă, aici merg lin între poziții. */
import * as T from 'three';

const MOST = 60, ROBES = ['#3f7fd0', '#3f9a54', '#c98a2a', '#8a4fc0', '#2a9aa8', '#c0508a', '#7a8a3a', '#d0603a'];
const hash = (text) => { let h = 0; for (const c of text) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };

export function createCrowd({ scene, blob, footing, pins }) {
  const people = new Map(), M = new T.Matrix4(), Q = new T.Quaternion(), UP = new T.Vector3(0, 1, 0), V = new T.Vector3(), ONE = new T.Vector3(1.06, 1.06, 1.06), tint = new T.Color();
  const many = (geo, material) => { const m = new T.InstancedMesh(geo, material, MOST); m.count = 0; m.frustumCulled = false; scene.add(m); return m; }, cloth = () => new T.MeshLambertMaterial({ color: 0xffffff });
  const robes = many(new T.ConeGeometry(.29, .72, 9).translate(0, .52, 0), cloth()), hoods = many(new T.ConeGeometry(.17, .42, 9).translate(0, 1.02, -.03), cloth()), faces = many(new T.SphereGeometry(.13, 9, 7).translate(0, .89, .06), new T.MeshLambertMaterial({ color: 0xf4cfae })), lamps = many(new T.SphereGeometry(.07, 7, 6).translate(.24, .46, .3), new T.MeshBasicMaterial({ color: new T.Color(2.4, 1.3, .45) }));
  for (const m of [robes, hoods]) m.setColorAt(0, tint.set(0xffffff));
  const glow = new T.Points(new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(new Float32Array(MOST * 3).fill(-900), 3)), new T.PointsMaterial({ size: 1.7, map: blob, color: 0xff9a40, transparent: true, opacity: .55, depthWrite: false, blending: T.AdditiveBlending })); glow.frustumCulled = false; scene.add(glow);
  return {
    people,
    set(list) {
      const here = new Set(list.map((q) => q.id));
      for (const [id, q] of people) if (!here.has(id)) { q.tag.remove(); people.delete(id); }
      for (const { id, name, x, z, wave } of list.slice(0, MOST)) {
        if (footing(x, z) < -8) continue; // o poziție din afara insulelor nu e de crezut
        let q = people.get(id);
        if (!q) { const tag = document.createElement('div'); tag.className = 'kmap-me kmap-other'; tag.dataset.off = '1'; pins.append(tag); q = { x, z, y: footing(x, z), yaw: 0, phase: 0, tag, robe: ROBES[hash(id) % ROBES.length] }; people.set(id, q); }
        const far = Math.hypot(x - q.x, z - q.z); if (far > 14) { q.x = x; q.z = z; q.y = footing(x, z); }
        // Ajunge cam când vine următoarea poziție, ca să nu se oprească între ele.
        q.to = [x, z]; q.pace = Math.max(.8, far / 1.15); const text = wave ? `${name} 👋` : name; if (q.tag.textContent !== text) q.tag.textContent = text;
      }
    },
    step(dt, clock) {
      const spots = glow.geometry.attributes.position; let i = 0;
      for (const q of people.values()) {
        const dx = q.to[0] - q.x, dz = q.to[1] - q.z, far = Math.hypot(dx, dz), go = Math.min(far, q.pace * dt);
        if (far > .04) { q.x += dx / far * go; q.z += dz / far * go; const want = Math.atan2(dx, dz); q.yaw += Math.atan2(Math.sin(want - q.yaw), Math.cos(want - q.yaw)) * Math.min(1, dt * 9); q.phase += dt * 11; }
        const under = footing(q.x, q.z); if (under > -8) q.y += (under - q.y) * Math.min(1, dt * 10); const y = q.y + (far > .04 ? Math.abs(Math.cos(q.phase)) * .06 : Math.sin(clock * 2 + q.yaw) * .01);
        M.compose(V.set(q.x, y, q.z), Q.setFromAxisAngle(UP, q.yaw), ONE); for (const m of [robes, hoods, faces, lamps]) m.setMatrixAt(i, M);
        tint.set(q.robe); robes.setColorAt(i, tint); hoods.setColorAt(i, tint.multiplyScalar(.7)); spots.setXYZ(i, q.x, y + .5, q.z); i++;
      }
      for (const m of [robes, hoods, faces, lamps]) { m.count = i; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
      for (; i < MOST; i++) spots.setXYZ(i, 0, -900, 0); spots.needsUpdate = true;
    },
    /** Numele de deasupra capului, doar până la distanța `reach` de tine. */
    label(place, W, H, reach, me) {
      for (const q of people.values()) {
        const at = reach && (!me || Math.hypot(q.x - me.x, q.z - me.z) < reach) ? place(q.x, q.y + 1.5, q.z) : null, on = at && at[0] > 0 && at[0] < W && at[1] > 20 && at[1] < H;
        q.tag.dataset.off = on ? 0 : 1; if (on) q.tag.style.transform = `translate(${Math.round(at[0])}px,${Math.round(at[1])}px) translate(-50%,-100%)`;
      }
    },
  };
}
