/**
 * Pagina „Lumânarea”: ghicitul de cuvinte pe chat, cu lumânarea 3D. Canalul,
 * cuvintele serverului, când pornește botul singur și cât XP dă.
 */
import "./panel.css";
import "./suggestions.css";
import React from "react";
import { PanelContext, usePanel } from "./context";
import { PageHead, PanelState, SaveBar, useConfigDraft } from "./draft";
import { ChipsField, Fields, Ico, Note, NumField, SectionCard, SwitchField } from "./fields";
import { ChannelRow } from "./rules";
import { PageReset } from "./reset";
import { GameInvite, inviteProblem } from "./game-invite";

const SECTIONS = [{ key: "lumanare", label: "Lumânarea" }, { key: "gameInvite", label: "Invitația în chat" }] as const;

type Settings = {
  enabled?: boolean; channelId?: string | null; autoStart?: boolean; maxPerDay?: number; startHour?: number; endHour?: number;
  idleSeconds?: number; xpWinner?: number; xpHelper?: number; xpGamesPerDay?: number; words?: string[];
};

/** La fel ca în bot (candle-core.ts): un singur cuvânt, doar litere, 4–16. */
export const playableWord = (row: string) => /^\p{L}{4,16}$/u.test((row.split("|")[0] ?? "").trim());

export function candleProblem(settings: Settings | undefined): string {
  if (settings?.enabled && !settings.channelId) return "Alege sau creează canalul jocului înainte să-l pornești.";
  const bad = settings?.words?.find((row) => !playableWord(row));
  return bad ? `„${bad}” nu se poate juca: scrie un singur cuvânt de 4–16 litere, apoi, dacă vrei, | și indiciul.` : "";
}

function Preview({ settings }: { settings: Settings }) {
  return (
    <figure className="sg-pv" aria-label="Cum arată jocul pe Discord" data-testid="candle-preview">
      <div className="sg-pv-embed">
        <picture>
          <source srcSet="/sali/lumanare-2.jpg" media="(prefers-reduced-motion: reduce)" />
          <img src="/sali/lumanare-2.webp" alt="Lumânarea, după două greșeli" width={780} height={270} loading="lazy" style={{ width: "100%", height: "auto", borderRadius: 8 }} />
        </picture>
        <p className="sg-pv-author">🕯️ Lumânarea</p>
        <p className="sg-pv-body"><strong style={{ fontSize: 22, letterSpacing: 2 }}>C _ _ O _ N _</strong><br /><strong>🏰 Din regat</strong> · 7 litere<br />🔥 Mai ține <strong>4</strong> greșeli<br />❌ Greșite: <strong>E</strong>, <strong>T</strong></p>
      </div>
      <ul className="fz-pv-chat">
        <li><b>Andrei</b> r <span>✅</span></li>
        <li><b>Maria</b> coroană <span>🎉</span></li>
        <li><b>Oracolul Cenușii</b> 🎉 Ați ghicit! Maria a terminat cuvântul{settings.xpWinner ?? 40 ? ` · +${settings.xpWinner ?? 40} XP` : ""}</li>
      </ul>
      <figcaption>Joacă tot canalul împreună. La a șasea greșeală lumânarea se stinge. Diacriticele nu contează, iar mesajele obișnuite sunt ignorate.</figcaption>
    </figure>
  );
}

