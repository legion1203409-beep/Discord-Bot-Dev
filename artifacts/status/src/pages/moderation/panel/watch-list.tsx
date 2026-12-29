/** „Sub observație”, în pagina Raportări: pe cine urmărește botul acum și butonul de oprire. */
import "./watch-list.css";
import React, { useCallback, useEffect, useState } from "react";
import { apiFetchWithMeta, useActiveGuild } from "../../../hooks/use-moderation-api";
import { Note, Spinner } from "./fields";

export type Watched = { userId: string; name: string; avatar: string | null; until: string; reason: string; by: string | null; messages: number; alerts: number };

/** „încă 2 zile”, „încă 5 ore”, „se termină acum”. */
export function timeLeft(until: string, now = Date.now()): string {
  const hours = Math.ceil((Date.parse(until) - now) / 3_600_000);
  if (hours <= 0) return "se termină acum";
  if (hours < 24) return hours === 1 ? "încă o oră" : `încă ${hours} ${hours >= 20 ? "de ore" : "ore"}`;
  const days = Math.round(hours / 24);
  return days === 1 ? "încă o zi" : `încă ${days} zile`;
}

export function WatchList() {
  const { guildId } = useActiveGuild();
  const [items, setItems] = useState<Watched[] | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const run = useCallback(async (id: string, options?: RequestInit) => {
    setBusy(id || "list"); setError("");
    try { setItems((await apiFetchWithMeta<{ items: Watched[] }>(`/guilds/${guildId}/member-watch${id ? `/${id}` : ""}`, options)).data.items); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Nu am putut citi lista."); } finally { setBusy(""); }
  }, [guildId]);
  useEffect(() => { if (guildId) void run(""); }, [guildId, run]);
  return (
    <div className="wl" aria-live="polite" data-testid="watch-list">
      {error ? <Note tone="bad">{error}</Note> : null}
      {!items && !error ? <p className="wl-none"><Spinner />Se citește lista…</p> : null}
      {items && !items.length ? <p className="wl-none">Nimeni nu e sub observație acum.</p> : null}
      {items?.length ? (
        <ul>
          {items.map((item) => (
            <li key={item.userId}>
              {item.avatar ? <img src={item.avatar} alt="" width={40} height={40} loading="lazy" /> : <span className="wl-face" aria-hidden="true" />}
              <div>
                <p><b>{item.name}</b> <span>{timeLeft(item.until)}</span></p>
                <p>{item.reason}</p>
                <p className="wl-sub">{item.messages} {item.messages === 1 ? "mesaj citit" : "mesaje citite"}, {item.alerts ? `${item.alerts} ${item.alerts === 1 ? "alertă" : "alerte"}` : "nicio alertă"}{item.by ? `. Pus de ${item.by}` : ""}</p>
              </div>
              <button type="button" className="pn-btn-ghost pn-btn-sm" disabled={busy !== ""} onClick={() => void run(item.userId, { method: "DELETE" })} aria-label={`Oprește observația pentru ${item.name}`}>{busy === item.userId ? <Spinner /> : null}Oprește</button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
