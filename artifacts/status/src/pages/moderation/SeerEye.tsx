/**
 * Ochiul Oracolului, desenat: alb cu vene, iris de jar, pupilă de șarpe și
 * pleoape. Trăiește singur: se trezește, urmărește mouse-ul, tremură, se uită
 * în jur când stai pe loc, clipește și își strânge pupila când te apropii.
 * Folosit ca logo în panou și ca buton pentru asistentul AI.
 */
import "./seer-eye.css";
import React, { forwardRef, useEffect, useId, useRef } from "react";

type Box = { x: number; y: number; width: number; height: number };

/**
 * Ochiul de sine stătător e un <svg>; pus în alt desen e un <g> mutat și
 * mărit acolo (un <svg> în <svg> s-ar desena la rezoluție mică).
 */
const Frame = forwardRef<SVGSVGElement, { box?: Box; className: string; children: React.ReactNode }>(function Frame({ box, className, children }, ref) {
  if (!box) return <svg ref={ref} viewBox="0 0 64 40" aria-hidden="true" className={className}>{children}</svg>;
  return (
    <g ref={ref as unknown as React.Ref<SVGGElement>} className={className} aria-hidden="true" transform={`translate(${box.x} ${box.y}) scale(${box.width / 64} ${box.height / 40})`}>
      {children}
    </g>
  );
});

/**
 * thinking: pupila dilatată, irisul se învârte repede. focused: se uită fix.
 * still: fără urmărirea mouse-ului (pentru ochii mici, de ex. avatare), doar
 * clipește. blink: când se schimbă valoarea, clipește o dată. box: când e
 * pus în alt SVG, poziția și mărimea lui acolo.
 */
