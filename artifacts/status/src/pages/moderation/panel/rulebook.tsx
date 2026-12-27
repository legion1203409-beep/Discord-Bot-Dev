/**
 * Regulamentul: capitole scrise aici (sau citite din canal), postate de bot ca
 * pergament, câte un banner pentru fiecare. Salvarea și postarea sunt separate:
 * nimic nu ajunge pe Discord fără „Da, postează”.
 */
import "./panel.css";
import "./rulebook.css";
import React, { useEffect, useRef, useState } from "react";
import { apiFetchWithMeta, useActiveGuild, useModerationMetadata } from "../../../hooks/use-moderation-api";
import { PageHead } from "./draft";
import { ChannelField, Fields, Fld, Ico, Note, SectionCard, Seg, Spinner, SwitchField } from "./fields";
import { deepEqual } from "./model";
import { boldParts } from "./xp-model";
import { MOTIONS, SCROLL_THEMES, decoratedTitle, type ScrollTheme } from "./rulebook-look";

type Chapter = { title: string; rules: string[]; sanction: string };
type PenaltyAction = "warn" | "mute" | "kick" | "ban";
type Penalties = { enabled: boolean; steps: Array<{ when: string; action: PenaltyAction; detail: string }>; note: string };
type Draft = { theme: ScrollTheme; style: "text" | "scroll"; channelId: string; chapters: Chapter[]; penalties: Penalties };
type Book = Draft & { posted: { channelId: string; messageIds: string[] } | null };
const PENALTIES: Array<[PenaltyAction, string, string]> = [["warn", "Avertisment", "⚠️"], ["mute", "Mute", "🔇"], ["kick", "Dat afară", "🚪"], ["ban", "Ban", "⛔"]];
const look = (action: PenaltyAction) => PENALTIES.find(([item]) => item === action)!;
const EMPTY: Draft = { theme: SCROLL_THEMES[0]!, style: "scroll", channelId: "", chapters: [], penalties: { enabled: false, steps: [], note: "" } };
const MAX_CHAPTERS = 15;
/** Culorile capitolelor, ca în bot (bot/rulebook.ts). */
const COLORS = ["#e2a857", "#5b9bd5", "#57b894", "#b07cd8", "#e07a5f", "#4fb3bf", "#d4697e", "#8fae5d"];
const draftOf = (book: Draft): Draft => ({ theme: book.theme, style: book.style, channelId: book.channelId, chapters: book.chapters, penalties: book.penalties });

export function roman(value: number): string {
  let rest = value;
  let text = "";
  for (const [size, sign] of [[10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]] as const) while (rest >= size) { text += sign; rest -= size; }
  return text;
}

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

const Rich = ({ text }: { text: string }) => <>{boldParts(text).map((part, index) => part.bold ? <b key={index}>{part.text}</b> : <React.Fragment key={index}>{part.text}</React.Fragment>)}</>;

