import { useEffect, useRef } from "react";
import "./claw-cursor.css";

/**
 * Cursorul site-ului: o gheară de dragon cu vârfurile încinse. Vârful
 * ghearei mari e chiar punctul de click. Peste butoane și linkuri se
 * încordează; la click zgârie (trei urme roșii care se sting).
 */
const TEXT_ENTRY_SELECTOR =
  'input:not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="checkbox"]):not([type="radio"]), textarea, select, [contenteditable="true"], [role="textbox"]';
const CLICKABLE_SELECTOR = 'a[href], button, [role="button"], [role="tab"], [role="menuitem"], [role="option"], summary, label, input[type="checkbox"], input[type="radio"], input[type="button"], input[type="submit"]';
const MAX_SCRATCHES = 6;

function scratch(x: number, y: number, calm: boolean) {
  const layer = document.createElement("div");
  layer.className = "claw-scratch";
  layer.style.left = `${x}px`;
  layer.style.top = `${y}px`;
  layer.style.setProperty("--tilt", `${-28 + Math.random() * 22}deg`);
  layer.innerHTML = `<svg viewBox="0 0 60 60" aria-hidden="true">
    <path d="M10 6 C16 22 22 36 30 52" />
    <path d="M22 4 C27 20 32 34 40 50" />
    <path d="M34 6 C38 20 42 32 50 46" />
  </svg>`;
  document.body.appendChild(layer);
  const old = document.querySelectorAll(".claw-scratch");
  if (old.length > MAX_SCRATCHES) old[0]?.remove();
  window.setTimeout(() => layer.remove(), calm ? 500 : 1100);
}

export function ClawCursor() {
  const cursorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");
    if (!finePointer.matches) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const root = document.documentElement;
    const cursor = cursorRef.current;
    root.classList.add("claw-cursor-enabled");

    let x = 0;
    let y = 0;
    let frame = 0;
    let strikeTimer = 0;

    const isTextEntry = (target: EventTarget | null) => target instanceof Element && Boolean(target.closest(TEXT_ENTRY_SELECTOR));
    const isClickable = (target: EventTarget | null) => target instanceof Element && Boolean(target.closest(CLICKABLE_SELECTOR));
    const hide = () => cursor?.classList.remove("claw-cursor-visible");

    const handlePointerMove = (event: PointerEvent) => {
      if (event.pointerType === "touch" || !cursor) return;
      // Vârful ghearei (3,3 în desen) stă exact unde e mouse-ul.
      x = event.clientX - 3;
      y = event.clientY - 3;
      cursor.classList.toggle("claw-cursor-hidden", isTextEntry(event.target));
      cursor.classList.toggle("claw-cursor-ready", isClickable(event.target));
      cursor.classList.add("claw-cursor-visible");
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        cursor.style.transform = `translate3d(${x}px, ${y}px, 0)`;
        frame = 0;
      });
    };

    const handlePointerDown = (event: PointerEvent) => {
      if (event.pointerType === "touch" || isTextEntry(event.target) || !cursor) return;
      cursor.classList.remove("claw-cursor-strike");
      void cursor.offsetWidth;
      cursor.classList.add("claw-cursor-strike");
      window.clearTimeout(strikeTimer);
      strikeTimer = window.setTimeout(() => cursor.classList.remove("claw-cursor-strike"), 260);
      scratch(event.clientX, event.clientY, calm);
    };

    const handlePointerOut = (event: PointerEvent) => {
      if (!event.relatedTarget) hide();
    };

    document.addEventListener("pointermove", handlePointerMove, { passive: true });
    document.addEventListener("pointerdown", handlePointerDown, { passive: true });
    document.addEventListener("pointerout", handlePointerOut);
    window.addEventListener("blur", hide);
    return () => {
      document.removeEventListener("pointermove", handlePointerMove);
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("pointerout", handlePointerOut);
      window.removeEventListener("blur", hide);
      if (frame) window.cancelAnimationFrame(frame);
      window.clearTimeout(strikeTimer);
      document.querySelectorAll(".claw-scratch").forEach((item) => item.remove());
      root.classList.remove("claw-cursor-enabled");
    };
  }, []);

  return (
    <div ref={cursorRef} className="claw-cursor" aria-hidden="true">
      <svg className="claw-cursor-shape" viewBox="0 0 48 48" fill="none">
        <defs>
          <linearGradient id="claw-talon" x1="3" y1="3" x2="30" y2="30" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#ffd27a" />
            <stop offset=".09" stopColor="#ff4a1c" />
            <stop offset=".3" stopColor="#7a1208" />
            <stop offset=".62" stopColor="#1c0705" />
            <stop offset="1" stopColor="#070202" />
          </linearGradient>
          <linearGradient id="claw-talon-small" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#ff5a24" />
            <stop offset=".25" stopColor="#5e0f07" />
            <stop offset="1" stopColor="#070202" />
          </linearGradient>
          <radialGradient id="claw-palm" cx="40%" cy="35%" r="70%">
            <stop offset="0" stopColor="#3b1410" />
            <stop offset=".7" stopColor="#140605" />
            <stop offset="1" stopColor="#050101" />
          </radialGradient>
        </defs>
        {/* Laba cu solzi */}
        <path className="claw-palm" d="M24 26 C30 21 40 23 44 31 C47 38 42 46 34 46 C27 46 21 40 21 34 C21 30 22 28 24 26Z" fill="url(#claw-palm)" />
        <path className="claw-scales" d="M27 30 q3 -2 6 0 M31 35 q3 -2 6 0 M26 37 q3 -2 6 0 M35 40 q3 -2 6 0 M36 29 q3 -2 6 0" />
        {/* Ghearele mici, pe lângă */}
        <path className="claw-talon is-side" d="M15 6 C23 9 31 16 34 25 L29.5 27.5 C26.5 19.5 21 12.5 15 6Z" fill="url(#claw-talon-small)" />
        <path className="claw-talon is-side" d="M5 16 C10 22 16 29 24 33 L21.5 37.5 C14 32 8 24.5 5 16Z" fill="url(#claw-talon-small)" />
        {/* Gheara mare: vârful ei e punctul de click */}
        <path className="claw-talon is-main" d="M3 3 C11 5 22 12 28.5 23.5 L23.5 28.5 C17 18.5 9 9.5 3 3Z" fill="url(#claw-talon)" />
        <path className="claw-edge" d="M5.5 5 C12 8 20 14 25.5 22.5" />
      </svg>
      <span className="claw-cursor-ember" />
    </div>
  );
}
