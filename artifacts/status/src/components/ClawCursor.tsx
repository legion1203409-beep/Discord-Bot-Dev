import { useEffect, useRef } from "react";
import { CLAW_SVG } from "./claw-art";
import "./claw-cursor.css";

/**
 * Cursorul site-ului: o gheară de dragon de obsidian, cu crăpături de lavă și
 * gheare încinse. Vârful ghearei mari e punctul de click.
 * - când o miști, lasă în urmă jar și scântei și se apleacă după mișcare;
 * - peste butoane și linkuri își desface ghearele și arde mai tare;
 * - la click se strânge, zgârie (trei tăieturi arse care se răcesc) și
 *   împroașcă scântei.
 * Pe ecrane tactile nu apare; cine a cerut mai puțină mișcare o vede fără
 * scântei și fără animații.
 */
const TEXT_ENTRY_SELECTOR =
  'input:not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]), textarea, select, [contenteditable="true"], [role="textbox"]';
const CLICKABLE_SELECTOR =
  'a[href], button, [role="button"], [role="tab"], [role="menuitem"], [role="option"], [role="switch"], [role="checkbox"], summary, label, input[type="checkbox"], input[type="radio"], input[type="button"], input[type="submit"], input[type="range"], .cursor-pointer, [data-clickable]';

const SIZE = 48;
const UNIT = SIZE / 64;
const TIP = 2 * UNIT; // vârful ghearei mari, în pixeli, față de colțul desenului
const SIDE_TIPS: ReadonlyArray<readonly [number, number]> = [[23.1, 0.2], [0.2, 23.1]];
const MAX_PARTICLES = 220;
const MAX_GASHES = 6;

type Particle = { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; kind: 0 | 1 | 2; seed: number };

const rand = (min: number, max: number) => min + Math.random() * (max - min);

function glowSprite(color: string) {
  const sprite = document.createElement("canvas");
  sprite.width = sprite.height = 32;
  const ctx = sprite.getContext("2d");
  if (ctx) {
    const gradient = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    gradient.addColorStop(0, color);
    gradient.addColorStop(0.35, color.replace(/[\d.]+\)$/, "0.45)"));
    gradient.addColorStop(1, color.replace(/[\d.]+\)$/, "0)"));
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 32, 32);
  }
  return sprite;
}

/** O tăietură zimțată de-a lungul axei x, de la 0 la len, ușor curbată. */
function gashPath(len: number, width: number) {
  const steps = 12;
  const top: string[] = [];
  const bottom: string[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const x = len * t;
    const bow = Math.sin(Math.PI * t) * len * 0.07;
    const half = (width * Math.pow(Math.sin(Math.PI * t), 0.65) * rand(0.8, 1.2)) / 2;
    top.push(`${x.toFixed(1)} ${(bow - half).toFixed(2)}`);
    bottom.push(`${x.toFixed(1)} ${(bow + half).toFixed(2)}`);
  }
  return `M${top.join(" L")} L${bottom.reverse().join(" L")}Z`;
}

function gash(x: number, y: number, calm: boolean) {
  const angle = 45 + rand(-14, 10);
  const marks = [
    { offset: -13, start: -5, len: rand(48, 58), width: 3.8 },
    { offset: 0, start: -10, len: rand(60, 70), width: 4.8 },
    { offset: 13, start: -3, len: rand(44, 52), width: 3.6 },
  ];
  const layer = document.createElement("div");
  layer.className = `claw-gash${calm ? " is-calm" : ""}`;
  layer.style.left = `${x}px`;
  layer.style.top = `${y}px`;
  layer.innerHTML = `<svg viewBox="0 0 130 130" aria-hidden="true"><g transform="translate(24 24) rotate(${angle.toFixed(1)})">${marks
    .map((mark, index) => `<g transform="translate(${mark.start} ${mark.offset})"><g class="claw-gash-mark" style="animation-delay:${index * 45}ms">
      <path class="is-char" d="${gashPath(mark.len, mark.width * 2.3)}"/>
      <path class="is-molten" d="${gashPath(mark.len, mark.width * 1.25)}"/>
      <path class="is-hot" d="${gashPath(mark.len * 0.96, mark.width * 0.75)}" style="animation-delay:${index * 45}ms"/>
      <path class="is-core" d="${gashPath(mark.len * 0.9, mark.width * 0.32)}" style="animation-delay:${index * 45}ms"/>
    </g></g>`)
    .join("")}</g></svg>`;
  document.body.appendChild(layer);
  const all = document.querySelectorAll(".claw-gash");
  if (all.length > MAX_GASHES) all[0]?.remove();
  window.setTimeout(() => layer.remove(), calm ? 700 : 1800);
}

