/**
 * Pagina Privire generală (/moderare): ce face botul acum pe serverul ales.
 * Sus e lista cu ce trebuie verificat, apoi protecția globală, cazurile,
 * acțiunile neconfirmate și jocul, modulele de protecție cu comutatoarele lor,
 * activitatea recentă și harta tuturor paginilor.
 *
 * Comutatoarele se salvează pe loc, fiecare separat (protection-toggle);
 * schimbarea se vede imediat și revine dacă serverul o refuză.
 */
import "./panel.css";
import { HallTile, ModuleGrid } from "./hub";
import { filterHalls, hallCount, hallsFor, hubCardCount } from "./hub-model";
import { SeerEye } from "../SeerEye";
import React, { useMemo, useState } from "react";
import { Link } from "wouter";
import {
  useActiveGuild, useBotControl, useModerationConfig, useModerationMetadata, useSession,
} from "../../../hooks/use-moderation-api";
import { presentAuditActor, presentAuditLog } from "../../../lib/moderation-audit";
import { DISCORD_INVITE } from "../../../lib/public-constants";
import { Ico, Note, Spinner, Switch, cx } from "./fields";
import { countLabel, isDiscordId } from "./model";
import {
  PROTECTION_CARDS, attentionItems, cardEnabled, cardState, protectionOn, withToggle, type ToggleKey,
} from "./overview-model";
import { AUDIT_CATEGORY_ICONS, auditCategory, clockTime, fullTime, relativeTime } from "./records-model";
import { errorText, useAuditPage, useCaseCountsState, useLedger, usePeople, useServerSummary } from "./records-data";

const NO_AUDIT_FILTERS = { search: "", category: "all", start: "", end: "", page: 0 };

