/** Pagina „Raportări”: unde ajung mesajele raportate de membri cu click dreapta. */
import "./panel.css";
import "./suggestions.css";
import React from "react";
import { PanelContext, usePanel } from "./context";
import { PageHead, PanelState, SaveBar, useConfigDraft } from "./draft";
import { ChannelField, Fields, Fld, Ico, Note, SectionCard, SwitchField, roleOptions } from "./fields";
import { PageReset } from "./reset";
import { WatchList } from "./watch-list";

const SECTIONS = [{ key: "messageReports", label: "Raportări" }, { key: "memberWatch", label: "Sub observație" }] as const;
type Settings = { enabled?: boolean; channelId?: string | null; pingRoleId?: string | null };

export function reportsProblem(settings: Settings | undefined): string {
  return settings?.enabled && !settings.channelId ? "Alege canalul staff-ului înainte să pornești raportările." : "";
}

function Module() {
  const { config, set, channels, roles } = usePanel();
  const settings: Settings = config?.messageReports ?? {};
  return (
    <SectionCard title="Unde ajung rapoartele" testId="reports-main">
      <Fields>
        <SwitchField
          label="Raportările pornite" testId="reports-enabled" hint="Membrii apasă click dreapta pe un mesaj, apoi Aplicații și Raportează. Pe telefon țin apăsat pe mesaj."
          checked={Boolean(settings.enabled)} onChange={(next) => set(["messageReports", "enabled"], next)}
        />
        <ChannelField
          label="Canalul staff-ului" hint="Alege un canal pe care nu-l văd membrii: acolo scrie și cine a raportat."
          value={settings.channelId ?? null} channels={channels} onChange={(next) => set(["messageReports", "channelId"], next)}
        />
        <Fld label="Pe cine anunță" hint="Rolul primește tag la fiecare mesaj raportat.">
          <select className="pn-inp" aria-label="Rolul anunțat" data-testid="reports-role" value={settings.pingRoleId ?? ""} onChange={(event) => set(["messageReports", "pingRoleId"], event.target.value || null)}>
            <option value="">Fără tag</option>
            {(roleOptions(roles) ?? []).map((role) => <option key={role.id} value={role.id}>@{role.name}</option>)}
          </select>
        </Fld>
      </Fields>
      <figure className="sg-pv" aria-label="Cum arată un raport pe Discord" data-testid="reports-preview">
        <div className="sg-pv-embed" style={{ borderLeftColor: "#d94a2b" }}>
          <p className="sg-pv-author">🚨 Mesaj raportat</p>
          <p className="sg-pv-body">Scris de <strong>@Vlad</strong> pe <strong>#general</strong><br />„taci că ești prost”</p>
          <div className="sg-pv-fields">
            <div><b>Raportat de</b>@Ana: mă jignește întruna</div>
            <div><b>Istoricul lui</b>1 avertisment · 1 timeout</div>
          </div>
          <p className="sg-pv-foot">Membrul raportat nu află cine l-a raportat.</p>
        </div>
        <div className="sg-pv-btns"><span>⚠️ Warn</span><span className="is-down">🔇 Mute</span><span>🗑️ Șterge mesajul</span><span className="is-up">✅ Ignoră</span><span>Vezi mesajul</span></div>
        <figcaption>Dacă mai mulți membri raportează același mesaj, apar toți pe același anunț.</figcaption>
      </figure>
      <Note tone="plain">La Warn și Mute, staff-ul scrie motivul, iar sancțiunea intră în dosar ca oricare alta. Cei care au raportat primesc un mesaj privat că s-a uitat cineva.</Note>
    </SectionCard>
  );
}

function Tools() {
  const { config, set, channels } = usePanel();
  const own: string | null = config?.memberWatch?.channelId ?? null;
  const place = own ?? config?.messageReports?.channelId ?? null;
  return (
    <>
      <SectionCard title="Sancționează din click dreapta" testId="sanction-main">
        <p className="pn-fh">Staff-ul apasă click dreapta pe un mesaj, apoi Aplicații și <b>Sancționează</b>. Alege regula, botul propune pedeapsa din <a href="/moderare/regulament">regulament</a> după câte abateri are omul, iar sancțiunea se dă abia după confirmare.</p>
        <Note tone="plain">Mesajul și poza lui rămân ca dovadă pe canalul staff-ului de mai sus. Fără canal ales, rămâne doar textul, în Cazuri.</Note>
      </SectionCard>
      <SectionCard title="Sub observație" testId="watch-main">
        <p className="pn-fh">Click dreapta pe un membru, apoi Aplicații și <b>Ține sub observație</b>. Alegi câte zile și la ce să fie atent botul. El citește mesajele noi și anunță doar ce pare suspect. Nu sancționează, iar membrul nu află.</p>
        <Fields>
          <ChannelField
            label="Unde vin alertele" hint="Fără canal ales, vin pe canalul raportărilor. Alege unul pe care nu-l văd membrii."
            value={own} channels={channels} onChange={(next) => set(["memberWatch", "channelId"], next || null)}
          />
        </Fields>
        {place ? null : <Note tone="warn">Nu e ales niciun canal pentru staff, deci observația nu poate porni.</Note>}
        <WatchList />
      </SectionCard>
    </>
  );
}

export function ReportsPage() {
  const draft = useConfigDraft({ sections: SECTIONS, validate: (value) => reportsProblem(value?.messageReports) || null });
  const { api, config } = draft;
  if (draft.status !== "ready" || !api || !config) {
    return <PanelState status={draft.status === "ready" ? "loading" : draft.status} error={draft.error} onRetry={() => void draft.refetch()} loadingText="Se încarcă raportările…" />;
  }
  return (
    <PanelContext.Provider value={api}>
      <div className="pn" data-testid="reports-page" style={{ "--tc": "#4FB6FF" } as React.CSSProperties}>
        <PageHead
          icon={<Ico name="alert" />} guildName={draft.guildName} title="Raportări și sancțiuni"
          lede={config.messageReports?.enabled ? "Pornite: membrii pot raporta un mesaj direct din chat." : "Oprite. Alege canalul staff-ului, pornește-le și salvează."}
        />
        <Module />
        <Tools />
        <PageReset name="Raportări" api={api} source="config" paths={["messageReports", "memberWatch"]} />
        <SaveBar changed={draft.changed} saving={draft.saving} onSave={() => void draft.save()} onDiscard={draft.discard} testId="reports" />
      </div>
    </PanelContext.Provider>
  );
}
