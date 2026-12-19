/**
 * Pagina „Teme de sezon”: alegi sărbătoarea, AI-ul propune nume tematice
 * pentru aceleași canale (doar emoji și decor), le vezi „înainte → după”,
 * bifezi ce vrei și aplici. La data de final botul pune totul la loc.
 */
import "./panel.css";
import "./season.css";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetchWithMeta, useActiveGuild } from "../../../hooks/use-moderation-api";
import { PageHead, PanelState } from "./draft";
import { Fields, Fld, Ico, Note, SectionCard, Spinner, SwitchField, cx } from "./fields";

type Season = { id: string; label: string; emoji: string; colors: string[]; hint: string; defaultEnd: string };
type Channel = { id: string; name: string; type: number; parentId: string | null };
type Role = { id: string; name: string; color: string; color2: string | null };
type Pick = { c1: string; c2: string | null };
type Active = {
  season: string; appliedAt: string; endsAt: string;
  channels: Array<{ id: string; before: string; after: string }>;
  roles: Array<{ id: string; before: unknown; after: unknown }>;
  guildName: { before: string; after: string } | null;
  planned?: Array<{ id: string; before: string; after: string }>;
};
type Job = {
  kind: "apply" | "revert"; running: boolean; total: number; done: number; changed: number;
  failed: Array<{ name: string; reason: string }>; note: string | null; startedAt: string; finishedAt: string | null;
};
type Info = { seasons: Season[]; active: Active | null; job: Job | null; guildName: string; gradients?: boolean; channels: Channel[]; roles: Role[] };

