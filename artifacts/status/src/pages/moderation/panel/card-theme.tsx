/**
 * Tema pozelor: culorile tuturor imaginilor făcute de bot (bun venit, topuri,
 * tichete, verificare, camere, anunțuri, regulament). Se alege, se descrie AI-ului sau se
 * pun culorile de mână; previzualizarea e desenată de bot, ca pe Discord.
 */
import "./panel.css";
import "./rulebook.css";
import React, { useEffect, useRef, useState } from "react";
import { apiFetchWithMeta, useActiveGuild, useModerationMetadata } from "../../../hooks/use-moderation-api";
import { MOTIONS, SCROLL_THEMES, type ScrollTheme } from "./card-theme-model";
import { PageHead } from "./draft";
import { Fields, Fld, Ico, Note, SectionCard, Seg, Spinner } from "./fields";
import { UpdateAll } from "./update-all";
import { useReportUnsaved } from "./unsaved";
import { deepEqual } from "./model";
import { PageReset } from "./reset";

/** Poza desenată de bot, aceeași ca pe Discord; ce primește ca `children` ține locul cât se desenează sau dacă nu merge. */
export function Drawn({ src: wanted, alt, children }: { src: string; alt: string; children: React.ReactNode }) {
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

const THEME_COLORS: Array<[Exclude<keyof ScrollTheme, "name" | "motion">, string]> = [["roll", "Titlurile și ramele"], ["seal", "Sigiliul și butoanele"], ["glow", "Lumina din spate"], ["sparks", "Ce plutește"]];

function ThemePicker({ value, busy, disabled, onChange, onWish }: { value: ScrollTheme; busy: boolean; disabled: boolean; onChange: (theme: ScrollTheme) => void; onWish: (wish: string) => void }) {
  const [wish, setWish] = useState("");
  const custom = (change: Partial<ScrollTheme>) => onChange({ ...value, name: "A mea", ...change });
  return (
    <>
      <Fld wide label="Teme gata făcute">
        <div className="rb-themes" data-testid="rulebook-themes">
          {SCROLL_THEMES.map((theme) => (
            <button type="button" key={theme.name} className="rb-theme" aria-pressed={deepEqual(theme, value)} disabled={disabled} onClick={() => onChange(theme)}>
              <span aria-hidden="true" style={{ background: theme.glow, borderColor: theme.roll }}><i style={{ background: theme.seal }} /></span>{theme.name}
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

const SAMPLES = [["welcome", "Bun venit"], ["podium", "Topuri"], ["ticket", "Tichete"], ["panel", "Panoul de tichete"], ["room", "Camera ta"], ["grade", "Avansare în grad"], ["rulebook", "Regulament"]] as const;

export function CardThemePage() {
  const { guildId } = useActiveGuild();
  const { data: metadata } = useModerationMetadata(guildId);
  const [saved, setSaved] = useState<ScrollTheme | null>(null);
  const [theme, setTheme] = useState<ScrollTheme>(SCROLL_THEMES[0]!);
  const [busy, setBusy] = useState<"load" | "wish" | "save" | null>("load");
  const [note, setNote] = useState<{ tone: "plain" | "bad"; text: string } | null>(null);
  const active = useRef(guildId);
  active.current = guildId;

  const run = async (kind: NonNullable<typeof busy>, path: string, init: RequestInit | undefined, apply: (theme: ScrollTheme) => void) => {
    if (!guildId) return;
    const forGuild = guildId;
    setBusy(kind); setNote(null);
    try {
      const { data } = await apiFetchWithMeta<{ theme: ScrollTheme }>(`/guilds/${forGuild}/card-theme${path}`, init);
      if (active.current === forGuild) apply(data.theme);
    } catch (error) {
      if (active.current === forGuild) setNote({ tone: "bad", text: error instanceof Error ? error.message : "N-a mers. Încearcă din nou." });
    } finally { if (active.current === forGuild) setBusy(null); }
  };
  const load = () => run("load", "", undefined, (next) => { setSaved(next); setTheme(next); });
  useEffect(() => {
    setSaved(null);
    void load();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId]);

  useReportUnsaved(saved !== null && !deepEqual(saved, theme) ? ["Tema pozelor"] : [], busy === "save");
  if (!guildId) return <div className="pn"><p className="pn-fh">Alege un server ca să schimbi tema pozelor.</p></div>;
  const dirty = saved !== null && !deepEqual(saved, theme);
  return (
    <div className="pn rb" data-testid="card-theme-page" style={{ "--tc": "#C8372D" } as React.CSSProperties}>
      {saved ? <PageReset name="Tema pozelor" onReset={() => { setNote(null); setTheme(SCROLL_THEMES[0]!); }} /> : null}
      <PageHead icon={<Ico name="star" />} guildName={metadata?.guild.name ?? "Serverul meu"} title="Tema pozelor" lede="O singură temă pentru toate pozele botului: bun venit, topuri, tichete, verificare, camere, anunțuri și regulament." />
      {!saved ? busy === "load" ? <p className="pn-fh"><Spinner /> Se încarcă tema…</p> : <button type="button" className="pn-btn pn-btn-sm" onClick={() => void load()}>Încearcă din nou</button> : (
        <div className="rb-grid">
          <div className="rb-form">
            <SectionCard title="Culorile" small={theme.name} testId="card-theme-form">
              <Fields>
                <ThemePicker value={theme} busy={busy === "wish"} disabled={busy !== null} onChange={(next) => { setNote(null); setTheme(next); }}
                  onWish={(wish) => void run("wish", "/wish", { method: "POST", body: JSON.stringify({ wish, current: theme }) }, (next) => { setTheme(next); setNote({ tone: "plain", text: `Tema „${next.name}” e gata. Uită-te la poze; dacă nu-ți place, scrie ce să schimbe.` }); })} />
              </Fields>
            </SectionCard>
            <Note tone="plain">Pozele noi folosesc tema imediat după salvare. Regulamentul și panourile deja postate se schimbă când apeși „Actualizează tot”, după ce salvezi. Culorile cu înțeles rămân la fel: roșu la ban, roz la boost, culorile biletelor de tichet.</Note>
          </div>
          <aside className="rb-preview" aria-label="Cum arată pozele" data-testid="card-theme-preview">
            <p className="pn-dc-k">Așa vor arăta</p>
            {SAMPLES.map(([sample, name]) => (
              <Drawn key={sample} src={`/api/moderation/guilds/${guildId}/card-theme/sample?sample=${sample}&theme=${encodeURIComponent(JSON.stringify(theme))}`} alt={name}>
                <div className="rb-wait"><Spinner /> {name}</div>
              </Drawn>
            ))}
          </aside>
        </div>
      )}
      {note ? <Note tone={note.tone} role={note.tone === "bad" ? "alert" : "status"} testId="card-theme-note">{note.text}</Note> : null}
      {saved ? (
        <div className="rb-actions">
          {dirty ? <button type="button" className="pn-btn-ghost" disabled={busy !== null} onClick={() => { setNote(null); setTheme(saved); }}>Renunță</button> : null}
          <button type="button" className="pn-btn" data-testid="card-theme-save" disabled={!dirty || busy !== null}
            onClick={() => void run("save", "", { method: "PUT", body: JSON.stringify({ theme }) }, (next) => { setSaved(next); setTheme(next); setNote({ tone: "plain", text: "Salvat. Pozele noi folosesc deja tema asta." }); })}>
            {busy === "save" ? <Spinner /> : <Ico name="star" />}{busy === "save" ? "Se salvează…" : "Pune tema pe toate pozele"}
          </button>
        </div>
      ) : null}
      {saved && !dirty ? <UpdateAll /> : null}
    </div>
  );
}
