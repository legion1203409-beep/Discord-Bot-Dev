/**
 * Asistentul de configurare (/asistent): îi scrii ce vrei („fă un rol de
 * helper care poate da warn și mute”), el face un plan, tu îl citești și apeși
 * „Aplică”. Fără „Aplică” nu se schimbă nimic.
 */
import "./panel.css";
import "./assistant.css";
import React, { useState } from "react";
import { Link } from "wouter";
import { apiFetchWithMeta, useActiveGuild } from "../../../hooks/use-moderation-api";
import { Ico, Note, Spinner } from "./fields";

type Plan = {
  summary: string;
  newRoles: { key: string; name: string; color: number | null }[];
  grants: { role: string; commands: string[] }[];
  staffRoles: string[];
  ranks: { role: string; name: string; position: "bottom" | "top" }[];
};
type Applied = { createdRoles: Record<string, string>; notes: string[] };

const EXAMPLES = [
  "Fă un rol Helper care poate da warn, mute și unmute, și pune-l la baza scării de grade.",
  "Moderatorul să poată da și kick, slowmode și lock.",
  "Adaugă un grad Senior Moderator peste Moderator, cu ban, care cere 300 de mesaje sau 10 ore pe voice pe săptămână.",
];

export function AssistantPage() {
  const { guildId } = useActiveGuild();
  const [request, setRequest] = useState("");
  const [plan, setPlan] = useState<Plan | null>(null);
  const [lines, setLines] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [thinking, setThinking] = useState(false);
  const [applying, setApplying] = useState(false);
  const [applied, setApplied] = useState<Applied | null>(null);

  const ask = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (!guildId || request.trim().length < 3) return;
    setThinking(true); setError(""); setPlan(null); setApplied(null);
    try {
      const { data } = await apiFetchWithMeta<{ plan: Plan; lines: string[] }>(`/guilds/${guildId}/assistant/plan`, {
        method: "POST", body: JSON.stringify({ request: request.trim() }),
      });
      setPlan(data.plan); setLines(data.lines);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Asistentul n-a putut face un plan.");
    } finally {
      setThinking(false);
    }
  };
  const apply = async () => {
    if (!plan || !guildId) return;
    setApplying(true); setError("");
    try {
      const { data } = await apiFetchWithMeta<Applied>(`/guilds/${guildId}/assistant/apply`, { method: "POST", body: JSON.stringify({ plan }) });
      setApplied(data); setPlan(null);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Planul nu a putut fi aplicat.");
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="pn as" data-testid="assistant-page" style={{ "--tc": "#8FD3C8" } as React.CSSProperties}>
      <header className="as-head">
        <h1>Asistentul de configurare</h1>
        <p>Spune-i ce vrei să setezi. Îți arată planul înainte să facă ceva, iar tu decizi dacă îl aplici.</p>
      </header>

      <form className="as-ask" onSubmit={(event) => void ask(event)}>
        <label htmlFor="as-request" className="as-label">Ce vrei să configurez?</label>
        <textarea
          id="as-request" className="pn-inp as-input" rows={3} maxLength={1500} value={request}
          placeholder="De ex.: fă un rol Helper care poate da warn și mute, și pune-l în scara de grade"
          onChange={(event) => setRequest(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) void ask(); }}
          data-testid="assistant-input"
        />
        <div className="as-row">
          <div className="as-examples">
            {EXAMPLES.map((example) => (
              <button key={example} type="button" className="as-chip" onClick={() => setRequest(example)}>{example}</button>
            ))}
          </div>
          <button type="submit" className="pn-btn" disabled={thinking || request.trim().length < 3} data-testid="assistant-ask">
            {thinking ? <Spinner /> : <Ico name="bot" />}{thinking ? "Mă gândesc…" : "Fă planul"}
          </button>
        </div>
      </form>

      {error ? <Note tone="bad" role="alert">{error}</Note> : null}

      {plan ? (
        <section className="as-plan" aria-labelledby="as-plan-title" data-testid="assistant-plan">
          <h2 id="as-plan-title">Planul</h2>
          {plan.summary ? <p className="as-summary">{plan.summary}</p> : null}
          <ol className="as-steps">{lines.map((line) => <li key={line}>{line}</li>)}</ol>
          <p className="as-safe">Nu dau permisiuni Discord, nu șterg nimic. Rolurile noi apar fără nicio permisiune; comenzile le pot folosi doar prin bot.</p>
          <div className="as-actions">
            <button type="button" className="pn-btn" onClick={() => void apply()} disabled={applying} data-testid="assistant-apply">
              {applying ? <Spinner /> : <Ico name="check" />}Aplică
            </button>
            <button type="button" className="pn-btn-ghost" onClick={() => setPlan(null)} disabled={applying}>Renunță</button>
            <button type="button" className="pn-btn-ghost" onClick={() => void ask()} disabled={applying || thinking}><Ico name="refresh" />Alt plan</button>
          </div>
        </section>
      ) : null}

      {applied ? (
        <section className="as-plan is-done" data-testid="assistant-done" role="status">
          <h2>Gata, l-am aplicat</h2>
          {Object.keys(applied.createdRoles).length ? <p>Rolurile sunt pe server. Pune-le oamenilor din Discord.</p> : null}
          {applied.notes.map((note) => <p key={note} className="as-summary">{note}</p>)}
          <div className="as-actions">
            <Link href="/sanctiuni/comenzi" className="pn-btn-ghost">Vezi comenzile staffului</Link>
            <Link href="/activitate-staff" className="pn-btn-ghost">Vezi scara de grade</Link>
          </div>
        </section>
      ) : null}
    </div>
  );
}
