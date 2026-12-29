/**
 * Starea botului (/moderare/stare-bot): doar pentru proprietarul botului.
 * Dacă botul e online, de când rulează, baza de date și ultimele avertismente
 * și erori, grupate. Se reîmprospătează singură la 30 de secunde.
 */
import "./panel.css";
import "./bot-health.css";
import React, { useCallback, useEffect, useState } from "react";
import { Redirect } from "wouter";
import { apiFetchWithMeta, useActiveGuild, useSession } from "../../../hooks/use-moderation-api";
import { PageHead } from "./draft";
import { Ico, Note, Spinner, cx } from "./fields";
import { ownerOnMain } from "./hub-model";
import { SelfCheck } from "./self-check";
import {
  LEVEL_LABEL, filterEntries, formatDuration, oracleLabel, overallTone, timeAgo,
  type BotHealth, type HealthFilter,
} from "./bot-health-model";

const REFRESH_MS = 30_000;
const FILTERS: ReadonlyArray<readonly [HealthFilter, string]> = [["all", "Toate"], ["errors", "Erori"], ["warnings", "Avertismente"]];
const clock = (iso: string) => new Date(iso).toLocaleString("ro-RO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function Vital({ label, value, sub, tone, testId }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone: "good" | "warn" | "bad" | "plain"; testId: string }) {
  return (
    <div className={cx("bh-vital", `is-${tone}`)} data-testid={testId}>
      <span className="bh-vital-l">{label}</span>
      <b className="bh-vital-v">{value}</b>
      {sub ? <span className="bh-vital-s">{sub}</span> : null}
    </div>
  );
}

