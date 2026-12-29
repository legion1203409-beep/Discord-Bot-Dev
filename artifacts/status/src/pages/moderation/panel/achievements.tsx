/**
 * Pagina „Realizări”: pornire, unde se anunță și ce rol primește membrul
 * pentru fiecare realizare. Botul le verifică singur, din oră în oră.
 */
import "./panel.css";
import "./achievements.css";
import React, { useState } from "react";
import { PanelContext } from "./context";
import { useActiveGuild, useSession } from "../../../hooks/use-moderation-api";
import { uploadMessageImage } from "../../../components/moderation/ImageField";
import { CountSummary, PageHead, PanelState, SaveBar, useConfigDraft } from "./draft";
import { ChannelField, Fields, Ico, Note, SectionCard, Spinner, SwitchField, cx, roleOptions } from "./fields";
import {
  ACHIEVEMENTS, ACHIEVEMENTS_SECTIONS, ACHIEVEMENT_GROUPS, TIER_LABELS, achievementImage, achievementsProblem, achievementsSummary,
  customImages, duplicateRoles, isAchievementImage, rolesSet, type AchievementDef,
} from "./achievements-model";
import { usePanel } from "./context";
import { PageReset } from "./reset";

function AchievementRow({ item, duplicated }: { item: AchievementDef; duplicated: boolean }) {
  const { config, set, roles } = usePanel();
  const { guildId } = useActiveGuild();
  const { session } = useSession();
  const [open, setOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const options = roleOptions(roles);
  const roleValue: string = config?.achievements?.roles?.[item.id] ?? "";
  const custom: string = config?.achievements?.images?.[item.id] ?? "";
  const known = options?.some((option) => option.id === roleValue) ?? true;
  const image = achievementImage(item.id, config?.achievements?.images);

  const changeRole = (next: string) => {
    const current = { ...(config?.achievements?.roles ?? {}) } as Record<string, string>;
    if (next) current[item.id] = next;
    else delete current[item.id];
    set(["achievements", "roles"], current);
  };
  const changeImage = (next: string) => {
    const current = { ...(config?.achievements?.images ?? {}) } as Record<string, string>;
    if (next) current[item.id] = next;
    else delete current[item.id];
    set(["achievements", "images"], current);
  };
  const upload = async (file: File) => {
    if (!guildId) return;
    setUploading(true);
    setError("");
    try {
      changeImage(await uploadMessageImage(file, guildId, session?.csrfToken));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Poza nu s-a putut încărca.");
    } finally {
      setUploading(false);
    }
  };
  const bad = Boolean(custom) && !isAchievementImage(custom);

  return (
    <li className={cx("ach-row", roleValue && "has-role", custom && "has-image")} data-testid={`achievement-${item.id}`}>
      <button type="button" className="ach-badge" onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-label={`Schimbă poza pentru ${item.name}`}>
        <img src={image} alt="" width={56} height={56} loading="lazy" />
        <span className={cx("ach-tier", `is-t${item.tier}`)}>{custom ? "poza ta" : TIER_LABELS[item.tier]}</span>
      </button>
      <span className="ach-text">
        <b>{item.emoji} {item.name}{item.secret ? <em className="ach-secret">secret</em> : null}</b>
        <small>{item.description}{item.secret && item.hint ? <> Membrii văd doar: „{item.hint}”</> : null}</small>
      </span>
      <span className="ach-role">
        <select className="pn-inp" aria-label={`Rolul pentru ${item.name}`} value={roleValue} onChange={(event) => changeRole(event.target.value)}>
          <option value="">Fără rol</option>
          {roleValue && !known ? <option value={roleValue}>Rol salvat, indisponibil ({roleValue})</option> : null}
          {(options ?? []).map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
        </select>
        {duplicated ? <small className="ach-dup">același rol la mai multe</small> : null}
      </span>
      {open ? (
        <div className="ach-img" data-testid={`achievement-image-${item.id}`}>
          <p>Poza apare în anunț și pe profil. Lasă insigna desenată sau pune poza ta.</p>
          <div className="ach-img-row">
            <input
              className="pn-inp" type="url" inputMode="url" placeholder="https://… sau încarcă o poză" value={custom}
              aria-label={`Linkul pozei pentru ${item.name}`} onChange={(event) => changeImage(event.target.value.trim())}
            />
            <label className={cx("pn-btn-ghost pn-btn-sm", uploading && "is-busy")}>
              {uploading ? <Spinner /> : <Ico name="image" />}{uploading ? "Se încarcă" : "Încarcă poza"}
              <input
                type="file" className="pn-sr" accept="image/png,image/jpeg,image/gif,image/webp" disabled={uploading}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void upload(file);
                  event.currentTarget.value = "";
                }}
              />
            </label>
            {custom ? (
              <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => changeImage("")}>
                <Ico name="refresh" />Înapoi la insignă
              </button>
            ) : null}
          </div>
          {error ? <p className="pn-err" role="alert">{error}</p> : null}
          {bad ? <p className="pn-err" role="alert">Linkul trebuie să înceapă cu https://.</p> : null}
        </div>
      ) : null}
    </li>
  );
}