export function SeerEye({ thinking = false, focused = false, still = false, blink, box, className }: {
  thinking?: boolean; focused?: boolean; still?: boolean; blink?: unknown; box?: Box; className?: string;
}) {
  const uid = `seer${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const svgRef = useRef<SVGSVGElement>(null);
  const lookRef = useRef<SVGGElement>(null);
  const slitRef = useRef<SVGEllipseElement>(null);
  const irisRef = useRef<SVGGElement>(null);
  const live = useRef({ open: focused, thinking });
  live.current = { open: focused, thinking };

  useEffect(() => {
    const button = svgRef.current;
    const look = lookRef.current;
    const pupil = slitRef.current;
    if (!button || !look || !pupil) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { button.classList.add("is-awake"); return; }
    if (still) {
      const timers: number[] = [];
      const later = (fn: () => void, ms: number) => { timers.push(window.setTimeout(fn, ms)); };
      const blinkOnce = () => {
        button.classList.add("is-blinking");
        later(() => button.classList.remove("is-blinking"), 140);
        later(blinkOnce, 3000 + Math.random() * 6000);
      };
      later(() => button.classList.add("is-awake"), 300 + Math.random() * 500);
      later(blinkOnce, 2500 + Math.random() * 3000);
      return () => timers.forEach((timer) => window.clearTimeout(timer));
    }
    let frame = 0;
    let lastMove = 0;
    let target = { x: 0, y: 0 };
    let current = { x: 0, y: 0 };
    let squeeze = 1;
    let near = 1;
    let nextGlance = 0;
    let spin = 0;
    let lastTick = performance.now();
    const iris = irisRef.current;
    let snap = false;
    const timers: number[] = [];
    const later = (fn: () => void, ms: number) => { timers.push(window.setTimeout(fn, ms)); };

    const blink = () => {
      button.classList.add("is-blinking");
      later(() => button.classList.remove("is-blinking"), 140);
      if (Math.random() < 0.18) later(() => { button.classList.add("is-blinking"); later(() => button.classList.remove("is-blinking"), 120); }, 260);
      later(blink, 2200 + Math.random() * 5200);
    };
    // Se trezește: pleoapele se deschid încet după încărcare.
    later(() => button.classList.add("is-awake"), 350);
    later(blink, 3200);

    const move = (event: PointerEvent) => {
      const box = (button.parentElement ?? button).getBoundingClientRect();
      const dx = event.clientX - (box.left + box.width / 2);
      const dy = event.clientY - (box.top + box.height / 2);
      const distance = Math.hypot(dx, dy) || 1;
      const reach = Math.min(1, distance / 240);
      target = { x: (dx / distance) * reach, y: (dy / distance) * reach };
      near = distance < 140 ? 0.45 + (distance / 140) * 0.55 : 1;
      lastMove = performance.now();
      snap = false;
    };
    const tick = (now: number) => {
      if (now - lastMove > 2600 && now > nextGlance) {
        // Privire bruscă în altă parte (sacadă), ca un ochi viu.
        target = { x: Math.random() * 2 - 1, y: (Math.random() * 2 - 1) * 0.8 };
        nextGlance = now + 700 + Math.random() * 1800;
        snap = true;
        near = 1;
      }
      const speed = snap ? 0.45 : 0.16;
      current = { x: current.x + (target.x - current.x) * speed, y: current.y + (target.y - current.y) * speed };
      const tremor = (Math.random() - 0.5) * 0.35;
      const wanted = live.current.thinking ? 1.9 : live.current.open ? 0.8 : near;
      squeeze += (wanted - squeeze) * 0.12;
      look.style.transform = `translate(${current.x * 7.5 + tremor}px, ${current.y * 4.6 + tremor * 0.6}px)`;
      // Irisul se învârte încet (repede când lucrează); din cod, nu din CSS, ca să rămână clar când e mare.
      spin = (spin + (now - lastTick) * (live.current.thinking ? 0.16 : 0.009)) % 360;
      lastTick = now;
      iris?.setAttribute("transform", `rotate(${spin.toFixed(1)} 32 20)`);
      pupil.style.transform = `scale(${squeeze}, ${Math.min(1.15, 0.85 + squeeze * 0.15)})`;
      frame = requestAnimationFrame(tick);
    };
    const visible = () => { cancelAnimationFrame(frame); if (!document.hidden) frame = requestAnimationFrame(tick); };
    window.addEventListener("pointermove", move, { passive: true });
    document.addEventListener("visibilitychange", visible);
    frame = requestAnimationFrame(tick);
    return () => {
      window.removeEventListener("pointermove", move);
      document.removeEventListener("visibilitychange", visible);
      cancelAnimationFrame(frame);
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [still]);

  // Clipește o dată când se schimbă `blink` (de ex. după un răspuns).
  const firstBlink = useRef(true);
  useEffect(() => {
    if (firstBlink.current) { firstBlink.current = false; return; }
    const eye = svgRef.current;
    if (!eye || blink === undefined) return;
    eye.classList.add("is-blinking");
    const timer = window.setTimeout(() => eye.classList.remove("is-blinking"), 160);
    return () => window.clearTimeout(timer);
  }, [blink]);

  return (
    <Frame
      ref={svgRef} box={box}
      className={`seer-eye${box ? " is-nested" : ""}${thinking ? " is-thinking" : ""}${className ? ` ${className}` : ""}`}
    >
      <defs>
        <radialGradient id={`${uid}-sclera`} cx="50%" cy="50%" r="60%">
          <stop offset="0" stopColor="#f6e9d2" />
          <stop offset=".6" stopColor="#e2c9a6" />
          <stop offset="1" stopColor="#8a4a3a" />
        </radialGradient>
        <radialGradient id={`${uid}-iris`} cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#fff1b8" />
          <stop offset=".3" stopColor="#ffb21f" />
          <stop offset=".7" stopColor="#d2410c" />
          <stop offset="1" stopColor="#4a0705" />
        </radialGradient>
        <linearGradient id={`${uid}-lid-top`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#120504" />
          <stop offset=".85" stopColor="#3a0f0a" />
          <stop offset="1" stopColor="#6b1d12" />
        </linearGradient>
        <linearGradient id={`${uid}-lid-bottom`} x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor="#120504" />
          <stop offset=".85" stopColor="#3a0f0a" />
          <stop offset="1" stopColor="#6b1d12" />
        </linearGradient>
        <clipPath id={`${uid}-shape`}><path d="M2 20 Q32 -6 62 20 Q32 46 2 20 Z" /></clipPath>
      </defs>
      <g clipPath={`url(#${uid}-shape)`}>
        <rect x="0" y="-4" width="64" height="48" fill={`url(#${uid}-sclera)`} />
        <g className="seer-veins">
          <path d="M2 20 q5 -1 8 -3 q3 -2 6 -1 M8 18.5 q1 -3 4 -4 M2 21 q6 2 9 1 q2 0 4 3 M9 22 q0 3 3 4" />
          <path d="M62 20 q-5 -1 -8 -4 q-2 -2 -6 -1 M55 16.5 q-1 -3 -4 -3 M62 21 q-5 2 -9 1 q-3 0 -5 3 M54 22.5 q1 3 -2 4" />
          <path d="M30 2 q1 4 -1 6 M38 3 q-2 3 0 6 M27 38 q2 -3 1 -6 M37 37 q-1 -3 1 -5" />
        </g>
        <g ref={lookRef} className="seer-look">
          <circle cx="32" cy="20" r="12" fill="#2a0303" opacity=".6" />
          <g ref={irisRef} className="seer-iris">
            <circle cx="32" cy="20" r="11" fill={`url(#${uid}-iris)`} />
            <g className="seer-fibers">
              {Array.from({ length: 30 }, (_, index) => {
                const angle = (index / 30) * Math.PI * 2;
                const inner = 3.6 + (index % 3) * 0.5;
                const outer = 9.4 + (index % 4) * 0.4;
                return <line key={index} x1={32 + Math.cos(angle) * inner} y1={20 + Math.sin(angle) * inner} x2={32 + Math.cos(angle + 0.12) * outer} y2={20 + Math.sin(angle + 0.12) * outer} />;
              })}
            </g>
            <circle cx="32" cy="20" r="10.6" fill="none" stroke="#1a0302" strokeWidth="1.1" />
          </g>
          <ellipse ref={slitRef} className="seer-slit" cx="32" cy="20" rx="2.4" ry="8.6" fill="#050101" />
          <ellipse cx="28.2" cy="15.2" rx="2.1" ry="1.5" fill="#fff" opacity=".8" />
          <circle cx="35.5" cy="24.5" r=".8" fill="#fff" opacity=".35" />
        </g>
        <path className="seer-lid is-top" d="M0 -6 H64 V20 Q32 25 0 20 Z" fill={`url(#${uid}-lid-top)`} />
        <path className="seer-lid is-bottom" d="M0 46 H64 V20 Q32 15 0 20 Z" fill={`url(#${uid}-lid-bottom)`} />
      </g>
      <path className="seer-rim" d="M2 20 Q32 -6 62 20 Q32 46 2 20 Z" />
    </Frame>
  );
}