export function OverviewPage() {
  const { guildId, guilds } = useActiveGuild();
  if (!guildId) {
    return <div className="pn"><div className="pn-fail" role="status"><p>Alege un server ca să vezi ce face botul pe el.</p></div></div>;
  }
  const guild = guilds.find((item) => item.id === guildId);
  return <Overview key={guildId} guildId={guildId} guildName={guild?.name || "Serverul selectat"} guildIcon={guild?.icon ?? null} />;
}
function Overview({ guildId, guildName, guildIcon }: { guildId: string; guildName: string; guildIcon: string | null }) {
  const config = useModerationConfig(guildId);
  const metadata = useModerationMetadata(guildId);
  const bot = useBotControl(guildId);
  const cases = useCaseCountsState(guildId);
  const counts = cases.counts;
  const ledger = useLedger(guildId);
  const audit = useAuditPage(guildId, NO_AUDIT_FILTERS, true);
  const recent = audit.data?.items.slice(0, 7) ?? [];
  const person = usePeople(guildId, recent.map((event) => event.actorId ?? "").filter(isDiscordId));
  const [pending, setPending] = useState<Partial<Record<ToggleKey, boolean>>>({});
  const [query, setQuery] = useState("");
  const { session } = useSession();
  const halls = useMemo(() => hallsFor(Boolean(session?.isBotOwner), undefined, guildId), [session?.isBotOwner, guildId]);
  const found = query.trim() ? filterHalls(query, halls) : null;
  const summary = useServerSummary(guildId);
  const [toggleError, setToggleError] = useState<string | null>(null);
  // What the switches show: the saved settings with the changes still on their way.
  const shown = (Object.entries(pending) as Array<[ToggleKey, boolean]>).reduce((current, [key, value]) => withToggle(current, key, value), config.data);
  const capabilities = metadata.data?.botCapabilities as Record<string, boolean | undefined> | undefined;

  const toggle = async (key: ToggleKey, enabled: boolean) => {
    setPending((current) => ({ ...current, [key]: enabled }));
    setToggleError(null);
    try {
      await config.updateProtectionToggle(key, enabled);
    } catch (error) {
      setToggleError(errorText(error, "Schimbarea nu a putut fi salvată."));
    } finally {
      setPending((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      });
    }
  };

  const attention = attentionItems({
    config: config.data, bot: bot.data, capabilities: capabilities ?? null, openCases: counts?.open ?? null, unconfirmed: ledger.data?.length ?? null,
  });
  const iconUrl = guildIcon ? (/^https?:\/\//i.test(guildIcon) ? guildIcon : `https://cdn.discordapp.com/icons/${guildId}/${guildIcon}.png?size=128`) : null;

  return (
    <div className="pn" data-testid="overview-page" style={{ "--tc": "#E2B467" } as React.CSSProperties}>
      <section className="hm-hero pn-rv" aria-labelledby="hm-title">
        <div>
          <span className={cx("hm-live", capabilities?.online === false ? "is-off" : capabilities ? "is-on" : null)} data-testid="overview-bot" role="status">
            <i aria-hidden="true" />{capabilities ? capabilities.online === false ? "Botul e offline" : `Botul e online pe ${guildName}` : metadata.error && !metadata.loading ? "Starea botului nu a putut fi citită" : "Se verifică botul…"}
          </span>
          <h1 id="hm-title">Oracolul Cenușii</h1>
          <p>Apără serverul, răspunde membrilor și ține evidența a tot ce se întâmplă. {shown && bot.data ? <>Acum are <b data-testid="overview-summary">{hallCount(halls.flatMap((hall) => hall.cards), shown, bot.data).on} module active</b>.</> : null}</p>
        </div>
        <span className="hm-eye seer-host" aria-hidden="true"><SeerEye /></span>
      </section>

      <label className="hm-search">
        <Ico name="search" /><span className="pn-sr">Caută un modul</span>
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Caută un modul: boost, tichete, raid…" data-testid="hub-search" autoComplete="off" />
      </label>

      {found ? (
        <section aria-label="Module găsite" data-testid="hub-results">
          {hubCardCount(found) ? <ModuleGrid halls={found} config={shown} bot={bot.data} showPlace /> : <p className="hb-empty" role="status">Niciun modul nu se potrivește cu „{query.trim()}”. Încearcă alt cuvânt, de exemplu „tichete” sau „xp”.</p>}
        </section>
      ) : <Home halls={halls} config={shown} bot={bot.data} summary={summary}/>}
      {found ? null : <>
      <div className="hm-sec hm-h"><h2>Ce se întâmplă acum</h2></div>

      <div className="pn-ov-top pn-rv" style={{ "--i": 3 } as React.CSSProperties}>
        <section className="pn-card pn-ov-att" aria-labelledby="ov-att" data-testid="overview-attention">
          <h2 className="pn-card-t" id="ov-att">De verificat acum<small>{config.data ? (attention.length ? countLabel(attention.length, "lucru", "lucruri") : "nimic") : ""}</small></h2>
          {!config.data && config.loading ? <div className="pn-state" role="status"><Spinner /><span className="pn-sr">Se încarcă…</span></div> : null}
          {config.error && !config.data ? <Note tone="bad" role="alert">{errorText(config.error, "Setările nu au putut fi încărcate.")}</Note> : null}
          {config.data && !attention.length ? (
            <p className="pn-ov-ok" data-testid="overview-all-good"><Ico name="check" />Totul e în regulă. Botul are ce îi trebuie și nimic nu așteaptă după tine.</p>
          ) : null}
          {attention.length ? (
            <ul className="pn-ov-att-l">
              {attention.map((item) => (
                <li key={item.key} className={`is-${item.tone}`} data-testid={`attention-${item.key}`}>
                  <span className="pn-ov-dot" aria-hidden="true" />
                  <p>{item.text}</p>
                  <Link href={item.href} className="pn-btn-ghost pn-btn-sm">{item.cta}<Ico name="arrow" /></Link>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
        <aside className="pn-card pn-ov-server" aria-label="Serverul">
          <a href={DISCORD_INVITE} target="_blank" rel="noopener noreferrer" className="pn-ov-invite" data-testid="link-dashboard-server-invite" title={`Deschide invitația ${guildName}`}>
            <span className="pn-ov-gicon" aria-hidden="true">
              {iconUrl ? <img src={iconUrl} alt="" onError={(event) => { event.currentTarget.style.display = "none"; }} /> : <Ico name="star" />}
            </span>
            <span className="pn-ov-gname"><small>Serverul oficial</small><b>{guildName}</b><span>{DISCORD_INVITE.replace(/^https?:\/\//, "")}</span></span>
            <Ico name="arrow" />
          </a>
          <nav className="pn-ov-quick" aria-label="Scurtături">
            <Link href="/comenzi" className="pn-ov-q" data-testid="quick-command"><Ico name="slash" /><span>Dă o comandă</span></Link>
            <Link href="/cazuri" className="pn-ov-q" data-testid="quick-cases"><Ico name="gavel" /><span>Caută un caz</span></Link>
            <Link href="/audit" className="pn-ov-q" data-testid="quick-audit"><Ico name="scroll" /><span>Jurnal de audit</span></Link>
            <Link href="/config" className="pn-ov-q" data-testid="link-dashboard-settings"><Ico name="list" /><span>Toate modulele</span></Link>
          </nav>
        </aside>
      </div>

      <div className="pn-ov-tiles pn-rv" style={{ "--i": 4 } as React.CSSProperties}>
        <section className={cx("pn-ov-tile", shown && (protectionOn(shown) ? "is-on" : "is-warn"))} aria-labelledby="ov-prot" data-testid="overview-protection">
          <div className="pn-ov-tile-h">
            <span className="pn-ov-tile-ic" aria-hidden="true"><Ico name="shield" /></span>
            {shown ? (
              <Switch checked={protectionOn(shown)} label="Activează sau oprește toată protecția" disabled={"protection" in pending} onChange={(next) => void toggle("protection", next)} />
            ) : null}
          </div>
          <h3 id="ov-prot">Protecția automată</h3>
          <p className="pn-ov-tile-v">{shown ? (protectionOn(shown) ? "Pornită" : "Oprită") : "–"}</p>
          <Link href="/protectie" className="pn-ov-tile-a" data-testid="link-dashboard-global-protection">Gestionează protecția<Ico name="arrow" /></Link>
        </section>
        <Link href="/cazuri" className={cx("pn-ov-tile", counts ? (counts.open ? "is-warn" : "is-on") : null)} data-testid="overview-cases">
          <div className="pn-ov-tile-h"><span className="pn-ov-tile-ic" aria-hidden="true"><Ico name="gavel" /></span></div>
          <h3>Cazuri deschise</h3>
          <p className="pn-ov-tile-v">{counts ? counts.open : "–"}</p>
          <span className="pn-ov-tile-a">{counts ? `${countLabel(counts.closed, "închis", "închise")} în total` : cases.failed ? "Nu s-au putut citi" : "Se încarcă…"}<Ico name="arrow" /></span>
        </Link>
        <Link href="/audit" className={cx("pn-ov-tile", ledger.data ? (ledger.data.length ? "is-bad" : "is-on") : null)} data-testid="overview-ledger">
          <div className="pn-ov-tile-h"><span className="pn-ov-tile-ic" aria-hidden="true"><Ico name="alert" /></span></div>
          <h3>De verificat în audit</h3>
          <p className="pn-ov-tile-v">{ledger.data ? ledger.data.length : "–"}</p>
          <span className="pn-ov-tile-a">{ledger.data ? (ledger.data.length ? "Acțiuni neconfirmate de Discord" : "Nicio acțiune neconfirmată") : ledger.error && !ledger.loading ? "Nu s-a putut citi" : "Se încarcă…"}<Ico name="arrow" /></span>
        </Link>
      </div>

      <div className="pn-ov-cols" data-testid="dashboard-columns">
        <section className="pn-ov-sec" aria-labelledby="ov-mods">
          <div className="pn-ov-sh">
            <h2 id="ov-mods">Module de protecție</h2>
            <Link href="/protectie" className="pn-lnk" data-testid="link-dashboard-protection">Toate setările</Link>
          </div>
          {toggleError ? <Note tone="bad" role="alert" testId="overview-toggle-error">{toggleError}</Note> : null}
          {shown ? (
            <div className="pn-ov-mods">
              {PROTECTION_CARDS.map((card) => {
                const state = cardState(shown, card);
                const enabled = cardEnabled(shown, card);
                return (
                  <article key={card.key} className={cx("pn-ov-mod", `is-${state.tone}`)} data-testid={`card-module-${card.key}`}>
                    <span className="pn-ov-mod-ic" aria-hidden="true"><Ico name={card.icon} /></span>
                    <Link href={card.route} className="pn-ov-mod-t" data-testid={`link-module-${card.key}`}>
                      <b>{card.label}<Ico name="arrow" /></b>
                      <small>{card.description}</small>
                      <em>{state.text}</em>
                    </Link>
                    <Switch
                      checked={enabled} label={`${enabled ? "Dezactivează" : "Activează"} ${card.label}`} disabled={card.key in pending}
                      onChange={(next) => void toggle(card.key, next)}
                    />
                  </article>
                );
              })}
            </div>
          ) : config.loading ? <div className="pn-state" role="status"><Spinner /><span className="pn-sr">Se încarcă modulele…</span></div> : config.error ? (
            <div className="pn-fail" role="alert" data-testid="overview-modules-error">
              <p>{errorText(config.error, "Setările protecției nu au putut fi citite.")}</p>
              <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => void config.refetch()}>Reîncearcă</button>
            </div>
          ) : null}
        </section>

        <section className="pn-ov-sec" aria-labelledby="ov-act">
          <div className="pn-ov-sh">
            <h2 id="ov-act">Activitate recentă</h2>
            <Link href="/audit" className="pn-lnk" data-testid="link-dashboard-audit">Vezi tot jurnalul</Link>
          </div>
          <div className="pn-card pn-ov-act">
            {audit.loading && !audit.data ? <div className="pn-state" role="status"><Spinner /><span className="pn-sr">Se încarcă activitatea…</span></div> : null}
            {audit.error && !audit.data ? <p className="pn-fh">{errorText(audit.error, "Jurnalul nu a putut fi încărcat.")}</p> : null}
            {audit.data && !audit.data.items.length ? <p className="pn-ov-empty"><Ico name="scroll" />Nicio activitate încă.</p> : null}
            {audit.data?.items.length ? (
              <ol className="pn-ov-act-l">
                {recent.map((event, index) => {
                  const view = presentAuditLog(event);
                  const category = auditCategory(event);
                  return (
                    <li key={event.id} data-testid={`row-dashboard-audit-${index}`}>
                      <span className={cx("pn-aud-ic", `is-${category}`)} aria-hidden="true"><Ico name={AUDIT_CATEGORY_ICONS[category]} /></span>
                      <div>
                        <p className="pn-ov-act-t"><b>{view.title}</b><span>{person(event.actorId)?.name ?? presentAuditActor(event)}</span></p>
                        <p className="pn-ov-act-d">{view.details}</p>
                      </div>
                      <time dateTime={event.createdAt} title={fullTime(event.createdAt)}>{relativeTime(event.createdAt).startsWith("azi") ? clockTime(event.createdAt) : relativeTime(event.createdAt)}</time>
                    </li>
                  );
                })}
              </ol>
            ) : null}
          </div>
        </section>
      </div>

      </>}
    </div>
  );
}

const nf = new Intl.NumberFormat("ro-RO");
/** Diferența față de ziua dinainte, doar dacă botul a numărat și atunci. */
function change(now: number, before: number | undefined): string {
  if (before === undefined) return "";
  const diff = now - before;
  return diff === 0 ? "la fel ca în ziua dinainte" : `cu ${nf.format(Math.abs(diff))} mai ${diff > 0 ? "mult" : "puțin"} decât în ziua dinainte`;
}
const weekday = (day: string) => new Intl.DateTimeFormat("ro-RO", { weekday: "short", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
const longDay = (day: string) => new Intl.DateTimeFormat("ro-RO", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));

/** Categoriile și cifrele reale ale serverului. */
function Home({ halls, config, bot, summary }: { halls: ReturnType<typeof hallsFor>; config: any; bot: any; summary: ReturnType<typeof useServerSummary> }) {
  const data = summary.data;
  const top = Math.max(1, ...(data?.activity ?? []).map((item) => item.messages));
  return (
    <>
      <div className="hb-tiles" data-testid="module-hall">{halls.map((hall, index) => <HallTile key={hall.id} hall={hall} config={config} bot={bot} index={index} />)}</div>
      <section className="hm-sec" aria-labelledby="hm-stats" data-testid="overview-stats">
        <div className="hm-h"><h2 id="hm-stats">Statistici</h2>{data?.recorded ? <small>Chatul: {longDay(data.day)}</small> : null}</div>
        {data ? (
          <div className="hm-stats">
            <dl className="hm-nums">
              <div><dt>Membri</dt><dd>{data.server ? nf.format(data.server.members) : "–"}{data.recorded ? <small>{nf.format(data.metrics.joins)} intrați, {nf.format(data.metrics.leaves)} plecați</small> : null}</dd></div>
              <div><dt>Boosturi</dt><dd>{data.server ? nf.format(data.server.boosts) : "–"}{data.server ? <small>nivelul {data.server.boostTier} al serverului</small> : null}</dd></div>
              <div><dt>Mesaje într-o zi</dt><dd>{data.recorded ? nf.format(data.metrics.messages) : "–"}{data.recorded ? <small>{change(data.metrics.messages, data.previous?.messages)}</small> : null}</dd></div>
              <div><dt>Membri care au scris</dt><dd>{data.recorded ? nf.format(data.metrics.uniqueUsers) : "–"}{data.recorded ? <small>{change(data.metrics.uniqueUsers, data.previous?.uniqueUsers)}</small> : null}</dd></div>
            </dl>
            <figure className="hm-chart" style={{ margin: 0 }}>
              <p id="hm-chart">Mesaje pe zi, ultimele 7 zile</p>
              {data.recorded ? (
                <ol className="hm-bars" aria-labelledby="hm-chart">
                  {data.activity.map((item) => (
                    <li key={item.day} title={`${longDay(item.day)}: ${nf.format(item.messages)} mesaje`}>
                      <div><b>{nf.format(item.messages)}</b><i style={{ "--h": `${(item.messages / top) * 84}%` } as React.CSSProperties} aria-hidden="true" /></div><span>{weekday(item.day)}</span>
                    </li>
                  ))}
                </ol>
              ) : <p className="hm-none">Botul n-a numărat încă nicio zi întreagă pe serverul ăsta.</p>}
            </figure>
          </div>
        ) : summary.error && !summary.loading ? <Note tone="warn" role="alert">{errorText(summary.error, "Statisticile nu au putut fi citite.")}</Note>
          : <div className="pn-state" role="status"><Spinner /><span className="pn-sr">Se încarcă statisticile…</span></div>}
      </section>
    </>
  );
}
