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
import { SeerEye } from "./SeerEye";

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
        ref={eyeRef} type="button" className={`oracle-seer seer-host${assistant.thinking ? " is-thinking" : ""}${stale && !open ? " has-news" : ""}`}
        onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-label={open ? "Închide asistentul AI" : "Deschide asistentul AI"}
        title="Asistentul AI" data-testid="assistant-eye"
      >
        <span className="seer-aura" aria-hidden="true" />
        <SeerEye thinking={assistant.thinking} focused={open} />
      </button>
    </div>
  );
}
