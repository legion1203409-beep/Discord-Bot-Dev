/**
 * După ce salvezi ceva care e deja postat pe Discord, jos apare „Actualizează”.
 * Bara stă în consolă, peste toate paginile, și ascultă ce s-a salvat.
 */
import "./panel.css";
import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { apiFetchWithMeta, onPanelRequest } from "../../../hooks/use-moderation-api";
import { Ico, Spinner } from "./fields";
import { reason, updateItem, type PostedItem } from "./update-all";

/** Ce mesaje postate depind de o salvare. */
export function touchedBy(endpoint: string, page: string): string[] {
  const what = endpoint.split("?")[0]!.replace(/^\/guilds\/\d+\//, "");
  if (what === "rulebook") return ["rulebook"];
  if (what === "card-theme") return ["rulebook", "tickets", "forms", "verification", "recruitment", "daily-xp", "voice-panel", "staff-guide"];
  if (what === "recruitment-panel") return ["recruitment"];
  if (what === "daily-xp" || what === "staff-board") return [what];
  if (what === "config") return page.startsWith("/sugestii") ? ["suggestions"] : page.startsWith("/harta") ? ["map"] : page.startsWith("/camere") ? ["voice-panel"] : page.startsWith("/ghid-staff") ? ["staff-guide"] : [];
  if (what !== "bot-control") return [];
  if (page.startsWith("/control/recrutare")) return ["recruitment"];
  if (page.startsWith("/tichete/bot")) return ["tickets"];
  if (page.startsWith("/verificare")) return ["verification"];
  if (page.startsWith("/config/mesaje")) return ["alliances"];
  if (page.startsWith("/tichete/parteneriate")) return ["forms", "alliances"];
  return page.startsWith("/tichete") ? ["forms", "tickets"] : [];
}
/** Publicarea din pagină face deja treaba barei. */
export const isPublish = (endpoint: string) => /\/(publish|post|posted\/[a-z-]+)$/.test(endpoint);

export function PostedBar({ guildId, hidden }: { guildId: string; hidden: boolean }) {
  const [location] = useLocation();
  const page = location.split(/[?#]/)[0]!;
  const [items, setItems] = useState<PostedItem[]>([]);
  const [state, setState] = useState<{ at: "ask" | "work" | "done" | "fail"; text: string }>({ at: "ask", text: "" });
  const turn = useRef(0);
  const hide = () => { turn.current++; setItems([]); };
  useEffect(() => {
    hide();
    const stop = onPanelRequest(({ method, endpoint, stage }) => {
      if (isPublish(endpoint)) { if (method === "POST" && !endpoint.includes("/posted/")) hide(); return; }
      const ids = method === "PUT" && stage === "done" ? touchedBy(endpoint, page) : [];
      if (!ids.length) return;
      const mine = ++turn.current;
      void apiFetchWithMeta<{ items: PostedItem[] }>(`/guilds/${guildId}/posted`).then(({ data }) => {
        if (turn.current !== mine) return;
        setState({ at: "ask", text: "" });
        setItems(data.items.filter((item) => ids.includes(item.id)));
      }).catch(() => undefined);
    });
    return () => { stop(); turn.current++; };
  }, [guildId, page]);
  if (hidden || !items.length) return null;

  const run = async () => {
    const mine = turn.current, errors: string[] = [];
    setState({ at: "work", text: "" });
    for (const { id, title } of items) {
      try { await updateItem(guildId, id); } catch (error) { errors.push(`${title}: ${reason(error)}`); }
      if (turn.current !== mine) return;
    }
    setState(errors.length ? { at: "fail", text: errors.join(" ") } : { at: "done", text: "Gata, e actualizat și pe Discord." });
  };
  const names = items.map((item) => item.title).join(", ");
  return (
    <div className="pn pn-posted" data-testid="posted-bar">
      <div className="pn-save" role="region" aria-label="Actualizare pe Discord">
        <div className={`pn-save-st${state.at === "work" ? " is-saving" : ""}`} role="status">
          <i aria-hidden="true" />
          <span>{state.at === "work" ? "Se actualizează pe Discord…" : state.text || <>Salvat. E deja postat pe Discord: <b>{names}</b>. Îl actualizezi?</>}</span>
        </div>
        <div className="pn-save-act">
          <button type="button" className="pn-btn-ghost" disabled={state.at === "work"} onClick={hide}>{state.at === "done" ? "Închide" : "Mai târziu"}</button>
          {state.at === "done" ? null : (
            <button type="button" className="pn-btn" disabled={state.at === "work"} onClick={() => void run()} data-testid="posted-bar-run">
              {state.at === "work" ? <Spinner /> : <Ico name="send" />}{state.at === "fail" ? "Încearcă din nou" : "Actualizează"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