/** Pergamentul desenat de bot, același ca pe Discord; schița din CSS ține locul cât se desenează sau dacă nu merge. */
function Drawn({ guildId, card, alt, children }: { guildId: string; card: object; alt: string; children: React.ReactNode }) {
  const wanted = `/api/moderation/guilds/${guildId}/rulebook/card?card=${encodeURIComponent(JSON.stringify(card))}`;
  const [src, setSrc] = useState(wanted);
  const [shown, setShown] = useState<string | null>(null);
  useEffect(() => {
    // Cât scrii titlul, nu cerem câte un desen la fiecare literă.
    const timer = window.setTimeout(() => setSrc(wanted), 700);
    return () => window.clearTimeout(timer);
  }, [wanted]);
  return (
    <>
      {shown ? null : children}
      <img className="rb-drawn" src={src} alt={alt} hidden={!shown} onLoad={() => setShown(src)} onError={() => setShown(null)} />
    </>
  );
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

const THEME_COLORS: Array<[Exclude<keyof ScrollTheme, "name" | "motion">, string]> = [["paper", "Hârtia"], ["ink", "Scrisul"], ["roll", "Sulurile"], ["seal", "Sigiliul"], ["glow", "Lumina din spate"], ["sparks", "Ce plutește"]];

function ThemePicker({ value, busy, disabled, onChange, onWish }: { value: ScrollTheme; busy: boolean; disabled: boolean; onChange: (theme: ScrollTheme) => void; onWish: (wish: string) => void }) {
  const [wish, setWish] = useState("");
  const custom = (change: Partial<ScrollTheme>) => onChange({ ...value, name: "A mea", ...change });
  return (
    <>
      <Fld wide label="Tema pozelor" hint="Se vede imediat în previzualizare.">
        <div className="rb-themes" data-testid="rulebook-themes">
          {SCROLL_THEMES.map((theme) => (
            <button type="button" key={theme.name} className="rb-theme" aria-pressed={deepEqual(theme, value)} disabled={disabled} onClick={() => onChange(theme)}>
              <span aria-hidden="true" style={{ background: theme.paper, borderColor: theme.roll }}><i style={{ background: theme.seal }} /></span>{theme.name}
            </button>
          ))}
        </div>
      </Fld>
      <Fld wide label="Spune-i AI-ului cum să arate" hint="De ex. „albastru, cu gheață și fulgi” sau „sigiliul mai verde”.">
        <form className="rb-wish" onSubmit={(event) => { event.preventDefault(); if (wish.trim().length > 1) onWish(wish.trim()); }}>
          <input className="pn-inp" maxLength={300} value={wish} placeholder="Cum vrei să arate?" aria-label="Cum vrei să arate pozele" data-testid="rulebook-wish" onChange={(event) => setWish(event.target.value)} />
          <button type="submit" className="pn-btn pn-btn-sm" data-testid="rulebook-wish-go" disabled={disabled || wish.trim().length < 2}>{busy ? <Spinner /> : <Ico name="star" />}{busy ? "Fac tema…" : "Schimbă tema"}</button>
        </form>
      </Fld>
      <Fld wide label="Sau alege tu culorile">
        <div className="rb-colors">
          {THEME_COLORS.map(([key, label]) => <label key={key}><input type="color" value={value[key]} disabled={disabled} onChange={(event) => custom({ [key]: event.target.value })} />{label}</label>)}
        </div>
      </Fld>
      <Seg label="Ce plutește pe poze" testId="rulebook-motion" value={value.motion} options={MOTIONS} onChange={(motion) => custom({ motion: motion as ScrollTheme["motion"] })} />
    </>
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
                      {PENALTIES.map(([action, name, emoji]) => <option key={action} value={action}>{emoji} {name}</option>)}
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
  const [busy, setBusy] = useState<"load" | "read" | "write" | "theme" | "save" | "publish" | null>("load");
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

  if (!guildId) return <div className="pn"><p className="pn-fh">Alege un server ca să scrii regulamentul.</p></div>;
  const guildName = metadata?.guild.name ?? "Serverul meu";
  const channel = metadata?.channels?.find((item) => item.id === draft.channelId);
  const problem = rulebookProblem(draft);
  const dirty = saved ? !deepEqual(cleanDraft(draft), draftOf(saved)) : false;
  const filled = cleanDraft(draft).chapters.filter((chapter) => chapter.rules.length);
  const posted = Boolean(saved?.posted);
  const scroll = draft.style === "scroll";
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
  const askTheme = (wish: string) => run("theme", async (guild) => {
    const { theme } = await call<{ theme: ScrollTheme }>(guild, "/theme", { method: "POST", body: JSON.stringify({ wish, current: draft.theme }) });
    return () => { setDraft({ ...draft, theme }); setNote({ tone: "plain", text: `Tema „${theme.name}” e gata. Uită-te la previzualizare; dacă nu-ți place, scrie ce să schimbe.` }); };
  });
  const publish = () => run("publish", async (guild) => {
    await put(guild);
    const book = await call<Book & { url: string }>(guild, "/publish", { method: "POST", body: "{}" });
    return () => { setSaved(book); setDraft(draftOf(book)); setNote({ tone: "plain", text: posted ? "Regulamentul de pe Discord a fost actualizat." : `Regulamentul e în #${channel?.name ?? "canal"}.`, url: book.url }); };
  });

  return (
    <div className="pn rb" data-testid="rulebook-page" style={{ "--tc": "#E2B467" } as React.CSSProperties}>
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
                <Seg label="Stilul" testId="rulebook-style-seg" value={draft.style} options={[["scroll", "📜 Pergament și scris"], ["text", "✍️ Doar scris"]] as const} onChange={(style) => edit({ ...draft, style: style as Draft["style"] })} />
                {scroll ? <ThemePicker value={draft.theme} busy={busy === "theme"} disabled={busy !== null} onChange={(theme) => edit({ ...draft, theme })} onWish={(wish) => void askTheme(wish)} /> : null}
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
            <PenaltiesCard value={draft.penalties} busy={busy !== null} onChange={(penalties) => edit({ ...draft, penalties })} onRefresh={() => void syncPenalties()} />
          </div>
          <aside className="rb-preview" aria-label="Cum arată pe Discord" data-testid="rulebook-preview">
            <p className="pn-dc-k">Așa apare pe Discord</p>
            {scroll && metadata ? <Drawn guildId={guildId} card={{ kind: "rulebook", number: "", title: "Regulamentul", note: guildName, theme: draft.theme }} alt={`Regulamentul ${guildName}`}><div className="rb-scroll is-cover"><b>Regulamentul</b><small>{guildName}</small></div></Drawn> : null}
            <div className="rb-embed is-page" style={{ borderColor: scroll ? draft.theme.seal : "#c9a063" }}>{scroll ? null : <h4 className="is-big">📜 Regulament</h4>}
              <p>Bine ai venit pe <b>{guildName}</b>! Citește regulile înainte să scrii. Dacă rămâi pe server, înseamnă că le accepți.</p>
              {filled.map((chapter, index) => <p key={index}><code>{roman(index + 1)}</code> {decoratedTitle(chapter.title || "…")}</p>)}</div>
            {filled.map((chapter, index) => (
              <React.Fragment key={index}>
                {scroll ? <Drawn guildId={guildId} card={{ kind: "rulebook", number: roman(index + 1), title: chapter.title, note: "", theme: draft.theme }} alt={`Capitolul ${roman(index + 1)}: ${chapter.title}`}><div className="rb-scroll"><span className="rb-seal" aria-hidden="true">{roman(index + 1)}</span><span><small>Capitolul {roman(index + 1)}</small><b>{chapter.title || "…"}</b></span></div></Drawn> : null}
                <div className="rb-embed is-page" style={{ borderColor: COLORS[index % COLORS.length] }}>{scroll ? null : <h4>{decoratedTitle(chapter.title || "…")}</h4>}
                  {chapter.rules.map((rule, at) => <p key={at}><b>{at + 1}.</b> <Rich text={rule} /></p>)}
                  {chapter.sanction ? <p className="rb-quote">⚖️ <b>Sancțiune:</b> <Rich text={chapter.sanction} /></p> : null}</div>
              </React.Fragment>
            ))}
            {draft.penalties.enabled && draft.penalties.steps.length ? (
              <>
                {scroll ? (
                  <Drawn guildId={guildId} card={{ kind: "penalties", steps: cleanDraft(draft).penalties.steps, theme: draft.theme }} alt="Ce primești dacă încalci regulile"><div className="rb-scroll is-steps" aria-hidden="true"><b>Ce primești dacă încalci regulile</b>
                    <ol>{draft.penalties.steps.map((item, index) => { const [, name, emoji] = look(item.action); return <li key={index} data-action={item.action}><i>{emoji}</i><small>{item.when || "…"}</small><b>{name}</b><span>{item.detail}</span></li>; })}</ol>
                  </div></Drawn>
                ) : null}
                <div className="rb-embed is-page" data-testid="rulebook-preview-penalties" style={{ borderColor: "#c0392b" }}>{scroll ? null : <h4>⚖️ Ce primești dacă încalci</h4>}
                  {draft.penalties.steps.map((item, index) => { const [, name, emoji] = look(item.action); return <p key={index}>{emoji} <b>{item.when || "…"}</b> ➜ {name}{item.detail ? ` · ${item.detail}` : ""}</p>; })}
                  {draft.penalties.note.trim() ? <div className="rb-quote">{draft.penalties.note.trim().split("\n").map((line, at) => <p key={at}><Rich text={line.replace(/\[([^\]]+)\]\(https?:[^)]+\)/g, "**$1**")} /></p>)}</div> : null}</div>
              </>
            ) : null}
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
              {posted && saved.posted?.channelId === draft.channelId ? <>Actualizezi regulamentul din <b>#{channel?.name}</b>?</> : <>Postezi {filled.length + 1 + (draft.penalties.enabled && draft.penalties.steps.length ? 1 : 0)} mesaje în <b>#{channel?.name}</b>? Mesajele vechi de acolo rămân până le ștergi tu.</>}
              <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => setConfirm(null)}>Nu</button>
              <button type="button" className="pn-btn pn-btn-sm" data-testid="rulebook-publish-yes" onClick={() => void publish()}><Ico name="send" />{posted ? "Da, actualizează" : "Da, postează"}</button>
            </span>
          ) : (
            <>
              <button type="button" className="pn-btn-ghost" data-testid="rulebook-save" disabled={!dirty || Boolean(problem) || busy !== null} onClick={() => void save()}>{busy === "save" ? "Se salvează…" : "Salvează"}</button>
              <button type="button" className="pn-btn" data-testid="rulebook-publish" disabled={!draft.channelId || !filled.length || Boolean(problem) || busy !== null} onClick={() => setConfirm("publish")}>
                {busy === "publish" ? <Spinner /> : <Ico name="send" />}{busy === "publish" ? "Se postează…" : posted ? "Actualizează pe Discord" : "Postează pe Discord"}
              </button>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