export function ClawCursor() {
  const cursorRef = useRef<HTMLDivElement>(null);
  const tiltRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");
    const cursor = cursorRef.current;
    const tiltEl = tiltRef.current;
    const body = bodyRef.current;
    const canvas = canvasRef.current;
    if (!finePointer.matches || !cursor || !tiltEl || !body || !canvas) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const root = document.documentElement;
    // Panoul are și el un buton „mai puțină mișcare”, care se poate schimba oricând.
    const reduced = () => calm || root.dataset.motion === "reduced";
    root.classList.add("claw-cursor-enabled");
    if (!calm) canvas.classList.add("is-on");

    /* ---------- jarul și scânteile (un singur canvas, desenat doar cât e nevoie) ---------- */
    const ctx = calm ? null : canvas.getContext("2d");
    const sprites = [glowSprite("rgba(255,240,190,1)"), glowSprite("rgba(255,150,50,1)"), glowSprite("rgba(230,50,15,1)")];
    const cores = ["#fff4cf", "#ffae4a", "#ff4a16"];
    const particles: Particle[] = [];
    let dpr = 1;
    const resize = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(window.innerWidth * dpr);
      canvas.height = Math.round(window.innerHeight * dpr);
    };
    if (ctx) resize();

    let loop = 0;
    let lastFrame = 0;
    let dirty: [number, number, number, number] | null = null;
    let tilt = 0;
    let tiltTarget = 0;

    const emit = (particle: Omit<Particle, "seed">) => {
      if (!ctx) return;
      if (particles.length >= MAX_PARTICLES) particles.shift();
      particles.push({ ...particle, seed: Math.random() * 1000 });
      wake();
    };

    const frame = (now: number) => {
      const dt = Math.min(40, now - (lastFrame || now));
      lastFrame = now;
      // aplecarea ghearei după mișcare, cu revenire lină
      tiltTarget *= Math.pow(0.992, dt);
      tilt += (tiltTarget - tilt) * Math.min(1, dt * 0.012);
      if (Math.abs(tilt) < 0.05 && Math.abs(tiltTarget) < 0.05) tilt = 0;
      tiltEl.style.transform = tilt ? `rotate(${tilt.toFixed(2)}deg)` : "";

      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (dirty) ctx.clearRect(dirty[0] - 2, dirty[1] - 2, dirty[2] - dirty[0] + 4, dirty[3] - dirty[1] + 4);
        dirty = null;
        ctx.globalCompositeOperation = "lighter";
        for (let i = particles.length - 1; i >= 0; i -= 1) {
          const p = particles[i]!;
          p.life -= dt;
          if (p.life <= 0) { particles.splice(i, 1); continue; }
          if (p.kind === 0) {
            const drag = Math.pow(0.996, dt);
            p.vx = p.vx * drag + Math.sin((now + p.seed) * 0.006) * 0.0009 * dt;
            p.vy = p.vy * drag - 0.00005 * dt;
          } else if (p.kind === 1) {
            p.vx *= Math.pow(0.997, dt);
            p.vy += 0.0011 * dt;
          }
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          const t = p.life / p.max;
          const tone = t > 0.62 ? 0 : t > 0.3 ? 1 : 2;
          let reach: number;
          if (p.kind === 2) {
            const radius = 3 + (1 - t) * 30;
            ctx.globalAlpha = t * 0.7;
            ctx.strokeStyle = cores[tone]!;
            ctx.lineWidth = 0.6 + t * 2.2;
            ctx.beginPath();
            ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
            ctx.stroke();
            reach = radius + 3;
          } else {
            const glow = p.size * (p.kind === 1 ? 3.2 : 4.2);
            ctx.globalAlpha = Math.min(1, t * 1.4) * 0.75;
            ctx.drawImage(sprites[tone]!, p.x - glow, p.y - glow, glow * 2, glow * 2);
            ctx.globalAlpha = Math.min(1, t * 1.6);
            ctx.strokeStyle = cores[tone]!;
            ctx.lineCap = "round";
            ctx.lineWidth = p.size * (p.kind === 1 ? 0.8 : 1);
            const trail = p.kind === 1 ? 14 : 5;
            ctx.beginPath();
            ctx.moveTo(p.x - p.vx * trail, p.y - p.vy * trail);
            ctx.lineTo(p.x, p.y);
            ctx.stroke();
            reach = glow + Math.abs(p.vx * trail) + Math.abs(p.vy * trail);
          }
          dirty = dirty
            ? [Math.min(dirty[0], p.x - reach), Math.min(dirty[1], p.y - reach), Math.max(dirty[2], p.x + reach), Math.max(dirty[3], p.y + reach)]
            : [p.x - reach, p.y - reach, p.x + reach, p.y + reach];
        }
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = "source-over";
      }
      loop = (particles.length || tilt || tiltTarget) && !document.hidden ? requestAnimationFrame(frame) : 0;
      if (!loop && ctx && dirty) { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, window.innerWidth, window.innerHeight); dirty = null; }
    };
    function wake() {
      if (!loop && !document.hidden) { lastFrame = 0; loop = requestAnimationFrame(frame); }
    }

    /* ---------- cursorul ---------- */
    let x = -100;
    let y = -100;
    let lastEvent = 0;
    let distance = 0;
    let lastMoveAt = 0;
    let move = 0;
    let lastTarget: EventTarget | null = null;
    let strikeTimer = 0;

    const isTextEntry = (target: EventTarget | null) => target instanceof Element && Boolean(target.closest(TEXT_ENTRY_SELECTOR));
    const isClickable = (target: EventTarget | null) => target instanceof Element && Boolean(target.closest(CLICKABLE_SELECTOR));
    const hide = () => cursor.classList.remove("is-visible");

    const handlePointerMove = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      const dx = event.clientX - x;
      const dy = event.clientY - y;
      const elapsed = Math.max(8, event.timeStamp - lastEvent);
      const first = !cursor.classList.contains("is-visible");
      x = event.clientX;
      y = event.clientY;
      lastEvent = event.timeStamp;
      lastMoveAt = performance.now();
      if (event.target !== lastTarget) {
        lastTarget = event.target;
        cursor.classList.toggle("is-hidden", isTextEntry(event.target));
        cursor.classList.toggle("is-ready", isClickable(event.target));
      }
      cursor.classList.add("is-visible");
      if (!move) {
        move = requestAnimationFrame(() => {
          cursor.style.transform = `translate3d(${(x - TIP).toFixed(1)}px, ${(y - TIP).toFixed(1)}px, 0)`;
          move = 0;
        });
      }
      if (reduced() || first) return;
      const vx = dx / elapsed;
      const vy = dy / elapsed;
      // brațul rămâne puțin în urmă: gheara se apleacă invers mișcării
      tiltTarget = Math.max(-16, Math.min(16, tiltTarget - vx * 3.2));
      wake();
      distance += Math.hypot(dx, dy);
      let budget = 3;
      while (distance > 9 && budget > 0) {
        distance -= 9;
        budget -= 1;
        const side = Math.random() < 0.28 ? SIDE_TIPS[Math.random() < 0.5 ? 0 : 1]! : null;
        const life = rand(380, 820);
        emit({
          x: x + (side ? side[0] : 0) + rand(-1.5, 1.5), y: y + (side ? side[1] : 0) + rand(-1.5, 1.5),
          vx: -vx * 0.06 + rand(-0.025, 0.025), vy: -vy * 0.06 - rand(0.01, 0.05),
          life, max: life, size: rand(0.9, 2), kind: 0,
        });
      }
    };

    const burst = (bx: number, by: number, sparks: number, spread: number, heading: number, ring: boolean) => {
      if (ring) emit({ x: bx, y: by, vx: 0, vy: 0, life: 320, max: 320, size: 2, kind: 2 });
      for (let i = 0; i < sparks; i += 1) {
        const angle = (heading + rand(-spread, spread)) * (Math.PI / 180);
        const speed = rand(0.12, 0.46);
        const life = rand(300, 700);
        emit({ x: bx + rand(-3, 3), y: by + rand(-3, 3), vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 0.08, life, max: life, size: rand(0.8, 1.7), kind: 1 });
      }
      for (let i = 0; i < Math.ceil(sparks / 4); i += 1) {
        const life = rand(600, 1100);
        emit({ x: bx + rand(-6, 6), y: by + rand(-6, 6), vx: rand(-0.03, 0.03), vy: -rand(0.02, 0.07), life, max: life, size: rand(1, 2.2), kind: 0 });
      }
    };

    const handlePointerDown = (event: PointerEvent) => {
      if (event.pointerType === "touch" || isTextEntry(event.target)) return;
      cursor.classList.add("is-pressed");
      body.classList.remove("is-striking");
      void body.offsetWidth;
      body.classList.add("is-striking");
      window.clearTimeout(strikeTimer);
      strikeTimer = window.setTimeout(() => body.classList.remove("is-striking"), 320);
      // Pe butoane și linkuri: doar scântei (butonul are valul lui de foc). În rest: zgârie.
      const onButton = isClickable(event.target);
      if (!onButton) gash(event.clientX, event.clientY, reduced());
      if (reduced()) return;
      if (onButton) burst(event.clientX, event.clientY, 10, 160, -90, false);
      else burst(event.clientX, event.clientY, 24, 75, 45, true);
    };
    // Alte efecte (de ex. un comutator pornit) pot cere scântei.
    const handleBurst = (event: Event) => {
      const detail = (event as CustomEvent<{ x?: number; y?: number; size?: string }>).detail;
      if (reduced() || typeof detail?.x !== "number" || typeof detail?.y !== "number") return;
      burst(detail.x, detail.y, detail.size === "switch" ? 16 : 12, 180, -90, true);
    };
    const handlePointerUp = () => cursor.classList.remove("is-pressed");
    const handlePointerOut = (event: PointerEvent) => { if (!event.relatedTarget) hide(); };

    // Când stai pe loc, ghearele mai scot din când în când câte un fir de jar (doar câteva secunde).
    const smolder = calm ? 0 : window.setInterval(() => {
      const idle = performance.now() - lastMoveAt;
      if (reduced() || document.hidden || !cursor.classList.contains("is-visible") || cursor.classList.contains("is-hidden") || idle < 150 || idle > 9000 || Math.random() > 0.4) return;
      const tip = Math.random() < 0.5 ? null : SIDE_TIPS[Math.random() < 0.5 ? 0 : 1]!;
      const life = rand(700, 1200);
      emit({ x: x + (tip ? tip[0] : 0) + rand(-1, 1), y: y + (tip ? tip[1] : 0) + rand(-1, 1), vx: rand(-0.01, 0.01), vy: -rand(0.015, 0.04), life, max: life, size: rand(0.8, 1.5), kind: 0 });
    }, 380);

    const visible = () => { if (!document.hidden && (particles.length || tilt)) wake(); };
    document.addEventListener("pointermove", handlePointerMove, { passive: true });
    document.addEventListener("pointerdown", handlePointerDown, { passive: true });
    document.addEventListener("pointerup", handlePointerUp, { passive: true });
    document.addEventListener("pointercancel", handlePointerUp, { passive: true });
    document.addEventListener("pointerout", handlePointerOut);
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("fx:burst", handleBurst);
    window.addEventListener("blur", hide);
    if (ctx) window.addEventListener("resize", resize);

    return () => {
      document.removeEventListener("pointermove", handlePointerMove);
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("pointerup", handlePointerUp);
      document.removeEventListener("pointercancel", handlePointerUp);
      document.removeEventListener("pointerout", handlePointerOut);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("fx:burst", handleBurst);
      window.removeEventListener("blur", hide);
      window.removeEventListener("resize", resize);
      if (loop) cancelAnimationFrame(loop);
      if (move) cancelAnimationFrame(move);
      window.clearInterval(smolder);
      window.clearTimeout(strikeTimer);
      document.querySelectorAll(".claw-gash").forEach((item) => item.remove());
      canvas.classList.remove("is-on");
      root.classList.remove("claw-cursor-enabled");
    };
  }, []);

  return (
    <>
      <canvas ref={canvasRef} className="claw-sparks" aria-hidden="true" />
      <div ref={cursorRef} className="claw-cursor" aria-hidden="true">
        <div ref={tiltRef} className="claw-cursor-tilt">
          <div ref={bodyRef} className="claw-cursor-body" dangerouslySetInnerHTML={{ __html: CLAW_SVG }} />
        </div>
      </div>
    </>
  );
}
