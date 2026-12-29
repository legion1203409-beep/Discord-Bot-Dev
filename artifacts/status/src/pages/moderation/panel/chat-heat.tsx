/**
 * Pagina „Termometrul chatului”: unde află staff-ul că se încinge o ceartă,
 * cât de repede și pe ce canale nu se uită botul.
 */
import "./panel.css";
import "./suggestions.css";
import React from "react";
import { PanelContext, usePanel } from "./context";
import { PageHead, PanelState, SaveBar, useConfigDraft } from "./draft";
import { ChannelField, Fields, Fld, Ico, IdPicker, Note, SectionCard, Seg, SwitchField, roleOptions } from "./fields";
import { PageReset } from "./reset";

const SECTIONS = [{ key: "chatHeat", label: "Termometrul chatului" }] as const;
type Settings = { enabled?: boolean; channelId?: string | null; pingRoleId?: string | null; sensitivity?: string; ignoredChannelIds?: string[] };

export function chatHeatProblem(settings: Settings | undefined): string {
  return settings?.enabled && !settings.channelId ? "Alege canalul staff-ului înainte să pornești termometrul." : "";
}

const LEVELS = [["low", "Doar certuri mari"], ["normal", "Normal"], ["high", "Din prima"]] as const;

function Module() {
  const { config, set, channels, roles } = usePanel();
  const settings: Settings = config?.chatHeat ?? {};
  const path = (key: keyof Settings) => ["chatHeat", key];
  const channelOptions = (channels ?? []).map((channel) => ({ id: channel.id, name: channel.name }));
  return (
    <SectionCard title="Când se încinge" testId="chat-heat-main">
      <Fields>
        <SwitchField
          label="Termometrul pornit" testId="chat-heat-enabled"
          hint="Botul urmărește cearta dintre doi sau mai mulți membri și anunță staff-ul. Nu dă mute și nu șterge nimic."
          checked={Boolean(settings.enabled)} onChange={(next) => set(path("enabled"), next)}
        />
        <ChannelField
          label="Canalul staff-ului" hint="Aici vin anunțurile. Alege un canal pe care nu-l văd membrii."
          value={settings.channelId ?? null} channels={channels} onChange={(next) => set(path("channelId"), next)}
        />
        <Fld label="Pe cine anunță" hint="Rolul primește tag la fiecare anunț.">
          <select className="pn-inp" aria-label="Rolul anunțat" data-testid="chat-heat-role" value={settings.pingRoleId ?? ""} onChange={(event) => set(path("pingRoleId"), event.target.value || null)}>
            <option value="">Fără tag</option>
            {(roleOptions(roles) ?? []).map((role) => <option key={role.id} value={role.id}>@{role.name}</option>)}
          </select>
        </Fld>
        <Seg label="Cât de repede anunță" value={settings.sensitivity ?? "normal"} options={LEVELS} testId="chat-heat-level" onChange={(next) => set(path("sensitivity"), next)} />
        <IdPicker
          label="Canale ignorate" kind="channel" testId="chat-heat-ignored" options={channelOptions}
          hint="De exemplu canalul de glume sau de meme-uri. Poți pune și ID-ul unei categorii." selected={settings.ignoredChannelIds ?? []} onChange={(next) => set(path("ignoredChannelIds"), next)}
        />
      </Fields>
      <figure className="sg-pv" aria-label="Cum arată anunțul pe Discord" data-testid="chat-heat-preview">
        <div className="sg-pv-embed">
          <p className="sg-pv-author">🌡️ Se încinge chatul</p>
          <p className="sg-pv-body">Pe <strong>#general</strong><br />🟧🟧🟧🟧🟧🟧🟧⬛⬛⬛ <strong>72°</strong></p>
          <p className="sg-pv-body">Doi membri se ceartă pentru rezultatul unui joc și tonul crește.</p>
          <p className="sg-pv-foot">Estimare AI: citește conversația înainte să intervii.</p>
        </div>
        <div className="sg-pv-btns"><span>Vezi conversația</span><span>🐢 Slowmode 30 sec</span><span className="is-up">✅ E în regulă</span></div>
        <figcaption>Pentru același canal vine cel mult un anunț la 20 de minute.</figcaption>
      </figure>
      <Note tone="plain">Când apar mai multe semne de ceartă, ultimele mesaje de pe canal merg la AI, fără nume, ca să deosebească o ceartă de o glumă. Botul nu le salvează.</Note>
    </SectionCard>
  );
}

export function ChatHeatPage() {
  const draft = useConfigDraft({ sections: SECTIONS, validate: (value) => chatHeatProblem(value?.chatHeat) || null });
  const { api, config } = draft;
  if (draft.status !== "ready" || !api || !config) {
    return (
      <PanelState
        status={draft.status === "ready" ? "loading" : draft.status} error={draft.error}
        onRetry={() => void draft.refetch()} loadingText="Se încarcă termometrul…"
      />
    );
  }
  return (
    <PanelContext.Provider value={api}>
      <div className="pn" data-testid="chat-heat-page" style={{ "--tc": "#4FB6FF" } as React.CSSProperties}>
        <PageHead
          icon={<Ico name="info" />} guildName={draft.guildName} title="Termometrul chatului"
          lede={config.chatHeat?.enabled ? "Pornit: staff-ul află când se încinge o ceartă." : "Oprit. Alege canalul staff-ului, pornește-l și salvează."}
        />
        <Module />
        <PageReset name="Termometrul chatului" api={api} source="config" paths={["chatHeat"]} />
        <SaveBar changed={draft.changed} saving={draft.saving} onSave={() => void draft.save()} onDiscard={draft.discard} testId="chat-heat" />
      </div>
    </PanelContext.Provider>
  );
}
