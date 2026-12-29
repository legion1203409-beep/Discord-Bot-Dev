/**
 * Lumea din jurul insulei: cerul (stele, lună sau soare, aurora iarna), marea de nori
 * de dedesubt, munții din zare, stâncile plutitoare, felinarele și erupția vulcanului.
 * Culorile vin din `set()`, odată cu ora.
 */
import * as T from 'three';

export const SEA = -13.5;

/** Zgomot care se repetă fără cusătură; norii îl citesc dintr-o textură, nu îl socotesc la fiecare pixel. */
function noiseTexture(size = 256) {
  const data = new Uint8Array(size * size * 4), grids = [4, 8, 16, 32, 64].map((n, q) => ({ n, v: Float32Array.from({ length: n * n }, (_, i) => { const s = Math.sin((i + 1) * 127.1 + q * 311.7) * 43758.5453; return s - Math.floor(s); }) }));
  const read = ({ n, v }, x, y) => { const fx = x * n, fy = y * n, i = Math.floor(fx), j = Math.floor(fy), a = fx - i, b = fy - j, u = a * a * (3 - 2 * a), w = b * b * (3 - 2 * b), at = (p, q) => v[(q % n) * n + p % n]; return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - w) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * w; };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { let s = 0, k = .5; for (const g of grids) { s += read(g, x / size, y / size) * k; k *= .5; } const o = (y * size + x) * 4; data[o] = data[o + 1] = data[o + 2] = Math.round(s / .97 * 255); data[o + 3] = 255; }
  const t = new T.DataTexture(data, size, size); t.wrapS = t.wrapT = T.RepeatWrapping; t.magFilter = T.LinearFilter; t.minFilter = T.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}

/** O bucată de pământ ruptă: sus plată, cu zăpadă sau iarbă, jos ascuțită. */
function boulder(winter) {
  const g = new T.CylinderGeometry(1, .16, 1.9, 8, 3).toNonIndexed(), p = g.attributes.position, c = [], top = new T.Color(winter ? '#dfe4ff' : '#6d8a4c'), side = new T.Color('#7a6684'), foot = new T.Color('#58476a');
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + .2 * Math.sin(x * 7 + y * 5) + .16 * Math.sin(z * 9 - y * 3); p.setXYZ(i, x * k, y > .9 ? .9 + .12 * Math.sin(x * 5 + z * 4) : y, z * k); }
  for (let i = 0; i < p.count; i += 3) { const y = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3, t = y > .8 ? top : side.clone().lerp(foot, Math.min(1, (.8 - y) * .7)); for (let q = 0; q < 3; q++) c.push(t.r, t.g, t.b); }
  g.setAttribute('color', new T.Float32BufferAttribute(c, 3)); g.computeVertexNormals(); return g;
}

