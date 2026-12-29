/**
 * AI Voice Assistant (/moderare/voce): setările Oracolului din canalele vocale,
 * informațiile pe care le poate spune, testul și sesiunile (rezumat, transcriere,
 * notițe, semnale) — totul doar pentru staff.
 */
import "./panel.css";
import "./voice-ai.css";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { apiFetchWithMeta, useActiveGuild, useModerationMetadata } from "../../../hooks/use-moderation-api";
import { PageHead, SaveBar } from "./draft";
import { ChannelField, Fields, Fld, IdPicker, Ico, Note, NumField, SectionCard, Spinner, SwitchField, cx, roleOptions } from "./fields";
import {
  STATE_LABEL, VOICES, VOICE_LIMITS, minutesBetween, newKnowledge, voiceProblem,
  type VoiceOverview, type VoiceSessionDetail, type VoiceSettings,
} from "./voice-ai-model";
import { PageReset } from "./reset";

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const when = (iso: string) => new Date(iso).toLocaleString("ro-RO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function VoiceAiPage() {
  const { guildId } = useActiveGuild();
  const { data: metadata } = useModerationMetadata(guildId);
  const [overview, setOverview] = useState<VoiceOverview | null>(null);
  const [draft, setDraft] = useState<VoiceSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<{ tone: "plain" | "bad"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const active = useRef(guildId);
  active.current = guildId;

  const load = useCallback(async () => {
    if (!guildId) return;
    const forGuild = guildId;
    try {
      const { data } = await apiFetchWithMeta<VoiceOverview>(`/guilds/${forGuild}/voice-ai`);
      if (active.current !== forGuild) return;
      setOverview(data); setDraft(data.settings); setError(null);
    } catch (e) {
      if (active.current === forGuild) setError(e instanceof Error ? e.message : "Setările nu au putut fi încărcate.");
    }
  }, [guildId]);
  useEffect(() => { setOverview(null); setDraft(null); setOpen(null); void load(); }, [load]);

  if (!guildId) return <div className="pn"><Note>Alege un server.</Note></div>;
  if (error) return <div className="pn"><Note tone="bad" role="alert">{error}</Note></div>;
  if (!overview || !draft) return <div className="pn"><p className="pn-fh"><Spinner /> Se încarcă…</p></div>;

  const dirty = !same(overview.settings, draft);
  const problem = voiceProblem(draft);
  const set = <K extends keyof VoiceSettings>(key: K, value: VoiceSettings[K]) => { setNote(null); setDraft({ ...draft, [key]: value }); };
  const voiceChannels = (metadata?.channels ?? []).filter((c) => ["2", "13"].includes(String(c.type))).map((c) => ({ id: c.id, name: c.name }));
  const roles = roleOptions(metadata?.roles);

  const save = async () => {
    const forGuild = guildId;
    setSaving(true); setNote(null);
    try {
      const { data } = await apiFetchWithMeta<VoiceOverview>(`/guilds/${forGuild}/voice-ai`, { method: "PUT", body: JSON.stringify(draft) });
      if (active.current !== forGuild) return;
      setOverview(data); setDraft(data.settings); setNote({ tone: "plain", text: "Salvat." });
    } catch (e) {
      setNote({ tone: "bad", text: e instanceof Error ? e.message : "Nu am putut salva." });
    } finally {
      setSaving(false);
    }
  };

  const live = overview.live;
  return (
    <div className="pn va" style={{ "--tc": "#B28CFF" } as React.CSSProperties} data-testid="voice-ai-page">
      <PageHead
        icon={<Ico name="orb" />} guildName="Oracolul" title="AI Voice Assistant"
        lede="Oracolul intră în canalul vocal, transcrie doar pe cine își dă acordul, răspunde pe voce când e chemat cu „Oracole, …” și trimite staff-ului un rezumat la final. Nu dă niciodată sancțiuni."
      />

      <div className={cx("va-live", live ? `is-${live.state}` : "is-idle")} role="status" data-testid="voice-ai-live">
        <span className="va-orb" aria-hidden="true"><i /><i /><i /></span>
        <span>
          {live
            ? <>Sesiunea <b>#{live.id}</b> în <b>#{metadata?.channels?.find((c) => c.id === live.voiceChannelId)?.name ?? live.voiceChannelId}</b> — {live.state === "listening" ? "transcrie acum" : live.state === "paused" ? "pe pauză" : "în canal, nu ascultă"} · {live.consented} de acord · {live.lines} replici</>
            : "Oracolul nu e în niciun canal vocal. Îl chemi cu /voiceai join, apoi /voiceai start."}
        </span>
      </div>
      {!overview.aiAvailable ? <Note tone="warn">Integrarea OpenAI Replit sau cheia OpenAI nu este configurată. Fără ea, Oracolul nu poate transcrie, răspunde sau rezuma.</Note> : null}
      {note ? <Note tone={note.tone} role={note.tone === "bad" ? "alert" : "status"}>{note.text}</Note> : null}

      <div className="va-grid">
        <div className="va-col">
          <SectionCard title="Pornire și canale" small={draft.enabled ? "pornit" : "oprit"}>
            <Fields>
              <SwitchField label="AI Voice Assistant" hint="Oprit, /voiceai join refuză să intre." checked={draft.enabled} onChange={(v) => set("enabled", v)} testId="voice-ai-enabled" />
              <IdPicker label="Canale vocale permise" hint="Gol = oricare canal vocal." kind="channel" options={voiceChannels} selected={draft.voiceChannelIds} max={10} onChange={(v) => set("voiceChannelIds", v)} testId="voice-ai-voice-channels" />
              <ChannelField wide label="Canal text pentru status" hint="Mesajul de informare cu butoanele de acord și răspunsurile scrise. Gol = chat-ul canalului vocal." value={draft.statusChannelId} channels={metadata?.channels} onChange={(v) => set("statusChannelId", v ?? "")} />
              <ChannelField wide label="Canal privat pentru rezumate" hint="Doar staff-ul ar trebui să-l vadă. Obligatoriu." value={draft.summaryChannelId} channels={metadata?.channels} onChange={(v) => set("summaryChannelId", v ?? "")} />
              <ChannelField wide label="Canal privat pentru transcrieri" hint="Pentru transcrierea live. Nu pune niciodată un canal public." value={draft.transcriptChannelId} channels={metadata?.channels} onChange={(v) => set("transcriptChannelId", v ?? "")} />
            </Fields>
          </SectionCard>

          <SectionCard title="Ce face">
            <Fields>
              <SwitchField label="Transcriere" hint="Fără ea, botul doar stă în canal." checked={draft.transcription} onChange={(v) => set("transcription", v)} />
              <SwitchField label="Răspunsuri pe voce" hint="Răspunde când propoziția începe cu numele lui. Răspunsul apare și în scris." checked={draft.voiceReplies} onChange={(v) => set("voiceReplies", v)} />
              <Fld label="Limba">
                <select className="pn-inp" value={draft.language} onChange={(e) => set("language", e.target.value as VoiceSettings["language"])}>
                  <option value="ro">Română</option><option value="en">Engleză</option><option value="auto">Limba vorbitorului</option>
                </select>
              </Fld>
              <Fld label="Vocea Oracolului">
                <select className="pn-inp" value={draft.voice} onChange={(e) => set("voice", e.target.value)}>
                  {VOICES.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                </select>
              </Fld>
              <Fld label="Numele cu care e chemat" hint="Separate prin virgulă, de exemplu: oracole, oracolule.">
                <input className="pn-inp" value={draft.wakeWords.join(", ")} onChange={(e) => set("wakeWords", e.target.value.split(",").map((w) => w.trim()).filter(Boolean).slice(0, 5))} />
              </Fld>
              <SwitchField label="Transcriere live în canalul privat" hint="La 20 de secunde, în canalul de transcrieri." checked={draft.liveTranscript} onChange={(v) => set("liveTranscript", v)} />
              <SwitchField label="Semnal: zgomot / microfon deschis" hint="Zgomot constant fără vorbire, de mai multe ori: apare în raport ca recomandare." checked={draft.noiseDetection} onChange={(v) => set("noiseDetection", v)} />
              <SwitchField label="Semnal: conflict" hint="Rezumatul estimează nivelul de conflict. Doar recomandare, niciodată sancțiune." checked={draft.conflictDetection} onChange={(v) => set("conflictDetection", v)} />
              <NumField label="Durata maximă a sesiunii" value={draft.maxSessionMinutes} onChange={(v) => set("maxSessionMinutes", v ?? 60)} min={VOICE_LIMITS.minutesMin} max={VOICE_LIMITS.minutesMax} unit="minute" />
            </Fields>
          </SectionCard>

          <SectionCard title="Date și confidențialitate">
            <Fields>
              <SwitchField label="Păstrează transcrierile" hint="Oprit: după rezumat, transcrierea se șterge. Pornit: o vede staff-ul aici, până expiră." checked={draft.keepTranscripts} onChange={(v) => set("keepTranscripts", v)} testId="voice-ai-keep" />
              <NumField label="Păstrare" hint="Rezumatele, notițele și (dacă e pornit) transcrierile se șterg singure după atâtea zile." value={draft.retentionDays} onChange={(v) => set("retentionDays", v ?? 14)} min={VOICE_LIMITS.retentionMin} max={VOICE_LIMITS.retentionMax} unit="zile" />
              <IdPicker label="Roluri autorizate" hint="Pe lângă owner și administratori, pot folosi /voiceai." kind="role" options={roles} selected={draft.authorizedRoleIds} max={15} onChange={(v) => set("authorizedRoleIds", v)} testId="voice-ai-roles" />
            </Fields>
            <p className="pn-fh va-privacy">Audio nu se salvează niciodată. Tokenurile, parolele, emailurile și numerele de telefon sau card sunt ascunse din text. Membrii își retrag acordul cu un buton și își șterg datele din baza de date cu <code>/voiceai sterge-datele-mele</code>. Mesajele deja trimise în Discord trebuie șterse de staff.</p>
          </SectionCard>
        </div>

        <div className="va-col">
          <SectionCard title="Ce știe Oracolul" small={`${draft.knowledge.length}/${VOICE_LIMITS.knowledge}`}>
            <p className="pn-fh">Răspunde doar din ce scrii aici, plus lista comenzilor botului. Ce nu știe, spune că nu știe și trimite la staff.</p>
            <ol className="va-know">
              {draft.knowledge.map((k, i) => (
                <li key={k.id}>
                  <div className="va-know-h">
                    <code>{k.id}</code>
                    <input className="pn-inp" aria-label="Titlul informației" placeholder="Titlu, de exemplu: Regulament" value={k.title} maxLength={VOICE_LIMITS.title} onChange={(e) => set("knowledge", draft.knowledge.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} />
                    <button type="button" className="va-icon-btn" aria-label={`Șterge ${k.title || k.id}`} onClick={() => set("knowledge", draft.knowledge.filter((_, j) => j !== i))}><Ico name="trash" /></button>
                  </div>
                  <textarea className="pn-inp" rows={3} aria-label="Textul informației" value={k.text} maxLength={VOICE_LIMITS.text} onChange={(e) => set("knowledge", draft.knowledge.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
                </li>
              ))}
            </ol>
            {draft.knowledge.length < VOICE_LIMITS.knowledge ? (
              <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => set("knowledge", [...draft.knowledge, newKnowledge(draft.knowledge)])}><Ico name="plus" />Adaugă informație</button>
            ) : null}
            <Fld label="Indicații pentru Oracol" hint="Tonul, ce să evite. Nu poate schimba regula de a nu inventa.">
              <textarea className="pn-inp" rows={3} maxLength={VOICE_LIMITS.prompt} value={draft.customPrompt} onChange={(e) => set("customPrompt", e.target.value)} />
            </Fld>
          </SectionCard>

          <TestCard guildId={guildId} disabled={!overview.aiAvailable || dirty} />

          <SectionCard title="Sesiunile" small={`${overview.sessions.length} recente`}>
            {overview.sessions.length === 0 ? <p className="pn-fh">Nicio sesiune încă.</p> : (
              <ul className="va-sessions">
                {overview.sessions.map((s) => (
                  <li key={s.id} className={cx(open === s.id && "is-open")}>
                    <button type="button" className="va-s-row" onClick={() => setOpen(open === s.id ? null : s.id)} aria-expanded={open === s.id}>
                      <b>#{s.id}</b>
                      <span>{when(s.startedAt)} · {minutesBetween(s.startedAt, s.endedAt)} min · {s.participants} de acord</span>
                      <span className={cx("va-tag", `is-${s.state}`)}>{STATE_LABEL[s.state]}</span>
                    </button>
                    {open === s.id ? <SessionDetail guildId={guildId} id={s.id} canDelete={s.state === "ended"} onDeleted={(next) => { setOverview(next); setOpen(null); }} /> : null}
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </div>
      </div>

      <PageReset name="AI Voice Assistant" onReset={(defaults) => { setNote(null); setDraft(defaults.voiceAi); }} />
      <SaveBar changed={dirty ? [{ key: "voice", label: "AI Voice Assistant" }] : []} saving={saving} blocked={Boolean(problem)} onSave={() => void save()} onDiscard={() => { setDraft(overview.settings); setNote(null); }} testId="voice-ai" />
      {dirty && problem ? <Note tone="warn">{problem}</Note> : null}
    </div>
  );
}

function TestCard({ guildId, disabled }: { guildId: string; disabled: boolean }) {
  const [question, setQuestion] = useState("Oracole, care sunt regulile serverului?");
  const [withVoice, setWithVoice] = useState(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ answer: string; audio: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    setBusy(true); setError(null); setResult(null);
    try {
      const { data } = await apiFetchWithMeta<{ answer: string; audioBase64: string | null }>(`/guilds/${guildId}/voice-ai/test`, { method: "POST", body: JSON.stringify({ question: question.replace(/^\s*oracol\w*[,:\s]*/i, "") || question, voice: withVoice }) });
      setResult({ answer: data.answer, audio: data.audioBase64 ? `data:audio/mpeg;base64,${data.audioBase64}` : null });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Oracolul nu a răspuns.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <SectionCard title="Test Assistant">
      <p className="pn-fh">Întreabă-l ca într-un canal vocal. Folosește setările salvate.</p>
      <div className="va-test">
        <input className="pn-inp" value={question} maxLength={300} onChange={(e) => setQuestion(e.target.value)} aria-label="Întrebarea de test" data-testid="voice-ai-test-question" />
        <label className="va-check"><input type="checkbox" checked={withVoice} onChange={(e) => setWithVoice(e.target.checked)} /> și pe voce</label>
        <button type="button" className="pn-btn" disabled={disabled || busy || question.trim().length < 2} onClick={() => void run()} data-testid="voice-ai-test">{busy ? <Spinner /> : <Ico name="orb" />}Întreabă</button>
      </div>
      {disabled ? <p className="pn-fh">Salvează setările și verifică integrarea OpenAI ca să-l poți testa.</p> : null}
      {error ? <Note tone="bad" role="alert">{error}</Note> : null}
      {result ? (
        <div className="va-answer" role="status">
          <span className="va-orb is-small" aria-hidden="true"><i /><i /><i /></span>
          <div><p>{result.answer || "(fără răspuns)"}</p>{result.audio ? <audio controls autoPlay src={result.audio} /> : null}</div>
        </div>
      ) : null}
    </SectionCard>
  );
}

function SessionDetail({ guildId, id, canDelete, onDeleted }: { guildId: string; id: number; canDelete: boolean; onDeleted: (next: VoiceOverview) => void }) {
  const [data, setData] = useState<VoiceSessionDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    void apiFetchWithMeta<VoiceSessionDetail>(`/guilds/${guildId}/voice-ai/sessions/${id}`).then(({ data: d }) => setData(d)).catch((e: unknown) => setError(e instanceof Error ? e.message : "Nu am putut citi sesiunea."));
  }, [guildId, id]);
  const remove = async () => {
    try {
      const { data: next } = await apiFetchWithMeta<VoiceOverview>(`/guilds/${guildId}/voice-ai/sessions/${id}`, { method: "DELETE" });
      onDeleted(next);
    } catch (e) { setError(e instanceof Error ? e.message : "Nu am putut șterge."); }
  };
  if (error) return <Note tone="bad">{error}</Note>;
  if (!data) return <p className="pn-fh"><Spinner /> Se încarcă…</p>;
  const s = data.summary;
  const list = (title: string, items: string[]) => (items.length ? <div><h4>{title}</h4><ul>{items.map((x, i) => <li key={i}>{x}</li>)}</ul></div> : null);
  return (
    <div className="va-detail">
      {s ? (
        <>
          <p className="va-overview">{s.overview || "—"}</p>
          <div className="va-cols">
            {list("Subiecte", s.topics)}
            {list("Decizii", s.decisions)}
            {list("Probleme posibile", s.problems)}
            {list("Acțiuni recomandate", s.actions.map((a) => `${a.who} — ${a.what}`))}
          </div>
          <p className="pn-fh">Conflict (estimare): <b>{s.conflictLevel}</b> · erori de transcriere: {s.transcriptErrors}</p>
        </>
      ) : <p className="pn-fh">Fără rezumat.</p>}
      {data.incidents.length ? list("Semnale (de verificat)", data.incidents.map((i) => `${i.kind} · severitate ${i.severity} — ${i.detail}`)) : null}
      {data.notes.length ? list("Notițele staff-ului", data.notes.map((n) => `${n.authorName}: ${n.text}`)) : null}
      {data.transcript.length ? (
        <details className="va-transcript"><summary>Transcrierea ({data.transcript.length} replici)</summary>
          <ol>{data.transcript.map((l, i) => <li key={i}><time>{new Date(l.at).toLocaleTimeString("ro-RO")}</time> <b>{l.displayName}</b> {l.text}{l.confidence !== null ? <small> {Math.round(l.confidence * 100)}%</small> : null}</li>)}</ol>
        </details>
      ) : <p className="pn-fh">Transcrierea nu s-a păstrat.</p>}
      {canDelete ? (
        confirm
          ? <span className="va-confirm">Ștergi sesiunea cu tot ce ține de ea? <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => setConfirm(false)}>Nu</button><button type="button" className="pn-btn pn-btn-sm va-danger" onClick={() => void remove()}>Da, șterge</button></span>
          : <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => setConfirm(true)}><Ico name="trash" />Șterge sesiunea</button>
      ) : null}
    </div>
  );
}
