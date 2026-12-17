/**
 * Asistentul AI de configurare (/asistent-ai): vorbești cu el ca pe chat, el
 * schimbă singur setările și scrie sub răspuns ce a schimbat. Orice rundă se
 * poate anula cu un click.
 */
import "./panel.css";
import "./assistant.css";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { apiFetchWithMeta, useActiveGuild } from "../../../hooks/use-moderation-api";
import { Ico, Note, Spinner, cx } from "./fields";

type Run = { id: string; request: string; reply: string; lines: string[]; createdRoles: { id: string; name: string }[]; createdAt: string; undoneAt: string | null; undoNotes: string[] };
type Bubble = { role: "user" | "assistant"; content: string; run?: Run | null };

const EXAMPLES = [
  "Fă un rol Helper care poate da warn, mute și unmute, și pune-l la baza scării de grade.",
  "Pornește activitatea staffului, cu propunerile pe #staff.",
  "Pornește anti-spam și anti-flood cu setări potrivite pentru un server de 500 de membri.",
];

function RunBox({ run, onUndo, busy }: { run: Run; onUndo: (id: string) => void; busy: boolean }) {
  return (
    <div className={cx("as-run", run.undoneAt && "is-undone")} data-testid={`assistant-run-${run.id}`}>
      <div className="as-run-head">
        <b>{run.undoneAt ? "Anulat" : `Am schimbat ${run.lines.length} ${run.lines.length === 1 ? "lucru" : "lucruri"}`}</b>
        {!run.undoneAt ? (
          <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => onUndo(run.id)} disabled={busy} data-testid={`assistant-undo-${run.id}`}>
            {busy ? <Spinner /> : <Ico name="refresh" />}Anulează
          </button>
        ) : null}
      </div>
      <ul>{run.lines.map((line, index) => <li key={index}>{line}</li>)}</ul>
      {run.undoNotes.length ? <ul className="as-run-notes">{run.undoNotes.map((note) => <li key={note}>{note}</li>)}</ul> : null}
    </div>
  );
}

export function AssistantPage() {
  const { guildId } = useActiveGuild();
  const [chat, setChat] = useState<Bubble[]>([]);
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const [undoing, setUndoing] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [history, setHistory] = useState<Run[]>([]);
  const endRef = useRef<HTMLDivElement>(null);

  const loadHistory = useCallback(async () => {
    if (!guildId) return;
    try {
      const { data } = await apiFetchWithMeta<{ runs: Run[] }>(`/guilds/${guildId}/assistant/runs`);
      setHistory(data.runs);
    } catch { /* istoricul e doar un bonus */ }
  }, [guildId]);
  useEffect(() => { void loadHistory(); }, [loadHistory]);
  useEffect(() => { endRef.current?.scrollIntoView?.({ block: "end", behavior: "smooth" }); }, [chat, thinking]);

  const send = async (text?: string) => {
    const content = (text ?? input).trim();
    if (!guildId || content.length < 2 || thinking) return;
    const next: Bubble[] = [...chat, { role: "user", content }];
    setChat(next); setInput(""); setThinking(true); setError("");
    try {
      const { data } = await apiFetchWithMeta<{ reply: string; run: Run | null }>(`/guilds/${guildId}/assistant/chat`, {
        method: "POST", body: JSON.stringify({ messages: next.slice(-16).map(({ role, content: body }) => ({ role, content: body })) }),
      });
      setChat([...next, { role: "assistant", content: data.reply, run: data.run }]);
      if (data.run) void loadHistory();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Asistentul n-a răspuns.");
      setChat(chat); setInput(content);
    } finally {
      setThinking(false);
    }
  };
  const undo = async (id: string) => {
    setUndoing(id); setError("");
    try {
      const { data } = await apiFetchWithMeta<{ run: Run }>(`/guilds/${guildId}/assistant/runs/${id}/undo`, { method: "POST", body: "{}" });
      setChat((items) => items.map((item) => (item.run?.id === id ? { ...item, run: data.run } : item)));
      void loadHistory();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Nu am putut anula.");
    } finally {
      setUndoing(null);
    }
  };

  const inChat = new Set(chat.map((item) => item.run?.id).filter(Boolean));
  const older = history.filter((run) => !inChat.has(run.id));

  return (
    <div className="pn as" data-testid="assistant-page" style={{ "--tc": "#8FD3C8" } as React.CSSProperties}>
      <header className="as-head">
        <h1>Asistentul de configurare</h1>
        <p>Spune-i ce vrei, ca pe chat. Schimbă singur setările și îți scrie ce a făcut; orice poți anula. Nu umblă la accesul în panou, nu dă permisiuni Discord și nu șterge nimic.</p>
      </header>

      <section className="as-chat" aria-label="Conversația cu asistentul" aria-live="polite">
        {!chat.length ? (
          <div className="as-empty">
            <p>Încearcă de exemplu:</p>
            <div className="as-examples">
              {EXAMPLES.map((example) => <button key={example} type="button" className="as-chip" onClick={() => void send(example)} disabled={thinking}>{example}</button>)}
            </div>
          </div>
        ) : null}
        {chat.map((item, index) => (
          <div key={index} className={cx("as-msg", `is-${item.role}`)}>
            <div className="as-bubble">{item.content}</div>
            {item.run ? <RunBox run={item.run} onUndo={(id) => void undo(id)} busy={undoing === item.run.id} /> : null}
          </div>
        ))}
        {thinking ? <div className="as-msg is-assistant"><div className="as-bubble as-thinking"><Spinner />Lucrez la asta… poate dura un minut.</div></div> : null}
        <div ref={endRef} />
      </section>

      {error ? <Note tone="bad" role="alert">{error}</Note> : null}

      <form className="as-ask" onSubmit={(event) => { event.preventDefault(); void send(); }}>
        <label htmlFor="as-request" className="sr-only">Mesaj pentru asistent</label>
        <textarea
          id="as-request" className="pn-inp as-input" rows={2} maxLength={4000} value={input}
          placeholder="Scrie ce vrei să setez… (Enter trimite, Shift+Enter rând nou)"
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void send(); } }}
          data-testid="assistant-input"
        />
        <div className="as-row">
          {chat.length ? <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => setChat([])} disabled={thinking}>Conversație nouă</button> : <span />}
          <button type="submit" className="pn-btn" disabled={thinking || input.trim().length < 2} data-testid="assistant-send">
            {thinking ? <Spinner /> : <Ico name="send" />}Trimite
          </button>
        </div>
      </form>

      {older.length ? (
        <details className="as-history">
          <summary>Ce a mai schimbat asistentul ({older.length})</summary>
          {older.map((run) => (
            <div key={run.id} className="as-old">
              <p className="as-old-req">„{run.request}” <small>{new Date(run.createdAt).toLocaleString("ro-RO")}</small></p>
              <RunBox run={run} onUndo={(id) => void undo(id)} busy={undoing === run.id} />
            </div>
          ))}
        </details>
      ) : null}
    </div>
  );
}
