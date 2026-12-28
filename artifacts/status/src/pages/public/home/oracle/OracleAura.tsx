import { useEffect, useRef } from "react";

/**
 * Focul din jurul ochiului Oracolului și mișcarea lui în 3D.
 *
 * - Desenează pe un canvas flăcări și scântei care ies din inelul ochiului,
 *   pe care vântul cursorului le împinge. Când Oracolul „gândește” focul crește,
 *   la fiecare literă scrisă sare câte o scânteie, iar când termină răspunsul
 *   iese o izbucnire.
 * - Pune pe scena ochiului trei variabile CSS (`--ex`, `--ey`, `--near`) pe care
 *   `home.css` le folosește ca ochiul să se încline spre cursor, inelele să se
 *   miște în straturi, iar pupila să se strângă când cursorul e aproape.
 *
 * Canvasul trebuie să fie copilul scenei (`.orcStage`). Se oprește cu „reduce
 * motion” și cât timp scena nu e pe ecran.
 */
export function OracleAura({ busy, spoke, typed }: { busy: boolean; spoke: boolean; typed: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef({ busy, burst: (_n: number, _power: number) => {} });

  useEffect(() => {
    live.current.busy = busy;
    canvas.current?.parentElement?.classList.toggle("oc-busy", busy);
  }, [busy]);
  useEffect(() => {
    if (spoke) live.current.burst(70, 1.8);
  }, [spoke]);
  useEffect(() => {
    if (typed > 0) live.current.burst(5, 1.15);
  }, [typed]);

  useEffect(() => {
    const cv = canvas.current;
    const stage = cv?.parentElement;
    if (!cv || !stage) return;
    if (typeof window.matchMedia !== "function" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const cx = cv.getContext?.("2d");
    if (!cx) return;

    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

    // Trei „bile” de foc pre-desenate (alb-galben, portocaliu, roșu): mult mai ieftin decât un gradient pe fiecare scânteie.
    const sprite = (stops: Array<[number, string]>) => {
      const s = document.createElement("canvas");
      s.width = s.height = 64;
      const c = s.getContext("2d");
      if (!c) return s;
      const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
      stops.forEach(([at, color]) => g.addColorStop(at, color));
      c.fillStyle = g;
      c.fillRect(0, 0, 64, 64);
      return s;
    };
    const sprites = [
      sprite([[0, "rgba(231, 230, 239,1)"], [0.35, "rgba(197, 192, 224,.7)"], [1, "rgba(143, 102, 255,0)"]]),
      sprite([[0, "rgba(185, 179, 217,.95)"], [0.45, "rgba(143, 102, 255,.5)"], [1, "rgba(143, 102, 255,0)"]]),
      sprite([[0, "rgba(151, 120, 237,.75)"], [0.5, "rgba(61, 35, 133,.3)"], [1, "rgba(46, 43, 79,0)"]]),
    ];

    // Inelul de jar de la baza flăcărilor, pre-desenat o dată.
    const glow = (() => {
      const g = document.createElement("canvas");
      g.width = g.height = 256;
      const c = g.getContext("2d");
      if (c) {
        const gr = c.createRadialGradient(128, 128, 76, 128, 128, 128);
        gr.addColorStop(0, "rgba(143, 102, 255,0)");
        gr.addColorStop(0.42, "rgba(143, 102, 255,.55)");
        gr.addColorStop(0.62, "rgba(143, 102, 255,.22)");
        gr.addColorStop(1, "rgba(143, 102, 255,0)");
        c.fillStyle = gr;
        c.fillRect(0, 0, 256, 256);
      }
      return g;
    })();

    interface Flame {
      x: number;
      y: number;
      vx: number;
      vy: number;
      life: number;
      max: number;
      size: number;
      ph: number;
    }
    const flames: Flame[] = [];
    let W = 0;
    let H = 0;
    let midX = 0;
    let midY = 0;
    let ring = 150;
    let eyeW = 400;
    const eyeEl = () => stage.querySelector<SVGSVGElement>(".orcEye");

    const measure = () => {
      const d = Math.min(window.devicePixelRatio || 1, 2);
      // Mărimile de layout (nu `getBoundingClientRect`): nu se schimbă cât scena apare sau ochiul se înclină.
      W = stage.clientWidth;
      H = stage.clientHeight;
      cv.width = Math.max(1, Math.round(W * d));
      cv.height = Math.max(1, Math.round(H * d));
      cx.setTransform(d, 0, 0, d, 0, 0);
      // Ochiul stă centrat în scenă.
      const e = eyeEl();
      eyeW = e ? e.clientWidth || e.getBoundingClientRect().width : Math.min(W, H) * 0.8;
      midX = W / 2;
      midY = H / 2;
      ring = eyeW * 0.47;
    };
    measure();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(stage);
    window.addEventListener("resize", measure);

    const spawn = (n: number, power: number) => {
      const k = ring / 190;
      for (let i = 0; i < n && flames.length < 420; i++) {
        // Mai multe flăcări sus și pe laterale decât jos: focul urcă.
        let a = 0;
        let top = 0;
        for (let tries = 0; tries < 6; tries++) {
          a = rnd(0, Math.PI * 2);
          top = (1 - Math.sin(a)) / 2; // 1 sus, 0 jos
          if (Math.random() < 0.28 + 0.72 * top) break;
        }
        const r = ring * rnd(0.98, 1.04);
        const out = rnd(6, 26) * power * k;
        const up = rnd(46, 118) * power * k * (0.3 + 0.7 * top);
        flames.push({
          x: midX + Math.cos(a) * r,
          y: midY + Math.sin(a) * r,
          vx: Math.cos(a) * out,
          vy: Math.sin(a) * out * 0.6 - up,
          life: 0,
          max: rnd(0.5, 1.15),
          size: rnd(5, 11) * k * (0.85 + power * 0.2),
          ph: rnd(0, 6.28),
        });
      }
    };
    live.current.burst = spawn;

    // Cursorul: unde se uită ochiul și de unde bate vântul.
    let tx = 0;
    let ty = 0;
    let near = 0;
    let ex = 0;
    let ey = 0;
    let en = 0;
    let lastMove = 0;
    let px = -999;
    let py = -999;
    const onMove = (e: PointerEvent) => {
      lastMove = performance.now();
      const s = stage.getBoundingClientRect();
      const dx = e.clientX - (s.left + midX);
      const dy = e.clientY - (s.top + midY);
      tx = clamp(dx / (window.innerWidth * 0.5), -1, 1);
      ty = clamp(dy / (window.innerHeight * 0.5), -1, 1);
      near = 1 - clamp(Math.hypot(dx, dy) / (eyeW * 1.1), 0, 1);
      px = e.clientX - s.left;
      py = e.clientY - s.top;
    };
    window.addEventListener("pointermove", onMove, { passive: true });

    let energy = 0;
    let raf = 0;
    let prev = 0;
    let carry = 0;

    const frame = (t: number) => {
      raf = requestAnimationFrame(frame);
      if (document.hidden) return;
      const dt = Math.min(0.05, prev ? (t - prev) / 1000 : 0.016);
      prev = t;

      // Ochiul: cursorul dacă s-a mișcat de curând, altfel o legănare lentă.
      const idle = t - lastMove > 3800;
      const gx = idle ? Math.sin(t / 3300) * 0.28 : tx;
      const gy = idle ? Math.cos(t / 4200) * 0.2 : ty;
      const gn = idle ? 0 : near;
      const k = 1 - Math.pow(0.001, dt);
      ex += (gx - ex) * k;
      ey += (gy - ey) * k;
      en += (gn - en) * k;
      stage.style.setProperty("--ex", ex.toFixed(3));
      stage.style.setProperty("--ey", ey.toFixed(3));
      stage.style.setProperty("--near", en.toFixed(3));

      energy += ((live.current.busy ? 1 : 0) - energy) * (1 - Math.pow(0.02, dt));
      carry += dt * (W < 520 ? 120 : 210) * (1 + 1.4 * energy);
      const n = Math.floor(carry);
      if (n > 0) {
        carry -= n;
        spawn(n, 1 + 0.5 * energy);
      }

      cx.clearRect(0, 0, W, H);
      cx.globalCompositeOperation = "lighter";
      const gr = ring * 1.34;
      cx.globalAlpha = clamp(0.55 + 0.18 * Math.sin(t / 520) + 0.3 * energy, 0, 1);
      cx.drawImage(glow, midX - gr, midY - gr, gr * 2, gr * 2);
      for (let i = flames.length - 1; i >= 0; i--) {
        const f = flames[i]!;
        f.life += dt;
        if (f.life >= f.max) {
          flames.splice(i, 1);
          continue;
        }
        f.vy -= 70 * dt; // focul urcă
        f.vx += Math.sin(t / 300 + f.ph) * 34 * dt;
        const wx = f.x - px;
        const wy = f.y - py;
        const wd = Math.hypot(wx, wy);
        if (wd < 120) {
          const push = (1 - wd / 120) * 260 * dt;
          f.vx += (wx / (wd || 1)) * push;
          f.vy += (wy / (wd || 1)) * push;
        }
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        const life = 1 - f.life / f.max;
        const img = sprites[life > 0.66 ? 0 : life > 0.33 ? 1 : 2]!;
        const size = f.size * (0.4 + life * 1.1);
        cx.globalAlpha = Math.min(1, life * 1.8) * (0.42 + 0.16 * energy);
        // limbă de foc: mai înaltă decât lată
        cx.drawImage(img, f.x - size, f.y - size * 2.1, size * 2, size * 3.4);
      }
      cx.globalAlpha = 1;
      cx.globalCompositeOperation = "source-over";
    };

    const start = () => {
      if (!raf) {
        prev = 0;
        raf = requestAnimationFrame(frame);
      }
    };
    const stop = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    };
    const io =
      typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver((entries) => {
            if (entries.some((e) => e.isIntersecting)) start();
            else stop();
          })
        : null;
    if (io) io.observe(stage);
    else start();

    return () => {
      stop();
      io?.disconnect();
      ro?.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("pointermove", onMove);
      live.current.burst = () => {};
      stage.style.removeProperty("--ex");
      stage.style.removeProperty("--ey");
      stage.style.removeProperty("--near");
    };
  }, []);

  return <canvas ref={canvas} className="oc-fire" aria-hidden="true" />;
}