function Module() {
  const { config, set } = usePanel();
  const settings: Settings = config?.lumanare ?? {};
  const path = (key: keyof Settings) => ["lumanare", key];
  return (
    <>
      <SectionCard title="Jocul" testId="candle-main">
        <Fields>
          <SwitchField
            label="Lumânarea pornită" testId="candle-enabled"
            hint="Membrii pornesc jocul cu butonul din canal sau cu /lumanarea, iar botul îl poate porni și singur."
            checked={Boolean(settings.enabled)} onChange={(next) => set(path("enabled"), next)}
          />
          <ChannelRow
            label="Canalul jocului" destination="lumanare.channel" path={["lumanare", "channelId"]}
            hint="Creează îl face în categoria „Arena jocurilor”, cu explicația și butonul de pornire fixate."
          />
        </Fields>
        <Preview settings={settings} />
      </SectionCard>

      <SectionCard title="Cuvintele serverului" small="Pe lângă cele peste 200 ale botului." testId="candle-words">
        <Fields>
          <ChipsField
            label="Cuvinte" testId="candle-word-list" values={settings.words} max={200} maxLength={100} placeholder="cenușă | numele regatului"
            hint="Câte unul pe rând: cuvântul, apoi | și indiciul. Fără indiciu merge și doar cuvântul."
            onChange={(next) => set(path("words"), next)}
          />
        </Fields>
      </SectionCard>

      <SectionCard title="Pornire singură" small="Botul aprinde lumânarea când e lume pe canal." testId="candle-auto">
        <Fields>
          <SwitchField
            label="Botul pornește singur jocul" testId="candle-auto-start"
            hint="Doar când pe canal au scris măcar 2 oameni în ultimele 10 minute, la întâmplare, și nu mai des de o dată la 2 ore."
            checked={settings.autoStart !== false} onChange={(next) => set(path("autoStart"), next)}
          />
          <NumField label="De câte ori pe zi, maxim" testId="candle-max" value={settings.maxPerDay} min={0} max={10} onChange={(next) => set(path("maxPerDay"), next)} />
          <NumField label="De la ora" hint="Ora României." unit=":00" testId="candle-from" value={settings.startHour} min={0} max={23} onChange={(next) => set(path("startHour"), next)} />
          <NumField label="Până la ora" unit=":00" testId="candle-to" value={settings.endHour} min={0} max={23} onChange={(next) => set(path("endHour"), next)} />
        </Fields>
      </SectionCard>

      <SectionCard title="Runda și premiile" testId="candle-rules">
        <Fields>
          <NumField label="Se stinge singură după" hint="Secunde fără nicio încercare." unit="secunde" testId="candle-idle" value={settings.idleSeconds} min={60} max={1800} onChange={(next) => set(path("idleSeconds"), next)} />
          <NumField label="XP pentru cine termină cuvântul" testId="candle-xp-win" value={settings.xpWinner} min={0} max={1000} onChange={(next) => set(path("xpWinner"), next)} />
          <NumField label="XP pentru cine a ajutat" hint="Cine a găsit măcar o literă." testId="candle-xp-help" value={settings.xpHelper} min={0} max={500} onChange={(next) => set(path("xpHelper"), next)} />
          <NumField label="Jocuri cu XP pe zi" hint="Pentru fiecare membru; poate juca și după, dar fără XP." testId="candle-xp-games" value={settings.xpGamesPerDay} min={1} max={100} onChange={(next) => set(path("xpGamesPerDay"), next)} />
        </Fields>
        <Note tone="plain">XP-ul intră în XP-ul de activitate și se dă doar dacă nivelurile (XP) sunt pornite pe server.</Note>
      </SectionCard>
    </>
  );
}

export function CandlePage() {
  const draft = useConfigDraft({ sections: SECTIONS, validate: (value) => candleProblem(value?.lumanare) || inviteProblem(value?.gameInvite) || null });
  const { api, config } = draft;
  if (draft.status !== "ready" || !api || !config) {
    return (
      <PanelState
        status={draft.status === "ready" ? "loading" : draft.status} error={draft.error}
        onRetry={() => void draft.refetch()} loadingText="Se încarcă jocul…"
      />
    );
  }
  return (
    <PanelContext.Provider value={api}>
      <div className="pn fz" data-testid="candle-page" style={{ "--tc": "#E08A24" } as React.CSSProperties}>
        <PageHead
          icon={<Ico name="message" />} guildName={draft.guildName} title="Lumânarea"
          lede={config.lumanare?.enabled ? "Tot canalul ghicește un cuvânt până nu se topește lumânarea." : "Oprit. Alege canalul, pornește-l și salvează."}
        />
        <Module />
        <GameInvite />
        <PageReset name="Lumânarea" api={api} source="config" paths={["lumanare"]} />
        <SaveBar changed={draft.changed} saving={draft.saving} onSave={() => void draft.save()} onDiscard={draft.discard} testId="lumanare" />
      </div>
    </PanelContext.Provider>
  );
}