export function BotHealthPage() {
  const { session } = useSession();
  const { guildId } = useActiveGuild();
  const [data, setData] = useState<BotHealth | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [filter, setFilter] = useState<HealthFilter>("all");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data: next } = await apiFetchWithMeta<BotHealth>("/bot-health");
      setData(next); setError(null);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Nu am putut citi starea botului.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!session?.isBotOwner) return;
    void load();
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [load, session?.isBotOwner]);

  // Pentru oricine altcineva pagina nu există: îl ducem la start, fără niciun mesaj.
  if (!session?.isBotOwner) return <Redirect to="/" replace />;

  const clear = async () => {
    setClearing(true);
    try {
      await apiFetchWithMeta("/bot-health/clear", { method: "POST", body: "{}" });
      await load();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Nu am putut goli lista.");
    } finally {
      setClearing(false);
    }
  };

  const tone = data ? overallTone(data) : null;
  const shown = data ? filterEntries(data.entries, filter) : [];
  const hourErrors = data ? data.counts.lastHour.error + data.counts.lastHour.fatal : 0;
  const dayErrors = data ? data.counts.lastDay.error + data.counts.lastDay.fatal : 0;

  return (
    <div className="pn bh" style={{ "--tc": "#C8372D" } as React.CSSProperties} data-testid="bot-health-page">
      <PageHead
        icon={<Ico name="alert" />} guildName="Doar pentru tine" title="Starea botului"
        lede="Dacă botul merge, de când rulează și ce erori a avut. Pagina se actualizează singură la 30 de secunde."
      />

      {error ? <Note tone="bad" role="alert">{error}</Note> : null}
      {!data && !error ? <p className="bh-loading" role="status"><Spinner />Se verifică botul…</p> : null}

      {data ? (
        <>
          <section className={cx("bh-banner", `is-${tone}`)} aria-live="polite" data-testid="bot-health-banner">
            <span className="bh-pulse" aria-hidden="true" />
            <div>
              <h2>
                {tone === "bad" ? (!data.bot.online ? "Botul e offline" : "Baza de date nu răspunde")
                  : tone === "warn" ? `${hourErrors} ${hourErrors === 1 ? "eroare" : "erori"} în ultima oră`
                    : "Totul merge"}
              </h2>
              <p>
                {data.bot.tag ? `${data.bot.tag}, ` : ""}verificat {timeAgo(data.now, new Date().toISOString())}.
                {" "}În ultimele 24 de ore: {dayErrors} {dayErrors === 1 ? "eroare diferită" : "erori diferite"} și {data.counts.lastDay.warn} {data.counts.lastDay.warn === 1 ? "avertisment" : "avertismente"}.
              </p>
            </div>
            <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => void load()} disabled={loading} data-testid="bot-health-refresh">
              {loading ? <Spinner /> : <Ico name="refresh" />}Reîmprospătează
            </button>
          </section>

          <div className="bh-vitals">
            <Vital testId="vital-bot" label="Botul" tone={data.bot.online ? "good" : "bad"}
              value={data.bot.online ? "Online" : "Offline"}
              sub={data.bot.online ? `${data.bot.pingMs ?? "?"} ms ping, pe ${data.bot.guilds ?? 0} ${data.bot.guilds === 1 ? "server" : "servere"}` : "Nu e conectat la Discord"} />
            <Vital testId="vital-uptime" label="Rulează de" tone="plain"
              value={formatDuration(data.process.uptimeSeconds)}
              sub={`Pornit ${clock(data.process.startedAt)}`} />
            <Vital testId="vital-db" label="Baza de date" tone={data.db.ok ? (data.db.ms !== null && data.db.ms > 400 ? "warn" : "good") : "bad"}
              value={data.db.ok ? `${data.db.ms} ms` : "Nu răspunde"}
              sub={data.db.ok ? "Răspunde" : "Verifică DATABASE_URL pe Replit"} />
            {data.db.outside ? (
              <Vital testId="vital-backup" label="Copia de siguranță" tone={data.db.lastBackupAt && Date.now() - Date.parse(data.db.lastBackupAt) < 48 * 3_600_000 ? "good" : "warn"}
                value={data.db.lastBackupAt ? clock(data.db.lastBackupAt) : "Încă niciuna"} sub="Se face singură, o dată pe zi" />
            ) : null}
            <Vital testId="vital-oracle" label="Oracolul" tone={data.oracle.mode === "full" ? "good" : "warn"}
              value={oracleLabel(data.oracle)} />
            {typeof data.bot.autoModRules === "number" ? (
              <Vital testId="vital-automod" label="Insigna Uses AutoMod" tone={data.bot.autoModRules >= 100 ? "good" : "plain"}
                value={`${data.bot.autoModRules} din 100`} sub={data.bot.autoModRules >= 100 ? "Ai destule reguli pentru ea" : "reguli puse de bot pe toate serverele"} />
            ) : null}
            <Vital testId="vital-memory" label="Memorie" tone={data.process.memoryMb > 900 ? "warn" : "plain"}
              value={`${data.process.memoryMb} MB`} sub={`Node ${data.process.node}`} />
          </div>

          {data.bot.online && guildId && ownerOnMain(Boolean(session?.isBotOwner), guildId) ? <SelfCheck guildId={guildId} /> : null}

          <section className="pn-card bh-log" aria-labelledby="bh-log-t">
            <div className="bh-log-head">
              <h2 className="pn-card-t" id="bh-log-t">Erori și avertismente<small>aceeași eroare apare o singură dată, cu numărul de repetări</small></h2>
              <div className="bh-tools">
                <div className="bh-filter" role="radiogroup" aria-label="Ce arăt">
                  {FILTERS.map(([key, text]) => (
                    <button key={key} type="button" role="radio" aria-checked={filter === key} className={cx(filter === key && "is-on")} onClick={() => setFilter(key)}>{text}</button>
                  ))}
                </div>
                <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => void clear()} disabled={clearing || data.entries.length === 0} data-testid="bot-health-clear">
                  {clearing ? <Spinner /> : <Ico name="trash" />}Golește lista
                </button>
              </div>
            </div>

            {shown.length === 0 ? (
              <p className="bh-empty" data-testid="bot-health-empty">
                {data.entries.length === 0 ? "Nicio eroare de când a pornit botul." : "Nimic de acest fel în listă."}
              </p>
            ) : (
              <ol className="bh-list" data-testid="bot-health-list">
                {shown.map((entry) => (
                  <li key={entry.id} className={cx("bh-row", `is-${entry.level}`, entry.previousRun && "is-old")}>
                    <div className="bh-row-top">
                      <span className={cx("bh-tag", `is-${entry.level}`)}>{LEVEL_LABEL[entry.level]}</span>
                      {entry.count > 1 ? <span className="bh-count">de {entry.count.toLocaleString("ro-RO")} ori</span> : null}
                      {entry.previousRun ? <span className="bh-old">înainte de repornire</span> : null}
                      <time className="bh-when" dateTime={entry.lastAt} title={clock(entry.lastAt)}>{timeAgo(entry.lastAt, data.now)}</time>
                    </div>
                    <p className="bh-msg">{entry.message}</p>
                    {entry.detail ? <p className="bh-detail"><code>{entry.errorName ? `${entry.errorName}: ` : ""}{entry.detail}</code></p> : null}
                    <p className="bh-meta">
                      {entry.count > 1 ? <>Prima dată {clock(entry.firstAt)}, ultima {clock(entry.lastAt)}.</> : <>La {clock(entry.lastAt)}.</>}
                      {entry.guildId ? <> Server <code>{entry.guildId}</code>.</> : null}
                    </p>
                    {entry.stack ? (
                      <details className="bh-stack">
                        <summary>Unde s-a întâmplat în cod</summary>
                        <pre>{entry.stack}</pre>
                      </details>
                    ) : null}
                  </li>
                ))}
              </ol>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
