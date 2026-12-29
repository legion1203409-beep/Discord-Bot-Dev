/**
 * „Actualizează tot”: mesajele deja postate de bot primesc textele și pozele
 * salvate acum. Se iau pe rând, ca să se vadă cum merge fiecare.
 */
import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { apiFetchWithMeta, useActiveGuild } from "../../../hooks/use-moderation-api";
import { Ico, Note, SectionCard, Spinner, cx } from "./fields";

export type PostedItem = { id: string; title: string; href: string };
type State = { at: "work" | "done" | "fail"; text: string };
export const reason = (error: unknown) => (error instanceof Error ? error.message : "Încearcă din nou.");

/** Actualizează un mesaj; cele multe (alianțele) vin pe bucăți. */
export async function updateItem(guildId: string, id: string): Promise<void> {
  let after = "";
  do {
    const { data } = await apiFetchWithMeta<{ next?: string | null }>(`/guilds/${guildId}/posted/${id}`, { method: "POST", body: JSON.stringify({ after }) });
    after = data.next ?? "";
  } while (after);
}

/** Ce scrie la final. */
export function updateSummary(total: number, failed: number): string {
  if (!failed) return total === 1 ? "Gata, mesajul e actualizat pe Discord." : "Gata, toate mesajele sunt actualizate pe Discord.";
  return failed === total ? "Nu s-a actualizat nimic. Vezi mai sus de ce." : `S-au actualizat ${total - failed} din ${total}. La celelalte scrie de ce nu au mers.`;
}

export function UpdateAll() {
  const { guildId } = useActiveGuild();
  return guildId ? <UpdateCard key={guildId} guildId={guildId} /> : null;
}

function UpdateCard({ guildId }: { guildId: string }) {
  const [items, setItems] = useState<PostedItem[] | null>(null);
  const [error, setError] = useState("");
  const [states, setStates] = useState<Record<string, State>>({});
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const alive = useRef(true);
  const load = () => {
    setError("");
    apiFetchWithMeta<{ items: PostedItem[] }>(`/guilds/${guildId}/posted`)
      .then(({ data }) => { if (alive.current) setItems(data.items); }).catch((caught) => { if (alive.current) setError(reason(caught)); });
  };
  useEffect(() => { alive.current = true; load(); return () => { alive.current = false; }; }, []);

  const run = async () => {
    if (!items?.length || busy) return;
    setBusy(true); setSaid(""); setStates({});
    let failed = 0;
    for (const { id } of items) {
      if (!alive.current) return;
      setStates((old) => ({ ...old, [id]: { at: "work", text: "Se actualizează…" } }));
      let next: State = { at: "done", text: "Actualizat" };
      try { await updateItem(guildId, id); }
      catch (caught) { failed++; next = { at: "fail", text: reason(caught) }; }
      if (!alive.current) return;
      setStates((old) => ({ ...old, [id]: next }));
    }
    setSaid(updateSummary(items.length, failed)); setBusy(false);
  };

  return (
    <SectionCard title="Actualizează pe Discord" testId="update-all">
      <p className="pn-up-t">Ai schimbat texte, culori sau poze? Salvează-le, apoi apasă aici. Mesajele deja postate de bot se schimbă pe loc, fără să apară altele noi.</p>
      {error ? <Note tone="bad" role="alert">{error} <button type="button" className="pn-btn-ghost pn-btn-sm" onClick={load}>Încearcă din nou</button></Note>
        : !items ? <p className="pn-up-t" role="status"><Spinner /> Se caută mesajele postate…</p>
          : !items.length ? <Note tone="plain">Botul nu are încă niciun mesaj de actualizat pe server.</Note> : (
            <>
              <ul className="pn-up">
                {items.map(({ id, title, href }) => {
                  const state = states[id];
                  return (
                    <li key={id} data-testid={`update-${id}`}>
                      <Link href={href}>{title}</Link>
                      {state ? <span className={cx(`is-${state.at}`)}>{state.at === "work" ? <Spinner /> : <Ico name={state.at === "done" ? "check" : "alert"} />}{state.text}</span> : null}
                    </li>
                  );
                })}
              </ul>
              <div className="pn-up-go">
                <button type="button" className="pn-btn" disabled={busy} onClick={() => void run()} data-testid="update-all-run">{busy ? <Spinner /> : <Ico name="send" />}{busy ? "Se actualizează…" : "Actualizează tot"}</button>
                <span role="status">{said}</span>
              </div>
            </>
          )}
    </SectionCard>
  );
}
