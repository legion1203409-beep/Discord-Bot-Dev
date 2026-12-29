/**
 * Pagina „Sugestii”: cutia cu idei a membrilor. Botul poate crea singur
 * canalul (cu setările lui) și canalul staffului; restul sunt câteva reguli.
 */
import "./panel.css";
import "./suggestions.css";
import React from "react";
import { PanelContext, usePanel } from "./context";
import { PageHead, PanelState, SaveBar, useConfigDraft } from "./draft";
import { Fields, Fld, Ico, Note, NumField, SectionCard, Spinner, SwitchField } from "./fields";
import { ChannelRow } from "./rules";
import { PageReset } from "./reset";

const SECTIONS = [{ key: "suggestions", label: "Sugestii" }] as const;

type Settings = {
  enabled?: boolean; channelId?: string | null; postChannelId?: string | null; staffChannelId?: string | null;
  threshold?: number; threads?: boolean; cooldownMinutes?: number;
};

export function suggestionsProblem(settings: Settings | undefined): string {
  if (settings?.enabled && !settings.channelId) return "Alege sau creează canalul de sugestii înainte să le pornești.";
  return "";
}

/** Unde apar sugestiile la vot: un canal text sau un forum (fiecare idee, o postare separată). */
function PostChannelField() {
  const { config, set, channels, createChannel, creating, createDisabled } = usePanel();
  const value: string = config?.suggestions?.postChannelId ?? "";
  const options = (channels ?? []).filter((channel) => ["0", "5", "15"].includes(String(channel.type)));
  const known = options.some((channel) => channel.id === value);
  return (
    <Fld
      label="Canalul unde apar sugestiile"
      hint="Ca ideile să nu apară lângă buton. Creează face un forum: fiecare idee e o postare separată (o ramură), cu discuția ei și eticheta În vot / Acceptată / Respinsă. Gol = apar în canalul cu butonul."
    >
      <div className="pn-chan">
        <select className="pn-inp" aria-label="Canalul unde apar sugestiile" value={value} onChange={(event) => set(["suggestions", "postChannelId"], event.target.value || null)}>
          <option value="">În canalul cu butonul</option>
          {value && !known ? <option value={value}>Canal salvat ({value})</option> : null}
          {options.map((channel) => <option key={channel.id} value={channel.id}>{String(channel.type) === "15" ? "🗂️ " : "#"}{channel.name}</option>)}
        </select>
        {createChannel ? (
          <button
            type="button" className="pn-btn-ghost pn-btn-sm" data-testid="suggestions-post-create"
            disabled={createDisabled || (creating !== null && creating !== "suggestions.post")}
            onClick={() => createChannel("suggestions.post", ["suggestions", "postChannelId"])}
          >
            {creating === "suggestions.post" ? <><Spinner />Se creează</> : <><Ico name="plus" />Creează forumul</>}
          </button>
        ) : null}
      </div>
    </Fld>
  );
}

/** Cum arată o sugestie pe Discord. */
function Preview({ threshold }: { threshold: number }) {
  return (
    <figure className="sg-pv" aria-label="Cum arată o sugestie pe Discord" data-testid="suggestions-preview">
      <div className="sg-pv-embed">
        <p className="sg-pv-author">Sugestie de la Andrei</p>
        <p className="sg-pv-body">Un canal de muzică unde botul pune melodia zilei, votată de membri.</p>
        <div className="sg-pv-fields">
          <div><b>Stare</b><span>🗳️ În vot</span></div>
          <div><b>Voturi</b><span>👍 12 · 👎 2 · scor <strong>+10</strong></span></div>
        </div>
        <p className="sg-pv-foot">Sugestia #42</p>
      </div>
      <div className="sg-pv-btns" aria-hidden="true">
        <span className="is-up">👍 12</span><span className="is-down">👎 2</span>
        <span>✅ Acceptă</span><span>⛔ Respinge</span>
      </div>
      <figcaption>
        Toată lumea votează; un vot apăsat încă o dată se retrage. La scor <strong>+{threshold}</strong> sugestia ajunge pe canalul staffului.
        Acceptă și Respinge merg doar pentru staff, iar autorul primește decizia în privat.
      </figcaption>
    </figure>
  );
}

