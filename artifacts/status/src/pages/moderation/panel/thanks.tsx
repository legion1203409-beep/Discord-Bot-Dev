/**
 * Pagina „Mulțumiri”: /multumesc @cineva dă un punct de respect. Aici alegi
 * câte se pot da pe zi și cât XP aduc.
 */
import "./panel.css";
import "./suggestions.css";
import React from "react";
import { PanelContext, usePanel } from "./context";
import { PageHead, PanelState, SaveBar, useConfigDraft } from "./draft";
import { Fields, Ico, Note, NumField, SectionCard, SwitchField } from "./fields";
import { PageReset } from "./reset";

const SECTIONS = [{ key: "thanks", label: "Mulțumiri" }] as const;
type Settings = { enabled?: boolean; perDay?: number; samePersonHours?: number; xp?: number };

function Module() {
  const { config, set } = usePanel();
  const settings: Settings = config?.thanks ?? {};
  const path = (key: keyof Settings) => ["thanks", key];
  return (
    <SectionCard title="Punctele de respect" testId="thanks-main">
      <Fields>
        <SwitchField
          label="Mulțumiri pornite" testId="thanks-enabled"
          hint="Membrii scriu /multumesc, aleg omul și, dacă vor, motivul. Topul apare pe pagina serverului."
          checked={settings.enabled !== false} onChange={(next) => set(path("enabled"), next)}
        />
        <NumField label="Câte poate da un om pe zi" testId="thanks-per-day" value={settings.perDay} min={1} max={20} onChange={(next) => set(path("perDay"), next)} />
        <NumField label="Aceluiași om, din nou după" hint="Ca doi prieteni să nu-și dea puncte la nesfârșit." unit="ore" testId="thanks-same" value={settings.samePersonHours} min={1} max={720} onChange={(next) => set(path("samePersonHours"), next)} />
        <NumField label="XP pentru cine primește" hint="0 = fără XP. Se dă doar dacă nivelurile (XP) sunt pornite." testId="thanks-xp" value={settings.xp} min={0} max={500} onChange={(next) => set(path("xp"), next)} />
      </Fields>
      <figure className="sg-pv" aria-label="Cum arată pe Discord" data-testid="thanks-preview">
        <div className="sg-pv-embed">
          <p className="sg-pv-author">💌 O mulțumire în regat</p>
          <p className="sg-pv-body"><strong>@Andrei</strong> îi mulțumește lui <strong>@Maria</strong><br />„M-a ajutat cu setările de la bot.”</p>
          <p className="sg-pv-foot">Maria are acum 12 puncte de respect</p>
        </div>
        <figcaption>Mesajul apare pe canalul unde s-a scris comanda. Linkurile în motiv sunt oprite.</figcaption>
      </figure>
      <Note tone="plain">La <b>Activitatea staffului</b> vezi câte mulțumiri a primit fiecare și le poți cere la urcarea în grad.</Note>
    </SectionCard>
  );
}

export function ThanksPage() {
  const draft = useConfigDraft({ sections: SECTIONS });
  const { api, config } = draft;
  if (draft.status !== "ready" || !api || !config) {
    return (
      <PanelState
        status={draft.status === "ready" ? "loading" : draft.status} error={draft.error}
        onRetry={() => void draft.refetch()} loadingText="Se încarcă mulțumirile…"
      />
    );
  }
  return (
    <PanelContext.Provider value={api}>
      <div className="pn" data-testid="thanks-page" style={{ "--tc": "#C8372D" } as React.CSSProperties}>
        <PageHead
          icon={<Ico name="star" />} guildName={draft.guildName} title="Mulțumiri"
          lede={config.thanks?.enabled !== false ? "Cine ajută primește respect, cu /multumesc." : "Oprite. Pornește-le și salvează."}
        />
        <Module />
        <PageReset name="Mulțumiri" api={api} source="config" paths={["thanks"]} />
        <SaveBar changed={draft.changed} saving={draft.saving} onSave={() => void draft.save()} onDiscard={draft.discard} testId="thanks" />
      </div>
    </PanelContext.Provider>
  );
}
