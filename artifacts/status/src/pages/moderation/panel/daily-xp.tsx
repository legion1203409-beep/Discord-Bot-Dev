/**
 * Daily XP, în pagina „Niveluri și XP”: pornire/oprire, canalul panoului,
 * recompensa, cooldown-ul și streak-ul, cu o previzualizare a panoului.
 * Setările se salvează separat de restul nivelurilor (/guilds/:id/daily-xp).
 */
import React, { useEffect, useRef, useState } from "react";
import { apiFetchWithMeta } from "../../../hooks/use-moderation-api";
import { Fields, Fld, Ico, Note, NumField, Spinner, SwitchField, cx } from "./fields";

export interface DailyXpConfig {
  enabled: boolean;
  channelId: string;
  baseXp: number;
  cooldownHours: number;
  streakEnabled: boolean;
  streakBonusXp: number;
  streakMaxDays: number;
  title: string;
  description: string;
  color: string;
  messagesRequired: number;
  announceStreaks: boolean;
  announceChannelId: string;
  messageId: string;
}

interface DailyXpView {
  config: DailyXpConfig;
  channel: { ok: true; name: string } | { ok: false; error: string } | null;
  panelExists: boolean | null;
  claimsInPeriod: number;
  panelUpdate?: string | null;
  action?: "edited" | "created" | "unchanged";
}

type Draft = Omit<DailyXpConfig, "messageId">;
type Channel = { id: string; name: string };

const draftOf = ({ messageId: _m, ...rest }: DailyXpConfig): Draft => ({ ...rest, messagesRequired: rest.messagesRequired ?? 50, announceStreaks: rest.announceStreaks ?? true, announceChannelId: rest.announceChannelId ?? "" });
const same = (a: Draft, b: Draft) => JSON.stringify(a) === JSON.stringify(b);
export const dailyReward = (d: Pick<Draft, "baseXp" | "streakEnabled" | "streakBonusXp" | "streakMaxDays">, streak: number) =>
  d.streakEnabled ? d.baseXp + ((d.streakMaxDays > 0 ? Math.min(Math.max(1, streak), d.streakMaxDays) : Math.max(1, streak)) - 1) * d.streakBonusXp : d.baseXp;

/** Ce nu e bine în setări, ca text pentru om (gol = totul e în regulă). */
export function dailyXpProblem(d: Partial<Draft>): string {
  const n = (v: unknown, min: number, max: number) => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
  if (!n(d.baseXp, 1, 1_000)) return "Recompensa de bază trebuie să fie între 1 și 1000 XP.";
  if (!n(d.cooldownHours, 1, 168)) return "Cooldown-ul trebuie să fie între 1 și 168 de ore.";
  if (!n(d.streakBonusXp, 0, 500)) return "Bonusul de streak trebuie să fie între 0 și 500 XP.";
  if (!n(d.streakMaxDays, 0, 365)) return "Limita bonusului trebuie să fie între 0 (fără limită) și 365 de zile.";
  if (!n(d.messagesRequired, 0, 1_000)) return "Mesajele necesare trebuie să fie între 0 (fără condiție) și 1000.";
  if (!d.title?.trim()) return "Titlul panoului nu poate fi gol.";
  if (!d.description?.trim()) return "Mesajul panoului nu poate fi gol.";
  if (d.enabled && !d.channelId) return "Alege canalul panoului înainte să pornești Daily XP.";
  return "";
}