export function createSky({ scene, blob, rnd, winter, small, crater, fall, clear }) {
  const noise = noiseTexture(), time = { value: 0 }, day = { value: 0 }, low = { value: new T.Color() }, high = { value: new T.Color() }, top = { value: new T.Color() }, disc = { value: new T.Vector3(-.655, .135, -.745).normalize() }, tone = { value: new T.Color() };
  const shared = { noise: { value: noise }, t: time, day, low, high, top, disc, tone };

  /* Cerul */
  const shot = { value: new T.Vector4(0, 1, 0, 0) }, shotDir = { value: new T.Vector3(1, 0, 0) };
  const dome = new T.Mesh(new T.SphereGeometry(420, 48, 32), new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false, depthTest: false, uniforms: { ...shared, shot, shotDir, winter: { value: winter ? 1 : 0 } },
    vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `uniform sampler2D noise;uniform float t,day,winter;uniform vec3 low,high,top,disc,tone,shotDir;uniform vec4 shot;varying vec3 d;
      float h(vec3 p){p=fract(p*.3183+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
      float star(vec3 v,float n,float cut){vec3 q=v*n,i=floor(q),f=fract(q)-.5;float r=h(i);if(r<cut)return 0.;vec3 o=vec3(h(i+3.1),h(i+7.7),h(i+1.9))*.5-.25;float s=length(f-o);return smoothstep(.13,.0,s)*(.55+.45*sin(t*(1.+r*3.)+r*60.));}
      void main(){vec3 v=normalize(d);float y=v.y;vec3 c=mix(low,high,smoothstep(-.02,.2,y));c=mix(c,top,smoothstep(.14,.62,y));
      float night=1.-day,a=atan(v.x,v.z);
      vec2 m=vec2(a*.6,y*1.6);float milk=texture2D(noise,m*.7+vec2(.1,.3)).r*texture2D(noise,m*1.9).r;float band=exp(-pow((y-.34-.22*sin(a+.6))*4.2,2.));
      c+=night*band*milk*vec3(.3,.14,.4)*.42;
      c+=night*smoothstep(-.02,.12,y)*(star(v,64.,.955)*vec3(1.,.93,.86)*1.6+star(v,120.,.965)*vec3(.72,.76,1.)*.9);
      float s=dot(v,disc),r=acos(clamp(s,-1.,1.));
      float edge=smoothstep(.078,.0745,r);vec3 side=normalize(cross(disc,vec3(0.,1.,0.)));vec2 f=vec2(dot(v,side),dot(v,cross(side,disc)))/.076;
      float spots=texture2D(noise,f*.16+.35).r;vec3 face=mix(tone*mix(.8,1.9,smoothstep(.34,.6,spots)),tone*3.2,day);
      c=mix(c,face*(1.-.25*dot(f,f)*night),edge);c+=tone*(exp(-r*10.)*.34+exp(-r*3.2)*mix(.07,.2,day))*(1.-edge*.7);
      if(winter>.5&&night>.02){float g=0.;vec3 l=vec3(0.);for(int i=0;i<3;i++){float k=float(i),x=a*1.1+k*.37;float w=.1+k*.075+(texture2D(noise,vec2(x*.35+t*.004,k*.31+t*.003)).r-.5)*.34;float q=y-w;float e=smoothstep(0.,.018,q)*exp(-q*(8.5-k*1.4));
        float ray=texture2D(noise,vec2(x*4.6+t*.012,k*.2+t*.01)).r;e*=.12+2.2*ray*ray;e*=smoothstep(.36,.62,texture2D(noise,vec2(x*.5-t*.005,.7+k*.2)).r);l+=e*mix(vec3(.04,1.,.42),vec3(.5,.08,1.),clamp(q*4.5+k*.16,0.,1.));}
        c+=l*night*.36;}
      if(shot.w>0.){vec3 o=v-shot.xyz;float z=dot(o,shotDir);float n=length(o-shotDir*z);c+=vec3(1.,.9,.75)*smoothstep(.004,.0,n)*smoothstep(-.2,.0,z)*step(z,0.)*shot.w*2.4;}
      gl_FragColor=vec4(c,1.);}`,
  })); dome.renderOrder = -20; dome.frustumCulled = false; scene.add(dome);

  /* Marea de nori: foi suprapuse, fiecare taie mai sus din același relief */
  const LAYERS = small ? 5 : 8, hot = { value: new T.Vector3(...fall) }, sea = new T.Group(), sheet = new T.CircleGeometry(380, 72).rotateX(-Math.PI / 2);
  for (let i = 0; i < LAYERS; i++) {
    const k = i / (LAYERS - 1), m = new T.Mesh(sheet, new T.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { ...shared, k: { value: k }, hot },
      vertexShader: 'varying vec3 p;varying float far;void main(){vec4 w=modelMatrix*vec4(position,1.);p=w.xyz;vec4 e=viewMatrix*w;far=length(e.xyz);gl_Position=projectionMatrix*e;}',
      fragmentShader: `uniform sampler2D noise;uniform float t,day,k;uniform vec3 low,high,top,disc,tone,hot;varying vec3 p;varying float far;
        void main(){vec2 q=p.xz*.0068;vec2 drift=vec2(t*.0011,t*.0007);
        float a=texture2D(noise,q+drift).r*.62+texture2D(noise,q*2.7-drift*1.6).r*.27+texture2D(noise,q*8.1+drift*3.).r*.11;
        float b=texture2D(noise,q+drift+disc.xz*.014).r*.62+texture2D(noise,q*2.7-drift*1.6+disc.xz*.02).r*.27+.055;
        float r=length(p.xz),body=mix(.3,.64,k);float o=smoothstep(body,body+.075,a);
        float lit=clamp(.42+(a-b)*7.5,0.,1.);
        vec3 shadow=mix(top*.8+high*.2,high*.62+top*.2,day),light=mix(high*.8+low*.3+tone*.16,vec3(1.,.98,.95)*.92,day);
        vec3 c=mix(shadow,light,lit*(.2+.8*k));
        float g=length(p.xz-hot.xz);c+=vec3(1.,.27,.06)*(exp(-g*.13)*1.5*(.8+.2*sin(t*2.3+g*.5))+exp(-r*.045)*.05)*(1.-day*.55);
        c=mix(c,low,smoothstep(70.,250.,far)*.95);
        gl_FragColor=vec4(c,o*(k<.01?1.:.62)*smoothstep(380.,250.,r));}`,
    }));
    m.position.y = SEA - 6 + k * 9; m.renderOrder = -10 + i * .1; m.frustumCulled = false; sea.add(m);
  }
  scene.add(sea);

  /* Nori pufoși care ies din mare, ca niște dealuri de vată */
  const puffArt = [0, 1, 2].map((v) => {
    const c = document.createElement('canvas'); c.width = 256; c.height = 128; const x = c.getContext('2d');
    for (let i = 0; i < 70; i++) { const q = rnd(-1, 1), h = (1 - q * q) * (.55 + .25 * Math.sin(q * 5 + v * 2)), px = 128 + q * 96, py = 100 - rnd(0, 1) * h * 78, r = 11 + rnd(4, 20) * (1 - Math.abs(q) * .6), up = (100 - py) / 78, s = Math.round(196 + up * 59), g = x.createRadialGradient(px - r * .25, py - r * .35, 0, px, py, r); g.addColorStop(0, `rgba(${s},${s},${s},.6)`); g.addColorStop(.55, `rgba(${s - 10},${s - 10},${s - 6},.34)`); g.addColorStop(1, `rgba(${s - 18},${s - 18},${s - 10},0)`); x.fillStyle = g; x.fillRect(px - r, py - r, r * 2, r * 2); }
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t;
  });
  const puffs = Array.from({ length: small ? 34 : 64 }, (_, i) => { const r = i < 20 ? rnd(27, 46) : rnd(48, 190), w = rnd(15, 27) * (.8 + r / 75), s = new T.Sprite(new T.SpriteMaterial({ map: puffArt[i % 3], transparent: true, depthWrite: false, opacity: r < 48 ? .85 : .95 })); s.userData = { a: rnd(0, 6.283), r, far: Math.min(1, Math.max(0, (r - 60) / 150)) }; s.scale.set(i % 2 ? w : -w, w * .42, 1); s.position.y = SEA + 1.4 + rnd(-.8, 1.6); s.renderOrder = -4; scene.add(s); return s; });

  /* Munți plutitori în zare: abia se văd prin aer, cu câteva ferestre aprinse */
  const haze = { near: { value: new T.Color() }, low }, far = [];
  const peak = new T.ShaderMaterial({
    uniforms: { ...shared }, side: T.DoubleSide,
    vertexShader: 'attribute float mix0;varying float m;varying float y;varying vec3 n;void main(){m=mix0;y=position.y;n=normal;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'uniform vec3 low,high,top,tone;uniform float day;varying float m;varying float y;varying vec3 n;void main(){vec3 c=mix(top*.9+high*.2,high*.7+top*.3,day);c+=tone*.12*max(0.,normalize(n).y);c=mix(c,low,clamp(m+smoothstep(6.,-14.,y)*.4,0.,1.));gl_FragColor=vec4(c,1.);}',
  });
  {
    const P = [], N = [], X = [], lights = [], put = (g, x, y, z, m) => { g = g.index ? g.toNonIndexed() : g; const a = g.attributes.position; for (let i = 0; i < a.count; i++) a.setXYZ(i, a.getX(i) * (1 + rnd(-.13, .13)), a.getY(i) * (1 + rnd(-.05, .05)), a.getZ(i) * (1 + rnd(-.13, .13))); g.computeVertexNormals(); g.translate(x, y, z); P.push(...a.array); N.push(...g.attributes.normal.array); for (let i = 0; i < a.count; i++) X.push(m); };
    for (let i = 0; i < 13; i++) {
      const a = i / 13 * 6.283 + rnd(-.16, .16), r = rnd(170, 300), x = Math.cos(a) * r, z = Math.sin(a) * r, w = rnd(13, 27) * r / 230, y = rnd(-7, 12), m = .34 + (r - 170) / 130 * .42;
      put(new T.ConeGeometry(w, w * rnd(1.1, 1.7), 9, 3).rotateX(Math.PI), x, y - w * .62, z, m);
      for (let q = 0; q < 4; q++) { const s = w * rnd(.32, .62), h = s * rnd(1.4, 2.6), px = x + rnd(-.5, .5) * w, pz = z + rnd(-.5, .5) * w; put(new T.ConeGeometry(s, h, 6, 2), px, y + h * .42, pz, m); }
      if (i % 2) for (let q = 0; q < 5; q++) lights.push([x * .93 + rnd(-.4, .4) * w, y + rnd(1, 5), z * .93 + rnd(-.4, .4) * w]);
      far.push(a);
    }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(N, 3)); g.setAttribute('mix0', new T.Float32BufferAttribute(X, 1));
    const m = new T.Mesh(g, peak); m.frustumCulled = false; scene.add(m);
    const w = new T.BufferGeometry(); w.setAttribute('position', new T.Float32BufferAttribute(lights.flat(), 3)); far.lights = new T.Points(w, new T.PointsMaterial({ size: 4.4, map: blob, color: 0xffa552, transparent: true, depthWrite: false, blending: T.AdditiveBlending })); scene.add(far.lights);
  }

  /* Stânci care plutesc în jurul insulei */
  const ROCKS = 34, rocks = new T.InstancedMesh(boulder(winter), new T.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, flatShading: true, emissive: 0x1a1220 }), ROCKS), stones = [], M = new T.Matrix4(), Q = new T.Quaternion(), E = new T.Euler(), V = new T.Vector3(), Z = new T.Vector3();
  while (stones.length < ROCKS) { const a = rnd(0, 6.283), r = rnd(20.5, 33), s = rnd(.25, 1.25) * (r > 25 ? 1 : .7), p = [Math.cos(a) * r, rnd(-9, 1.5), Math.sin(a) * r]; if (clear(p[0], p[2])) stones.push({ p, s, ph: rnd(0, 6), v: rnd(-.12, .12), k: [rnd(.8, 1.3), rnd(.7, 1.5), rnd(.8, 1.3)] }); }
  stones.forEach((_, i) => rocks.setColorAt(i, new T.Color(1, 1, 1).multiplyScalar(rnd(.75, 1.15)))); rocks.frustumCulled = false; scene.add(rocks);

  const dust = (n, size, color, opacity, blend = T.AdditiveBlending) => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(n * 3).fill(-900), 3)); const m = new T.Points(g, new T.PointsMaterial({ size, map: blob, color, opacity, transparent: true, depthWrite: false, blending: blend })); m.frustumCulled = false; scene.add(m); return m; };

  /* Felinare care urcă în noapte */
  const paperArt = new T.CylinderGeometry(.24, .16, .46, 7, 2), shades = []; for (let i = 0; i < paperArt.attributes.position.count; i++) { const k = .5 - paperArt.attributes.position.getY(i) / .46; shades.push(.95 + k * 1.9, .24 + k * 1.05, .06 + k * .42); } paperArt.setAttribute('color', new T.Float32BufferAttribute(shades, 3));
  const LAMPS = small ? 34 : 64, paper = new T.InstancedMesh(paperArt, new T.MeshBasicMaterial({ vertexColors: true }), LAMPS), shine = dust(LAMPS, 2.7, 0xff8a34, .55), lamps = Array.from({ length: LAMPS }, () => ({ a: rnd(0, 6.283), r: rnd(8, 29), y: rnd(0, 1), v: rnd(.012, .024), ph: rnd(0, 6) })); paper.frustumCulled = false; scene.add(paper);

  /* Vulcanul: fum mereu, iar din când în când aruncă foc */
  const [cx, cy, cz] = crater, smoke = Array.from({ length: small ? 9 : 15 }, (_, i) => { const s = new T.Sprite(new T.SpriteMaterial({ map: blob, color: 0x3a2a34, opacity: 0, transparent: true, depthWrite: false })); s.userData.t = i / (small ? 9 : 15); s.userData.r = rnd(-1, 1); scene.add(s); return s; });
  const BOMBS = 90, sparks = dust(BOMBS, .85, 0xff8a3a, 1), bombs = Array.from({ length: BOMBS }, () => ({ on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 })), flash = new T.Sprite(new T.SpriteMaterial({ map: blob, color: 0xff6a2a, opacity: 0, transparent: true, depthWrite: false, blending: T.AdditiveBlending })); flash.position.set(cx, cy + 1.5, cz); scene.add(flash);
  let next = 7, power = 0, meteor = 5, ash = new T.Color();
  const erupt = () => { power = 1; next = 17 + Math.random() * 14; for (const b of bombs) { const a = Math.random() * 6.283, v = Math.random() * 3.4; Object.assign(b, { on: true, x: cx, y: cy, z: cz, vx: Math.cos(a) * v, vy: 7 + Math.random() * 8.5, vz: Math.sin(a) * v }); } };

  return {
    /** Felinarul de sub deget se sparge și pleacă altul de jos; întoarce unde era. */
    touch(cam, px, py, W, H) {
      if (!paper.visible) return null; const g = shine.geometry.attributes.position; let best = -1, gap = 30;
      lamps.forEach((_, i) => { if (g.getY(i) < -100) return; V.set(g.getX(i), g.getY(i), g.getZ(i)).project(cam); const d = Math.hypot((V.x * .5 + .5) * W - px, (-V.y * .5 + .5) * H - py); if (V.z < 1 && d < gap) { gap = d; best = i; } });
      if (best < 0) return null; const at = [g.getX(best), g.getY(best), g.getZ(best)]; lamps[best].y = 0; return at;
    },
    /** Pentru telefoane mai slabe: mai puțini nori și mai puțin fum. */
    lite() { sea.children.forEach((m, i) => { m.visible = i % 3 === 0; }); puffs.forEach((s, i) => { s.visible = i % 2 === 0; }); smoke.forEach((s, i) => { s.visible = i % 2 === 0; }); },
    erupt,
    /** Căldura erupției, 0–1, pentru lumina vulcanului. */
    get power() { return power; },
    set(colors, isDay, dusk) {
      // Noaptea culorile coboară mult, ca luminile să iasă; ziua orizontul bate în albastru, nu în bej.
      const k = .3 + isDay * .7; low.value.copy(colors[0]).lerp(colors[1], .3 + isDay * .45).multiplyScalar(k + dusk * .35); high.value.copy(colors[1]).lerp(colors[2], .4 + isDay * .35).multiplyScalar(k + dusk * .2); top.value.copy(colors[3]).multiplyScalar(k * .9); day.value = isDay;
      tone.value.set('#cfd3ff').lerp(new T.Color('#ffe2a8'), isDay).lerp(new T.Color('#ff9a52'), dusk * .85);
      const lit = high.value.clone().multiplyScalar(1.7).lerp(new T.Color('#cfc8ff'), .13).lerp(new T.Color('#ffffff'), isDay * .94).lerp(new T.Color('#ffb48a'), dusk * .5); for (const s of puffs) s.material.color.copy(lit).lerp(low.value, s.userData.far * .6);
      paper.visible = shine.visible = isDay < .6; shine.material.opacity = .55 * (1 - isDay); far.lights.material.opacity = 1 - isDay; ash.set('#3a2a34').lerp(new T.Color('#75666a'), isDay);
    },
    /** `dt` = 0 lasă totul pe loc (mișcare redusă). */
    step(dt, clock, cam, ground) {
      for (const s of puffs) { const u = s.userData, w = u.a + clock * .0035; s.position.x = Math.cos(w) * u.r; s.position.z = Math.sin(w) * u.r; }
      dome.position.copy(cam.position); time.value = clock;
      stones.forEach(({ p, s, ph, v, k }, i) => { M.compose(V.set(p[0], p[1] + Math.sin(clock * .45 + ph) * .45, p[2]), Q.setFromEuler(E.set(Math.sin(ph) * .2, clock * v + ph, Math.cos(ph * 2) * .2)), Z.set(k[0], k[1], k[2]).multiplyScalar(s)); rocks.setMatrixAt(i, M); }); rocks.instanceMatrix.needsUpdate = true;
      if (paper.visible) {
        const g = shine.geometry.attributes.position; lamps.forEach((l, i) => { l.y = (l.y + dt * l.v) % 1; const w = l.a + clock * .012 + l.y * .5, r = l.r + Math.sin(clock * .3 + l.ph) * .8, x = Math.cos(w) * r, y = -5 + l.y * 34, z = Math.sin(w) * r, size = Math.min(1, l.y * 9, (1 - l.y) * 5) * (y < ground(x, z) + .8 ? 0 : 1); M.compose(V.set(x, y, z), Q.setFromEuler(E.set(Math.sin(clock + l.ph) * .12, l.ph, 0)), Z.setScalar(size)); paper.setMatrixAt(i, M); g.setXYZ(i, x, size > .3 ? y : -900, z); });
        paper.instanceMatrix.needsUpdate = g.needsUpdate = true;
      }
      if (dt && (next -= dt) < 0) erupt(); power = Math.max(0, power - dt * .32);
      for (const s of smoke) { const u = s.userData; u.t += dt * (.055 + power * .05); if (u.t > 1) u.t -= 1; const k = u.t; s.position.set(cx + u.r * (.6 + k * 1.6) + k * k * 5.5, cy + .8 + k * 12, cz + u.r * .7 - k * 2); s.scale.setScalar(2.4 + k * 8.5); s.material.opacity = Math.min(1, k * 7) * (1 - k) ** 1.4 * .62; s.material.color.copy(ash); s.material.color.r += (1 - k) ** 5 * (.55 + power * .9); s.material.color.g += (1 - k) ** 5 * (.12 + power * .3); }
      const q = sparks.geometry.attributes.position; bombs.forEach((b, i) => { if (b.on) { b.vy -= dt * 9.5; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; if (b.vy < 0 && b.y < Math.max(-12, ground(b.x, b.z))) b.on = false; } q.setXYZ(i, b.x, b.on ? b.y : -900, b.z); }); q.needsUpdate = true;
      flash.material.opacity = power ** 2 * .9; flash.scale.setScalar(9 + power * 12);
      if (dt && day.value < .4 && (meteor -= dt) < 0) { meteor = 6 + Math.random() * 9; const a = Math.atan2(-cam.position.x, -cam.position.z) + (Math.random() - .5) * .9, h = .22 + Math.random() * .2; shot.value.set(Math.sin(a) * Math.cos(h), Math.sin(h), Math.cos(a) * Math.cos(h), 1); shotDir.value.set(Math.cos(a) * (Math.random() < .5 ? 1 : -1), -.42, -Math.sin(a)).normalize(); }
      if (shot.value.w > 0) { const v = dt * .75; shot.value.x += shotDir.value.x * v; shot.value.y += shotDir.value.y * v; shot.value.z += shotDir.value.z * v; shot.value.w = Math.max(0, shot.value.w - dt * 1.3); }
    },
    destroy() { noise.dispose(); for (const t of puffArt) t.dispose(); },
  };
}
