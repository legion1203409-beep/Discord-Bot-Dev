/**
 * Pagina „Realizări”: pornire, unde se anunță și ce rol primește membrul
 * pentru fiecare realizare. Botul le verifică singur, din oră în oră.
 */
import "./panel.css";
import "./achievements.css";
import React from "react";
import { PanelContext } from "./context";
import { CountSummary, PageHead, PanelState, SaveBar, useConfigDraft } from "./draft";
import { ChannelField, Fields, Fld, Ico, Note, SectionCard, SwitchField, cx, roleOptions } from "./fields";
import {
  ACHIEVEMENTS, ACHIEVEMENTS_SECTIONS, ACHIEVEMENT_GROUPS, achievementsProblem, achievementsSummary, duplicateRoles, rolesSet,
  type AchievementDef,
} from "./achievements-model";
import { usePanel } from "./context";

function RoleChoice({ item, duplicated }: { item: AchievementDef; duplicated: boolean }) {
  const { config, set, roles } = usePanel();
  const options = roleOptions(roles);
  const value: string = config?.achievements?.roles?.[item.id] ?? "";
  const known = options?.some((option) => option.id === value) ?? true;
  const change = (next: string) => {
    const current = { ...(config?.achievements?.roles ?? {}) } as Record<string, string>;
    if (next) current[item.id] = next;
    else delete current[item.id];
    set(["achievements", "roles"], current);
  };
  return (
    <li className={cx("ach-row", value && "has-role")} data-testid={`achievement-${item.id}`}>
      <span className="ach-emoji" aria-hidden="true">{item.emoji}</span>
      <span className="ach-text">
        <b>{item.name}</b>
        <small>{item.description}</small>
      </span>
      <span className="ach-role">
        <select
          className="pn-inp" aria-label={`Rolul pentru ${item.name}`} value={value}
          onChange={(event) => change(event.target.value)}
        >
          <option value="">Fără rol</option>
          {value && !known ? <option value={value}>Rol salvat, indisponibil ({value})</option> : null}
          {(options ?? []).map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
        </select>
        {duplicated ? <small className="ach-dup">același rol la mai multe</small> : null}
      </span>
    </li>
  );
}

function AchievementsModule() {
  const { config, set, channels } = usePanel();
  const settings = config?.achievements ?? {};
  const duplicated = new Set(duplicateRoles(settings.roles));
  return (
    <>
      <SectionCard title="Cum merg realizările" testId="achievements-main">
        <Fields>
          <SwitchField
            label="Realizări pornite" testId="achievements-enabled"
            hint="Botul verifică singur, din oră în oră, membrii care au fost activi în ziua aceea. Dă rolul și anunță doar realizările noi."
            checked={Boolean(settings.enabled)} onChange={(next) => set(["achievements", "enabled"], next)}
          />
          <ChannelField
            label="Canalul de anunțuri" wide
            hint="Aici scrie botul când cineva ia o realizare. Lasă gol dacă nu vrei anunțuri."
            value={settings.announceChannelId ?? null} channels={channels}
            onChange={(next) => set(["achievements", "announceChannelId"], next)}
          />
          <SwitchField
            label="Anunț și în privat" testId="achievements-dm"
            hint="Pe lângă canal, botul îi scrie membrului. Dacă are mesajele private închise, nu primește nimic și nu se întâmplă nimic rău."
            checked={Boolean(settings.dmMember)} onChange={(next) => set(["achievements", "dmMember"], next)}
          />
        </Fields>
        {!settings.enabled ? (
          <Note tone="warn" testId="achievements-off">
            Cât sunt oprite, nimeni nu primește realizări și nici roluri. Comanda <code>/realizari</code> le arată doar după ce le pornești.
          </Note>
        ) : null}
      </SectionCard>

      {ACHIEVEMENT_GROUPS.map((group) => (
        <SectionCard key={group.id} title={group.label} small={group.hint} testId={`achievements-group-${group.id}`}>
          <ul className="ach-list">
            {ACHIEVEMENTS.filter((item) => item.group === group.id).map((item) => (
              <RoleChoice key={item.id} item={item} duplicated={duplicated.has(settings.roles?.[item.id] ?? "")} />
            ))}
          </ul>
        </SectionCard>
      ))}

      <Note tone="plain" testId="achievements-help">
        Rolurile le dă botul, deci rolul ales trebuie să fie mai jos decât rolul botului în lista de roluri a serverului, iar botul are nevoie de dreptul „Gestionează rolurile”. Realizările vechi se dau din mers: la prima verificare, fiecare membru primește tot ce i se cuvine, fără să fie anunțat de o sută de ori.
      </Note>
    </>
  );
}

export function AchievementsPage() {
  const draft = useConfigDraft({
    sections: ACHIEVEMENTS_SECTIONS,
    validate: (value) => achievementsProblem(value?.achievements) || null,
  });
  const { api, config } = draft;
  if (draft.status !== "ready" || !api || !config) {
    return (
      <PanelState
        status={draft.status === "ready" ? "loading" : draft.status} error={draft.error}
        onRetry={() => void draft.refetch()} loadingText="Se încarcă realizările…"
      />
    );
  }
  return (
    <PanelContext.Provider value={api}>
      <div className="pn ach" data-testid="achievements-page" style={{ "--tc": "#E2B467" } as React.CSSProperties}>
        <PageHead
          icon={<Ico name="star" />} guildName={draft.guildName} title="Realizări"
          lede={achievementsSummary(config.achievements)}
          summary={<CountSummary on={rolesSet(config.achievements?.roles)} total={ACHIEVEMENTS.length} label={<>realizări<br />cu rol</>} testId="achievements-summary" />}
        />
        <AchievementsModule />
        <SaveBar changed={draft.changed} saving={draft.saving} onSave={() => void draft.save()} onDiscard={draft.discard} testId="achievements" />
      </div>
    </PanelContext.Provider>
  );
}
