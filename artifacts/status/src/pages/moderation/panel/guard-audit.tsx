/** Cardurile „Simulare de atac” și „Cine are prea multă putere” din Garda Regatului. */
import React, { useState } from "react";
import { apiFetchWithMeta } from "../../../hooks/use-moderation-api";
import { Ico, NoteRow, SectionCard, Spinner } from "./fields";

type DrillRow = { userId: string; name: string; bot: boolean; verdict: "stop" | "partial" | "no" | "safe"; why: string; powers: string[] };
type PowerRow = { roleId: string; name: string; members: number; editable: boolean; note: string; powers: Array<{ key: string; label: string; risk: string; tooMuch: boolean }> };
type Audit = { drill: DrillRow[]; roles: PowerRow[] };

const VERDICT = { stop: ["Îl oprește", "is-ok"], partial: ["Doar pe jumătate", "is-below"], no: ["Nu-l poate opri", "is-below"], safe: ["Nu e urmărit", ""] } as const;

function RolePowers({ row, guildId, isOwner, onDone }: { row: PowerRow; guildId: string; isOwner: boolean; onDone: (text: string) => Promise<void> }) {
  const [picks, setPicks] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const remove = async () => {
    setBusy(true); setError("");
    try {
      const { data } = await apiFetchWithMeta<{ name: string; removed: string[] }>(`/guilds/${guildId}/guard/roles/${row.roleId}/powers`, { method: "POST", body: JSON.stringify({ remove: picks }) });
      setPicks([]);
      await onDone(`Rolul ${data.name} nu mai are: ${data.removed.join(", ")}. Dacă te răzgândești, le pui la loc din ultima copie de siguranță.`);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Discord a refuzat."); } finally { setBusy(false); }
  };
  const can = isOwner && row.editable;
  return (
    <fieldset className="gd-picks" data-testid={`guard-role-${row.roleId}`}>
      <legend>{row.name.startsWith("@") ? row.name : `@${row.name}`} ({row.members === 1 ? "un membru" : `${row.members} membri`})</legend>
      {row.powers.map((power) => (
        <label key={power.key}>
          {can ? <input type="checkbox" checked={picks.includes(power.key)} onChange={() => setPicks((now) => (now.includes(power.key) ? now.filter((key) => key !== power.key) : [...now, power.key]))} /> : null}
          <span>{power.tooMuch ? "⚠️ " : ""}{power.label}<small>{power.risk}</small></span>
        </label>
      ))}
      {row.note ? <p className="pn-fh gd-full">{row.note}</p> : null}
      {error ? <p className="pn-err gd-full" role="alert">{error}</p> : null}
      {picks.length ? <button type="button" className="pn-btn pn-btn-sm gd-full" disabled={busy} onClick={() => void remove()}>{busy ? <Spinner /> : null}Ia de pe rol ({picks.length})</button> : null}
    </fieldset>
  );
}

export function GuardAuditCards({ guildId, isOwner }: { guildId: string; isOwner: boolean }) {
  const [data, setData] = useState<Audit | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const load = async () => {
    setBusy(true); setError("");
    try { setData((await apiFetchWithMeta<Audit>(`/guilds/${guildId}/guard/audit`)).data); } catch (failure) { setError(failure instanceof Error ? failure.message : "Nu am putut face simularea."); } finally { setBusy(false); }
  };
  const weak = data?.drill.filter((row) => row.verdict === "no" || row.verdict === "partial").length ?? 0;
  return (
    <>
      <SectionCard title="Simulare de atac" small={data ? (weak ? `${weak} nu pot fi opriți complet` : "garda îi poate opri pe toți") : "nu strică nimic"} testId="guard-drill">
        <p className="gd-lead">Botul verifică fiecare om cu puteri și îți spune ce s-ar întâmpla dacă ar ataca acum. Doar citește: nu ia roluri și nu anunță pe nimeni.</p>
        <button type="button" className="pn-btn pn-btn-sm" data-testid="guard-drill-run" disabled={busy} onClick={() => { setNotice(""); void load(); }}>{busy ? <Spinner /> : <Ico name="shield" />}{data ? "Fă din nou" : "Fă simularea"}</button>
        {error ? <NoteRow tone="bad" role="alert">{error}</NoteRow> : null}
        {data ? (data.drill.length ? (
          <ul className="gd-drill">
            {data.drill.map((row) => (
              <li key={row.userId}>
                <span className={`sa-badge ${VERDICT[row.verdict][1]}`}>{VERDICT[row.verdict][0]}</span>
                <span><b>{row.name}</b>{row.bot ? " (bot)" : ""}<small>{row.why}</small><small>Poate: {row.powers.join(", ")}</small></span>
              </li>
            ))}
          </ul>
        ) : <p className="sa-empty">Nimeni în afară de bot nu are puteri periculoase.</p>) : null}
      </SectionCard>
      {data ? (
        <SectionCard title="Cine are prea multă putere" small="⚠️ = de verificat" testId="guard-powers">
          <p className="gd-lead">{isOwner ? "Bifează ce vrei să iei de pe un rol. Schimbarea e pentru toți cei care îl au. Botul face întâi o copie de siguranță." : "Doar owner-ul poate lua puteri."}</p>
          {notice ? <NoteRow tone="plain" role="status">{notice}</NoteRow> : null}
          <div className="gd-diff">
            {data.roles.map((row) => <RolePowers key={row.roleId} row={row} guildId={guildId} isOwner={isOwner} onDone={async (text) => { setNotice(text); await load(); }} />)}
            {!data.roles.length ? <p className="sa-empty">Niciun rol nu are puteri periculoase.</p> : null}
          </div>
        </SectionCard>
      ) : null}
    </>
  );
}