/** Cum arată anunțul în Discord, cu o realizare de exemplu și imaginea aleasă. */
function AnnouncePreview({ images, guildName }: { images: Record<string, string | undefined> | undefined; guildName: string }) {
  const sample = ACHIEVEMENTS.find((item) => item.id === "mesaje_1000") ?? ACHIEVEMENTS[0]!;
  const imageUrl = achievementImage(sample.id, images);
  const next = ACHIEVEMENTS.find((item) => item.id === "mesaje_5000");
  return (
    <figure className="ach-pv" aria-label="Previzualizarea anunțului" data-testid="achievements-preview">
      <div className="ach-pv-msg">
        <span className="ach-pv-av" aria-hidden="true">O</span>
        <div className="ach-pv-body">
          <p className="ach-pv-who"><b>Oracolul Cenușii</b><span className="ach-pv-bot">BOT</span><small>azi</small></p>
          <p className="ach-pv-ping">@Andrei</p>
          <div className="ach-pv-embed">
            <div className="ach-pv-main">
              <p className="ach-pv-author"><span aria-hidden="true" className="ach-pv-dot" />Andrei a câștigat o realizare</p>
              <p className="ach-pv-title">{sample.emoji}  {sample.name}</p>
              <p className="ach-pv-quote">{sample.description}</p>
              <p>Felicitări, <span className="ach-pv-mention">@Andrei</span>! Doar 3 membri o au.</p>
              <div className="ach-pv-fields">
                <div><b>🎭 Rol primit</b><span className="ach-pv-mention">@Vocea regatului</span></div>
                <div><b>💠 Treapta</b><span>{TIER_LABELS[sample.tier]}</span></div>
                <div><b>📊 Colecția</b><span>▰▰▰▱▱▱▱▱▱▱<br /><strong>12</strong> din {ACHIEVEMENTS.length}</span></div>
              </div>
              {next ? <div className="ach-pv-next"><b>➡️ Urmează</b><span>{next.emoji} <strong>{next.name}</strong> · 1.240 din 5.000</span></div> : null}
              <div className="ach-pv-img"><img src={imageUrl} alt="" /></div>
              <p className="ach-pv-foot">{guildName} · /realizari ca să le vezi pe toate</p>
            </div>
            <span className="ach-pv-thumb" aria-hidden="true">A</span>
          </div>
        </div>
      </div>
      <figcaption>Așa arată anunțul pe canal. Poza mare e a realizării câștigate; o schimbi apăsând pe insigna ei de mai jos. În privat e la fel, doar că îi scrie „Ai câștigat”.</figcaption>
    </figure>
  );
}

function AchievementsModule({ guildName }: { guildName: string }) {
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
        <AnnouncePreview images={settings.images} guildName={guildName} />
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
              <AchievementRow key={item.id} item={item} duplicated={duplicated.has(settings.roles?.[item.id] ?? "")} />
            ))}
          </ul>
        </SectionCard>
      ))}

      <Note tone="plain" testId="achievements-help">
        Rolurile le dă botul, deci rolul ales trebuie să fie mai jos decât rolul botului în lista de roluri a serverului, iar botul are nevoie de dreptul „Gestionează rolurile”. La prima verificare, membrii vechi primesc dintr-odată tot ce li se cuvine, cu roluri, dar fără anunț, ca să nu se umple canalul. De atunci încolo, fiecare realizare nouă se anunță.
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
      <div className="pn ach" data-testid="achievements-page" style={{ "--tc": "#C8372D" } as React.CSSProperties}>
        <PageHead
          icon={<Ico name="star" />} guildName={draft.guildName} title="Realizări"
          lede={<>{achievementsSummary(config.achievements)} {customImages(config.achievements?.images) ? `${customImages(config.achievements?.images)} cu poza ta, restul cu insigna desenată.` : "Toate au insigna desenată; apasă pe una ca s-o schimbi."}</>}
          summary={<CountSummary on={rolesSet(config.achievements?.roles)} total={ACHIEVEMENTS.length} label={<>realizări<br />cu rol</>} testId="achievements-summary" />}
        />
        <AchievementsModule guildName={draft.guildName} />
        <PageReset name="Realizări" api={api} source="config" paths={["achievements"]} />
        <SaveBar changed={draft.changed} saving={draft.saving} onSave={() => void draft.save()} onDiscard={draft.discard} testId="achievements" />
      </div>
    </PanelContext.Provider>
  );
}
