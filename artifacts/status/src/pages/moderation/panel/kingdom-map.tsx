/**
 * Pagina „Harta Regatului”: ce canal e la fiecare loc de pe codelinked.app/harta
 * și mesajul de pe Discord care duce la ea.
 */
import "./panel.css";
import "./suggestions.css";
import React, { useEffect, useState } from "react";
import { Redirect } from "wouter";
import { apiFetchWithMeta, useActiveGuild, useSession } from "../../../hooks/use-moderation-api";
import { KINGDOM } from "../../public/map/places";
import { PanelContext, usePanel } from "./context";
import { PageHead, PanelState, SaveBar, useConfigDraft } from "./draft";
import { ownerOnMain } from "./hub-model";
import { ChannelField, Fields, Fld, Ico, Note, SectionCard, Spinner, SwitchField } from "./fields";
import { PageReset } from "./reset";

const SECTIONS = [{ key: "kingdomMap", label: "Harta Regatului" }] as const;
type Settings = { enabled?: boolean; homes?: boolean; homesChannelId?: string | null; treasure?: boolean; quests?: boolean; walkers?: boolean; places?: Record<string, string> };
type Found = { id: string; why: "auto" | "chosen" | "none" | "hidden"; channel: string | null };
const TEXT = [0, 5, 15, "GuildText", "GuildAnnouncement", "GuildForum"] as Array<number | string>;
const VOICE = [2, 4, 13, "GuildVoice", "GuildCategory", "GuildStageVoice"] as Array<number | string>;

/** Ce se spune sub fiecare loc. */
export function placeHint(found: Found | undefined, voice: boolean): string {
  if (!found) return "";
  if (found.why === "none") return "Locul rămâne stins și fără nume.";
  if (found.why === "hidden") return "Canalul ales nu e văzut de membri, așa că nu apare pe hartă. Alege altul.";
  if (voice) return found.why === "auto" ? "Numără oamenii de pe toate canalele de voce." : `Numără oamenii de pe ${found.channel}.`;
  return found.channel ? (found.why === "auto" ? `Potrivit singur: #${found.channel}` : "Ales de tine.") : "N-am găsit un canal potrivit. Alege-l tu.";
}

