/**
 * Pagina „Camera ta”: canalul care face camere vocale proprii, anunțurile
 * „Caut coechipieri” și camerele deschise acum.
 */
import "./panel.css";
import "./suggestions.css";
import "./staff-activity.css";
import React, { useCallback, useEffect, useState } from "react";
import { apiFetchWithMeta, useActiveGuild } from "../../../hooks/use-moderation-api";
import { MessageToolsContext, useMessageTools } from "./bot-draft";
import { PanelContext, usePanel } from "./context";
import { DiscordPanel } from "./discord-panel";
import { PageHead, PanelState, SaveBar, useConfigDraft } from "./draft";
import { ChannelField, Fields, Fld, Ico, Note, NumField, SectionCard, Spinner, SwitchField, roleOptions, type ChannelOption } from "./fields";
import { PublishRow, useKeptPanel } from "./kept-panel";
import { EmojiTextField, ImageUrlField } from "./message-fields";
import { ChannelRow } from "./rules";
import { PageReset } from "./reset";
import { isMessageImageUrl } from "./verification-model";
import { voiceRoomsProblem, type Settings } from "./voice-rooms-model";
import { VOICE_PANEL_COLOR, VOICE_PANEL_FOOT, VOICE_PANEL_HALL, VOICE_PANEL_LIST, VOICE_PANEL_TEXTS, voicePanelBlocks } from "./voice-panel-text";

const SECTIONS = [{ key: "voiceRooms", label: "Camera ta" }] as const;
type OpenRoom = { id: string; name: string; owner: string; people: number; limit: number; state: "open" | "locked" | "hidden"; game: string | null };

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
        ) : <p className="pn-fh">Nicio cameră deschisă. Apar aici când cineva își face una.</p>}
    </SectionCard>
  );
}

/** Mesajul cu butonul: membrii își fac camera de aici, fără canalul vocal de intrare. */
function VoicePanelCard() {
  const { config, set, channels } = usePanel();
  const { metadata } = useMessageTools();
  const kept = useKeptPanel("voice-panel");
  const settings: Settings = config?.voiceRooms ?? {};
  const title = settings.panelTitle ?? VOICE_PANEL_TEXTS.title, text = settings.panelText ?? VOICE_PANEL_TEXTS.text, button = settings.panelButton ?? VOICE_PANEL_TEXTS.button, image = (settings.panelImageUrl ?? "").trim();
  const write = (key: "panelTitle" | "panelText" | "panelButton", start: string) => (next: string) => set(["voiceRooms", key], next === start ? null : next);
  return (
    <SectionCard title="Panoul „Creează voice”" testId="voice-panel">
      <Fields>
        <ChannelRow label="Canalul panoului" destination="voiceRooms.panel" path={["voiceRooms", "panelChannelId"]} hint="Un canal de text. Cine îl vede poate intra și în camere. Apasă Creează și botul face canalul." />
        <EmojiTextField label="Titlul" value={title} onChange={write("panelTitle", VOICE_PANEL_TEXTS.title)} max={200} testId="voice-panel-title" />
        <EmojiTextField label="Textul" hint="Cum merge și ce poți face se scriu singure, din setările paginii." value={text} onChange={write("panelText", VOICE_PANEL_TEXTS.text)} max={2_000} multiline rows={3} testId="voice-panel-text" />
        <Fld label="Textul de pe buton" htmlFor="voice-panel-button"><input id="voice-panel-button" className="pn-inp" maxLength={40} value={button} onChange={(event) => write("panelButton", VOICE_PANEL_TEXTS.button)(event.target.value)} /></Fld>
        <ImageUrlField label="Imaginea" hint="Apare sus, în locul animației. Goală înseamnă animația." value={settings.panelImageUrl ?? ""} onChange={(next) => set(["voiceRooms", "panelImageUrl"], next)} testId="voice-panel-image" />
      </Fields>
      <PublishRow kind="voice-panel" section="voiceRooms" channelId={settings.panelChannelId} kept={kept} />
      <div className="pn-dc pn-rec-prev" data-testid="voice-panel-preview">
        <p className="pn-dc-k">Așa apare în Discord</p>
        <DiscordPanel
          color={VOICE_PANEL_COLOR} hall={{ film: VOICE_PANEL_HALL.scene, title: VOICE_PANEL_HALL.title }} image={isMessageImageUrl(image) ? image : undefined} emojis={metadata?.emojis}
          title={title || "Titlul panoului"} body={text || "Textul panoului"} foot={VOICE_PANEL_FOOT}
          blocks={voicePanelBlocks({ defaultLimit: settings.defaultLimit ?? 0, lfgChannelId: settings.lfgChannelId ?? null }, (id) => `**#${channels?.find((channel) => channel.id === id)?.name ?? "canal"}**`)}
          actions={[{ label: `🔊 ${button || "Buton"}`, tone: "good" }, { label: `👀 ${VOICE_PANEL_LIST}`, tone: "plain" }]}
        />
      </div>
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
            hint="Fiecare membru își poate face camera lui vocală. Se șterge când pleacă toată lumea."
            checked={Boolean(settings.enabled)} onChange={(next) => set(path("enabled"), next)}
          />
          <Fld label="Canalul vocal „Fă-ți camera”" hint="Nu e obligatoriu dacă folosești panoul cu butonul. Cine intră pe el primește camera lui.">
            <div className="pn-chan">
              <select className="pn-inp" aria-label="Canalul vocal Fă-ți camera" data-testid="voice-rooms-hub" value={hub} onChange={(event) => set(path("hubChannelId"), event.target.value || null)}>
                <option value="">Fără, doar panoul cu butonul</option>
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
          <Fld label="Categoria camerelor" hint="Unde apar camerele noi.">
            <select className="pn-inp" aria-label="Categoria camerelor" data-testid="voice-rooms-category" value={settings.categoryId ?? ""} onChange={(event) => set(path("categoryId"), event.target.value || null)}>
              <option value="">Lângă canalul de intrare sau panou</option>
              {(channels ?? []).filter((channel) => ["4", "GuildCategory"].includes(String(channel.type))).map((channel) => <option key={channel.id} value={channel.id}>📁 {channel.name}</option>)}
            </select>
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
      <VoicePanelCard />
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
    <MessageToolsContext.Provider value={draft.tools}>
    <PanelContext.Provider value={api}>
      <div className="pn" data-testid="voice-rooms-page" style={{ "--tc": "#C8372D" } as React.CSSProperties}>
        <PageHead
          icon={<Ico name="users" />} guildName={draft.guildName} title="Camera ta"
          lede={config.voiceRooms?.enabled ? "Pornit: fiecare membru își poate face camera lui vocală." : "Oprit. Alege canalul panoului, pornește camerele și salvează."}
        />
        <Module />
        <PageReset name="Camere de voce" api={api} source="config" paths={["voiceRooms"]} />
        <SaveBar changed={draft.changed} saving={draft.saving} onSave={() => void draft.save()} onDiscard={draft.discard} testId="voice-rooms" />
      </div>
    </PanelContext.Provider>
    </MessageToolsContext.Provider>
  );
}