function Preview({ draft }: { draft: Draft }) {
  const slots = draft.streakMaxDays > 0 ? Math.min(10, draft.streakMaxDays) : 7;
  const lit = draft.streakEnabled ? slots : 0;
  return (
    <div className="dxp-card" aria-label="Previzualizarea panoului Daily XP" data-testid="daily-xp-preview">
      <div className="dxp-head">
        <b>{draft.title || "Daily XP Reward"}</b>
      </div>
      <div className="dxp-body">
        <span className="dxp-gift" aria-hidden="true">🔥</span>
        <div className="dxp-main">
          <div className="dxp-top">
            <span className="dxp-xp">+{draft.baseXp} XP</span>
            <span className={cx("dxp-state", !draft.enabled && "is-off")}>{draft.enabled ? "✓ Ready to claim" : "Oprit"}</span>
          </div>
          {draft.streakEnabled ? <div className="dxp-lvl"><span>+{draft.streakBonusXp} XP în plus pe fiecare zi la rând</span></div> : null}
          <div className="dxp-streak">
            {Array.from({ length: slots }, (_, i) => <span key={i} className={cx("dxp-day", i < lit && "is-lit")}>{i < lit ? "🔥" : ""}</span>)}
            <b>{!draft.streakEnabled ? "fără streak" : draft.streakMaxDays > 0 ? `streak până la +${dailyReward(draft, draft.streakMaxDays)} XP` : "streak fără limită"}</b>
          </div>
        </div>
      </div>
      <button type="button" className="dxp-claim" disabled={!draft.enabled} tabIndex={-1} aria-hidden="true">🎁 Claim Reward</button>
    </div>
  );
}

