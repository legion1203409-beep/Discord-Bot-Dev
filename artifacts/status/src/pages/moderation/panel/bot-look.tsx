/**
 * Pagina „Hainele botului”: poza, bannerul și statusul se schimbă singure după
 * sezon. O vede doar proprietarul botului, pe Regatul Cenușii. Fiecare
 * schimbare se aplică pe loc, fără buton de salvare.
 */
import "./panel.css";
import "./bot-look.css";
import React, { useCallback, useEffect, useState } from "react";
import { Redirect } from "wouter";
import { apiFetchWithMeta, useActiveGuild, useSession } from "../../../hooks/use-moderation-api";
import { PageHead, PanelState } from "./draft";
import { Fields, Ico, Note, SectionCard, Spinner, SwitchField, cx } from "./fields";
import { ownerOnMain } from "./hub-model";

export type Look = { id: string; label: string; emoji: string; when: string; status: string };
export type LookView = {
  enabled: boolean; status: boolean; seasons: string[]; pinned: string | null; today: string | null; error: string | null;
  worn: { season: string; at: string } | null; looks: Look[];
};

/** O propoziție despre ce poartă acum și de ce. */
export function lookLede(view: LookView): string {
  const name = (id: string | null) => view.looks.find((look) => look.id === id)?.label ?? "";
  if (view.worn) return view.pinned ? `Acum poartă hainele de ${name(view.worn.season)}, puse de tine. Le ține până le scoți.` : `Acum poartă hainele de ${name(view.worn.season)}. Le schimbă singur când se termină sezonul.`;
  if (!view.enabled) return "Acum arată ca de obicei. Pornește schimbarea automată sau pune tu un sezon de mai jos.";
  return "Acum arată ca de obicei. Se schimbă singur când începe un sezon ales de tine.";
}

export function BotLookPage() {
  const { guildId } = useActiveGuild();
  const { session, loading } = useSession();
  if (loading) return <PanelState status="loading" error={null} onRetry={() => {}} loadingText="Se verifică accesul…" />;
  return ownerOnMain(Boolean(session?.isBotOwner), guildId) && guildId ? <Wardrobe guildId={guildId} /> : <Redirect to="/" replace />;
}

function Wardrobe({ guildId }: { guildId: string }) {
  const [view, setView] = useState<LookView | null>(null);
  const [failed, setFailed] = useState<Error | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "plain" | "bad"; text: string } | null>(null);
  const load = useCallback(async () => {
    setFailed(null);
    try { setView((await apiFetchWithMeta<LookView>(`/guilds/${guildId}/bot-look`)).data); } catch (error) { setFailed(error instanceof Error ? error : new Error("Nu am putut citi hainele botului.")); }
  }, [guildId]);
  useEffect(() => { void load(); }, [load]);

  const send = async (what: string, body: object, done: string) => {
    setBusy(what); setMessage(null);
    try {
      setView((await apiFetchWithMeta<LookView>(`/guilds/${guildId}/bot-look`, { method: "PUT", body: JSON.stringify(body) })).data);
      setMessage({ tone: "plain", text: done });
    } catch (error) { setMessage({ tone: "bad", text: error instanceof Error ? error.message : "Nu s-a putut schimba." }); } finally { setBusy(null); }
  };
  if (!view) return <PanelState status={failed ? "error" : "loading"} error={failed} onRetry={() => void load()} loadingText="Se deschide garderoba…" />;

  const settings = { enabled: view.enabled, status: view.status, seasons: view.seasons };
  const change = (what: string, next: Partial<typeof settings>, done: string) => void send(what, { settings: { ...settings, ...next } }, done);
  const image = (id: string, part: "avatar" | "banner") => `/api/moderation/guilds/${guildId}/bot-look/${id}/${part}`;
  return (
    <div className="pn bl" data-testid="bot-look-page" style={{ "--tc": "#C8372D" } as React.CSSProperties}>
      <PageHead icon={<Ico name="moon" />} guildName="Doar pentru tine" title="Hainele botului" lede={lookLede(view)} />
      {view.error && !message ? <Note tone="warn">{view.error}</Note> : null}
      <div aria-live="polite">{message ? <Note tone={message.tone}>{message.text}</Note> : null}</div>
      <SectionCard title="Cum se schimbă" testId="look-settings">
        <Fields>
          <SwitchField label="Se schimbă singur" testId="look-enabled" disabled={busy !== null} checked={view.enabled} hint="La începutul sezonului își pune hainele, iar la sfârșit revine la poza de acum."
            onChange={(next) => change("settings", { enabled: next }, next ? "Pornit. Botul se schimbă singur după sezon." : "Oprit.")} />
          <SwitchField label="Și textul de sub nume" testId="look-status" disabled={busy !== null} checked={view.status} hint="Apare lângă nume cât poartă hainele, pe toate serverele unde e botul."
            onChange={(next) => change("settings", { status: next }, "Salvat.")} />
        </Fields>
        <Note tone="plain">Poza și bannerul se schimbă doar pe Regatul Cenușii. Pe alte servere botul arată ca până acum.</Note>
      </SectionCard>
      <ul className="bl-grid">
        {view.looks.map((look) => {
          const on = view.worn?.season === look.id, auto = view.seasons.includes(look.id);
          return (
            <li key={look.id} className={cx("bl-card", on && "is-on")} data-testid={`look-${look.id}`}>
              <img className="bl-banner" src={image(look.id, "banner")} alt="" loading="lazy" width={1600} height={565} />
              <img className="bl-face" src={image(look.id, "avatar")} alt={`Poza botului de ${look.label}`} loading="lazy" width={512} height={512} />
              <div className="bl-body">
                <h2>{look.label}</h2>
                {view.status ? <p className="bl-status">{look.status}</p> : null}
                <p className="bl-when">{look.when}{view.today === look.id ? ". E sezonul de acum." : ""}</p>
                <label className="bl-auto">
                  <input type="checkbox" checked={auto} disabled={busy !== null} onChange={(event) => change("settings", { seasons: event.target.checked ? [...view.seasons, look.id] : view.seasons.filter((id) => id !== look.id) }, "Salvat.")} />
                  Se pune singur în sezon
                </label>
                <button type="button" className={on ? "pn-btn-ghost pn-btn-sm" : "pn-btn pn-btn-sm"} disabled={busy !== null} data-testid={`look-wear-${look.id}`}
                  onClick={() => void send(look.id, { pinned: on ? null : look.id }, on ? "Gata, am scos hainele." : `Gata, botul poartă hainele de ${look.label}.`)}>
                  {busy === look.id ? <Spinner /> : <Ico name={on ? "refresh" : "star"} />}{busy === look.id ? "Se schimbă…" : on ? "Scoate hainele" : "Pune acum"}
                </button>
                {on && view.enabled && !view.pinned ? <p className="bl-when">Dacă le scoți, se oprește și schimbarea automată.</p> : null}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
