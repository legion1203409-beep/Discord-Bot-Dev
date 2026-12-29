/**
 * Pagina „Camera ta”: canalul care face camere vocale proprii, anunțurile
 * „Caut coechipieri” și camerele deschise acum.
 */
import "./panel.css";
import "./suggestions.css";
import "./staff-activity.css";
import React, { useCallback, useEffect, useState } from "react";
import { apiFetchWithMeta, useActiveGuild } from "../../../hooks/use-moderation-api";
import { PanelContext, usePanel } from "./context";
import { isValidInteger } from "./model";
import { PageHead, PanelState, SaveBar, useConfigDraft } from "./draft";
import { ChannelField, Fields, Fld, Ico, Note, NumField, SectionCard, Spinner, SwitchField, roleOptions, type ChannelOption } from "./fields";
import { PageReset } from "./reset";

const SECTIONS = [{ key: "voiceRooms", label: "Camera ta" }] as const;
type Settings = { enabled?: boolean; hubChannelId?: string | null; lfgChannelId?: string | null; lfgRoleId?: string | null; defaultLimit?: number; maxRooms?: number; cooldownSeconds?: number };
type OpenRoom = { id: string; name: string; owner: string; people: number; limit: number; state: "open" | "locked" | "hidden"; game: string | null };

export function voiceRoomsProblem(settings: Settings | undefined): string {
  if (!settings) return "";
  if (settings.enabled && !settings.hubChannelId) return "Fă sau alege canalul „Fă-ți camera” înainte să pornești.";
  const limits = [[settings.defaultLimit, 0, 99], [settings.maxRooms, 1, 45], [settings.cooldownSeconds, 0, 600]] as const;
  return limits.some(([value, min, max]) => value !== undefined && !isValidInteger(value, min, max)) ? "Un număr e în afara limitelor. Verifică rândurile cu roșu." : "";
}

const isVoice = (channel: ChannelOption) => ["2", "GuildVoice"].includes(String(channel.type));
const STATES = { open: "🔓 Deschisă", locked: "🔒 Încuiată", hidden: "👻 Ascunsă" } as const;

function OpenRooms() {
  const { guildId } = useActiveGuild();
  const [rooms, setRooms] = useState<OpenRoom[] | null>(null);
  const [error, setError] = useState(false);
  const load = useCallback(async () => {
    try {
      const { data } = await apiFetchWithMeta<{ rooms: OpenRoom[] }>(`/guilds/${guildId}/voice-rooms`);
      setRooms(data.rooms); setError(false);
    } catch { setError(true); }
  }, [guildId]);
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 20_000);
    return () => window.clearInterval(timer);
  }, [load]);
  return (
    <SectionCard title="Camere deschise acum" testId="voice-rooms-open">
      {error ? <Note tone="bad" role="alert">Nu am putut citi camerele. Mai încerc singur în câteva secunde.</Note>
        : rooms === null ? <p className="pn-fh"><Spinner /> Se citesc camerele…</p>
        : rooms.length ? (
          <div className="sa-table-wrap" tabIndex={0} role="region" aria-label="Camere deschise">
            <table className="sa-table">
              <thead><tr><th scope="col">Camera</th><th scope="col">Stăpân</th><th scope="col">Persoane</th><th scope="col">Stare</th><th scope="col">Caută pentru</th></tr></thead>
              <tbody>{rooms.map((room) => (
                <tr key={room.id}><th scope="row">{room.name}</th><td>{room.owner}</td><td>{room.people}{room.limit ? ` din ${room.limit}` : ""}</td><td>{STATES[room.state]}</td><td>{room.game ?? "Nu caută"}</td></tr>
              ))}</tbody>
            </table>
          </div>
        ) : <p className="pn-fh">Nicio cameră deschisă. Apar aici când cineva intră pe „Fă-ți camera”.</p>}
    </SectionCard>
  );
}