export function DailyXpSection({ guildId, channels }: { guildId: string; channels: Channel[] }) {
  const [view, setView] = useState<DailyXpView | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"" | "save" | "publish" | "reset">("");
  const [note, setNote] = useState<{ tone: "plain" | "bad"; text: string } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const active = useRef(guildId);
  active.current = guildId;

  useEffect(() => {
    setView(null); setDraft(null); setError(""); setNote(null); setConfirmReset(false);
    const controller = new AbortController();
    void apiFetchWithMeta<DailyXpView>(`/guilds/${guildId}/daily-xp`, { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) { setView(data); setDraft(draftOf(data.config)); } })
      .catch((e: unknown) => { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Daily XP nu a putut fi încărcat."); });
    return () => controller.abort();
  }, [guildId]);

  if (error) return <Note tone="bad" role="alert" testId="daily-xp-load-error">{error}</Note>;
  if (!view || !draft) return <p className="pn-fh"><Spinner /> Se încarcă Daily XP…</p>;

  const saved = draftOf(view.config);
  const dirty = !same(saved, draft);
  const problem = dailyXpProblem(draft);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => { setNote(null); setDraft({ ...draft, [key]: value }); };
  const channel = channels.find((c) => c.id === draft.channelId) ?? null;

  const run = async (kind: "save" | "publish" | "reset", path: string, method: "PUT" | "POST", body?: unknown) => {
    const forGuild = guildId;
    setBusy(kind); setNote(null);
    try {
      const { data } = await apiFetchWithMeta<DailyXpView & { removed?: number }>(`/guilds/${forGuild}/daily-xp${path}`, { method, body: JSON.stringify(body ?? {}) });
      if (active.current !== forGuild) return;
      if (kind === "reset") {
        setNote({ tone: "plain", text: `Revendicările au fost resetate (${data.removed ?? 0}). Toți membrii pot revendica din nou, iar streak-urile pornesc de la 1.` });
        setConfirmReset(false);
        return;
      }
      setView(data); setDraft(draftOf(data.config));
      if (data.panelUpdate) setNote({ tone: "bad", text: `Salvat, dar panoul din Discord nu a putut fi actualizat: ${data.panelUpdate}` });
      else if (kind === "publish") setNote({ tone: "plain", text: data.action === "created" ? "Panoul a fost publicat în canal." : "Panoul din canal a fost actualizat." });
      else setNote({ tone: "plain", text: "Salvat." });
    } catch (e) {
      if (active.current === forGuild) setNote({ tone: "bad", text: e instanceof Error ? e.message : "Nu a mers. Încearcă din nou." });
    } finally {
      setBusy("");
    }
  };

  const channelState = view.channel && !dirty
    ? view.channel.ok
      ? <Note tone="plain" testId="daily-xp-channel-ok">Botul poate scrie în #{view.channel.name}. {view.panelExists ? "Panoul e publicat." : "Panoul nu e publicat încă."} {view.claimsInPeriod} {view.claimsInPeriod === 1 ? "revendicare" : "revendicări"} în ultimele {view.config.cooldownHours} h.</Note>
      : <Note tone="bad" role="alert" testId="daily-xp-channel-bad">{view.channel.error}</Note>
    : null;

  return (
    <section className="pn-card xp-set dxp" aria-labelledby="dxp-t" data-testid="daily-xp">
      <h3 className="pn-card-t" id="dxp-t">
        <span className="xp-set-t"><span className="xp-set-ic" aria-hidden="true"><Ico name="star" /></span>Daily XP</span>
        <small>{saved.enabled ? "pornit" : "oprit"}</small>
      </h3>
      <div className="dxp-grid">
        <div>
          <div className="dxp-power">
            <button
              type="button" className={cx(draft.enabled ? "pn-btn-ghost" : "pn-btn")} data-testid="daily-xp-toggle"
              onClick={() => set("enabled", !draft.enabled)} aria-pressed={draft.enabled}
            >
              <Ico name="power" />{draft.enabled ? "Dezactivează Daily XP" : "Activează Daily XP"}
            </button>
            <span className="pn-fh">{draft.messagesRequired > 0 ? `Membrii scriu ${draft.messagesRequired} mesaje în ${draft.cooldownHours} h, apoi apasă „Claim Reward”.` : `Membrii apasă „Claim Reward” o dată la ${draft.cooldownHours} h.`} XP-ul intră în nivel, roluri și clasament.</span>
          </div>
          <Fields>
            <Fld wide label="Canalul panoului" hint="Un singur panou permanent pe server. Botul nu îl pune niciodată în alt canal.">
              <select className="pn-inp" aria-label="Canalul panoului Daily XP" data-testid="daily-xp-channel" value={draft.channelId} onChange={(e) => set("channelId", e.target.value)}>
                <option value="">Alege un canal</option>
                {draft.channelId && !channel ? <option value={draft.channelId}>Canal indisponibil · {draft.channelId}</option> : null}
                {channels.map((c) => <option key={c.id} value={c.id}>#{c.name}</option>)}
              </select>
            </Fld>
            <NumField label="Recompensa de bază" value={draft.baseXp} min={1} max={1000} unit="XP" onChange={(v) => set("baseXp", v ?? NaN)} testId="daily-xp-base" />
            <NumField label="Mesaje necesare" hint="Câte mesaje scrie membrul în 24 h ca să deblocheze recompensa. La ultimul, botul îi răspunde cu butonul de claim. Fără ele, focul se stinge. 0 = fără condiție." value={draft.messagesRequired} min={0} max={1000} unit="mesaje" onChange={(v) => set("messagesRequired", v ?? NaN)} testId="daily-xp-messages" />
            <NumField label="Cooldown" value={draft.cooldownHours} min={1} max={168} unit="ore" onChange={(v) => set("cooldownHours", v ?? NaN)} testId="daily-xp-cooldown" />
            <SwitchField label="Streak zilnic" hint="Streak-ul se pierde dacă membrul nu revine într-o perioadă după ce recompensa e iar disponibilă." checked={draft.streakEnabled} onChange={(v) => set("streakEnabled", v)} testId="daily-xp-streak" />
            {draft.streakEnabled ? (
              <>
                <NumField label="Bonus pe zi de streak" value={draft.streakBonusXp} min={0} max={500} unit="XP" onChange={(v) => set("streakBonusXp", v ?? NaN)} testId="daily-xp-bonus" />
                <NumField label="Limita bonusului" hint="0 = fără limită: bonusul crește cu fiecare zi la rând." value={draft.streakMaxDays} min={0} max={365} unit="zile" onChange={(v) => set("streakMaxDays", v ?? NaN)} testId="daily-xp-maxdays" />
              </>
            ) : null}
            {draft.streakEnabled ? (
              <>
                <SwitchField label="Anunț la streak-uri mari" hint="Mesaj public la 7, 14, 21, 28 și 35 de zile la rând (când focul își schimbă culoarea), apoi la 50, 100 și din 100 în 100." checked={draft.announceStreaks} onChange={(v) => set("announceStreaks", v)} testId="daily-xp-announce" />
                {draft.announceStreaks ? (
                  <Fld wide label="Canalul anunțurilor de streak" hint="Implicit apar în canalul de nivel nou (setat mai sus, la „Anunțul de nivel nou”), ca un level up normal.">
                    <select className="pn-inp" aria-label="Canalul anunțurilor de streak" data-testid="daily-xp-announce-channel" value={draft.announceChannelId} onChange={(e) => set("announceChannelId", e.target.value)}>
                      <option value="">Canalul de nivel nou (implicit)</option>
                      {draft.announceChannelId && !channels.some((c) => c.id === draft.announceChannelId) ? <option value={draft.announceChannelId}>Canal indisponibil · {draft.announceChannelId}</option> : null}
                      {channels.map((c) => <option key={c.id} value={c.id}>#{c.name}</option>)}
                    </select>
                  </Fld>
                ) : null}
              </>
            ) : null}
            <Fld wide label="Titlul panoului">
              <input className="pn-inp" maxLength={256} value={draft.title} onChange={(e) => set("title", e.target.value)} aria-label="Titlul panoului Daily XP" />
            </Fld>
            <Fld wide label="Mesajul panoului">
              <textarea className="pn-inp" rows={3} maxLength={1500} value={draft.description} onChange={(e) => set("description", e.target.value)} aria-label="Mesajul panoului Daily XP" />
            </Fld>
            <Fld label="Culoarea">
              <label className="xp-color"><input type="color" value={draft.color} onChange={(e) => set("color", e.target.value)} aria-label="Culoarea panoului Daily XP" /><code>{draft.color.toUpperCase()}</code></label>
            </Fld>
          </Fields>
        </div>
        <div className="dxp-side">
          <span className="xp-hero-k">Așa arată panoul</span>
          <Preview draft={draft} />
          {draft.streakEnabled ? <p className="pn-fh">Ziua 1: +{dailyReward(draft, 1)} XP · ziua 2: +{dailyReward(draft, 2)} XP · ziua 7: +{dailyReward(draft, 7)} XP · ziua 30: +{dailyReward(draft, 30)} XP{draft.streakMaxDays > 0 ? ` · nu mai crește după ziua ${draft.streakMaxDays}` : " · și tot așa, fără limită"}</p> : null}
          {channelState}
        </div>
      </div>

      {dirty && problem ? <Note tone="bad" role="alert" testId="daily-xp-problem">{problem}</Note> : null}
      {note ? <Note tone={note.tone} role={note.tone === "bad" ? "alert" : "status"} testId="daily-xp-note">{note.text}</Note> : null}

      <div className="dxp-actions">
        {dirty ? (
          <>
            <button type="button" className="pn-btn-ghost" disabled={Boolean(busy)} onClick={() => { setDraft(saved); setNote(null); }}>Renunță</button>
            <button type="button" className="pn-btn" data-testid="daily-xp-save" disabled={Boolean(busy) || Boolean(problem)} onClick={() => void run("save", "", "PUT", draft)}>
              {busy === "save" ? <Spinner /> : <Ico name="check" />}Salvează Daily XP
            </button>
          </>
        ) : (
          <button type="button" className="pn-btn" data-testid="daily-xp-publish" disabled={Boolean(busy) || !saved.enabled || !saved.channelId} onClick={() => void run("publish", "/publish", "POST")}>
            {busy === "publish" ? <Spinner /> : <Ico name="send" />}{view.panelExists ? "Republică panoul" : "Publică panoul"}
          </button>
        )}
        {confirmReset ? (
          <span className="dxp-confirm">
            Resetezi revendicările și streak-urile tuturor membrilor?
            <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => setConfirmReset(false)}>Nu</button>
            <button type="button" className="pn-btn pn-btn-sm" data-testid="daily-xp-reset-yes" disabled={Boolean(busy)} onClick={() => void run("reset", "/reset", "POST")}>
              {busy === "reset" ? <Spinner /> : <Ico name="trash" />}Da, resetează
            </button>
          </span>
        ) : (
          <button type="button" className="pn-btn-ghost" data-testid="daily-xp-reset" disabled={Boolean(busy)} onClick={() => setConfirmReset(true)}><Ico name="refresh" />Resetează revendicările</button>
        )}
      </div>
    </section>
  );
}
