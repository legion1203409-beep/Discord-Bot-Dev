/**
 * Staff Hall (/moderare/staff): panoul cu statusul live al staff-ului.
 * În stânga setările (canal, ce se vede, categoriile și rolurile lor), în dreapta
 * cum arată mesajul în Discord, cu membrii reali, și butoanele de publicare.
 */
import "./panel.css";
import "./staff-board.css";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { apiFetchWithMeta, useActiveGuild, useModerationMetadata } from "../../../hooks/use-moderation-api";
import { PageHead, SaveBar } from "./draft";
import { ChannelField, Fields, Fld, IdPicker, Ico, Note, NumField, Spinner, SwitchField, cx, roleOptions } from "./fields";
import {
  STAFF_LIMITS, STATUS_COLOR, assignRoles, draftOf, draftProblem, moveCategory, newCategory,
  type BoardMember, type StaffBoardDraft, type StaffBoardInfo, type StaffBoardPreview,
} from "./staff-board-model";

type Notice = { tone: "plain" | "bad"; text: string } | null;
type Busy = "" | "save" | "preview" | "publish" | "refresh" | "recreate" | "disable";
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function StaffBoardPage() {
  const { guildId } = useActiveGuild();
  const { data: metadata } = useModerationMetadata(guildId);
  const [info, setInfo] = useState<StaffBoardInfo | null>(null);
  const [draft, setDraft] = useState<StaffBoardDraft | null>(null);
  const [preview, setPreview] = useState<StaffBoardPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<Notice>(null);
  const [busy, setBusy] = useState<Busy>("");
  const [confirm, setConfirm] = useState<"recreate" | "disable" | null>(null);
  const active = useRef(guildId);
  active.current = guildId;

  const loadPreview = useCallback(async (body: StaffBoardDraft | null) => {
    if (!guildId) return;
    const forGuild = guildId;
    try {
      const { data } = body
        ? await apiFetchWithMeta<{ preview: StaffBoardPreview | null }>(`/guilds/${forGuild}/staff-board/preview`, { method: "POST", body: JSON.stringify(body) })
        : await apiFetchWithMeta<{ preview: StaffBoardPreview | null }>(`/guilds/${forGuild}/staff-board/preview`);
      if (active.current === forGuild) setPreview(data.preview);
    } catch { /* previzualizarea e opțională */ }
  }, [guildId]);

  useEffect(() => {
    if (!guildId) return;
    const controller = new AbortController();
    setInfo(null); setDraft(null); setPreview(null); setError(null); setNote(null);
    void apiFetchWithMeta<StaffBoardInfo>(`/guilds/${guildId}/staff-board`, { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        setInfo(data);
        const base = draftOf(data.config);
        // Prima configurare: rolurile care par de staff, după nume. Le vezi și le schimbi înainte de salvare.
        setDraft(data.suggestion ? { ...base, categories: data.suggestion } : base);
      })
      .catch((e: unknown) => { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Staff Hall nu a putut fi încărcat."); });
    void loadPreview(null);
    return () => controller.abort();
  }, [guildId, loadPreview]);

  if (!guildId) return <div className="pn"><Note>Alege un server ca să configurezi Staff Hall.</Note></div>;
  if (error) return <div className="pn"><Note tone="bad" role="alert">{error}</Note></div>;
  if (!info || !draft) return <div className="pn"><p className="pn-fh"><Spinner /> Se încarcă Staff Hall…</p></div>;

  const saved = draftOf(info.config);
  const dirty = !same(saved, draft);
  const problem = draftProblem(draft);
  const roles = roleOptions(metadata?.roles);
  const set = <K extends keyof StaffBoardDraft>(key: K, value: StaffBoardDraft[K]) => { setNote(null); setDraft({ ...draft, [key]: value }); };
  const setCategory = (index: number, patch: Partial<StaffBoardDraft["categories"][number]>) =>
    set("categories", draft.categories.map((c, i) => (i === index ? { ...c, ...patch } : c)));

  const run = async (kind: Busy, path: string, method: "PUT" | "POST", body?: unknown) => {
    const forGuild = guildId;
    setBusy(kind); setNote(null); setConfirm(null);
    try {
      const { data } = await apiFetchWithMeta<StaffBoardInfo>(`/guilds/${forGuild}/staff-board${path}`, { method, body: JSON.stringify(body ?? {}) });
      if (active.current !== forGuild) return;
      setInfo(data);
      setDraft(draftOf(data.config));
      const messages: Record<string, string> = {
        created: "Panoul a fost publicat în canal.", edited: "Panoul din canal a fost actualizat.", recreated: "Panoul a fost refăcut.",
        unchanged: "Panoul era deja la zi.", disabled: "Panoul a fost oprit. Mesajul rămâne în canal, marcat ca oprit.", skipped: "Panoul nu e publicat încă.",
      };
      if (data.panelUpdate) setNote({ tone: "bad", text: `Salvat, dar panoul din Discord nu a putut fi actualizat: ${data.panelUpdate}` });
      else setNote({ tone: "plain", text: kind === "save" ? "Salvat." : messages[data.action ?? ""] ?? "Gata." });
      void loadPreview(null);
    } catch (e) {
      if (active.current === forGuild) setNote({ tone: "bad", text: e instanceof Error ? e.message : "Nu a mers. Încearcă din nou." });
    } finally {
      setBusy("");
    }
  };
  const save = () => run("save", "", "PUT", draft);
  const action = (mode: "publish" | "refresh" | "recreate") => run(mode, "/action", "POST", { mode });
  const refreshPreview = async () => { setBusy("preview"); await loadPreview(draft); setBusy(""); };

  const t = info.totals;
  const published = Boolean(info.config.messageId);
  const state = info.config.lastError ? "error" : !info.config.enabled ? "off" : published ? "live" : "draft";

  return (
    <div className="pn sb" style={{ "--tc": "#E2B467" } as React.CSSProperties} data-testid="staff-board-page">
      <PageHead
        icon={<Ico name="users" />} guildName="Comunitate" title="Staff Hall"
        lede="Un singur mesaj în canalul ales, cu tot staff-ul și statusul lui live: cine e online, cine e ocupat și de cât timp lipsește cineva."
        summary={t ? (
          <div className="pn-sum sb-sum" data-testid="staff-board-totals">
            <b>{t.present}</b><span>online<br />acum</span>
            <b className="is-off">{t.offline}</b><span>offline</span>
          </div>
        ) : null}
      />

      <div className={cx("sb-state", `is-${state}`)} role="status" data-testid="staff-board-state">
        <i aria-hidden="true" />
        <span>
          {state === "live" ? <>Panoul e publicat și se actualizează live{info.lastUpdateAt ? `, ultima editare la ${new Date(info.lastUpdateAt).toLocaleTimeString("ro-RO")}` : ""}.</>
            : state === "draft" ? "Panoul nu e publicat încă. Alege canalul și rolurile, salvează, apoi apasă „Publică panoul”."
              : state === "off" ? "Panoul e oprit." : info.config.lastError}
        </span>
        {info.messageUrl ? <a href={info.messageUrl} target="_blank" rel="noopener noreferrer">Deschide în Discord</a> : null}
      </div>
      {!info.presenceIntent ? (
        <Note tone="warn">Botul nu primește statusurile Discord (Presence Intent e oprit). Membrii apar cu „Status necunoscut” până pornești intent-ul în Discord Developer Portal și variabila <code>DISCORD_PRIVILEGED_INTENTS_ENABLED</code>.</Note>
      ) : null}
      {note ? <Note tone={note.tone} role={note.tone === "bad" ? "alert" : "status"}>{note.text}</Note> : null}

      <div className="sb-grid">
        <div className="sb-left">
          <section className="pn-card" aria-labelledby="sb-where">
            <h2 className="pn-card-t" id="sb-where">Unde apare</h2>
            <Fields>
              <SwitchField label="Panoul e pornit" hint="Oprit, mesajul rămâne în canal, marcat ca oprit, și nu se mai actualizează." checked={draft.enabled} onChange={(v) => set("enabled", v)} testId="staff-board-enabled" />
              <ChannelField wide label="Canalul panoului" hint="Botul nu îl pune niciodată în alt canal. Dacă lipsește o permisiune, îți spune aici care." value={draft.channelId} channels={metadata?.channels} onChange={(v) => set("channelId", v ?? "")} />
              <Fld label="Titlul">
                <input className="pn-inp" value={draft.title} maxLength={STAFF_LIMITS.title} onChange={(e) => set("title", e.target.value)} data-testid="staff-board-title" />
              </Fld>
              <Fld label="Sub titlu">
                <input className="pn-inp" value={draft.subtitle} maxLength={STAFF_LIMITS.subtitle} onChange={(e) => set("subtitle", e.target.value)} />
              </Fld>
              <NumField label="Refresh" hint="Cât de des se recalculează timpul offline. Mesajul se editează doar când se schimbă ceva." value={draft.refreshSeconds} onChange={(v) => set("refreshSeconds", v ?? 60)} min={STAFF_LIMITS.refreshMin} max={STAFF_LIMITS.refreshMax} unit="secunde" />
            </Fields>
          </section>

          <section className="pn-card" aria-labelledby="sb-show">
            <h2 className="pn-card-t" id="sb-show">Ce se vede</h2>
            <Fields>
              <SwitchField label="Avatarele" hint="La un staff foarte mare, Discord nu permite câte un avatar pentru fiecare; atunci panoul trece singur la listă." checked={draft.showAvatars} onChange={(v) => set("showAvatars", v)} />
              <SwitchField label="De cât timp e offline" hint="„Offline de 18 minute”, din momentul în care botul l-a văzut plecând." checked={draft.showOfflineTime} onChange={(v) => set("showOfflineTime", v)} />
              <SwitchField label="Ultima activitate observată" hint="Ultima dată când botul l-a văzut online sau scriind pe server." checked={draft.showLastSeen} onChange={(v) => set("showLastSeen", v)} />
              <SwitchField label="Și pe pagina publică" hint="Staff-ul apare și pe codelinked.app/server, la „Staff-ul acum”, cu aceleași categorii și ce alegi mai sus." checked={draft.showOnSite} onChange={(v) => set("showOnSite", v)} testId="staff-board-site" />
              <SwitchField label="Activitatea din Discord" hint="„Joacă Minecraft” sau statusul personalizat. E vizibilă pentru toți din canal; las-o oprită dacă staff-ul nu vrea asta." checked={draft.showActivity} onChange={(v) => set("showActivity", v)} />
            </Fields>
          </section>

          <section className="pn-card sb-cats" aria-labelledby="sb-cats">
            <h2 className="pn-card-t" id="sb-cats">Categoriile staff-ului<small>în ordinea de pe panou</small></h2>
            {info.suggestion && !published ? <p className="pn-fh sb-hint">Am pus rolurile care par de staff, după nume. Verifică-le înainte să salvezi.</p> : null}
            <ol className="sb-cat-list">
              {draft.categories.map((category, index) => (
                <li key={category.id} className={cx("sb-cat", category.hidden && "is-hidden")} style={{ "--cc": category.color } as React.CSSProperties} data-testid={`staff-category-${category.id}`}>
                  <div className="sb-cat-h">
                    <span className="sb-cat-order">
                      <button type="button" className="sb-icon-btn" aria-label={`Mută ${category.name} mai sus`} disabled={index === 0} onClick={() => set("categories", moveCategory(draft.categories, index, -1))}>↑</button>
                      <button type="button" className="sb-icon-btn" aria-label={`Mută ${category.name} mai jos`} disabled={index === draft.categories.length - 1} onClick={() => set("categories", moveCategory(draft.categories, index, 1))}>↓</button>
                    </span>
                    <input className="pn-inp sb-emoji" aria-label={`Iconița categoriei ${category.name}`} value={category.icon} maxLength={STAFF_LIMITS.icon} onChange={(e) => setCategory(index, { icon: e.target.value })} />
                    <input className="pn-inp sb-name" aria-label="Numele categoriei" value={category.name} maxLength={STAFF_LIMITS.categoryName} onChange={(e) => setCategory(index, { name: e.target.value })} />
                    <label className="sb-color" title="Culoarea categoriei">
                      <span className="pn-sr">Culoarea categoriei {category.name}</span>
                      <input type="color" value={category.color} onChange={(e) => setCategory(index, { color: e.target.value.toUpperCase() })} />
                    </label>
                    <button type="button" className={cx("sb-icon-btn", category.hidden && "is-on")} aria-pressed={category.hidden} aria-label={category.hidden ? `Arată ${category.name}` : `Ascunde ${category.name}`} onClick={() => setCategory(index, { hidden: !category.hidden })}>
                      <Ico name={category.hidden ? "x" : "eye"} />
                    </button>
                    <button type="button" className="sb-icon-btn" aria-label={`Șterge ${category.name}`} disabled={draft.categories.length <= 1} onClick={() => set("categories", draft.categories.filter((_, i) => i !== index))}>
                      <Ico name="trash" />
                    </button>
                  </div>
                  {category.hidden ? <p className="pn-fh">Ascunsă: membrii ei nu apar pe panou.</p> : (
                    <IdPicker
                      label="Rolurile" kind="role" options={roles} selected={category.roleIds} max={STAFF_LIMITS.rolesPerCategory}
                      onChange={(next) => set("categories", assignRoles(draft.categories, index, next))} testId={`staff-roles-${category.id}`}
                    />
                  )}
                </li>
              ))}
            </ol>
            {draft.categories.length < STAFF_LIMITS.categories ? (
              <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => set("categories", [...draft.categories, newCategory(draft.categories)])}><Ico name="plus" />Adaugă categorie</button>
            ) : null}
          </section>
        </div>

        <aside className="sb-right" aria-label="Previzualizare și publicare">
          <div className="sb-preview-h">
            <h2>Cum arată în Discord</h2>
            <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => void refreshPreview()} disabled={busy !== ""} data-testid="staff-board-preview">
              {busy === "preview" ? <Spinner /> : <Ico name="eye" />}Previzualizează
            </button>
          </div>
          <DiscordPreview preview={preview} titleFallback={draft.title} />
          {dirty ? <p className="pn-fh">Previzualizarea arată setările salvate. Apasă „Previzualizează” ca s-o vezi cu schimbările tale.</p> : null}

          <div className="sb-actions">
            <button type="button" className="pn-btn" disabled={busy !== "" || dirty || !info.config.enabled} onClick={() => void action("publish")} data-testid="staff-board-publish">
              {busy === "publish" ? <Spinner /> : <Ico name="send" />}{published ? "Publică din nou" : "Publică panoul"}
            </button>
            <button type="button" className="pn-btn-ghost" disabled={busy !== "" || !published || !info.config.enabled} onClick={() => void action("refresh")} data-testid="staff-board-refresh">
              {busy === "refresh" ? <Spinner /> : <Ico name="refresh" />}Actualizează acum
            </button>
            {confirm === "recreate" ? (
              <span className="sb-confirm">Șterg mesajul și fac altul?
                <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => setConfirm(null)}>Nu</button>
                <button type="button" className="pn-btn pn-btn-sm" onClick={() => void action("recreate")}>{busy === "recreate" ? <Spinner /> : null}Da, recreează</button>
              </span>
            ) : (
              <button type="button" className="pn-btn-ghost" disabled={busy !== "" || dirty || !info.config.enabled} onClick={() => setConfirm("recreate")} data-testid="staff-board-recreate"><Ico name="stairs" />Recreează panoul</button>
            )}
            {confirm === "disable" ? (
              <span className="sb-confirm">Oprești panoul?
                <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => setConfirm(null)}>Nu</button>
                <button type="button" className="pn-btn pn-btn-sm sb-danger" onClick={() => void run("disable", "/disable", "POST")}>{busy === "disable" ? <Spinner /> : null}Da, oprește</button>
              </span>
            ) : (
              <button type="button" className="pn-btn-ghost sb-off" disabled={busy !== "" || !info.config.enabled} onClick={() => setConfirm("disable")} data-testid="staff-board-disable"><Ico name="power" />Dezactivează</button>
            )}
            {dirty ? <p className="pn-fh">Salvează schimbările înainte să publici.</p> : null}
          </div>
        </aside>
      </div>

      {dirty ? (
        <SaveBar
          changed={[{ key: "staff", label: "Staff Hall" }]} saving={busy === "save"} blocked={Boolean(problem)}
          onSave={() => void save()} onDiscard={() => { setDraft(saved); setNote(null); }} testId="staff-board"
        />
      ) : null}
      {dirty && problem ? <Note tone="warn">{problem}</Note> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Mesajul, cum îl vede Discord                                        */
/* ------------------------------------------------------------------ */

function Avatar({ member }: { member: BoardMember }) {
  return (
    <span className="dp-ava" style={{ "--st": STATUS_COLOR[member.status] } as React.CSSProperties}>
      {member.avatarUrl ? <img src={member.avatarUrl} alt="" loading="lazy" /> : <span aria-hidden="true">{member.name.slice(0, 1)}</span>}
      <i aria-hidden="true" />
    </span>
  );
}

function DiscordPreview({ preview, titleFallback }: { preview: StaffBoardPreview | null; titleFallback: string }) {
  if (!preview) {
    return <div className="dp dp-empty">Previzualizarea apare după ce botul vede serverul și alegi rolurile.</div>;
  }
  const { view } = preview;
  const t = view.totals;
  const avatars = preview.mode === "avatars";
  return (
    <div className="dp" data-testid="staff-board-discord-preview">
      <div className="dp-msg">
        <span className="dp-bot" aria-hidden="true">O</span>
        <div className="dp-body">
          <div className="dp-author"><b>Oracolul Cenușii</b><span className="dp-app">APP</span><small>azi</small></div>

          <div className="dp-box" style={{ "--ac": "#E2B467" } as React.CSSProperties}>
            <div className="dp-banner" aria-hidden="true">
              <span className="dp-torch dp-torch--l" /><span className="dp-torch dp-torch--r" />
              <b>{(view.title || titleFallback).toUpperCase()}</b>
              {view.subtitle ? <small>{view.subtitle}</small> : null}
              <span className="dp-shields">{view.categories.map((c) => <i key={c.id} style={{ "--cc": c.color } as React.CSSProperties} />)}</span>
            </div>
            <div className="dp-section">
              <div>
                <p className="dp-h2">🏰 {view.title || titleFallback}</p>
                <p className="dp-sub">{view.subtitle ? `${view.subtitle} · ` : ""}<b>{preview.guildName}</b></p>
                <p>🟢 <b>{t.present} online</b>&nbsp;&nbsp; ⚫ <b>{t.offline} offline</b>{t.unknown ? <>&nbsp;&nbsp; ❔ <b>{t.unknown}</b> necunoscut</> : null}</p>
                {t.idle || t.dnd ? <p className="dp-sub">🟢 {t.online} activi · 🌙 {t.idle} idle · ⛔ {t.dnd} DND</p> : null}
                <p><em>{t.online ? "🟢" : t.present ? "🌙" : "⚫"} {view.availability}</em></p>
              </div>
              {preview.iconUrl ? <img className="dp-thumb" src={preview.iconUrl} alt="" /> : null}
            </div>
          </div>

          {view.categories.length === 0 ? <div className="dp-box dp-none">Nu e niciun membru cu rolurile alese.</div> : null}
          {view.categories.map((category) => (
            <div key={category.id} className="dp-box" style={{ "--ac": category.color } as React.CSSProperties}>
              <p className="dp-h3">{category.icon}&nbsp; {category.name.toUpperCase()}</p>
              <p className="dp-sub">{category.online}/{category.members.length} online</p>
              <ul className={cx("dp-members", !avatars && "is-list")}>
                {category.members.map((member) => (
                  <li key={member.userId} className={cx("dp-member", `is-${member.status}`)}>
                    <div>
                      <p>{member.icon} <b>{member.name}</b></p>
                      <p className="dp-sub">{member.line}</p>
                      {member.detail ? <p className="dp-sub">{member.status === "offline" ? "" : "✦ "}{member.detail}</p> : null}
                    </div>
                    {avatars ? <Avatar member={member} /> : null}
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <p className="dp-sub dp-foot">✦ Status sincronizat live · actualizat la {new Date().toLocaleTimeString("ro-RO")}</p>
        </div>
      </div>
    </div>
  );
}
