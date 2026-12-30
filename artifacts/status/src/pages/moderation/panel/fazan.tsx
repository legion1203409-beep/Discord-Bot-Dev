/**
 * Pagina „Fazan”: jocul de cuvinte pe chat. Canalul, când pornește botul
 * singur, cât durează o rundă și cât XP dă.
 */
import "./panel.css";
import "./suggestions.css";
import React from "react";
import { PanelContext, usePanel } from "./context";
import { PageHead, PanelState, SaveBar, useConfigDraft } from "./draft";
import { Fields, Ico, Note, NumField, SectionCard, SwitchField } from "./fields";
import { ChannelRow } from "./rules";
import { PageReset } from "./reset";
import { GameInvite, inviteProblem } from "./game-invite";

const SECTIONS = [{ key: "fazan", label: "Fazan" }, { key: "gameInvite", label: "Invitația în chat" }] as const;

type Settings = {
  enabled?: boolean; channelId?: string | null; autoStart?: boolean; maxPerDay?: number; startHour?: number; endHour?: number;
  closeSeconds?: number; xpWinner?: number; xpPerWord?: number; aiCheck?: boolean;
};

export function fazanProblem(settings: Settings | undefined): string {
  if (settings?.enabled && !settings.channelId) return "Alege sau creează canalul de fazan înainte să-l pornești.";
  return "";
}

/** Cum arată un joc pe Discord. */
function Preview({ settings }: { settings: Settings }) {
  return (
    <figure className="sg-pv" aria-label="Cum arată fazanul pe Discord" data-testid="fazan-preview">
      <div className="sg-pv-embed">
        <p className="sg-pv-author">🐦 Hai să jucăm fazan!</p>
        <p className="sg-pv-body">Încep eu.<br />Primul cuvânt: <strong>CASTEL</strong><br />Următorul trebuie să înceapă cu <strong>EL</strong>.</p>
      </div>
      <ul className="fz-pv-chat">
        <li><b>Andrei</b> elefant <span>✅</span></li>
        <li><b>Maria</b> masă <span>❌</span> <small>Cuvântul trebuie să înceapă cu NT.</small></li>
        <li><b>Maria</b> ntru <span>✅</span></li>
        <li><b>Oracolul Cenușii</b> 🏁 FAZAN! Maria a închis cu NTRU și câștigă runda!{settings.xpWinner ? ` (+${settings.xpWinner} XP)` : ""}</li>
      </ul>
      <figcaption>
        Botul pune ✅ sau ❌ la fiecare cuvânt. Mesajele cu mai multe cuvinte sunt ignorate, deci se poate vorbi normal în timpul jocului.
        Dacă în {settings.closeSeconds ?? 60} de secunde nu mai vine niciun cuvânt bun, cine a spus ultimul închide și câștigă.
      </figcaption>
    </figure>
  );
}

function Module() {
  const { config, set } = usePanel();
  const settings: Settings = config?.fazan ?? {};
  const path = (key: keyof Settings) => ["fazan", key];
  return (
    <>
      <SectionCard title="Jocul" testId="fazan-main">
        <Fields>
          <SwitchField
            label="Fazan pornit" testId="fazan-enabled"
            hint="Membrii pornesc jocul cu butonul din canal sau cu /fazan, iar botul îl poate porni și singur."
            checked={Boolean(settings.enabled)} onChange={(next) => set(path("enabled"), next)}
          />
          <ChannelRow
            label="Canalul de fazan" destination="fazan.channel" path={["fazan", "channelId"]}
            hint="Creează îl face în categoria „Arena jocurilor”, cu explicația și butonul de pornire fixate. Poate fi și chatul general."
          />
          <SwitchField
            label="Cuvintele verificate de AI" testId="fazan-ai"
            hint="AI-ul spune dacă e un cuvânt românesc adevărat (orice formă: plural, articulat, conjugat). Fără asta, botul verifică doar literele."
            checked={settings.aiCheck !== false} onChange={(next) => set(path("aiCheck"), next)}
          />
        </Fields>
        <Preview settings={settings} />
      </SectionCard>

      <SectionCard title="Pornire singură" small="Botul scrie „Hai să jucăm fazan!” când e lume pe chat." testId="fazan-auto">
        <Fields>
          <SwitchField
            label="Botul pornește singur jocul" testId="fazan-auto-start"
            hint="Doar când pe canal au scris măcar 2 oameni în ultimele 10 minute, la întâmplare, și nu mai des de o dată la 2 ore."
            checked={settings.autoStart !== false} onChange={(next) => set(path("autoStart"), next)}
          />
          <NumField label="De câte ori pe zi, maxim" testId="fazan-max" value={settings.maxPerDay} min={0} max={10} onChange={(next) => set(path("maxPerDay"), next)} />
          <NumField label="De la ora" hint="Ora României." unit=":00" testId="fazan-from" value={settings.startHour} min={0} max={23} onChange={(next) => set(path("startHour"), next)} />
          <NumField label="Până la ora" unit=":00" testId="fazan-to" value={settings.endHour} min={0} max={23} onChange={(next) => set(path("endHour"), next)} />
        </Fields>
      </SectionCard>

      <SectionCard title="Runda și premiile" testId="fazan-rules">
        <Fields>
          <NumField label="Runda se închide după" hint="Secunde fără niciun cuvânt bun." unit="secunde" testId="fazan-close" value={settings.closeSeconds} min={20} max={600} onChange={(next) => set(path("closeSeconds"), next)} />
          <NumField label="XP pe cuvânt bun" testId="fazan-xp-word" value={settings.xpPerWord} min={0} max={100} onChange={(next) => set(path("xpPerWord"), next)} />
          <NumField label="XP pentru cine închide" testId="fazan-xp-win" value={settings.xpWinner} min={0} max={1000} onChange={(next) => set(path("xpWinner"), next)} />
        </Fields>
        <Note tone="plain">XP-ul intră în XP-ul de activitate și se dă doar dacă nivelurile (XP) sunt pornite pe server.</Note>
      </SectionCard>
    </>
  );
}

export function FazanPage() {
  const draft = useConfigDraft({ sections: SECTIONS, validate: (value) => fazanProblem(value?.fazan) || inviteProblem(value?.gameInvite) || null });
  const { api, config } = draft;
  if (draft.status !== "ready" || !api || !config) {
    return (
      <PanelState
        status={draft.status === "ready" ? "loading" : draft.status} error={draft.error}
        onRetry={() => void draft.refetch()} loadingText="Se încarcă fazanul…"
      />
    );
  }
  return (
    <PanelContext.Provider value={api}>
      <div className="pn fz" data-testid="fazan-page" style={{ "--tc": "#C8372D" } as React.CSSProperties}>
        <PageHead
          icon={<Ico name="message" />} guildName={draft.guildName} title="Fazan"
          lede={config.fazan?.enabled ? "Jocul de cuvinte pe chat, cu arbitru botul." : "Oprit. Alege canalul, pornește-l și salvează."}
        />
        <Module />
        <GameInvite />
        <PageReset name="Fazan" api={api} source="config" paths={["fazan"]} />
        <SaveBar changed={draft.changed} saving={draft.saving} onSave={() => void draft.save()} onDiscard={draft.discard} testId="fazan" />
      </div>
    </PanelContext.Provider>
  );
}
