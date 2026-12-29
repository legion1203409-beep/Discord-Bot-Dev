/**
 * Pagina „Răspunsuri cu AI”: canalele pe care botul răspunde la întrebări, ce
 * știe în plus față de regulament, o probă pe loc și întrebările ratate.
 */
import "./panel.css";
import "./suggestions.css";
import React, { useEffect, useRef, useState } from "react";
import { apiFetchWithMeta, useActiveGuild } from "../../../hooks/use-moderation-api";
import { PanelContext, usePanel } from "./context";
import { PageHead, PanelState, SaveBar, useConfigDraft } from "./draft";
import { ChannelField, Fields, Fld, Ico, IdPicker, Note, SectionCard, Spinner, SwitchField } from "./fields";
import { PageReset } from "./reset";

const SECTIONS = [{ key: "serverAnswers", label: "Răspunsuri cu AI" }] as const;
const MAX_NOTES = 6_000;
type Settings = { enabled?: boolean; channelIds?: string[]; notes?: string; helpChannelId?: string | null };
type Missed = { id: string; question: string; at: string };
type Verdict = { about: "server" | "other"; answer: string | null };

export function answersProblem(settings: Settings | undefined): string {
  if (settings?.enabled && !settings.channelIds?.length) return "Alege cel puțin un canal pe care să răspundă botul.";
  if ((settings?.notes?.length ?? 0) > MAX_NOTES) return `Notițele pot avea cel mult ${MAX_NOTES} de caractere.`;
  return "";
}

/** Pune întrebarea la finalul notițelor, gata de completat. */
export function withQuestion(notes: string, question: string): string {
  return `${notes.trimEnd()}${notes.trim() ? "\n\n" : ""}Întrebare: ${question}\nRăspuns: `;
}

