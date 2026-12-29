/** „Ce s-a stricat”, în „Starea botului”: canale șterse, drepturi pierdute, panouri lipsă. */
import React, { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { apiFetchWithMeta } from "../../../hooks/use-moderation-api";
import { Fields, Ico, Note, SectionCard, Spinner, SwitchField, cx } from "./fields";

type Issue = { id: string; title: string; href: string; text: string; canFix: boolean; ignored: boolean };
type Check = { enabled: boolean; issues: Issue[] };
type Done = { id: string; title: string; ok: boolean; note: string };

export function SelfCheck({ guildId }: { guildId: string }) {
  const [check, setCheck] = useState<Check | null>(null);
  const [busy, setBusy] = useState<"" | "load" | "fix" | "switch">("");
  const [message, setMessage] = useState<{ tone: "plain" | "bad"; text: string } | null>(null);
  const run = useCallback(async (kind: "load" | "fix" | "switch", job: () => Promise<void>) => {
    setBusy(kind);
    try { await job(); } catch (error) { setMessage({ tone: "bad", text: error instanceof Error ? error.message : "Nu s-a putut verifica." }); } finally { setBusy(""); }
  }, []);
  const read = useCallback(async () => setCheck((await apiFetchWithMeta<Check>(`/guilds/${guildId}/self-check`)).data), [guildId]);
  useEffect(() => { void run("load", read); }, [run, read]);
  const post = <T,>(body: object) => apiFetchWithMeta<T>(`/guilds/${guildId}/self-check`, { method: "POST", body: JSON.stringify(body) });

  const fixable = check?.issues.filter((issue) => issue.canFix) ?? [];
  const fix = () => run("fix", async () => {
    setMessage(null);
    const { done } = (await post<{ done: Done[] }>({ repair: fixable.map((issue) => issue.id) })).data;
    await read();
    const bad = done.filter((item) => !item.ok);
    setMessage(bad.length ? { tone: "bad", text: bad.map((item) => `${item.title}: ${item.note}`).join(" ") } : { tone: "plain", text: "Reparat." });
  });
  return (
    <SectionCard title="Ce s-a stricat pe server" testId="self-check">
      <Fields>
        <SwitchField label="Îmi scrie în privat" testId="self-check-dm" disabled={!check || busy !== ""} checked={check?.enabled ?? true} hint="Botul se verifică la 10 minute. Când se strică ceva, primești pe Discord un mesaj cu butonul „Repară”."
          onChange={(enabled) => void run("switch", async () => { await post({ enabled }); setCheck((old) => old && { ...old, enabled }); })} />
      </Fields>
      {check?.issues.length ? (
        <ol className="bh-list">
          {check.issues.map((issue) => (
            <li key={issue.id} className={cx("bh-row", issue.ignored && "is-old")}>
              <div className="bh-row-top"><b>{issue.title}</b>{issue.ignored ? <span className="bh-old">lăsat așa de tine</span> : null}</div>
              <p className="bh-meta">{issue.text}{issue.canFix ? null : <> <Link href={issue.href}>Deschide pagina</Link></>}</p>
            </li>
          ))}
        </ol>
      ) : <p className="bh-empty" role="status">{check ? "Nimic. Canalele, drepturile și panourile sunt la locul lor." : busy ? "Se verifică serverul…" : "N-am putut verifica."}</p>}
      <div className="bh-tools" style={{ margin: "12px 0 0" }}>
        {fixable.length ? <button type="button" className="pn-btn pn-btn-sm" disabled={busy !== ""} onClick={() => void fix()} data-testid="self-check-fix">{busy === "fix" ? <Spinner /> : <Ico name="refresh" />}{busy === "fix" ? "Repară…" : fixable.length === 1 ? "Repară" : `Repară ${fixable.length} lucruri`}</button> : null}
        <button type="button" className="pn-btn-ghost pn-btn-sm" disabled={busy !== ""} onClick={() => { setMessage(null); void run("load", read); }}>{busy === "load" ? <Spinner /> : null}Verifică din nou</button>
      </div>
      <div aria-live="polite">{message ? <Note tone={message.tone}>{message.text}</Note> : null}</div>
    </SectionCard>
  );
}
