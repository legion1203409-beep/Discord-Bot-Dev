/**
 * Ochiul Oracolului: stă în colțul fiecărei pagini din panou, se uită după
 * mouse și știe pe ce pagină ești. Un click deschide asistentul AI, care
 * primește pagina curentă ca să înțeleagă „aici”, „asta”, „pagina asta”.
 */
import "./panel/panel.css";
import "./panel/assistant.css";
import "./assistant-eye.css";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { useActiveGuild } from "../../hooks/use-moderation-api";
import { AssistantChat } from "./panel/AssistantChat";
import { useAssistant, type PageContext } from "./panel/assistant-store";
import { X } from "lucide-react";

const EXAMPLES = [
  "Ce pot seta pe pagina asta?",
  "Pornește ce e pe pagina asta, cu setări potrivite.",
  "Fă un rol Helper care poate da warn și mute.",
];

function pageTitle() {
  const heading = document.querySelector("#main h1, .oracle-main h1");
  return (heading?.textContent ?? document.title).trim().slice(0, 120);
}

export function AssistantEye() {
  const [location] = useLocation();
  const { guildId } = useActiveGuild();
  const assistant = useAssistant(guildId);
  const [open, setOpen] = useState(false);
  const [stale, setStale] = useState(false);
  const recent = useRef<string[]>([]);
  const eyeRef = useRef<HTMLButtonElement>(null);
  const pupilRef = useRef<SVGGElement>(null);
  const slitRef = useRef<SVGEllipseElement>(null);
  const seenChange = useRef(assistant.changedAt);
  const path = location.split("?")[0] || "/";
  const onPage = path === "/asistent-ai";

  useEffect(() => {
    recent.current = [path, ...recent.current.filter((item) => item !== path)].slice(0, 6);
    setStale(false);
  }, [path]);

  // După o schimbare făcută de asistent, pagina deschisă are datele vechi.
  useEffect(() => {
    if (assistant.changedAt && assistant.changedAt !== seenChange.current) {
      seenChange.current = assistant.changedAt;
      setStale(true);
    }
  }, [assistant.changedAt]);

  // Ochiul trăiește: urmărește mouse-ul, tremură puțin, se uită în jur când
  // stai pe loc, clipește la întâmplare și își strânge pupila când te apropii.
  const live = useRef({ open: false, thinking: false });
  live.current = { open, thinking: assistant.thinking };
  useEffect(() => {
    const button = eyeRef.current?.querySelector("svg");
    const look = pupilRef.current;
    const pupil = slitRef.current;
    if (!button || !look || !pupil) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { button.classList.add("is-awake"); return; }
    let frame = 0;
    let lastMove = 0;
    let target = { x: 0, y: 0 };
    let current = { x: 0, y: 0 };
    let squeeze = 1;
    let near = 1;
    let nextGlance = 0;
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
      const box = (eyeRef.current ?? button).getBoundingClientRect();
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
  }, [guildId, onPage]);

  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") { setOpen(false); eyeRef.current?.focus(); } };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);

  const context = useCallback((): PageContext => ({ path, title: pageTitle(), recent: recent.current.slice(1) }), [path]);

  if (!guildId || onPage) return null;
  const title = typeof document !== "undefined" ? pageTitle() : "";

  return (
    <div className={`oracle-seer-wrap${open ? " is-open" : ""}`}>
      {open ? (
        <div className="oracle-seer-panel pn" role="dialog" aria-label="Asistentul AI" style={{ "--tc": "#8FD3C8" } as React.CSSProperties} data-testid="eye-panel">
          <div className="oracle-seer-head">
            <div>
              <b>Ochiul Oracolului</b>
              <small>Văd că ești pe: {title || path}</small>
            </div>
            <Link href="/asistent-ai" className="oracle-seer-link" onClick={() => setOpen(false)}>Pagina întreagă</Link>
            <button type="button" className="oracle-seer-close" onClick={() => setOpen(false)} aria-label="Închide asistentul"><X size={16} /></button>
          </div>
          {stale ? (
            <div className="oracle-seer-stale" role="status">
              Am schimbat setări. Pagina arată încă datele vechi.
              <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => window.location.reload()}>Reîncarcă pagina</button>
            </div>
          ) : null}
          <AssistantChat guildId={guildId} examples={EXAMPLES} context={context} compact />
        </div>
      ) : null}
      <button
        ref={eyeRef} type="button" className={`oracle-seer${assistant.thinking ? " is-thinking" : ""}${stale && !open ? " has-news" : ""}`}
        onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-label={open ? "Închide asistentul AI" : "Deschide asistentul AI"}
        title="Asistentul AI" data-testid="assistant-eye"
      >
        <span className="oracle-seer-aura" aria-hidden="true" />
        <svg viewBox="0 0 64 40" aria-hidden="true">
          <defs>
            <radialGradient id="seer-sclera" cx="50%" cy="50%" r="60%">
              <stop offset="0" stopColor="#f6e9d2" />
              <stop offset=".6" stopColor="#e2c9a6" />
              <stop offset="1" stopColor="#8a4a3a" />
            </radialGradient>
            <radialGradient id="seer-iris" cx="50%" cy="50%" r="50%">
              <stop offset="0" stopColor="#fff1b8" />
              <stop offset=".3" stopColor="#ffb21f" />
              <stop offset=".7" stopColor="#d2410c" />
              <stop offset="1" stopColor="#4a0705" />
            </radialGradient>
            <linearGradient id="seer-lid-top" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#120504" />
              <stop offset=".85" stopColor="#3a0f0a" />
              <stop offset="1" stopColor="#6b1d12" />
            </linearGradient>
            <linearGradient id="seer-lid-bottom" x1="0" y1="1" x2="0" y2="0">
              <stop offset="0" stopColor="#120504" />
              <stop offset=".85" stopColor="#3a0f0a" />
              <stop offset="1" stopColor="#6b1d12" />
            </linearGradient>
            <clipPath id="seer-shape"><path d="M2 20 Q32 -6 62 20 Q32 46 2 20 Z" /></clipPath>
          </defs>
          <g clipPath="url(#seer-shape)">
            <rect x="0" y="-4" width="64" height="48" fill="url(#seer-sclera)" />
            <g className="oracle-seer-veins">
              <path d="M2 20 q5 -1 8 -3 q3 -2 6 -1 M8 18.5 q1 -3 4 -4 M2 21 q6 2 9 1 q2 0 4 3 M9 22 q0 3 3 4" />
              <path d="M62 20 q-5 -1 -8 -4 q-2 -2 -6 -1 M55 16.5 q-1 -3 -4 -3 M62 21 q-5 2 -9 1 q-3 0 -5 3 M54 22.5 q1 3 -2 4" />
              <path d="M30 2 q1 4 -1 6 M38 3 q-2 3 0 6 M27 38 q2 -3 1 -6 M37 37 q-1 -3 1 -5" />
            </g>
            <g ref={pupilRef} className="oracle-seer-look">
              <circle cx="32" cy="20" r="12" fill="#2a0303" opacity=".6" />
              <g className="oracle-seer-iris">
                <circle cx="32" cy="20" r="11" fill="url(#seer-iris)" />
                <g className="oracle-seer-fibers">
                  {Array.from({ length: 30 }, (_, index) => {
                    const angle = (index / 30) * Math.PI * 2;
                    const inner = 3.6 + (index % 3) * 0.5;
                    const outer = 9.4 + (index % 4) * 0.4;
                    return <line key={index} x1={32 + Math.cos(angle) * inner} y1={20 + Math.sin(angle) * inner} x2={32 + Math.cos(angle + 0.12) * outer} y2={20 + Math.sin(angle + 0.12) * outer} />;
                  })}
                </g>
                <circle cx="32" cy="20" r="10.6" fill="none" stroke="#1a0302" strokeWidth="1.1" />
              </g>
              <ellipse ref={slitRef} className="oracle-seer-slit" cx="32" cy="20" rx="2.4" ry="8.6" fill="#050101" />
              <ellipse cx="28.2" cy="15.2" rx="2.1" ry="1.5" fill="#fff" opacity=".8" />
              <circle cx="35.5" cy="24.5" r=".8" fill="#fff" opacity=".35" />
            </g>
            <path className="oracle-seer-lid is-top" d="M0 -6 H64 V20 Q32 25 0 20 Z" fill="url(#seer-lid-top)" />
            <path className="oracle-seer-lid is-bottom" d="M0 46 H64 V20 Q32 15 0 20 Z" fill="url(#seer-lid-bottom)" />
          </g>
          <path className="oracle-seer-rim" d="M2 20 Q32 -6 62 20 Q32 46 2 20 Z" />
        </svg>
      </button>
    </div>
  );
}
