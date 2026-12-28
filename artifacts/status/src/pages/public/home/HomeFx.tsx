import { useEffect, useRef } from "react";

/**
 * Efecte peste tot site-ul: scântei cu dâre care o iau mai repede când derulezi,
 * explozie de scântei la click și carduri care se înclină după mouse.
 * Se oprește cu „reduce motion".
 */
export function HomeFx() {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const cv = canvas.current;
    const cx = cv?.getContext?.("2d");
    if (!cv || !cx) return;
    const fine = window.matchMedia?.("(hover:hover) and (pointer:fine)").matches ?? false;
    let W = 0;
    let H = 0;
    const fit = () => {
      const d = Math.min(window.devicePixelRatio || 1, 2);
      W = window.innerWidth;
      H = window.innerHeight;
      cv.width = W * d;
      cv.height = H * d;
      cx.setTransform(d, 0, 0, d, 0, 0);
    };
    fit();
    window.addEventListener("resize", fit);

    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    const mk = (init: boolean) => ({ x: rnd(0, W), y: init ? rnd(0, H) : H + 10, px: 0, py: 0, r: rnd(1, 3), vy: rnd(.5, 1.6), ph: rnd(0, 6.28), a: rnd(.5, .95), h: Math.random() < .3 ? 232 : rnd(252, 270) });
    const N = W < 760 ? 22 : 48;
    const ps = Array.from({ length: N }, () => mk(true));
    const bursts: Array<{ x: number; y: number; vx: number; vy: number; life: number; r: number; h: number }> = [];
    let lastY = window.scrollY;
    let vel = 0;
    const onScroll = () => {
      vel = window.scrollY - lastY;
      lastY = window.scrollY;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    const onDown = (e: PointerEvent) => {
      if ((e.target as Element | null)?.closest?.("input,textarea,select")) return;
      for (let i = 0; i < 24; i++) {
        const an = rnd(0, 6.283);
        const sp = rnd(1.5, 6);
        bursts.push({ x: e.clientX, y: e.clientY, vx: Math.cos(an) * sp, vy: Math.sin(an) * sp - 1.2, life: 1, r: rnd(1, 2.4), h: rnd(240, 282) });
      }
    };
    window.addEventListener("pointerdown", onDown);

    let raf = 0;
    let last = 0;
    const frame = (t: number) => {
      raf = requestAnimationFrame(frame);
      if (document.hidden || t - last < 16) return;
      last = t;
      vel *= 0.9;
      cx.clearRect(0, 0, W, H);
      cx.globalCompositeOperation = "lighter";
      const boost = 1 + Math.min(6, Math.abs(vel) * 0.12);
      for (const p of ps) {
        p.px = p.x;
        p.py = p.y;
        p.y -= p.vy * boost;
        p.x += Math.sin(t / 900 + p.ph) * 0.5;
        if (p.y < -30) {
          Object.assign(p, mk(false));
          p.px = p.x;
          p.py = p.y;
        }
        const fade = Math.min(1, p.y / (H * 0.4)) * (0.7 + 0.3 * Math.sin(t / 120 + p.ph));
        cx.strokeStyle = `hsla(${p.h},100%,62%,${p.a * fade * 0.45})`;
        cx.lineWidth = p.r * 0.7;
        cx.lineCap = "round";
        cx.beginPath();
        cx.moveTo(p.px, p.py + Math.min(6, p.vy * boost * 1.5));
        cx.lineTo(p.x, p.y);
        cx.stroke();
        const g = cx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 6);
        g.addColorStop(0, `hsla(${p.h},100%,70%,${p.a * fade})`);
        g.addColorStop(0.35, `hsla(${p.h},100%,55%,${p.a * fade * 0.3})`);
        g.addColorStop(1, `hsla(${p.h},100%,50%,0)`);
        cx.fillStyle = g;
        cx.beginPath();
        cx.arc(p.x, p.y, p.r * 6, 0, 6.283);
        cx.fill();
      }
      for (let i = bursts.length - 1; i >= 0; i--) {
        const b = bursts[i]!;
        b.x += b.vx;
        b.y += b.vy;
        b.vy += 0.12;
        b.vx *= 0.985;
        b.life -= 0.022;
        if (b.life <= 0) {
          bursts.splice(i, 1);
          continue;
        }
        cx.fillStyle = `hsla(${b.h},100%,${55 + b.life * 20}%,${b.life})`;
        cx.beginPath();
        cx.arc(b.x, b.y, b.r * (0.4 + b.life), 0, 6.283);
        cx.fill();
      }
      cx.globalCompositeOperation = "source-over";
    };
    raf = requestAnimationFrame(frame);

    // Carduri 3D: înclinare + strălucire care urmărește cursorul
    const SEL = ".oc-home .card, .oc-home .tile";
    let active: HTMLElement | null = null;
    const release = (c: HTMLElement) => {
      c.style.transform = "";
      c.classList.remove("oc-tilt");
    };
    const onMove = (e: PointerEvent) => {
      const c = (e.target as Element | null)?.closest?.<HTMLElement>(SEL) ?? null;
      if (active && active !== c) release(active);
      active = c;
      if (!c) return;
      const r = c.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      const y = (e.clientY - r.top) / r.height;
      c.style.setProperty("--gx", `${(x * 100).toFixed(1)}%`);
      c.style.setProperty("--gy", `${(y * 100).toFixed(1)}%`);
      c.style.transform = `perspective(900px) translateY(-5px) rotateX(${((0.5 - y) * 9).toFixed(2)}deg) rotateY(${((x - 0.5) * 11).toFixed(2)}deg) scale(1.02)`;
      c.classList.add("oc-tilt");
    };
    if (fine) window.addEventListener("pointermove", onMove, { passive: true });

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", fit);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      if (active) release(active);
    };
  }, []);

  return <canvas ref={canvas} className="oc-fx" aria-hidden="true" />;
}