function Module({ guildId }: { guildId: string }) {
  const { config, set, channels } = usePanel();
  const settings: Settings = config?.serverAnswers ?? {};
  const notes = settings.notes ?? "";
  const notesRef = useRef<HTMLTextAreaElement>(null);
  const [question, setQuestion] = useState("");
  const [trying, setTrying] = useState(false);
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [problem, setProblem] = useState("");
  const [missed, setMissed] = useState<Missed[]>([]);
  const base = `/guilds/${guildId}/server-answers`;
  useEffect(() => {
    const controller = new AbortController();
    setMissed([]); setVerdict(null); setProblem("");
    apiFetchWithMeta<{ missed: Missed[] }>(`${base}/missed`, { signal: controller.signal }).then(({ data }) => setMissed(data.missed)).catch(() => undefined);
    return () => controller.abort();
  }, [base]);
  const ask = async (event: React.FormEvent) => {
    event.preventDefault();
    setTrying(true); setVerdict(null); setProblem("");
    try {
      setVerdict((await apiFetchWithMeta<Verdict>(`${base}/try`, { method: "POST", body: JSON.stringify({ question: question.trim(), notes, channelId: settings.channelIds?.[0] ?? null }) })).data);
    } catch (error) { setProblem(error instanceof Error ? error.message : "Proba nu a mers."); } finally { setTrying(false); }
  };
  const drop = async (item: Missed) => {
    try { setMissed((await apiFetchWithMeta<{ missed: Missed[] }>(`${base}/missed/${item.id}`, { method: "DELETE" })).data.missed); }
    catch (error) { setProblem(error instanceof Error ? error.message : "Întrebarea nu s-a putut scoate."); }
  };
  const write = (text: string) => {
    set(["serverAnswers", "notes"], withQuestion(notes, text));
    window.setTimeout(() => { const area = notesRef.current; if (area) { area.focus(); area.setSelectionRange(area.value.length, area.value.length); area.scrollTop = area.scrollHeight; } }, 0);
  };
  return (
    <>
      <SectionCard title="Unde răspunde" testId="answers-main">
        <Fields>
          <SwitchField
            label="Răspunsurile pornite" testId="answers-enabled" hint="Când cineva întreabă ceva despre server, botul răspunde singur. Dacă oamenii vorbesc între ei, tace."
            checked={Boolean(settings.enabled)} onChange={(next) => set(["serverAnswers", "enabled"], next)}
          />
          <IdPicker
            label="Canalele pe care răspunde" kind="channel" testId="answers-channels" options={(channels ?? []).map((channel) => ({ id: channel.id, name: channel.name }))}
            hint="Doar aici. Poți pune și ID-ul unei categorii." selected={settings.channelIds ?? []} max={50} onChange={(next) => set(["serverAnswers", "channelIds"], next)}
          />
          <ChannelField
            label="Unde îi trimite când nu știe" hint="De obicei canalul de tichete. Dacă îl lași gol, botul tace când nu știe."
            value={settings.helpChannelId ?? null} channels={channels} onChange={(next) => set(["serverAnswers", "helpChannelId"], next)}
          />
        </Fields>
      </SectionCard>
      <SectionCard title="Ce știe botul" testId="answers-notes-card">
        <Note tone="plain">Citește singur regulamentul postat de bot, categoriile de tichete și lista canalelor. Aici scrii restul: cum se intră în staff, ce condiții are un parteneriat, când sunt evenimentele.</Note>
        <Fields>
          <Fld wide label="Notițele tale" hint={`Scrie doar lucruri pe care le poate afla oricine. ${notes.length} / ${MAX_NOTES}`}>
            <textarea
              ref={notesRef} className="pn-inp" rows={10} maxLength={MAX_NOTES} value={notes} aria-label="Ce știe botul despre server" data-testid="answers-notes"
              placeholder={"Întrebare: Cum intru în staff?\nRăspuns: Deschizi un tichet la Aplicații. Trebuie să ai nivelul 10 și tag-ul serverului."}
              onChange={(event) => set(["serverAnswers", "notes"], event.target.value)}
            />
          </Fld>
        </Fields>
      </SectionCard>
      <SectionCard title="Încearcă-l" small="nu trimite nimic pe Discord" testId="answers-try-card">
        <form className="an-try" onSubmit={(event) => void ask(event)}>
          <input className="pn-inp" maxLength={700} value={question} placeholder="Cum intru în staff?" aria-label="Întrebarea de probă" data-testid="answers-question" onChange={(event) => setQuestion(event.target.value)} />
          <button type="submit" className="pn-btn pn-btn-sm" data-testid="answers-ask" disabled={trying || question.trim().length < 3}>{trying ? <Spinner /> : <Ico name="message" />}{trying ? "Caută…" : "Întreabă"}</button>
        </form>
        <div aria-live="polite">
          {problem ? <Note tone="bad">{problem}</Note> : null}
          {verdict?.answer ? (
            <figure className="sg-pv" data-testid="answers-reply">
              <div className="sg-pv-embed"><p className="sg-pv-author">Oracolul răspunde</p><p className="sg-pv-body">{verdict.answer}</p><p className="sg-pv-foot">Răspuns automat, cu AI. Ultimul cuvânt îl are staff-ul.</p></div>
            </figure>
          ) : verdict ? (
            <Note tone="warn" testId="answers-unknown">
              {verdict.about === "other" ? "Asta nu pare o întrebare despre server, deci botul nu s-ar băga." : <>Nu știe răspunsul. <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => write(question.trim())}>Scrie-l în notițe</button></>}
            </Note>
          ) : null}
        </div>
      </SectionCard>
      <SectionCard title="Întrebări fără răspuns" small={missed.length ? String(missed.length) : undefined} testId="answers-missed">
        {missed.length ? (
          <ul className="an-missed">
            {missed.map((item) => (
              <li key={item.id}>
                <span>{item.question}</span>
                <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => write(item.question)}>Scrie răspunsul</button>
                <button type="button" className="pn-btn-ghost pn-btn-sm" aria-label={`Scoate din listă: ${item.question}`} onClick={() => void drop(item)}><Ico name="x" />Scoate</button>
              </li>
            ))}
          </ul>
        ) : <Note tone="plain">Aici apar întrebările la care botul n-a știut ce să zică, fără numele celui care a întrebat.</Note>}
      </SectionCard>
    </>
  );
}

export function AnswersPage() {
  const draft = useConfigDraft({ sections: SECTIONS, validate: (value) => answersProblem(value?.serverAnswers) || null });
  const { guildId } = useActiveGuild();
  const { api, config } = draft;
  if (draft.status !== "ready" || !api || !config || !guildId) {
    return <PanelState status={draft.status === "ready" ? "loading" : draft.status} error={draft.error} onRetry={() => void draft.refetch()} loadingText="Se încarcă răspunsurile…" />;
  }
  return (
    <PanelContext.Provider value={api}>
      <div className="pn" data-testid="answers-page" style={{ "--tc": "#B98CFF" } as React.CSSProperties}>
        <PageHead
          icon={<Ico name="message" />} guildName={draft.guildName} title="Răspunsuri cu AI"
          lede={config.serverAnswers?.enabled ? "Pornite: botul răspunde la întrebările despre server." : "Oprite. Alege canalele, scrie ce trebuie să știe botul și pornește-le."}
        />
        <Module key={guildId} guildId={guildId} />
        <PageReset name="Răspunsuri cu AI" api={api} source="config" paths={["serverAnswers"]} />
        <SaveBar changed={draft.changed} saving={draft.saving} onSave={() => void draft.save()} onDiscard={draft.discard} testId="answers" />
      </div>
    </PanelContext.Provider>
  );
}