function Module() {
  const { config, set, channels, roles, createChannel, creating, createDisabled } = usePanel();
  const settings: Settings = config?.voiceRooms ?? {};
  const path = (key: keyof Settings) => ["voiceRooms", key];
  const hub = settings.hubChannelId ?? "";
  const voice = (channels ?? []).filter(isVoice);
  const make = (destination: string, key: keyof Settings) => (createChannel ? () => createChannel(destination, path(key)) : undefined);
  const makeHub = make("voiceRooms.hub", "hubChannelId");
  return (
    <>
      <SectionCard title="Camera fiecăruia" testId="voice-rooms-main">
        <Fields>
          <SwitchField
            label="Camerele pornite" testId="voice-rooms-enabled"
            hint="Cine intră pe canalul de mai jos primește camera lui. Se șterge când pleacă toată lumea."
            checked={Boolean(settings.enabled)} onChange={(next) => set(path("enabled"), next)}
          />
          <Fld label="Canalul „Fă-ți camera”" hint="Camerele apar în aceeași categorie și le văd aceiași oameni care văd acest canal.">
            <div className="pn-chan">
              <select className="pn-inp" aria-label="Canalul vocal Fă-ți camera" data-testid="voice-rooms-hub" value={hub} onChange={(event) => set(path("hubChannelId"), event.target.value || null)}>
                <option value="">Neales</option>
                {hub && !voice.some((channel) => channel.id === hub) ? <option value={hub}>Canal nou sau indisponibil ({hub})</option> : null}
                {voice.map((channel) => <option key={channel.id} value={channel.id}>🔊 {channel.name}</option>)}
              </select>
              {makeHub && !hub ? (
                <button type="button" className="pn-btn-ghost pn-btn-sm" data-testid="voice-rooms-make-hub" disabled={createDisabled || Boolean(creating)} onClick={makeHub}>
                  {creating === "voiceRooms.hub" ? <><Spinner />Se creează</> : <><Ico name="plus" />Creează canalul</>}
                </button>
              ) : null}
            </div>
          </Fld>
          <NumField label="Limita camerelor noi" hint="0 înseamnă fără limită. Fiecare o poate schimba în camera lui." unit="persoane" testId="voice-rooms-limit" value={settings.defaultLimit} min={0} max={99} onChange={(next) => set(path("defaultLimit"), next)} />
          <NumField label="Cel mult deodată" unit="camere" testId="voice-rooms-max" value={settings.maxRooms} min={1} max={45} onChange={(next) => set(path("maxRooms"), next)} />
          <NumField label="Pauză între camere" hint="Cât așteaptă același membru până primește altă cameră." unit="secunde" testId="voice-rooms-cooldown" value={settings.cooldownSeconds} min={0} max={600} onChange={(next) => set(path("cooldownSeconds"), next)} />
        </Fields>
        <figure className="sg-pv" aria-label="Cum arată panoul din cameră" data-testid="voice-rooms-preview">
          <div className="sg-pv-embed">
            <p className="sg-pv-author">🔊 Camera ta</p>
            <p className="sg-pv-body">Stăpânul camerei: <strong>@Deea</strong><br />🔓 Deschisă pentru toți<br />👥 Fără limită de persoane</p>
            <p className="sg-pv-foot">Setările tale rămân pentru data viitoare.</p>
          </div>
          <div className="sg-pv-btns"><span>✏️ Nume</span><span>👥 Limită</span><span>🔒 Încuie</span><span>👻 Ascunde</span></div>
          <div className="sg-pv-btns"><span className="is-up">➕ Invită</span><span className="is-down">🚫 Dă afară</span><span>👑 Dă camera</span><span>✋ Preia camera</span></div>
          <div className="sg-pv-btns"><span>🎮 Caut coechipieri</span></div>
          <figcaption>Panoul apare în chatul camerei. Staff-ul poate intra în orice cameră, chiar încuiată sau ascunsă.</figcaption>
        </figure>
        <Note tone="plain">Numele camerelor trec prin „Cuvinte interzise” din AutoMod, iar linkurile și tag-urile nu sunt acceptate.</Note>
      </SectionCard>
      <SectionCard title="Caut coechipieri" testId="voice-rooms-lfg">
        <Fields>
          <ChannelField
            label="Canalul anunțurilor" hint="Fără canal, butonul le spune membrilor că nu e pus încă."
            value={settings.lfgChannelId ?? null} channels={channels} onChange={(next) => set(path("lfgChannelId"), next)}
            onCreate={settings.lfgChannelId ? undefined : make("voiceRooms.lfg", "lfgChannelId")} creating={creating === "voiceRooms.lfg"} createDisabled={createDisabled}
          />
          <Fld label="Rolul anunțat" hint="Primește tag la fiecare anunț. Un membru poate pune un anunț la 5 minute.">
            <select className="pn-inp" aria-label="Rolul anunțat la Caut coechipieri" data-testid="voice-rooms-role" value={settings.lfgRoleId ?? ""} onChange={(event) => set(path("lfgRoleId"), event.target.value || null)}>
              <option value="">Fără tag</option>
              {(roleOptions(roles) ?? []).map((role) => <option key={role.id} value={role.id}>@{role.name}</option>)}
            </select>
          </Fld>
        </Fields>
        <Note tone="plain">Anunțul arată jocul și câți mai lipsesc. Dispare când se umple camera, când se golește sau după 2 ore.</Note>
      </SectionCard>
      <OpenRooms />
    </>
  );
}

export function VoiceRoomsPage() {
  const draft = useConfigDraft({ sections: SECTIONS, validate: (value) => voiceRoomsProblem(value?.voiceRooms) || null });
  const { api, config } = draft;
  if (draft.status !== "ready" || !api || !config) {
    return (
      <PanelState
        status={draft.status === "ready" ? "loading" : draft.status} error={draft.error}
        onRetry={() => void draft.refetch()} loadingText="Se încarcă camerele…"
      />
    );
  }
  return (
    <PanelContext.Provider value={api}>
      <div className="pn" data-testid="voice-rooms-page" style={{ "--tc": "#C8372D" } as React.CSSProperties}>
        <PageHead
          icon={<Ico name="users" />} guildName={draft.guildName} title="Camera ta"
          lede={config.voiceRooms?.enabled ? "Pornit: fiecare membru își poate face camera lui vocală." : "Oprit. Creează canalul, pornește camerele și salvează."}
        />
        <Module />
        <PageReset name="Camere de voce" api={api} source="config" paths={["voiceRooms"]} />
        <SaveBar changed={draft.changed} saving={draft.saving} onSave={() => void draft.save()} onDiscard={draft.discard} testId="voice-rooms" />
      </div>
    </PanelContext.Provider>
  );
}
