/** Conversația cu asistentul AI: folosită de pagina lui și de ochiul plutitor. */
import React, { useEffect, useRef, useState } from "react";
import { Ico, Note, Spinner, cx } from "./fields";
import { resetAssistant, sendToAssistant, undoAssistantRun, useAssistant, type AssistantRun, type PageContext } from "./assistant-store";

export function RunBox({ run, onUndo, busy }: { run: AssistantRun; onUndo: (id: string) => void; busy: boolean }) {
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

export function AssistantChat({ guildId, examples, context, compact = false, onUndone }: {
  guildId: string | null | undefined; examples: string[]; context?: () => PageContext; compact?: boolean; onUndone?: () => void;
}) {
  const assistant = useAssistant(guildId);
  const [input, setInput] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => { endRef.current?.scrollIntoView?.({ block: "end", behavior: "smooth" }); }, [assistant.chat.length, assistant.thinking]);

  const send = async (text?: string) => {
    const content = (text ?? input).trim();
    if (content.length < 2) return;
    setInput("");
    const ok = await sendToAssistant(content, context?.());
    if (!ok) setInput(content);
  };
  const undo = async (id: string) => { if (await undoAssistantRun(id)) onUndone?.(); };

  return (
    <div className={cx("as-wrap", compact && "is-compact")}>
      <section className="as-chat" aria-label="Conversația cu asistentul" aria-live="polite">
        {!assistant.chat.length ? (
          <div className="as-empty">
            <p>{compact ? "Văd pe ce pagină ești. Spune-mi ce să setez, de exemplu:" : "Încearcă de exemplu:"}</p>
            <div className="as-examples">
              {examples.map((example) => <button key={example} type="button" className="as-chip" onClick={() => void send(example)} disabled={assistant.thinking}>{example}</button>)}
            </div>
          </div>
        ) : null}
        {assistant.chat.map((item, index) => (
          <div key={index} className={cx("as-msg", `is-${item.role}`)}>
            <div className="as-bubble">{item.content}</div>
            {item.run ? <RunBox run={item.run} onUndo={(id) => void undo(id)} busy={assistant.undoing === item.run.id} /> : null}
          </div>
        ))}
        {assistant.thinking ? <div className="as-msg is-assistant"><div className="as-bubble as-thinking"><Spinner />Lucrez la asta… poate dura un minut.</div></div> : null}
        <div ref={endRef} />
      </section>
      {assistant.error ? <Note tone="bad" role="alert">{assistant.error}</Note> : null}
      <form className="as-ask" onSubmit={(event) => { event.preventDefault(); void send(); }}>
        <label htmlFor={compact ? "as-request-eye" : "as-request"} className="sr-only">Mesaj pentru asistent</label>
        <textarea
          id={compact ? "as-request-eye" : "as-request"} className="pn-inp as-input" rows={2} maxLength={4000} value={input}
          placeholder={compact ? "Ce să setez?" : "Scrie ce vrei să setez… (Enter trimite, Shift+Enter rând nou)"}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void send(); } }}
          data-testid={compact ? "eye-input" : "assistant-input"}
        />
        <div className="as-row">
          {assistant.chat.length ? <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={resetAssistant} disabled={assistant.thinking}>Conversație nouă</button> : <span />}
          <button type="submit" className="pn-btn pn-btn-sm" disabled={assistant.thinking || input.trim().length < 2} data-testid={compact ? "eye-send" : "assistant-send"}>
            {assistant.thinking ? <Spinner /> : <Ico name="send" />}Trimite
          </button>
        </div>
      </form>
    </div>
  );
}