function Module() {
  const { config, set } = usePanel();
  const settings: Settings = config?.suggestions ?? {};
  const threshold = settings.threshold ?? 10;
  return (
    <>
      <SectionCard title="Cutia cu sugestii" testId="suggestions-main">
        <Fields>
          <SwitchField
            label="Sugestii pornite" testId="suggestions-enabled"
            hint="Membrii propun idei cu butonul din canal sau cu /sugestie."
            checked={Boolean(settings.enabled)} onChange={(next) => set(["suggestions", "enabled"], next)}
          />
          <ChannelRow
            label="Canalul cu butonul" destination="suggestions.channel" path={["suggestions", "channelId"]}
            hint="Aici e mesajul fixat cu butonul „Propune o idee”. Apasă Creează și botul face canalul cu toate setările: toți îl văd, nimeni nu scrie direct în el."
          />
          <PostChannelField />
          <ChannelRow
            label="Canalul staffului" destination="suggestions.staff" path={["suggestions", "staffChannelId"]}
            hint="Aici ajung sugestiile populare. Creat de bot, îl văd doar rolurile de staff. Lasă gol dacă nu vrei."
          />
        </Fields>
        <Preview threshold={threshold} />
      </SectionCard>

      <SectionCard title="Reguli" testId="suggestions-rules">
        <Fields>
          <NumField
            label="Ajunge la staff de la scorul" hint="Scorul e 👍 minus 👎." testId="suggestions-threshold"
            value={settings.threshold} min={1} max={1000} onChange={(next) => set(["suggestions", "threshold"], next)}
          />
          <NumField
            label="Pauză între două sugestii" hint="Cât așteaptă un membru până poate propune iar. 0 = fără pauză." unit="minute" testId="suggestions-cooldown"
            value={settings.cooldownMinutes} min={0} max={1440} onChange={(next) => set(["suggestions", "cooldownMinutes"], next)}
          />
          <SwitchField
            label="Fir de discuție la fiecare sugestie" testId="suggestions-threads"
            hint="Membrii discută ideea sub ea, fără să umple canalul. Firul se închide când staff-ul hotărăște."
            checked={settings.threads !== false} onChange={(next) => set(["suggestions", "threads"], next)}
          />
        </Fields>
      </SectionCard>

      {!settings.enabled ? (
        <Note tone="warn" testId="suggestions-off">Cât sunt oprite, butonul și /sugestie le spun membrilor că nu merg încă.</Note>
      ) : null}
      <Note tone="plain">
        Staff înseamnă rolurile din Setări bot → Acces staff, plus cine are „Gestionează serverul”. Ca botul să creeze canalele are nevoie de „Gestionează canalele” și „Gestionează rolurile”.
      </Note>
    </>
  );
}

export function SuggestionsPage() {
  const draft = useConfigDraft({ sections: SECTIONS, validate: (value) => suggestionsProblem(value?.suggestions) || null });
  const { api, config } = draft;
  if (draft.status !== "ready" || !api || !config) {
    return (
      <PanelState
        status={draft.status === "ready" ? "loading" : draft.status} error={draft.error}
        onRetry={() => void draft.refetch()} loadingText="Se încarcă sugestiile…"
      />
    );
  }
  const on = Boolean(config.suggestions?.enabled);
  return (
    <PanelContext.Provider value={api}>
      <div className="pn sg" data-testid="suggestions-page" style={{ "--tc": "#C8372D" } as React.CSSProperties}>
        <PageHead
          icon={<Ico name="message" />} guildName={draft.guildName} title="Sugestii"
          lede={on ? "Membrii propun idei, ceilalți votează, iar staff-ul hotărăște." : "Oprite. Creează canalul, pornește-le și salvează."}
        />
        <Module />
        <PageReset name="Sugestii" api={api} source="config" paths={["suggestions"]} />
        <SaveBar changed={draft.changed} saving={draft.saving} onSave={() => void draft.save()} onDiscard={draft.discard} testId="suggestions" />
      </div>
    </PanelContext.Provider>
  );
}