function Module({ guildId }: { guildId: string }) {
  const { config, set, channels } = usePanel();
  const settings: Settings = config?.kingdomMap ?? {};
  const places = settings.places ?? {};
  const [found, setFound] = useState<Found[]>([]);
  const [target, setTarget] = useState<string | null>(null);
  const [posting, setPosting] = useState(false);
  const [result, setResult] = useState<{ tone: "plain" | "bad"; text: string; url?: string } | null>(null);
  const wanted = JSON.stringify({ enabled: settings.enabled ?? true, places });
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      apiFetchWithMeta<{ places: Found[] }>(`/guilds/${guildId}/kingdom-map/places`, { method: "POST", body: wanted, signal: controller.signal })
        .then(({ data }) => setFound(data.places)).catch(() => undefined);
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [guildId, wanted]);
  const post = async () => {
    if (!target) return;
    setPosting(true); setResult(null);
    try {
      const { data } = await apiFetchWithMeta<{ url: string }>(`/guilds/${guildId}/kingdom-map/post`, { method: "POST", body: JSON.stringify({ channelId: target }) });
      setResult({ tone: "plain", text: "Harta e pe Discord.", url: data.url });
    } catch (error) { setResult({ tone: "bad", text: error instanceof Error ? error.message : "Mesajul nu s-a putut trimite." }); } finally { setPosting(false); }
  };
  return (
    <>
      <SectionCard title="Pe site" testId="map-main">
        <Fields>
          <SwitchField
            label="Harta deschisă" testId="map-enabled" hint="Când e oprită, pagina rămâne, dar fără canale și cifre."
            checked={settings.enabled !== false} onChange={(next) => set(["kingdomMap", "enabled"], next)}
          />
          <SwitchField
            label="Casele membrilor" testId="map-homes-switch" hint="De la nivelul 20, fiecare membru are o casă, cu numele lui. Cine nu vrea și-o ascunde din butonul „Casa mea” de pe Discord."
            checked={settings.homes !== false} onChange={(next) => set(["kingdomMap", "homes"], next)}
          />
          <SwitchField
            label="Comoara ascunsă" testId="map-treasure-switch" hint="O dată pe zi, între 12:00 și 21:00, apare un cufăr pe hartă și botul dă un indiciu în chat. Primul care îl găsește ia 150 XP și 150 de cărămizi."
            checked={settings.treasure !== false} onChange={(next) => set(["kingdomMap", "treasure"], next)}
          />
          <SwitchField
            label="Premii la jocuri" testId="map-quests-switch" hint="Cine găsește cele 10 scântei ale zilei sau termină zborul pe dragon ia 40 XP și 30 de cărămizi, o dată pe zi pentru fiecare joc. Dacă oprești asta, jocurile rămân pe hartă, dar fără premii."
            checked={settings.quests !== false} onChange={(next) => set(["kingdomMap", "quests"], next)}
          />
          <SwitchField
            label="Oamenii se văd live" testId="map-walkers-switch" hint="Cine se plimbă pe hartă îi vede pe ceilalți mergând, cu numele de pe server. Cine nu e conectat apare ca „Vizitator”, iar cine și-a ascuns casa, ca „Un membru”."
            checked={settings.walkers !== false} onChange={(next) => set(["kingdomMap", "walkers"], next)}
          />
          {settings.enabled !== false && (settings.homes !== false || settings.treasure !== false) ? <ChannelField label="Unde scrie botul despre hartă" hint="Aici anunță comoara și îi spune fiecărui membru când și-a deblocat casa. Fără canal ales, scrie în chatul general." value={settings.homesChannelId ?? null} channels={channels} onChange={(next) => set(["kingdomMap", "homesChannelId"], next || null)} /> : null}
        </Fields>
        <Note tone="plain">Din canale apar doar numele și câte mesaje sau oameni sunt, niciodată ce scrie lumea. Canalele de staff nu apar, nici dacă le alegi. <a href="/harta" target="_blank" rel="noreferrer">Vezi harta</a></Note>
      </SectionCard>
      <SectionCard title="Ce canal e la fiecare loc" testId="map-places">
        <Fields>
          {KINGDOM.map((place) => {
            const value = places[place.id] ?? "auto";
            const options = (channels ?? []).filter((channel) => (place.voice ? VOICE : TEXT).includes(channel.type as number | string));
            return (
              <Fld key={place.id} label={place.name} hint={placeHint(found.find((item) => item.id === place.id), Boolean(place.voice))}>
                <select className="pn-inp" aria-label={`Canalul pentru ${place.name}`} data-testid={`map-place-${place.id}`} value={value} onChange={(event) => set(["kingdomMap", "places"], { ...places, [place.id]: event.target.value })}>
                  <option value="auto">{place.voice ? "Toate canalele de voce" : "Potrivește singur"}</option>
                  <option value="none">Fără canal</option>
                  {!["auto", "none"].includes(value) && !options.some((channel) => channel.id === value) ? <option value={value}>Canal salvat ({value})</option> : null}
                  {options.map((channel) => <option key={channel.id} value={channel.id}>{place.voice ? "" : "#"}{channel.name}</option>)}
                </select>
              </Fld>
            );
          })}
        </Fields>
      </SectionCard>
      <SectionCard title="Pe Discord" testId="map-post-card">
        <Fields>
          <ChannelField label="Unde pun mesajul" hint="O imagine animată cu harta și butoanele „Deschide harta” și „Casa mea”. Dacă îl trimiți iar pe același canal, se schimbă cel vechi." value={target} channels={channels} onChange={setTarget} />
        </Fields>
        <p style={{ margin: "14px 0 0" }}>
          <button type="button" className="pn-btn pn-btn-sm" data-testid="map-post" disabled={!target || posting} onClick={() => void post()}>{posting ? <Spinner /> : <Ico name="message" />}{posting ? "Trimite…" : "Pune harta pe canal"}</button>
        </p>
        <div aria-live="polite">{result ? <Note tone={result.tone}>{result.text}{result.url ? <> <a href={result.url} target="_blank" rel="noreferrer">Vezi mesajul</a></> : null}</Note> : null}</div>
      </SectionCard>
    </>
  );
}

/** Harta e a Regatului Cenușii: pagina o vede doar proprietarul botului, pe serverul lui. */
export function KingdomMapPage() {
  const { guildId } = useActiveGuild();
  const { session, loading } = useSession();
  if (loading) return <PanelState status="loading" error={null} onRetry={() => {}} loadingText="Se verifică accesul…" />;
  return ownerOnMain(Boolean(session?.isBotOwner), guildId) ? <MapSettings /> : <Redirect to="/" replace />;
}

function MapSettings() {
  const draft = useConfigDraft({ sections: SECTIONS });
  const { guildId } = useActiveGuild();
  const { api, config } = draft;
  if (draft.status !== "ready" || !api || !config || !guildId) {
    return <PanelState status={draft.status === "ready" ? "loading" : draft.status} error={draft.error} onRetry={() => void draft.refetch()} loadingText="Se încarcă harta…" />;
  }
  return (
    <PanelContext.Provider value={api}>
      <div className="pn" data-testid="map-page" style={{ "--tc": "#C8372D" } as React.CSSProperties}>
        <PageHead icon={<Ico name="star" />} guildName={draft.guildName} title="Harta Regatului" lede={config.kingdomMap?.enabled === false ? "Închisă. Pornește-o și salvează." : "Deschisă pentru oricine, la codelinked.app/harta."} />
        <Module key={guildId} guildId={guildId} />
        <PageReset name="Harta Regatului" api={api} source="config" paths={["kingdomMap"]} />
        <SaveBar changed={draft.changed} saving={draft.saving} onSave={() => void draft.save()} onDiscard={draft.discard} testId="map" />
      </div>
    </PanelContext.Provider>
  );
}
