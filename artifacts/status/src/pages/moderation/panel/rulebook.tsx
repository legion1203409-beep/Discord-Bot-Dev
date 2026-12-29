/**
 * Regulamentul: capitole scrise aici (sau citite din canal), postate de bot
 * câte un mesaj, fiecare cu sala lui 3D. Salvarea și postarea sunt separate:
 * nimic nu ajunge pe Discord fără „Da, postează”.
 */
import "./panel.css";
import "./rulebook.css";
import React, { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { apiFetchWithMeta, useActiveGuild, useModerationMetadata } from "../../../hooks/use-moderation-api";
import { PageHead } from "./draft";
import { ChannelField, Fields, Fld, Ico, Note, NoteRow, SectionCard, Seg, Spinner, SwitchField, roleOptions } from "./fields";
import { useReportUnsaved } from "./unsaved";
import { deepEqual } from "./model";
import { SCROLL_THEMES, hallColor, type ScrollTheme } from "./card-theme-model";
import { DiscordPanel } from "./discord-panel";
import { PENALTY_EMOJI, PENALTY_NAMES, roman, rulePages, type PenaltyAction, type RuleChapter as Chapter, type RulePenalties as Penalties } from "./rulebook-text";
import { PageReset } from "./reset";

type Accept = { enabled: boolean; roleId: string };
type Draft = { accept: Accept; style: "text" | "scroll"; channelId: string; chapters: Chapter[]; penalties: Penalties };
type Book = Draft & { theme: ScrollTheme; accepted?: number | null; posted: { channelId: string; messageIds: string[] } | null };
const EMPTY: Draft = { accept: { enabled: false, roleId: "" }, style: "scroll", channelId: "", chapters: [], penalties: { enabled: false, steps: [], note: "" } };
const MAX_CHAPTERS = 15;
const draftOf = (book: Draft): Draft => ({ accept: book.accept, style: book.style, channelId: book.channelId, chapters: book.chapters, penalties: book.penalties });

const cleanRules = (rules: string[]) => rules.map((rule) => rule.trim()).filter(Boolean);
/** Ce se trimite: fără rânduri goale. */
export const cleanDraft = (draft: Draft): Draft => ({ ...draft, penalties: { ...draft.penalties, note: draft.penalties.note.trim(), steps: draft.penalties.steps.map((step) => ({ ...step, when: step.when.trim(), detail: step.detail.trim() })) }, chapters: draft.chapters.map((chapter) => ({ title: chapter.title.trim(), rules: cleanRules(chapter.rules), sanction: chapter.sanction.trim() })) });

export function rulebookProblem(draft: Draft): string | null {
  for (const [index, chapter] of cleanDraft(draft).chapters.entries()) {
    const name = `Capitolul ${roman(index + 1)}`;
    if (!chapter.title) return `${name} are nevoie de un titlu.`;
    if (chapter.rules.length > 25) return `${name} are peste 25 de reguli. Împarte-l în două.`;
    if (chapter.rules.some((rule) => rule.length > 600)) return `${name} are o regulă de peste 600 de caractere.`;
    if (chapter.rules.join("").length + chapter.sanction.length > 3_600) return `${name} e prea lung pentru un mesaj Discord. Împarte-l în două.`;
  }
  if (cleanDraft(draft).penalties.steps.some((step) => !step.when)) return "La „Ce primești dacă încalci”, fiecare treaptă spune când se aplică.";
  return null;
}

function ChapterCard({ chapter, index, count, onChange, onMove, onRemove }: {
  chapter: Chapter; index: number; count: number; onChange: (change: Partial<Chapter>) => void; onMove: (step: -1 | 1) => void; onRemove: () => void;
}) {
  const number = roman(index + 1);
  return (
    <div className="rb-chapter" data-testid={`rulebook-chapter-${index}`}>
      <div className="rb-chapter-head">
        <span className="rb-seal" aria-hidden="true">{number}</span>
        <input className="pn-inp" value={chapter.title} maxLength={60} placeholder="Titlul capitolului" aria-label={`Titlul capitolului ${number}`} onChange={(event) => onChange({ title: event.target.value })} />
        <div className="rb-tools">
          <button type="button" className="pn-btn-ghost pn-btn-sm" disabled={index === 0} onClick={() => onMove(-1)} aria-label={`Mută capitolul ${number} mai sus`}>↑</button>
          <button type="button" className="pn-btn-ghost pn-btn-sm" disabled={index === count - 1} onClick={() => onMove(1)} aria-label={`Mută capitolul ${number} mai jos`}>↓</button>
          <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={onRemove} aria-label={`Șterge capitolul ${number}`}>Șterge</button>
        </div>
      </div>
      <label className="rb-lbl">Regulile, câte una pe rând
        <textarea className="pn-inp" rows={Math.min(12, Math.max(4, chapter.rules.length + 1))} value={chapter.rules.join("\n")} aria-label={`Regulile capitolului ${number}`} onChange={(event) => onChange({ rules: event.target.value.split("\n") })} />
      </label>
      <label className="rb-lbl">Sancțiunea
        <input className="pn-inp" value={chapter.sanction} maxLength={300} placeholder="De ex. avertisment, apoi mute o oră" aria-label={`Sancțiunea capitolului ${number}`} onChange={(event) => onChange({ sanction: event.target.value })} />
      </label>
    </div>
  );
}

function PenaltiesCard({ value, onChange, onRefresh, busy }: { value: Penalties; onChange: (next: Penalties) => void; onRefresh: () => void; busy: boolean }) {
  const step = (index: number, change: Partial<Penalties["steps"][number]>) => onChange({ ...value, steps: value.steps.map((item, at) => at === index ? { ...item, ...change } : item) });
  return (
    <SectionCard title="Ce primești dacă încalci" testId="rulebook-penalties">
      <Fields>
        <SwitchField label="Arată pedepsele la final" checked={value.enabled} testId="rulebook-penalties-on" hint="Ultimul mesaj din regulament: ce primești la fiecare abatere."
          onChange={(enabled) => onChange({ ...value, enabled })} />
        {value.enabled ? (
          <>
            <Fld wide label="Treptele" hint="Aici schimbi doar textul. Ce face botul cu adevărat se schimbă la Sancțiuni → Escaladare.">
              <div className="rb-steps">
                {value.steps.map((item, index) => (
                  <div className="rb-step" key={index}>
                    <input className="pn-inp" maxLength={40} value={item.when} placeholder="Prima abatere" aria-label={`Când se aplică treapta ${index + 1}`} onChange={(event) => step(index, { when: event.target.value })} />
                    <select className="pn-inp" value={item.action} aria-label={`Pedeapsa treptei ${index + 1}`} onChange={(event) => step(index, { action: event.target.value as PenaltyAction })}>
                      {(Object.keys(PENALTY_NAMES) as PenaltyAction[]).map((action) => <option key={action} value={action}>{PENALTY_EMOJI[action]} {PENALTY_NAMES[action]}</option>)}
                    </select>
                    <input className="pn-inp" maxLength={40} value={item.detail} placeholder="de ex. o oră" aria-label={`Detaliul treptei ${index + 1}`} onChange={(event) => step(index, { detail: event.target.value })} />
                    <button type="button" className="pn-btn-ghost pn-btn-sm" aria-label={`Șterge treapta ${index + 1}`} onClick={() => onChange({ ...value, steps: value.steps.filter((_, at) => at !== index) })}>Șterge</button>
                  </div>
                ))}
                <div className="rb-tools">
                  <button type="button" className="pn-btn-ghost pn-btn-sm" disabled={value.steps.length >= 5} onClick={() => onChange({ ...value, steps: [...value.steps, { when: "", action: "warn", detail: "" }] })}><Ico name="plus" />Adaugă o treaptă</button>
                  <button type="button" className="pn-btn-ghost pn-btn-sm" data-testid="rulebook-penalties-sync" disabled={busy} onClick={onRefresh}><Ico name="refresh" />Ia-le din setările botului</button>
                </div>
              </div>
            </Fld>
            <Fld wide label="Textul de sub trepte" hint="De ex. când se șterg abaterile și unde contești.">
              <textarea className="pn-inp" rows={4} maxLength={1_000} value={value.note} aria-label="Textul de sub trepte" onChange={(event) => onChange({ ...value, note: event.target.value })} />
            </Fld>
          </>
        ) : null}
      </Fields>
    </SectionCard>
  );
}

export function RulebookPage() {
  const { guildId } = useActiveGuild();
  const { data: metadata } = useModerationMetadata(guildId);
  const [saved, setSaved] = useState<Book | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [busy, setBusy] = useState<"load" | "read" | "write" | "save" | "publish" | null>("load");
  const [confirm, setConfirm] = useState<"read" | "write" | "publish" | null>(null);
  const [note, setNote] = useState<{ tone: "plain" | "bad"; text: string; url?: string } | null>(null);
  const active = useRef(guildId);
  active.current = guildId;

  const run = async (kind: NonNullable<typeof busy>, work: (guild: string) => Promise<() => void>) => {
    if (!guildId) return;
    const forGuild = guildId;
    setBusy(kind); setNote(null); setConfirm(null);
    try {
      const apply = await work(forGuild);
      if (active.current === forGuild) apply();
    } catch (error) {
      if (active.current === forGuild) setNote({ tone: "bad", text: error instanceof Error ? error.message : "N-a mers. Încearcă din nou." });
    } finally { if (active.current === forGuild) setBusy(null); }
  };
  const call = async <T,>(guild: string, path = "", init?: RequestInit) => (await apiFetchWithMeta<T>(`/guilds/${guild}/rulebook${path}`, init)).data;
  const load = () => run("load", async (guild) => { const book = await call<Book>(guild); return () => { setSaved(book); setDraft(draftOf(book)); }; });

  useEffect(() => {
    setSaved(null); setDraft(EMPTY);
    void load();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId]);

  useReportUnsaved(saved && !deepEqual(cleanDraft(draft), draftOf(saved)) ? ["Regulament"] : [], busy === "save");
  if (!guildId) return <div className="pn"><p className="pn-fh">Alege un server ca să scrii regulamentul.</p></div>;
  const guildName = metadata?.guild.name ?? "Serverul meu";
  const channel = metadata?.channels?.find((item) => item.id === draft.channelId);
  const problem = rulebookProblem(draft);
  const dirty = saved ? !deepEqual(cleanDraft(draft), draftOf(saved)) : false;
  const filled = cleanDraft(draft).chapters.filter((chapter) => chapter.rules.length);
  const posted = Boolean(saved?.posted);
  const drawn = draft.style === "scroll", clean = cleanDraft(draft), rewarded = metadata?.roles?.find((role) => role.id === draft.accept.roleId);
  const pages = rulePages({
    server: guildName, chapters: filled, penalties: clean.penalties.enabled && clean.penalties.steps.length ? clean.penalties : null, link: () => "#",
    accept: draft.accept.enabled ? `**@${rewarded?.name ?? "📜 A citit regulamentul"}**` : null,
  });
  const edit = (next: Draft) => { setNote(null); setConfirm(null); setDraft(next); };
  const change = (index: number, value: Partial<Chapter>) => edit({ ...draft, chapters: draft.chapters.map((chapter, at) => at === index ? { ...chapter, ...value } : chapter) });
  const put = (guild: string) => call<Book>(guild, "", { method: "PUT", body: JSON.stringify(cleanDraft(draft)) });

  const save = () => run("save", async (guild) => { const book = await put(guild); return () => { setSaved(book); setDraft(draftOf(book)); setNote({ tone: "plain", text: "Salvat. Pe Discord nu s-a schimbat nimic încă." }); }; });
  const read = () => run("read", async (guild) => {
    const found = await call<{ chapters: Chapter[]; dropped: number }>(guild, "/read", { method: "POST", body: JSON.stringify({ channelId: draft.channelId }) });
    return () => {
      setDraft({ ...draft, chapters: found.chapters });
      setNote({ tone: found.dropped ? "bad" : "plain", text: `Am găsit ${found.chapters.length} ${found.chapters.length === 1 ? "capitol" : "capitole"}. Verifică textul și sancțiunile, apoi salvează.${found.dropped ? ` ${found.dropped} capitole nu au încăput: adaugă-le tu.` : ""}` });
    };
  });
  const offNote = (real: boolean) => real ? "" : " Atenție: escaladarea e oprită la Sancțiuni, deci botul nu urcă singur pedepsele așa.";
  const write = () => run("write", async (guild) => {
    const made = await call<{ chapters: Chapter[]; penalties: Penalties; ai: boolean; real: boolean }>(guild, "/write", { method: "POST", body: JSON.stringify({ chapters: cleanDraft(draft).chapters.filter((chapter) => chapter.title && chapter.rules.length) }) });
    return () => {
      setDraft({ ...draft, chapters: made.chapters, penalties: made.penalties });
      setNote({ tone: made.ai && made.real ? "plain" : "bad", text: `${made.ai ? "Regulamentul e scris. Citește-l, schimbă ce vrei, apoi salvează." : "AI-ul nu a răspuns: am pus un regulament simplu sau am păstrat regulile tale. Poți încerca din nou."}${offNote(made.real)}` });
    };
  });
  const syncPenalties = () => run("write", async (guild) => {
    const made = await call<{ penalties: Penalties; real: boolean }>(guild, "/write", { method: "POST", body: JSON.stringify({ only: "penalties" }) });
    return () => { setDraft({ ...draft, penalties: made.penalties }); setNote({ tone: made.real ? "plain" : "bad", text: `Treptele sunt cele din setările botului.${offNote(made.real)}` }); };
  });
  const publish = () => run("publish", async (guild) => {
    await put(guild);
    const book = await call<Book & { url: string }>(guild, "/publish", { method: "POST", body: "{}" });
    return () => { setSaved(book); setDraft(draftOf(book)); setNote({ tone: "plain", text: posted ? "Regulamentul de pe Discord a fost actualizat." : `Regulamentul e în #${channel?.name ?? "canal"}.`, url: book.url }); };
  });

  return (
    <div className="pn rb" data-testid="rulebook-page" style={{ "--tc": "#C8372D" } as React.CSSProperties}>
      {saved ? <PageReset name="Regulament (cu tot cu reguli)" onReset={() => edit(structuredClone(EMPTY))} /> : null}
      <PageHead icon={<Ico name="scroll" />} guildName={guildName} title="Regulament" lede="Regulile serverului pe capitole, frumos aranjate, și ce primești dacă le încalci. Le poți schimba oricând." />
      {busy === "load" ? <p className="pn-fh"><Spinner /> Se încarcă regulamentul…</p> : !saved ? (
        <button type="button" className="pn-btn pn-btn-sm" onClick={() => void load()}>Încearcă din nou</button>
      ) : (
        <div className="rb-grid">
          <div className="rb-form">
            <SectionCard title="Canalul" testId="rulebook-channel">
              <Fields>
                <ChannelField label="Canalul regulamentului" selectLabel="Canalul regulamentului" value={draft.channelId || null} channels={metadata?.channels} wide
                  hint="Aici stau acum regulile și tot aici le postează botul." onChange={(next) => edit({ ...draft, channelId: next ?? "" })} />
                <Fld wide label="Ai deja reguli în canal?" hint="Botul le citește și le așază pe capitole, fără să schimbe textul. Nu le poate citi dintr-o imagine.">
                  {confirm === "read" ? (
                    <span className="rb-confirm">Înlocuiești capitolele de mai jos?
                      <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => setConfirm(null)}>Nu</button>
                      <button type="button" className="pn-btn pn-btn-sm" onClick={() => void read()}>Da, citește</button></span>
                  ) : (
                    <button type="button" className="pn-btn pn-btn-sm" data-testid="rulebook-read" disabled={!draft.channelId || busy !== null} onClick={() => draft.chapters.length ? setConfirm("read") : void read()}>
                      {busy === "read" ? <Spinner /> : <Ico name="scroll" />}{busy === "read" ? "Citesc regulile…" : "Citește regulile din canal"}
                    </button>
                  )}
                </Fld>
                <Fld wide label="Să-l scrie AI-ul" hint={filled.length ? "Păstrează regulile de mai jos, le face mai clare și adaugă ce lipsește, plus pedepsele din setările botului." : "Un regulament întreg, cu pedepsele din setările botului. Dacă ai deja reguli în canal, citește-le întâi, ca să plece de la ele."}>
                  {confirm === "write" ? (
                    <span className="rb-confirm">Rescrie capitolele de mai jos?
                      <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => setConfirm(null)}>Nu</button>
                      <button type="button" className="pn-btn pn-btn-sm" onClick={() => void write()}>Da, scrie</button></span>
                  ) : (
                    <button type="button" className="pn-btn pn-btn-sm" data-testid="rulebook-write" disabled={busy !== null} onClick={() => filled.length ? setConfirm("write") : void write()}>
                      {busy === "write" ? <Spinner /> : <Ico name="star" />}{busy === "write" ? "Scriu regulamentul…" : filled.length ? "Completează cu AI" : "Scrie regulamentul cu AI"}
                    </button>
                  )}
                </Fld>
              </Fields>
            </SectionCard>
            <SectionCard title="Cum arată" testId="rulebook-style">
              <Fields>
                <Seg label="Stilul" testId="rulebook-style-seg" value={draft.style} options={[["scroll", "🎬 Cu săli animate"], ["text", "✍️ Doar scris"]] as const} onChange={(style) => edit({ ...draft, style: style as Draft["style"] })} />
                <NoteRow tone="plain">🎨 Tema curentă: <b>{saved.theme.name}</b>. Se schimbă pentru toate pozele la <Link href="/tema-poze">Tema pozelor</Link>.</NoteRow>
              </Fields>
            </SectionCard>
            <SectionCard title="Capitolele" small={`${draft.chapters.length} din ${MAX_CHAPTERS}`} testId="rulebook-chapters">
              <div className="rb-chapters">
                {draft.chapters.map((chapter, index) => (
                  <ChapterCard key={index} chapter={chapter} index={index} count={draft.chapters.length} onChange={(value) => change(index, value)}
                    onMove={(step) => { const next = [...draft.chapters]; const [moved] = next.splice(index, 1); next.splice(index + step, 0, moved!); edit({ ...draft, chapters: next }); }}
                    onRemove={() => edit({ ...draft, chapters: draft.chapters.filter((_, at) => at !== index) })} />
                ))}
                <button type="button" className="pn-btn-ghost pn-btn-sm" data-testid="rulebook-add" disabled={draft.chapters.length >= MAX_CHAPTERS} onClick={() => edit({ ...draft, chapters: [...draft.chapters, { title: "", rules: [], sanction: "" }] })}>
                  <Ico name="plus" />Adaugă un capitol
                </button>
              </div>
            </SectionCard>
            <SectionCard title="„Am citit și accept”" small={saved.accepted != null ? `${saved.accepted} au acceptat` : undefined} testId="rulebook-accept">
              <Fields>
                <SwitchField label="Buton la finalul regulamentului" checked={draft.accept.enabled} testId="rulebook-accept-on" hint="Cine apasă primește un rol. Așa vezi cine a acceptat regulile și poți deschide canale doar pentru ei."
                  onChange={(enabled) => edit({ ...draft, accept: { ...draft.accept, enabled } })} />
                {draft.accept.enabled ? (
                  <Fld wide label="Rolul primit" hint="Gol: botul face singur rolul „📜 A citit regulamentul”, fără nicio permisiune. Un rol de staff nu e acceptat.">
                    <select className="pn-inp" value={draft.accept.roleId} aria-label="Rolul pentru cine acceptă regulamentul" onChange={(event) => edit({ ...draft, accept: { ...draft.accept, roleId: event.target.value } })}>
                      <option value="">Îl face botul</option>
                      {(roleOptions(metadata?.roles) ?? []).filter((role) => role.id !== guildId).map((role) => <option key={role.id} value={role.id}>@{role.name}</option>)}
                    </select>
                  </Fld>
                ) : null}
              </Fields>
            </SectionCard>
            <PenaltiesCard value={draft.penalties} busy={busy !== null} onChange={(penalties) => edit({ ...draft, penalties })} onRefresh={() => void syncPenalties()} />
          </div>
          <aside className="rb-preview" aria-label="Cum arată pe Discord" data-testid="rulebook-preview">
            <p className="pn-dc-k">Așa apare pe Discord</p>
            {pages.map((page, index) => (
              <DiscordPanel
                key={index} color={hallColor(saved.theme, page.scene, page.color)} hall={drawn && page.hall ? { film: page.scene, ...page.hall } : null} testId={`rulebook-page-${index}`}
                title={drawn && page.hall && !page.always ? undefined : page.title} body={page.body} blocks={page.blocks} foot={page.foot}
                actions={draft.accept.enabled && index === pages.length - 1 && filled.length ? [{ label: "✅ Am citit și accept", tone: "good" }] : []}
              />
            ))}
            {drawn && saved.theme.glow !== SCROLL_THEMES[0]!.glow ? <p className="pn-orc-fine">Pe Discord, sălile iau culorile temei „{saved.theme.name}”.</p> : null}
            {!filled.length ? <p className="pn-fh">Capitolele cu reguli apar aici.</p> : null}
          </aside>
        </div>
      )}
      {problem ? <Note tone="bad" role="alert">{problem}</Note> : null}
      {note ? <Note tone={note.tone} role={note.tone === "bad" ? "alert" : "status"} testId="rulebook-note">{note.text} {note.url ? <a href={note.url} target="_blank" rel="noreferrer">Vezi pe Discord</a> : null}</Note> : null}
      {saved ? (
        <div className="rb-actions">
          {confirm === "publish" ? (
            <span className="rb-confirm">
              {posted && saved.posted?.channelId === draft.channelId ? <>Actualizezi regulamentul din <b>#{channel?.name}</b>?</> : <>Postezi {pages.length} mesaje în <b>#{channel?.name}</b>? Mesajele vechi de acolo rămân până le ștergi tu.</>}
              <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => setConfirm(null)}>Nu</button>
              <button type="button" className="pn-btn pn-btn-sm" data-testid="rulebook-publish-yes" onClick={() => void publish()}><Ico name="send" />{posted ? "Da, actualizează" : "Da, postează"}</button>
            </span>
          ) : (
            <>
              <button type="button" className="pn-btn-ghost" data-testid="rulebook-save" disabled={!dirty || Boolean(problem) || busy !== null} onClick={() => void save()}>{busy === "save" ? "Se salvează…" : "Salvează"}</button>
              <button type="button" className="pn-btn" data-testid="rulebook-publish" disabled={!draft.channelId || !filled.length || Boolean(problem) || busy !== null} onClick={() => setConfirm("publish")}>
                {busy === "publish" ? <Spinner /> : <Ico name="send" />}{busy === "publish" ? "Se postează, durează puțin…" : posted ? "Actualizează pe Discord" : "Postează pe Discord"}
              </button>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
