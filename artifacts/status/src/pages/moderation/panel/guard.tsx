/**
 * Pagina „Garda Regatului”: starea, limitele, carantina, incidentele, copiile de
 * siguranță cu refacere și regula celor doi. O schimbă doar owner-ul.
 */
import "./panel.css";
import "./staff-activity.css";
import "./guard.css";
import React, { useCallback, useEffect, useState } from "react";
import { apiFetchWithMeta, useActiveGuild } from "../../../hooks/use-moderation-api";
import { PanelContext, usePanel } from "./context";
import { PageHead, PanelState, SaveBar, useConfigDraft } from "./draft";
import { ChannelField, Fields, Fld, Ico, Note, NoteRow, NumField, Pill, SectionCard, Seg, Spinner, SwitchField } from "./fields";
import { GuardAuditCards } from "./guard-audit";
import {
  GUARD_LIMITS, KIND_LABEL, STATUS_LABEL, defaultPicks, guardProblem, nothingToRestore, picksToBody, type Diff, type DiffItem, type GuardData, type GuardSettings,
} from "./guard-model";
import { PageReset } from "./reset";

const SECTIONS = [{ key: "guard", label: "Garda Regatului" }] as const;
const when = (value: string | number) => new Intl.DateTimeFormat("ro-RO", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
const clock = (value: number) => new Intl.DateTimeFormat("ro-RO", { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date(value));
const problemOf = (failure: unknown, fallback: string) => (failure instanceof Error && failure.message ? failure.message : fallback);
type Run = (work: () => Promise<string | void>) => Promise<void>;

function StatusCard({ data, busy, run, guildId, enabled }: { data: GuardData; busy: boolean; run: Run; guildId: string; enabled: boolean }) {
  const { missing, above } = data.health;
  const job = data.setupJob;
  const good = enabled && data.ready && !missing.length && !above.length;
  return (
    <SectionCard title="E pregătită?" small={good ? "da, totul e la locul lui" : "mai ai ceva de făcut"} testId="guard-status">
      <ul className="gd-checks">
        <li className={enabled ? "is-ok" : "is-bad"}>{enabled ? "Garda e pornită." : "Garda e oprită. Pornește-o mai jos și salvează."}</li>
        <li className={missing.length ? "is-bad" : "is-ok"}>{missing.length ? <>Botului îi lipsesc permisiunile: <b>{missing.join(", ")}</b>.</> : "Botul are toate permisiunile."}</li>
        <li className={above.length ? "is-bad" : "is-ok"}>{above.length ? <>Aceste roluri sunt peste al botului, deci nu le poate lua: <b>{above.join(", ")}</b>. Urcă rolul botului deasupra lor, în Discord.</> : "Rolul botului e deasupra rolurilor de staff."}</li>
        <li className={data.ready ? "is-ok" : "is-bad"}>{data.ready ? "Camera de carantină e pregătită." : "Camera de carantină nu e făcută încă."}{job?.running ? ` Se pregătește: ${job.done} din ${job.total} canale.` : job?.failures ? ` ${job.failures} canale n-au putut fi ascunse.` : ""}</li>
      </ul>
      {data.isOwner ? (
        <button type="button" className="pn-btn-ghost pn-btn-sm" data-testid="guard-prepare" disabled={busy || job?.running}
          onClick={() => void run(async () => { await apiFetchWithMeta(`/guilds/${guildId}/guard/prepare`, { method: "POST", body: "{}" }); return "Pregătesc carantina: un rol și un canal, ascunse de restul serverului."; })}>
          {job?.running ? <Spinner /> : <Ico name="refresh" />}{data.ready ? "Verifică iar canalele" : "Pregătește carantina"}
        </button>
      ) : null}
    </SectionCard>
  );
}

function SettingsCards({ readOnly }: { readOnly: boolean }) {
  const { config, set, channels } = usePanel();
  const settings = config.guard as GuardSettings;
  const path = (...keys: string[]) => ["guard", ...keys];
  const [person, setPerson] = useState("");
  const validPerson = /^\d{17,20}$/.test(person.trim());
  return (
    <fieldset className="gd-set" disabled={readOnly}>
      <SectionCard title="Ce face garda" testId="guard-main">
        <Fields>
          <SwitchField label="Garda pornită" testId="guard-enabled" hint="Urmărește ce face staff-ul în jurnalul Discord. Pe tine, ca owner, nu te atinge niciodată." checked={settings.enabled} onChange={(next) => set(path("enabled"), next)} />
          <Seg label="Când cineva trece limita" value={settings.mode} testId="guard-mode" options={[["quarantine", "Îi ia rolurile imediat"], ["alert", "Doar mă anunță"]]} onChange={(next) => set(path("mode"), next)} />
          {settings.mode === "alert" ? <NoteRow tone="warn">Un cont furat poate șterge tot serverul în două minute. Pe „Doar mă anunță”, nimeni nu-l oprește până nu apeși tu butonul.</NoteRow> : null}
          <ChannelField label="Canalul de alertă" hint="Pe lângă mesajul în privat către tine. Alege un canal văzut doar de cei mai importanți din staff." value={settings.alertChannelId} channels={channels} onChange={(next) => set(path("alertChannelId"), next)} />
          <SwitchField label="Oprește și boții" hint="Un bot care trece limita e scos de pe server. Oprit: doar te anunță." checked={settings.actOnBots} onChange={(next) => set(path("actOnBots"), next)} />
          <Fld label="Oameni de încredere" hint="Garda nu-i urmărește deloc și pot folosi butoanele din alerte. Pune cât mai puțini. Aici adaugi și boții tăi care fac multe canale, de exemplu cel de tichete." wide>
            <div className="gd-people">
              {settings.trustedUserIds.map((id) => (
                <button key={id} type="button" className="pn-btn-ghost pn-btn-sm" aria-label={`Scoate ${id}`} onClick={() => set(path("trustedUserIds"), settings.trustedUserIds.filter((item) => item !== id))}><code>{id}</code><Ico name="trash" /></button>
              ))}
              <input className="pn-inp" inputMode="numeric" value={person} placeholder="ID Discord" aria-label="ID-ul omului de încredere" onChange={(event) => setPerson(event.target.value)} />
              <button type="button" className="pn-btn-ghost pn-btn-sm" disabled={!validPerson || settings.trustedUserIds.length >= 20 || settings.trustedUserIds.includes(person.trim())} onClick={() => { set(path("trustedUserIds"), [...settings.trustedUserIds, person.trim()]); setPerson(""); }}><Ico name="plus" />Adaugă</button>
            </div>
          </Fld>
        </Fields>
      </SectionCard>
      <SectionCard title="Limitele" small={`în ${settings.windowSeconds} de secunde`} testId="guard-limits">
        <Fields>
          <NumField label="Fereastra de timp" unit="secunde" hint="Se numără tot ce face un om în timpul ăsta." value={settings.windowSeconds} min={10} max={600} onChange={(next) => set(path("windowSeconds"), next)} />
          <NoteRow tone="plain">Numărul e maximul permis: la 3, a patra ștergere pornește garda. 0 înseamnă că nu urmărește. Dacă cineva face câte puțin din toate, garda îl prinde și sub limite.</NoteRow>
          <div className="pn-fld pn-wide gd-limits">
            {GUARD_LIMITS.map(([key, label]) => <NumField key={key} label={label} value={settings.limits[key]} min={0} max={100} testId={`guard-limit-${key}`} onChange={(next) => set(path("limits", key), next)} />)}
          </div>
        </Fields>
      </SectionCard>
      <SectionCard title="Regula celor doi" small={settings.twoPerson.enabled ? "pornită" : "oprită"} testId="guard-two">
        <Fields>
          <SwitchField label="Cere aprobarea altcuiva" testId="guard-two-switch" hint="Banul dat prin bot sau din panou așteaptă pe canalul de alertă până îl aprobă altcineva din staff. Tu și oamenii de încredere nu aveți nevoie." checked={settings.twoPerson.enabled} onChange={(next) => set(path("twoPerson", "enabled"), next)} />
          <Fld label="Pentru ce">
            <div className="gd-people">
              {(["ban", "kick"] as const).map((action) => <Pill key={action} checked={settings.twoPerson.actions.includes(action)} onChange={(next) => set(path("twoPerson", "actions"), next ? [...settings.twoPerson.actions, action] : settings.twoPerson.actions.filter((item) => item !== action))}>{action}</Pill>)}
            </div>
          </Fld>
          <NoteRow tone="plain">Banul dat direct din Discord, cu click dreapta, nu poate fi pus în așteptare. Ca regula să meargă, ia-le helperilor permisiunea „Interzice membri” și lasă-le doar comanda <b>/ban</b> a botului, din <b>Sancțiuni</b>.</NoteRow>
        </Fields>
      </SectionCard>
    </fieldset>
  );
}

function PeopleCard({ data, guildId, busy, run }: { data: GuardData; guildId: string; busy: boolean; run: Run }) {
  return (
    <SectionCard title="Carantina și incidentele" small={data.quarantined.length ? `${data.quarantined.length} în carantină` : "nimeni în carantină"} testId="guard-incidents">
      {data.quarantined.length ? (
        <ul className="sa-props">
          {data.quarantined.map((item) => (
            <li key={item.userId} className="sa-prop is-demote">
              <span className="sa-prop-icon" aria-hidden="true">🔒</span>
              <span className="sa-prop-text"><b>{item.name}</b><small>Roluri luate: {item.roles.join(", ") || "niciunul"}</small><small className="sa-prop-when">din {when(item.createdAt)}</small></span>
              {data.isOwner ? <button type="button" className="pn-btn-ghost pn-btn-sm" disabled={busy} onClick={() => void run(async () => (await apiFetchWithMeta<{ text: string }>(`/guilds/${guildId}/guard/quarantine/${item.userId}/release`, { method: "POST", body: "{}" })).data.text)}>Dă-i rolurile înapoi</button> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {data.incidents.length ? (
        <div className="gd-incidents">
          {data.incidents.map((item) => (
            <details key={item.id} open={item.status === "open"}>
              <summary><b>{item.actorName}</b> <span className={`sa-badge${item.status === "open" ? " is-below" : ""}`}>{STATUS_LABEL[item.status] ?? item.status}</span><small>{when(item.createdAt)}: {item.reason}</small></summary>
              {item.outcome ? <p>{item.outcome}</p> : null}
              {item.summary ? <p className="gd-summary"><b>Rezumat AI:</b> {item.summary}</p> : null}
              <ol>{item.events.map((event, index) => <li key={index}><time>{clock(event.at)}</time> {KIND_LABEL[event.kind] ?? event.kind} <b>{event.name}</b></li>)}</ol>
            </details>
          ))}
        </div>
      ) : <p className="sa-empty">Niciun incident. Așa să rămână.</p>}
    </SectionCard>
  );
}

function Picks({ title, items, prefix, picks, toggle }: { title: string; items: DiffItem[]; prefix: "r" | "c"; picks: ReadonlySet<string>; toggle: (id: string) => void }) {
  if (!items.length) return null;
  return (
    <fieldset className="gd-picks"><legend>{title} ({items.length})</legend>
      {items.map((item) => (
        <label key={item.id}><input type="checkbox" checked={picks.has(prefix + item.id)} onChange={() => toggle(prefix + item.id)} />
          <span>{prefix === "r" ? "@" : item.type === 4 ? "📁 " : "#"}{item.name}{item.what.length ? <small>{item.what.join(", ")}</small> : null}</span></label>
      ))}
    </fieldset>
  );
}

function BackupsCard({ data, guildId, busy, run, readOnly }: { data: GuardData; guildId: string; busy: boolean; run: Run; readOnly: boolean }) {
  const { config, set } = usePanel();
  const [open, setOpen] = useState<{ id: string; diff: Diff } | null>(null);
  const [picks, setPicks] = useState<Set<string>>(new Set());
  const job = data.restore;
  const compare = (id: string) => run(async () => {
    const { data: diff } = await apiFetchWithMeta<Diff>(`/guilds/${guildId}/guard/backups/${id}`);
    setOpen({ id, diff }); setPicks(defaultPicks(diff));
  });
  const toggle = (id: string) => setPicks((current) => { const next = new Set(current); if (!next.delete(id)) next.add(id); return next; });
  return (
    <SectionCard title="Copii de siguranță" small={data.backups[0] ? `ultima: ${when(data.backups[0].createdAt)}` : "nicio copie încă"} testId="guard-backups">
      <Fields>
        <fieldset className="gd-set" disabled={readOnly}>
          <SwitchField label="Copie în fiecare zi" hint="Rolurile, canalele, permisiunile și cine ce rol avea. Mesajele nu se salvează. Merge doar cu garda pornită." checked={config.guard.backups} onChange={(next) => set(["guard", "backups"], next)} />
        </fieldset>
        {data.isOwner ? (
          <Fld label="Copie acum" hint="Bună înainte de o schimbare mare.">
            <button type="button" className="pn-btn-ghost pn-btn-sm" data-testid="guard-backup-now" disabled={busy} onClick={() => void run(async () => { await apiFetchWithMeta(`/guilds/${guildId}/guard/backups`, { method: "POST", body: "{}" }); return "Copia e gata."; })}>{busy ? <Spinner /> : <Ico name="plus" />}Fă o copie</button>
          </Fld>
        ) : null}
        {job ? (
          <NoteRow tone={job.failures.length ? "warn" : "plain"} role="status">
            {job.running ? <p><Spinner /> Refac serverul: {job.done} din {job.total}. {job.step}</p> : <p><b>Refacerea s-a terminat.</b> Puse la loc: {job.restored.join(", ") || "nimic"}.</p>}
            {job.failures.map((text) => <p key={text}>{text}</p>)}
            {!job.running && job.restored.some((name) => name.startsWith("#")) ? <p>Canalele refăcute sunt canale noi pentru Discord. Dacă botul folosea unul (jurnale, tichete, anunțuri), alege-l din nou în setările lui.</p> : null}
          </NoteRow>
        ) : null}
        <div className="pn-fld pn-wide">
          {data.backups.length ? (
            <ul className="gd-backups">
              {data.backups.map((item) => (
                <li key={item.id}><span><b>{when(item.createdAt)}</b><small>copie {item.kind === "zilnic" ? "zilnică" : item.kind === "manual" ? "făcută de tine" : item.kind}: {item.roles} roluri, {item.channels} canale</small></span>
                  <button type="button" className="pn-btn-ghost pn-btn-sm" disabled={busy || job?.running} onClick={() => void compare(item.id)}>Ce s-a schimbat?</button></li>
              ))}
            </ul>
          ) : <p className="pn-fh">Prima copie se face la câteva minute după ce pornește garda, sau acum, din butonul de sus.</p>}
        </div>
        {open ? (
          <div className="pn-fld pn-wide gd-diff" data-testid="guard-diff">
            {nothingToRestore(open.diff) ? <p>Serverul e la fel ca în copie. Nu e nimic de refăcut.</p> : (
              <>
                <Picks title="Roluri șterse" items={open.diff.missingRoles} prefix="r" picks={picks} toggle={toggle} />
                <Picks title="Canale șterse" items={open.diff.missingChannels} prefix="c" picks={picks} toggle={toggle} />
                <Picks title="Roluri schimbate" items={open.diff.changedRoles} prefix="r" picks={picks} toggle={toggle} />
                <Picks title="Canale schimbate" items={open.diff.changedChannels} prefix="c" picks={picks} toggle={toggle} />
                {data.isOwner ? (
                  <button type="button" className="pn-btn" data-testid="guard-restore" disabled={busy || !picks.size || job?.running} onClick={() => void run(async () => {
                    await apiFetchWithMeta(`/guilds/${guildId}/guard/backups/${open.id}/restore`, { method: "POST", body: JSON.stringify(picksToBody(picks)) });
                    setOpen(null);
                    return "Am început refacerea. Poți închide pagina; botul continuă.";
                  })}>Pune la loc ({picks.size})</button>
                ) : <p>Doar owner-ul poate pune la loc.</p>}
              </>
            )}
            {open.diff.newChannels.length + open.diff.newRoles.length ? <p className="pn-fh">Apărute după copie, pe care botul nu le șterge: {[...open.diff.newRoles.map((item) => `@${item.name}`), ...open.diff.newChannels.map((item) => `#${item.name}`)].slice(0, 30).join(", ")}.</p> : null}
          </div>
        ) : null}
      </Fields>
    </SectionCard>
  );
}

function Module({ guildId, savedOn }: { guildId: string; savedOn: boolean }) {
  const [data, setData] = useState<GuardData | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try { setData((await apiFetchWithMeta<GuardData>(`/guilds/${guildId}/guard`)).data); setError(""); } catch (failure) { setError(problemOf(failure, "Nu am putut citi starea gărzii.")); }
  }, [guildId]);
  useEffect(() => { void load(); }, [load, savedOn]);
  const working = Boolean(data?.restore?.running || data?.setupJob?.running);
  useEffect(() => {
    if (!working) return;
    const timer = setInterval(() => void load(), 2_000);
    return () => clearInterval(timer);
  }, [working, load]);
  const run: Run = async (work) => {
    setBusy(true); setError(""); setNotice("");
    try { const text = await work(); if (text) setNotice(text); await load(); } catch (failure) { setError(problemOf(failure, "N-a mers. Încearcă din nou.")); } finally { setBusy(false); }
  };
  const readOnly = !data?.isOwner;
  return (
    <>
      {error ? <Note tone="bad" role="alert">{error}</Note> : null}
      {notice ? <Note tone="plain" role="status">{notice}</Note> : null}
      {data && readOnly ? <Note tone="warn">Doar owner-ul serverului poate schimba garda, ca un cont de admin furat să n-o poată opri. Tu poți doar să vezi.</Note> : null}
      {!data && !error ? <p className="sa-empty"><Spinner /> Se încarcă starea gărzii…</p> : null}
      {data ? <StatusCard data={data} busy={busy} run={run} guildId={guildId} enabled={savedOn} /> : null}
      {data ? <GuardAuditCards guildId={guildId} isOwner={data.isOwner} /> : null}
      {data ? <PeopleCard data={data} guildId={guildId} busy={busy} run={run} /> : null}
      <SettingsCards readOnly={readOnly} />
      {data ? <BackupsCard data={data} guildId={guildId} busy={busy} run={run} readOnly={readOnly} /> : null}
    </>
  );
}

export function GuardPage() {
  const draft = useConfigDraft({ sections: SECTIONS, validate: (value) => guardProblem(value?.guard) });
  const { guildId } = useActiveGuild();
  const { api, config } = draft;
  if (draft.status !== "ready" || !api || !config || !guildId) {
    return <PanelState status={draft.status === "ready" ? "loading" : draft.status} error={draft.error} onRetry={() => void draft.refetch()} loadingText="Se încarcă garda…" />;
  }
  const savedOn = Boolean(draft.saved?.guard?.enabled);
  return (
    <PanelContext.Provider value={api}>
      <div className="pn" data-testid="guard-page" style={{ "--tc": "#4FB6FF" } as React.CSSProperties}>
        <PageHead icon={<Ico name="shield" />} guildName={draft.guildName} title="Garda Regatului"
          lede={savedOn ? "Pornită: dacă un cont din staff strică serverul, botul îl oprește." : "Oprită. Te apără de un cont din staff furat sau care o ia razna."} />
        <Module key={guildId} guildId={guildId} savedOn={savedOn} />
        <PageReset name="Garda Regatului" api={api} source="config" paths={["guard"]} />
        <SaveBar changed={draft.changed} saving={draft.saving} onSave={() => void draft.save()} onDiscard={draft.discard} testId="guard" />
      </div>
    </PanelContext.Provider>
  );
}
