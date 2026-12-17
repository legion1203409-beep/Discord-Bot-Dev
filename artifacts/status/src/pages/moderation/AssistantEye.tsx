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

  // Pupila urmărește mouse-ul (nu și pentru cei care au cerut mai puțină mișcare).
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const move = (event: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const box = eyeRef.current?.getBoundingClientRect();
        if (!box || !pupilRef.current) return;
        const dx = event.clientX - (box.left + box.width / 2);
        const dy = event.clientY - (box.top + box.height / 2);
        const distance = Math.hypot(dx, dy) || 1;
        const reach = Math.min(1, distance / 260);
        pupilRef.current.style.transform = `translate(${(dx / distance) * 7 * reach}px, ${(dy / distance) * 4.5 * reach}px)`;
      });
    };
    window.addEventListener("pointermove", move, { passive: true });
    return () => { window.removeEventListener("pointermove", move); cancelAnimationFrame(frame); };
  }, []);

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
        <svg viewBox="0 0 64 40" aria-hidden="true">
          <defs>
            <radialGradient id="eye-iris" cx="50%" cy="45%" r="55%">
              <stop offset="0" stopColor="#ffe2a3" />
              <stop offset=".45" stopColor="#f0a03c" />
              <stop offset="1" stopColor="#8a3a10" />
            </radialGradient>
            <clipPath id="eye-shape"><path d="M3 20 Q32 -4 61 20 Q32 44 3 20 Z" /></clipPath>
          </defs>
          <path className="oracle-seer-white" d="M3 20 Q32 -4 61 20 Q32 44 3 20 Z" />
          <g clipPath="url(#eye-shape)">
            <g ref={pupilRef} className="oracle-seer-look">
              <circle cx="32" cy="20" r="11" fill="url(#eye-iris)" />
              <ellipse cx="32" cy="20" rx="3.2" ry="8" fill="#140a05" />
              <circle cx="28.5" cy="15.5" r="2.2" fill="#fff" opacity=".85" />
            </g>
            <rect className="oracle-seer-lid" x="0" y="-2" width="64" height="44" />
          </g>
          <path className="oracle-seer-rim" d="M3 20 Q32 -4 61 20 Q32 44 3 20 Z" />
        </svg>
      </button>
    </div>
  );
}