/** Progresul și rezultatul: erorile grupate pe motiv, nu o listă lungă. */
function JobCard({ job, onDismiss }: { job: Job; onDismiss?: () => void }) {
  const groups = new Map<string, string[]>();
  for (const item of job.failed) groups.set(item.reason, [...(groups.get(item.reason) ?? []), item.name]);
  const verb = job.kind === "apply" ? "Aplic tema" : "Pun totul la loc";
  const percent = job.total ? Math.round((job.done / job.total) * 100) : 100;
  return (
    <div className={cx("ss-job", job.running && "is-running")} role="status" data-testid="season-job">
      <div className="ss-job-head">
        <b>{job.running ? `${verb}… ${job.done} din ${job.total}` : job.kind === "apply" ? `Gata: am schimbat ${job.changed} din ${job.total}.` : `Gata: am pus la loc ${job.changed}.`}</b>
        {!job.running && onDismiss ? <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={onDismiss}>Închide</button> : null}
      </div>
      {job.running ? <div className="ss-job-bar" aria-hidden="true"><i style={{ width: `${percent}%` }} /></div> : null}
      {job.note ? <p className="ss-job-note">{job.note}</p> : null}
      {groups.size ? (
        <ul className="ss-job-fail">
          {[...groups].map(([reason, names]) => (
            <li key={reason}>
              <b>{names.length} {names.length === 1 ? "lucru" : "lucruri"}: {reason}.</b>
              <small>{names.slice(0, 8).join(", ")}{names.length > 8 ? ` și încă ${names.length - 8}` : ""}</small>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
type Row = { id: string; before: string; after: string; on: boolean };

const TEXT_TYPES = new Set([0, 5]);
const NO_CATEGORY = "none";
/** Categoriile scoase din start: tichete, jurnale, moderare, staff, arhivă. */
const SKIP_BY_DEFAULT = /tichet|ticket|support|suport|log|jurnal|moder|staff|admin|arhiv|archive|audit|privat|private|cere/i;
const dateLabel = (iso: string) => new Intl.DateTimeFormat("ro-RO", { day: "numeric", month: "long", year: "numeric" }).format(new Date(iso));
const toDateInput = (iso: string) => iso.slice(0, 10);
const fromDateInput = (value: string) => new Date(`${value}T10:00:00.000Z`).toISOString();

function ActiveCard({ info, active, onChanged }: { info: Info; active: Active; onChanged: () => void }) {
  const { guildId } = useActiveGuild();
  const [busy, setBusy] = useState<"" | "revert" | "retry">("");
  const [message, setMessage] = useState("");
  const season = info.seasons.find((item) => item.id === active.season);
  const doneIds = new Set(active.channels.map((item) => item.id));
  const missing = (active.planned ?? []).filter((item) => !doneIds.has(item.id));
  const run = async (kind: "revert" | "retry") => {
    setBusy(kind); setMessage("");
    try {
      await apiFetchWithMeta<{ job: Job }>(`/guilds/${guildId}/season-theme/${kind}`, { method: "POST", body: "{}" });
      onChanged();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Nu s-a putut.");
    } finally {
      setBusy("");
    }
  };
  return (
    <SectionCard title={`${season?.emoji ?? "✨"} Tema de ${season?.label ?? active.season} e aplicată`} testId="season-active">
      <p className="ss-active-lede">
        Schimbate: <b>{active.channels.length}</b> {active.channels.length === 1 ? "canal" : "canale"}
        {active.planned?.length ? ` din ${active.planned.length}` : ""}
        {active.roles.length ? `, ${active.roles.length} ${active.roles.length === 1 ? "rol" : "roluri"}` : ""}{active.guildName ? " și numele serverului" : ""}.
        Botul pune totul la loc singur pe <b>{dateLabel(active.endsAt)}</b>.
      </p>
      <div className="ss-actions">
        <button type="button" className="pn-btn" disabled={busy !== ""} onClick={() => void run("revert")} data-testid="season-revert">
          {busy === "revert" ? <Spinner /> : <Ico name="refresh" />}Pune totul la loc acum
        </button>
        {missing.length ? (
          <button type="button" className="pn-btn-ghost" disabled={busy !== ""} onClick={() => void run("retry")} data-testid="season-retry">
            {busy === "retry" ? <Spinner /> : <Ico name="check" />}Încearcă din nou ce n-a mers ({missing.length})
          </button>
        ) : null}
      </div>
      {active.channels.length ? (
        <ul className="ss-list is-compact">
          {active.channels.slice(0, 12).map((item) => (
            <li key={item.id}><span className="ss-before">{item.before}</span><span className="ss-arrow" aria-hidden="true">→</span><span className="ss-after">{item.after}</span></li>
          ))}
        </ul>
      ) : null}
      {active.channels.length > 12 ? <p className="ss-more">și încă {active.channels.length - 12}</p> : null}
      {message ? <Note tone="bad" role="alert">{message}</Note> : null}
    </SectionCard>
  );
}

function Builder({ info, onApplied, lockedSeason }: { info: Info; onApplied: () => void; lockedSeason?: string }) {
  const { guildId } = useActiveGuild();
  const [seasonId, setSeasonId] = useState(() => lockedSeason ?? (new Date().getMonth() === 11 ? "craciun" : info.seasons[0]?.id ?? "craciun"));
  const season = info.seasons.find((item) => item.id === seasonId) ?? info.seasons[0]!;
  const [endsAt, setEndsAt] = useState(toDateInput(season.defaultEnd));
  const [wish, setWish] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [guildName, setGuildName] = useState({ on: false, value: "" });
  const [announcement, setAnnouncement] = useState({ on: false, text: "", channelId: "" });
  const [roles, setRoles] = useState<Record<string, Pick>>({});
  const [busy, setBusy] = useState<"" | "generate" | "apply">("");
  const [error, setError] = useState("");

  useEffect(() => { setEndsAt(toDateInput(season.defaultEnd)); }, [season.defaultEnd]);

  const generate = async () => {
    setBusy("generate"); setError("");
    try {
      const { data } = await apiFetchWithMeta<{ channels: Array<{ id: string; before: string; after: string }>; guildName: string; announcement: string }>(
        `/guilds/${guildId}/season-theme/generate`, { method: "POST", body: JSON.stringify({ season: seasonId, wish }) },
      );
      setRows(data.channels.map((item) => ({ ...item, on: true })));
      setGuildName({ on: false, value: data.guildName });
      setAnnouncement((current) => ({ ...current, text: data.announcement, on: Boolean(data.announcement) && Boolean(current.channelId) }));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "AI-ul nu a putut face propunerea.");
    } finally {
      setBusy("");
    }
  };

  // Ce categorii se decorează: implicit toate, mai puțin tichetele, jurnalele și moderarea.
  const byId = useMemo(() => new Map(info.channels.map((channel) => [channel.id, channel])), [info.channels]);
  const categories = useMemo(() => info.channels.filter((channel) => channel.type === 4), [info.channels]);
  const [cats, setCats] = useState<Set<string>>(() => new Set([
    NO_CATEGORY,
    ...info.channels.filter((channel) => channel.type === 4 && !SKIP_BY_DEFAULT.test(channel.name)).map((channel) => channel.id),
  ]));
  const groupOf = (id: string) => {
    const channel = byId.get(id);
    if (!channel) return NO_CATEGORY;
    return channel.type === 4 ? channel.id : channel.parentId ?? NO_CATEGORY;
  };
  const visible = rows?.filter((row) => cats.has(groupOf(row.id))) ?? [];
  const chosen = visible.filter((row) => row.on && row.after.trim());
  const toggleCat = (id: string) => setCats((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const setRow = (id: string, patch: Partial<Row>) => setRows((list) => list!.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  const apply = async () => {
    setBusy("apply"); setError("");
    try {
      await apiFetchWithMeta<{ job: Job }>(`/guilds/${guildId}/season-theme/apply`, {
        method: "POST",
        body: JSON.stringify({
          season: seasonId,
          endsAt: fromDateInput(endsAt),
          channels: chosen.map((row) => ({ id: row.id, name: row.after.trim() })),
          guildName: guildName.on && guildName.value.trim() ? guildName.value.trim() : null,
          roles: Object.entries(roles).map(([id, pick]) => ({ id, color: pick.c1, color2: info.gradients ? pick.c2 : null })),
          announce: announcement.on && announcement.channelId && announcement.text.trim() ? { channelId: announcement.channelId, text: announcement.text.trim() } : null,
        }),
      });
      onApplied();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Tema nu a putut fi aplicată.");
    } finally {
      setBusy("");
    }
  };

  const textChannels = info.channels.filter((channel) => TEXT_TYPES.has(channel.type));
  const tooSoon = Date.parse(fromDateInput(endsAt)) <= Date.now();

  return (
    <>
      <SectionCard title={lockedSeason ? "Completează tema" : "1. Sărbătoarea"} small={lockedSeason ? "Generează din nou și aplică: botul schimbă doar ce nu e schimbat încă; ce e deja schimbat rămâne." : undefined} testId="season-pick">
        <div className="ss-seasons" role="radiogroup" aria-label="Sărbătoarea">
          {info.seasons.map((item) => (
            <button
              key={item.id} type="button" role="radio" aria-checked={item.id === seasonId} disabled={Boolean(lockedSeason) && item.id !== lockedSeason}
              className={cx("ss-season", item.id === seasonId && "is-on")} onClick={() => { setSeasonId(item.id); setRows(null); }}
              style={{ "--c1": item.colors[0], "--c2": item.colors[1] } as React.CSSProperties}
            >
              <span className="ss-emoji" aria-hidden="true">{item.emoji}</span>
              <b>{item.label}</b>
            </button>
          ))}
        </div>
        <Fields>
          <Fld label="Se pune la loc pe" hint="Botul redenumește canalele înapoi singur în ziua asta.">
            <input type="date" className="pn-inp" value={endsAt} min={toDateInput(new Date(Date.now() + 86_400_000).toISOString())} onChange={(event) => setEndsAt(event.target.value)} />
          </Fld>
          <Fld label="Ce să țină minte AI-ul (opțional)" hint="De exemplu: „mai mulți brăduți, fără Moș Crăciun”.">
            <input className="pn-inp" maxLength={300} value={wish} onChange={(event) => setWish(event.target.value)} placeholder="Lasă gol dacă nu ai preferințe" />
          </Fld>
        </Fields>
        <div className="ss-actions">
          <button type="button" className="pn-btn" disabled={busy !== ""} onClick={() => void generate()} data-testid="season-generate">
            {busy === "generate" ? <><Spinner />AI-ul decorează…</> : <><Ico name="star" />{rows ? "Generează din nou" : "Generează cu AI"}</>}
          </button>
        </div>
      </SectionCard>

      {rows ? (
        <>
          <SectionCard title="2. Canalele" small="Aceleași canale, doar decorate: textul din nume rămâne neschimbat. Debifează ce nu vrei sau scrie altfel." testId="season-channels">
            <div className="ss-cats" data-testid="season-categories">
              <p>Ce categorii se decorează <small>(tichetele, jurnalele și moderarea sunt scoase din start)</small></p>
              <div className="ss-roles">
                {[...categories, { id: NO_CATEGORY, name: "Fără categorie", type: 4, parentId: null }].map((category) => (
                  <span key={category.id} className={cx("ss-role", cats.has(category.id) && "is-on")}>
                    <button type="button" aria-pressed={cats.has(category.id)} onClick={() => toggleCat(category.id)}>{category.name}</button>
                  </span>
                ))}
              </div>
            </div>
            {visible.length ? (
              <ul className="ss-list">
                {visible.map((row) => (
                  <li key={row.id} className={cx(!row.on && "is-off")}>
                    <input
                      type="checkbox" checked={row.on} aria-label={`Schimbă ${row.before}`}
                      onChange={(event) => setRow(row.id, { on: event.target.checked })}
                    />
                    <span className="ss-before">{row.before}</span>
                    <span className="ss-arrow" aria-hidden="true">→</span>
                    <input
                      className="pn-inp ss-after-inp" value={row.after} maxLength={100} aria-label={`Numele nou pentru ${row.before}`}
                      onChange={(event) => setRow(row.id, { after: event.target.value })}
                    />
                  </li>
                ))}
              </ul>
            ) : <Note tone="warn">{rows.length ? "Nicio categorie aleasă are canale de schimbat." : "AI-ul nu a propus nimic de schimbat. Încearcă din nou."}</Note>}
            {visible.length ? (
              <div className="ss-bulk">
                <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => setRows((list) => list!.map((item) => ({ ...item, on: true })))}>Bifează tot</button>
                <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => setRows((list) => list!.map((item) => ({ ...item, on: false })))}>Debifează tot</button>
              </div>
            ) : null}
          </SectionCard>

          <SectionCard title="3. În plus (opțional)" testId="season-extra">
            <Fields>
              <SwitchField label="Numele serverului" hint={guildName.on ? undefined : `De exemplu: ${guildName.value}`} checked={guildName.on} onChange={(on) => setGuildName((current) => ({ ...current, on }))} />
              {guildName.on ? (
                <Fld label="Numele de sărbătoare"><input className="pn-inp" maxLength={100} value={guildName.value} onChange={(event) => setGuildName({ on: true, value: event.target.value })} /></Fld>
              ) : null}
              <Fld
                label="Culori de sezon pentru roluri"
                hint={info.gradients
                  ? "Alege rolurile care primesc culori de sărbătoare. Serverul are culori duble (boost): poți da fiecărui rol una sau două culori. La final revin exact cum erau."
                  : "Alege rolurile care primesc o culoare de sărbătoare; la final revin la culoarea lor."}
              >
                <div className="ss-roles">
                  {info.roles.slice(0, 40).map((role) => {
                    const pick = roles[role.id];
                    const swatch = (c1: string, c2: string | null) => (c2 ? `linear-gradient(135deg, ${c1}, ${c2})` : c1);
                    const toggle = () => setRoles((current) => {
                      const next = { ...current };
                      if (next[role.id]) delete next[role.id];
                      else {
                        const index = Object.keys(next).length;
                        const c1 = season.colors[index % season.colors.length]!;
                        // Un rol care avea deja două culori primește tot două.
                        const c2 = info.gradients && role.color2 ? season.colors[(index + 1) % season.colors.length]! : null;
                        next[role.id] = { c1, c2 };
                      }
                      return next;
                    });
                    const change = (patch: Partial<Pick>) => setRoles((current) => ({ ...current, [role.id]: { ...current[role.id]!, ...patch } }));
                    return (
                      <span key={role.id} className={cx("ss-role", pick && "is-on")}>
                        <button type="button" aria-pressed={Boolean(pick)} onClick={toggle}>
                          <i style={{ background: pick ? swatch(pick.c1, pick.c2) : swatch(role.color, role.color2) }} aria-hidden="true" />{role.name}
                        </button>
                        {pick ? (
                          <>
                            <input type="color" aria-label={`Prima culoare pentru ${role.name}`} value={pick.c1} onChange={(event) => change({ c1: event.target.value })} />
                            {info.gradients ? (
                              pick.c2 ? (
                                <>
                                  <input type="color" aria-label={`A doua culoare pentru ${role.name}`} value={pick.c2} onChange={(event) => change({ c2: event.target.value })} />
                                  <button type="button" className="ss-mini" aria-label={`O singură culoare pentru ${role.name}`} onClick={() => change({ c2: null })}>×</button>
                                </>
                              ) : (
                                <button type="button" className="ss-mini" aria-label={`Două culori pentru ${role.name}`} onClick={() => change({ c2: season.colors[1] ?? pick.c1 })}>+2</button>
                              )
                            ) : null}
                          </>
                        ) : null}
                      </span>
                    );
                  })}
                </div>
              </Fld>
              <SwitchField label="Anunț pentru membri" checked={announcement.on} onChange={(on) => setAnnouncement((current) => ({ ...current, on }))} />
              {announcement.on ? (
                <>
                  <Fld label="Canalul anunțului">
                    <select className="pn-inp" value={announcement.channelId} onChange={(event) => setAnnouncement((current) => ({ ...current, channelId: event.target.value }))}>
                      <option value="">Alege canalul</option>
                      {textChannels.map((channel) => <option key={channel.id} value={channel.id}>#{channel.name}</option>)}
                    </select>
                  </Fld>
                  <Fld label="Textul anunțului" wide>
                    <textarea className="pn-inp" rows={5} maxLength={2000} value={announcement.text} onChange={(event) => setAnnouncement((current) => ({ ...current, text: event.target.value }))} />
                  </Fld>
                </>
              ) : null}
            </Fields>
          </SectionCard>

          <div className="ss-apply">
            <p>
              Se schimbă <b>{chosen.length}</b> {chosen.length === 1 ? "canal" : "canale"}
              {Object.keys(roles).length ? `, ${Object.keys(roles).length} ${Object.keys(roles).length === 1 ? "rol" : "roluri"}` : ""}
              {guildName.on ? " și numele serverului" : ""}. Totul revine pe <b>{dateLabel(fromDateInput(endsAt))}</b>.
            </p>
            <button
              type="button" className="pn-btn" data-testid="season-apply"
              disabled={busy !== "" || tooSoon || (!chosen.length && !Object.keys(roles).length && !guildName.on)}
              onClick={() => void apply()}
            >
              {busy === "apply" ? <><Spinner />Se aplică…</> : <><Ico name="check" />{lockedSeason ? "Aplică ce lipsește" : "Aplică tema"}</>}
            </button>
          </div>
        </>
      ) : null}
      {error ? <Note tone="bad" role="alert">{error}</Note> : null}
    </>
  );
}

export function SeasonThemesPage() {
  const { guildId } = useActiveGuild();
  const [info, setInfo] = useState<Info | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    if (!guildId) return;
    setError("");
    try {
      setInfo((await apiFetchWithMeta<Info>(`/guilds/${guildId}/season-theme`)).data);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Nu s-au putut încărca temele.");
    }
  }, [guildId]);
  useEffect(() => { void load(); }, [load]);
  const running = Boolean(info?.job?.running);
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => void load(), 2_000);
    return () => window.clearInterval(timer);
  }, [running, load]);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const active = info?.active ?? null;
  const lede = useMemo(() => (active ? "O temă e aplicată acum." : "Decorează aceleași canale de sărbători, iar botul le pune la loc singur după."), [active]);

  if (!info) return <PanelState status={error ? "error" : "loading"} error={error ? new Error(error) : null} onRetry={() => void load()} loadingText="Se încarcă temele…" />;
  return (
    <div className="pn ss" data-testid="season-page" style={{ "--tc": "#E2B467" } as React.CSSProperties}>
      <PageHead icon={<Ico name="star" />} guildName={info.guildName} title="Teme de sezon" lede={lede} />
      {info.job && dismissed !== info.job.startedAt ? (
        <JobCard job={info.job} onDismiss={() => setDismissed(info.job!.startedAt)} />
      ) : null}
      {running ? null : active ? (
        <>
          <ActiveCard info={info} active={active} onChanged={() => void load()} />
          <Builder key={`lock-${active.season}`} info={info} onApplied={() => void load()} lockedSeason={active.season} />
        </>
      ) : <Builder info={info} onApplied={() => void load()} />}
      <Note tone="plain">
        Botul doar redenumește canale și schimbă culori; nu creează, nu șterge și nu mută nimic. La final, ce ați redenumit de mână între timp rămâne cum ați lăsat.
        Are nevoie de „Gestionează canalele” (și „Gestionează rolurile” / „Gestionează serverul” pentru culori și nume).
      </Note>
    </div>
  );
}
