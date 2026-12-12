/**
 * Coduri de activare (/moderare/coduri): doar pentru proprietarul botului.
 * Faci coduri noi, vezi pe ce server e fiecare, ștergi un cod (serverul lui se
 * blochează din nou) și scoți botul de pe orice server.
 */
import "./panel.css";
import "./licenses.css";
import React, { useCallback, useEffect, useState } from "react";
import { Redirect } from "wouter";
import { apiFetchWithMeta, useSession } from "../../../hooks/use-moderation-api";
import { PageHead } from "./draft";
import { Ico, Note, Spinner, cx } from "./fields";
import { codeStatus, type LicenseCode, type LicenseGuild } from "./licenses-model";

type LicenseData = { codes: LicenseCode[]; guilds: LicenseGuild[] | null; botOnline: boolean };
type Pending = { kind: "delete"; code: LicenseCode } | { kind: "leave"; guild: LicenseGuild } | null;

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("ro-RO", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "");

export function LicensesPage() {
  const { session } = useSession();
  const [data, setData] = useState<LicenseData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [fresh, setFresh] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending>(null);
  const [status, setStatus] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const { data: next } = await apiFetchWithMeta<LicenseData>("/license");
      setData(next); setError(null);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Nu am putut citi codurile.");
    }
  }, []);
  useEffect(() => { if (session?.isBotOwner) void load(); }, [load, session?.isBotOwner]);

  // Pentru oricine altcineva pagina nu există: îl ducem la start, fără niciun mesaj.
  if (!session?.isBotOwner) return <Redirect to="/" replace />;

  const run = async (action: () => Promise<void>) => {
    setBusy(true); setStatus(null); setError(null);
    try { await action(); await load(); } catch (failure) { setError(failure instanceof Error ? failure.message : "Nu a mers. Încearcă din nou."); } finally { setBusy(false); setPending(null); }
  };
  const create = () => run(async () => {
    const { data: made } = await apiFetchWithMeta<{ code: LicenseCode }>("/license/codes", { method: "POST", body: JSON.stringify({ note }) });
    setFresh(made.code.code); setNote("");
  });
  const remove = (code: LicenseCode) => run(async () => {
    await apiFetchWithMeta(`/license/codes/${encodeURIComponent(code.code)}`, { method: "DELETE" });
    setStatus(code.guildId ? `Codul ${code.code} a fost șters. Botul e blocat din nou pe ${code.guildName ?? "serverul lui"}.` : `Codul ${code.code} a fost șters.`);
    if (fresh === code.code) setFresh(null);
  });
  const leave = (guild: LicenseGuild) => run(async () => {
    await apiFetchWithMeta(`/license/guilds/${guild.id}/leave`, { method: "POST" });
    setStatus(`Botul a ieșit de pe ${guild.name}.`);
  });
  const copy = async (code: string) => {
    try { await navigator.clipboard.writeText(code); setCopied(code); window.setTimeout(() => setCopied((c) => (c === code ? null : c)), 1600); } catch { /* clipboard indisponibil */ }
  };

  const unused = data?.codes.filter((code) => !code.guildId).length ?? 0;
  const locked = data?.guilds?.filter((guild) => !guild.active).length ?? 0;

  return (
    <div className="pn lc" style={{ "--tc": "#E2B467" } as React.CSSProperties} data-testid="licenses-page">
      <PageHead
        icon={<Ico name="key" />} guildName="Doar pentru tine" title="Coduri de activare"
        lede="Botul merge doar pe serverul principal și pe serverele activate cu un cod. Pe celelalte rămâne, dar e blocat până primește codul cu /activare."
      />

      {error ? <Note tone="bad" role="alert">{error}</Note> : null}
      {status ? <Note role="status">{status}</Note> : null}

      <section className="pn-card lc-new" aria-labelledby="lc-new">
        <h2 className="pn-card-t" id="lc-new">Cod nou<small>merge pe un singur server</small></h2>
        <div className="lc-new-row">
          <label className="lc-note">
            <span>Pentru cine e (apare doar aici)</span>
            <input value={note} maxLength={120} onChange={(event) => setNote(event.target.value)} placeholder="de exemplu: serverul lui Andrei" data-testid="license-note" />
          </label>
          <button type="button" className="pn-btn" disabled={busy} onClick={() => void create()} data-testid="license-create">{busy ? <Spinner /> : <Ico name="plus" />}Generează cod</button>
        </div>
        {fresh ? (
          <div className="lc-fresh" role="status" data-testid="license-fresh">
            <code>{fresh}</code>
            <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => void copy(fresh)}>{copied === fresh ? <><Ico name="check" />Copiat</> : "Copiază"}</button>
            <p>Pe serverul lui, un administrator scrie <b>/activare cod:{fresh}</b>. Poți face coduri și din Discord, cu <b>/cod-nou</b> pe serverul principal.</p>
          </div>
        ) : null}
      </section>

      <section className="pn-card" aria-labelledby="lc-codes">
        <h2 className="pn-card-t" id="lc-codes">Codurile tale<small>{data ? `${data.codes.length} în total · ${unused === 1 ? "1 nefolosit" : `${unused} nefolosite`}` : ""}</small></h2>
        {!data && !error ? <div className="pn-state" role="status"><Spinner /><span className="pn-sr">Se încarcă…</span></div> : null}
        {data && data.codes.length === 0 ? <p className="lc-empty">Nu ai niciun cod încă. Generează unul mai sus.</p> : null}
        {data?.codes.length ? (
          <ul className="lc-list" data-testid="license-codes">
            {data.codes.map((code) => {
              const state = codeStatus(code);
              return (
                <li key={code.code} className="lc-row">
                  <div className="lc-main">
                    <code>{code.code}</code>
                    <span className={cx("lc-tag", `is-${state.tone}`)}>{state.label}</span>
                  </div>
                  <div className="lc-meta">
                    {code.note ? <span>{code.note}</span> : null}
                    <span>Făcut {when(code.createdAt)}</span>
                    {code.guildId ? <span>Pe <b>{code.guildName ?? "server"}</b> <small>{code.guildId}</small>, din {when(code.usedAt)}</span> : null}
                  </div>
                  <div className="lc-acts">
                    {!code.guildId ? <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => void copy(code.code)}>{copied === code.code ? "Copiat" : "Copiază"}</button> : null}
                    {pending?.kind === "delete" && pending.code.code === code.code ? (
                      <span className="lc-confirm">
                        {code.guildId ? "Serverul se blochează. Ștergi?" : "Ștergi codul?"}
                        <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => setPending(null)}>Nu</button>
                        <button type="button" className="pn-btn pn-btn-sm lc-danger" disabled={busy} onClick={() => void remove(code)}>{busy ? <Spinner /> : null}Da, șterge</button>
                      </span>
                    ) : (
                      <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => setPending({ kind: "delete", code })} data-testid={`license-delete-${code.code}`}><Ico name="trash" />Șterge</button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : null}
      </section>

      <section className="pn-card" aria-labelledby="lc-guilds">
        <h2 className="pn-card-t" id="lc-guilds">Serverele botului<small>{data?.guilds ? `${data.guilds.length === 1 ? "1 server" : `${data.guilds.length} servere`} · ${locked === 1 ? "1 blocat" : `${locked} blocate`}` : ""}</small></h2>
        {data && !data.botOnline ? <Note tone="warn">Botul nu e conectat acum, așa că nu pot arăta pe ce servere e.</Note> : null}
        {data?.guilds?.length ? (
          <ul className="lc-list" data-testid="license-guilds">
            {data.guilds.map((guild) => (
              <li key={guild.id} className="lc-row">
                <div className="lc-main">
                  {guild.icon ? <img src={guild.icon} alt="" className="lc-icon" /> : <span className="lc-icon lc-icon--blank" aria-hidden="true">{guild.name.slice(0, 1)}</span>}
                  <b className="lc-gname">{guild.name}</b>
                  <span className={cx("lc-tag", guild.main ? "is-gold" : guild.active ? "is-good" : "is-bad")}>{guild.main ? "Serverul principal" : guild.active ? "Activ" : "Blocat"}</span>
                </div>
                <div className="lc-meta">
                  <span><small>{guild.id}</small></span>
                  {guild.memberCount !== null ? <span>{guild.memberCount} membri</span> : null}
                  {guild.code ? <span>Cod <code>{guild.code}</code></span> : null}
                  {guild.joinedAt ? <span>Intrat {when(guild.joinedAt)}</span> : null}
                </div>
                <div className="lc-acts">
                  {guild.main ? null : pending?.kind === "leave" && pending.guild.id === guild.id ? (
                    <span className="lc-confirm">
                      Botul iese de pe server. Sigur?
                      <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => setPending(null)}>Nu</button>
                      <button type="button" className="pn-btn pn-btn-sm lc-danger" disabled={busy} onClick={() => void leave(guild)}>{busy ? <Spinner /> : null}Da, scoate-l</button>
                    </span>
                  ) : (
                    <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={() => setPending({ kind: "leave", guild })} data-testid={`license-leave-${guild.id}`}><Ico name="leave" />Scoate botul</button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    </div>
  );
}
