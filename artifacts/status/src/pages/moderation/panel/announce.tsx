/**
 * Anunțuri: scrii un text în site și botul îl postează ca embed în canalul ales.
 * Butonul „Update nou” completează anunțul despre Daily XP, foc, /card și
 * clasament, cu cifrele reale din setări. Ciorna rămâne salvată în browser.
 */
import "./panel.css";
import "./announce.css";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { apiFetchWithMeta, useActiveGuild, useModerationMetadata } from "../../../hooks/use-moderation-api";
import { PageHead } from "./draft";
import { Fields, Fld, Ico, Note, Spinner, SwitchField, cx } from "./fields";
import { EMPTY_ANNOUNCE, bannerTitle, splitSections, updateTemplate, type AnnounceDraft, type DailyXpFacts } from "./announce-model";
import { boldParts } from "./xp-model";

const TEXT_TYPES: Array<number | string> = [0, 5, "GuildText", "GuildAnnouncement"];

type SentAnnouncement = { channelId: string; messageId: string; sentAt: string; recovered?: boolean; input: Partial<AnnounceDraft> & { hadUpload?: boolean } };
const sentLabel = (iso: string) => new Intl.DateTimeFormat("ro-RO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
const key = (guildId: string) => `oc_announce_draft:${guildId}`;

function loadDraft(guildId: string): AnnounceDraft {
  try {
    const raw = window.localStorage.getItem(key(guildId));
    return raw ? { ...EMPTY_ANNOUNCE, ...(JSON.parse(raw) as Partial<AnnounceDraft>) } : EMPTY_ANNOUNCE;
  } catch {
    return EMPTY_ANNOUNCE;
  }
}

/** Textul cu **bold**, rânduri noi și <#canal> afișat ca #nume, ca în Discord. */
function Rich({ text, channels }: { text: string; channels: Array<{ id: string; name: string }> }) {
  return (
    <>
      {text.split("\n").map((line, i) => (
        <React.Fragment key={i}>
          {i ? <br /> : null}
          {boldParts(line.replace(/<#(\d+)>/g, (_m, id: string) => `#${channels.find((c) => c.id === id)?.name ?? "canal"}`)).map((part, j) =>
            part.bold ? <b key={j}>{part.text}</b> : <React.Fragment key={j}>{part.text}</React.Fragment>,
          )}
        </React.Fragment>
      ))}
    </>
  );
}

export function AnnouncePage() {
  const { guildId } = useActiveGuild();
  const { data: metadata } = useModerationMetadata(guildId);
  const [draft, setDraft] = useState<AnnounceDraft>(EMPTY_ANNOUNCE);
  const [facts, setFacts] = useState<DailyXpFacts | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [note, setNote] = useState<{ tone: "plain" | "bad"; text: string; url?: string } | null>(null);
  /** Imaginea încărcată de pe calculator/telefon (nu se ține în ciornă: e prea mare). */
  const [upload, setUpload] = useState<{ dataUrl: string; name: string } | null>(null);
  /** Anunțul trimis pe care îl editezi acum. */
  const [editing, setEditing] = useState<SentAnnouncement | null>(null);
  const [sent, setSent] = useState<SentAnnouncement[]>([]);
  const active = useRef(guildId);
  active.current = guildId;

  useEffect(() => {
    setNote(null); setConfirm(false);
    if (!guildId) return;
    setDraft(loadDraft(guildId));
    setUpload(null); setEditing(null);
    void loadSent(guildId);
    const controller = new AbortController();
    void apiFetchWithMeta<{ config: DailyXpFacts }>(`/guilds/${guildId}/daily-xp`, { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setFacts(data.config); })
      .catch(() => undefined);
    return () => controller.abort();
  }, [guildId]);

  useEffect(() => {
    if (!guildId) return;
    try { window.localStorage.setItem(key(guildId), JSON.stringify(draft)); } catch { /* fără stocare: ciorna se pierde la reîncărcare */ }
  }, [draft, guildId]);

  const channels = useMemo(() => (metadata?.channels ?? []).filter((c) => TEXT_TYPES.includes(c.type)), [metadata]);
  const roles = useMemo(() => (metadata?.roles ?? []).filter((r) => r.id !== guildId && !r.managed), [metadata, guildId]);
  const channel = channels.find((c) => c.id === draft.channelId) ?? null;
  const guildName = metadata?.guild.name ?? "Serverul meu";
  const set = <K extends keyof AnnounceDraft>(k: K, v: AnnounceDraft[K]) => { setNote(null); setConfirm(false); setDraft((d) => ({ ...d, [k]: v })); };
  const problem = !draft.channelId ? "Alege canalul." : !draft.body.trim() ? "Scrie textul anunțului." : draft.body.length > 4000 ? "Textul are peste 4000 de caractere." : draft.imageUrl && !/^https:\/\/\S+$/i.test(draft.imageUrl) ? "Imaginea trebuie să fie un link https." : "";

  async function loadSent(forGuild: string) {
    try {
      const { data } = await apiFetchWithMeta<{ items: SentAnnouncement[] }>(`/guilds/${forGuild}/announcements`);
      if (active.current === forGuild) setSent(data.items);
    } catch { /* lista e doar un ajutor */ }
  }

  const pickImage = (file: File | undefined) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type)) { setNote({ tone: "bad", text: "Alege o imagine PNG, JPG, GIF sau WEBP." }); return; }
    if (file.size > 8 * 1024 * 1024) { setNote({ tone: "bad", text: "Imaginea are peste 8 MB. Alege una mai mică." }); return; }
    const reader = new FileReader();
    reader.onload = () => { setNote(null); setConfirm(false); setUpload({ dataUrl: String(reader.result), name: file.name }); };
    reader.readAsDataURL(file);
  };

  const startEdit = (item: SentAnnouncement) => {
    setNote(null); setConfirm(false); setUpload(null);
    setEditing(item);
    const { hadUpload: _hadUpload, ...input } = item.input;
    // Doar câmpurile ciornei (serverul refuză altele).
    const picked = Object.fromEntries(Object.entries(input).filter(([field]) => field in EMPTY_ANNOUNCE)) as Partial<AnnounceDraft>;
    setDraft({ ...EMPTY_ANNOUNCE, ...picked, channelId: item.channelId });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  if (!guildId) return <div className="pn"><p className="pn-fh">Alege un server ca să trimiți anunțuri.</p></div>;

  const send = async () => {
    const forGuild = guildId;
    setBusy(true); setNote(null);
    try {
      const body = JSON.stringify({ ...draft, ...(upload ? { imageData: upload.dataUrl, imageUrl: "" } : {}) });
      const { data } = editing
        ? await apiFetchWithMeta<{ messageId: string; url: string }>(`/guilds/${forGuild}/announcements/${editing.messageId}`, { method: "PUT", body })
        : await apiFetchWithMeta<{ messageId: string; url: string }>(`/guilds/${forGuild}/announcements`, { method: "POST", body });
      if (active.current !== forGuild) return;
      setNote({ tone: "plain", text: editing ? "Anunțul a fost modificat pe Discord." : `Anunțul a fost postat în #${channel?.name ?? "canal"}.`, url: data.url });
      setConfirm(false);
      setUpload(null);
      setEditing(null);
      void loadSent(forGuild);
    } catch (e) {
      if (active.current === forGuild) setNote({ tone: "bad", text: e instanceof Error ? e.message : "Anunțul nu a putut fi trimis." });
    } finally {
      setBusy(false);
    }
  };

  const parts = draft.design ? splitSections(draft.body) : null;
  const mentionLabel = draft.mention === "everyone" ? "@everyone" : roles.find((r) => r.id === draft.mention)?.name;

  return (
    <div className="pn an" data-testid="announce-page">
      <PageHead icon={<Ico name="mega" />} guildName={guildName} title="Anunțuri" lede="Scrie un anunț aici și botul îl postează în canalul ales. Butonul „Update nou” îl scrie pentru tine, cu ce e nou și cum funcționează." />

      <div className="an-grid">
        <section className="pn-card" aria-labelledby="an-form-t">
          <h3 className="pn-card-t" id="an-form-t">Textul</h3>
          <div className="an-tpl">
            <button type="button" className="pn-btn-ghost pn-btn-sm" data-testid="announce-template" disabled={!facts} onClick={() => { if (facts) { setNote(null); setDraft((d) => ({ ...d, ...updateTemplate(facts), channelId: d.channelId })); } }}>
              <Ico name="star" />Update nou: Daily XP, focul și /card
            </button>
            {draft.body || draft.title ? <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => setDraft((d) => ({ ...EMPTY_ANNOUNCE, channelId: d.channelId }))}><Ico name="x" />Golește</button> : null}
          </div>
          {editing ? (
            <div className="an-editing" data-testid="announce-editing">
              <span>✏️ Editezi anunțul trimis în <b>#{channels.find((c) => c.id === editing.channelId)?.name ?? "canal"}</b>, {sentLabel(editing.sentAt)}. Fără ping din nou.{editing.recovered && !editing.input.title ? " Titlul de pe banner nu se poate citi înapoi: scrie-l din nou." : ""}</span>
              <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => { setEditing(null); setUpload(null); setDraft((d) => ({ ...EMPTY_ANNOUNCE, channelId: d.channelId })); }}>Renunță</button>
            </div>
          ) : null}
          <Fields>
            <Fld wide label="Canalul">
              <select className="pn-inp" aria-label="Canalul anunțului" data-testid="announce-channel" value={draft.channelId} disabled={Boolean(editing)} onChange={(e) => set("channelId", e.target.value)}>
                <option value="">Alege un canal</option>
                {channels.map((c) => <option key={c.id} value={c.id}>#{c.name}</option>)}
              </select>
            </Fld>
            <Fld wide label="Titlul" hint="Opțional.">
              <input className="pn-inp" maxLength={256} value={draft.title} onChange={(e) => set("title", e.target.value)} aria-label="Titlul anunțului" data-testid="announce-title" />
            </Fld>
            <Fld wide label="Textul" hint="**text** se vede îngroșat. <#ID> devine link spre canal.">
              <textarea className="pn-inp an-body" rows={12} maxLength={4000} value={draft.body} onChange={(e) => set("body", e.target.value)} aria-label="Textul anunțului" data-testid="announce-body" />
              <span className="xp-count">{draft.body.length}/4000</span>
            </Fld>
            <Fld wide label="Imagine" hint="Opțional: încarcă o imagine de pe calculator sau telefon (până la 8 MB), sau pune un link https.">
              {upload ? (
                <div className="an-upload" data-testid="announce-upload">
                  <img src={upload.dataUrl} alt="" />
                  <span>{upload.name}</span>
                  <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => setUpload(null)}><Ico name="x" />Scoate</button>
                </div>
              ) : (
                <div className="an-upload-row">
                  <label className="pn-btn-ghost pn-btn-sm an-file">
                    <Ico name="plus" />Încarcă o imagine
                    <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" onChange={(e) => { pickImage(e.target.files?.[0]); e.target.value = ""; }} data-testid="announce-file" />
                  </label>
                  <input className="pn-inp" value={draft.imageUrl} placeholder="sau un link https://…" onChange={(e) => set("imageUrl", e.target.value.trim())} aria-label="Linkul imaginii anunțului" />
                </div>
              )}
              {editing?.input.hadUpload && !upload && !draft.imageUrl ? <span className="pn-fh">Imaginea încărcată data trecută rămâne, dacă nu alegi alta.</span> : null}
            </Fld>
            <SwitchField label="Design automat" hint="Banner animat cu titlul, secțiuni separate pentru fiecare rând **îngroșat**, antet și subsol cu numele serverului." checked={draft.design} onChange={(v) => set("design", v)} testId="announce-design" />
            <Fld label="Culoarea">
              <label className="xp-color"><input type="color" value={draft.color} onChange={(e) => set("color", e.target.value)} aria-label="Culoarea anunțului" /><code>{draft.color.toUpperCase()}</code></label>
            </Fld>
            <Fld label="Ping" hint="Implicit nu dă ping nimănui.">
              <select className="pn-inp" aria-label="Pe cine menționează anunțul" value={draft.mention} onChange={(e) => set("mention", e.target.value)} data-testid="announce-mention">
                <option value="">Fără ping</option>
                <option value="everyone">@everyone</option>
                {roles.map((r) => <option key={r.id} value={r.id}>@{r.name}</option>)}
              </select>
            </Fld>
          </Fields>
        </section>

        <section className="an-side" aria-label="Previzualizare">
          <span className="xp-hero-k">Așa apare pe Discord</span>
          <div className="an-msg" data-testid="announce-preview">
            <span className="an-av" aria-hidden="true">🔥</span>
            <div className="an-main">
              <div><b className="an-name">Oracolul Cenușii</b><span className="an-tag">APP</span></div>
              {mentionLabel ? <div className="an-ping">@{mentionLabel.replace(/^@/, "")}</div> : null}
              {draft.design && bannerTitle(draft.title) ? (
                <div className="an-banner" aria-hidden="true">
                  <span className="an-bk">Anunț · {guildName}</span>
                  <span className="an-bt">{bannerTitle(draft.title)}</span>
                  <span className="an-bo" />
                </div>
              ) : null}
              <div className="an-emb" style={{ borderColor: draft.color }}>
                {draft.design ? <div className="an-author"><span aria-hidden="true">🔥</span>Oracolul Cenușii</div> : null}
                {draft.title && !(draft.design && bannerTitle(draft.title)) ? <div className="an-t">{draft.title}</div> : null}
                {parts ? (
                  <>
                    {parts.intro ? <div className="an-d"><Rich text={parts.intro} channels={channels} /></div> : null}
                    {parts.sections.map((sec, i) => (
                      <div className="an-f" key={i}>
                        {sec.name ? <div className="an-fn"><Rich text={sec.name} channels={channels} /></div> : null}
                        <div className="an-d"><Rich text={sec.value} channels={channels} /></div>
                      </div>
                    ))}
                  </>
                ) : (
                  <div className="an-d">{draft.body ? <Rich text={draft.body} channels={channels} /> : <i>Textul anunțului apare aici.</i>}</div>
                )}
                {upload ? <img className="an-img" src={upload.dataUrl} alt="" /> : draft.imageUrl && !problem.includes("Imaginea") ? <img className="an-img" src={draft.imageUrl} alt="" /> : null}
                {draft.design ? <div className="an-foot">{guildName} · anunț oficial · azi</div> : null}
              </div>
            </div>
          </div>
        </section>
      </div>

      {note ? (
        <Note tone={note.tone} role={note.tone === "bad" ? "alert" : "status"} testId="announce-note">
          {note.text} {note.url ? <a href={note.url} target="_blank" rel="noreferrer">Vezi mesajul</a> : null}
        </Note>
      ) : null}

      <div className="an-actions">
        {problem ? <span className="pn-fh">{problem}</span> : null}
        {confirm ? (
          <span className="an-confirm">
            {editing ? <>Modifici anunțul din <b>#{channel?.name}</b>?</> : <>Trimiți anunțul în <b>#{channel?.name}</b>{mentionLabel ? <> cu ping la <b>@{mentionLabel.replace(/^@/, "")}</b></> : null}?</>}
            <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => setConfirm(false)}>Nu</button>
            <button type="button" className={cx("pn-btn pn-btn-sm")} data-testid="announce-send-yes" disabled={busy} onClick={() => void send()}>{busy ? <Spinner /> : <Ico name="send" />}{editing ? "Da, modifică" : "Da, trimite"}</button>
          </span>
        ) : (
          <button type="button" className="pn-btn" data-testid="announce-send" disabled={Boolean(problem) || busy} onClick={() => setConfirm(true)}><Ico name="send" />{editing ? "Salvează modificările" : "Trimite anunțul"}</button>
        )}
      </div>

      {sent.length ? (
        <section className="pn-card an-sent" aria-labelledby="an-sent-t" data-testid="announce-sent">
          <h3 className="pn-card-t" id="an-sent-t">Anunțuri trimise</h3>
          <ul>
            {sent.map((item) => (
              <li key={item.messageId} className={cx(editing?.messageId === item.messageId && "is-on")}>
                <div>
                  <b>{String(item.input.title || "").trim() || String(item.input.body || "").split("\n")[0]!.replace(/[*#]/g, "").slice(0, 70) || "Anunț"}</b>
                  <small>#{channels.find((c) => c.id === item.channelId)?.name ?? "canal"} · {sentLabel(item.sentAt)}</small>
                </div>
                <a className="pn-btn-ghost pn-btn-sm" href={`https://discord.com/channels/${guildId}/${item.channelId}/${item.messageId}`} target="_blank" rel="noreferrer">Vezi</a>
                <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => startEdit(item)} data-testid="announce-edit"><Ico name="send" />Editează</button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
