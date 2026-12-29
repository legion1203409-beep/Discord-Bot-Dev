/**
 * „Revino la setările de început”, pe fiecare pagină cu setări. Pune în formular
 * valorile de bază ale paginii deschise; serverul le primește abia la „Salvează”,
 * iar „Renunță” aduce înapoi ce era. Butonul apare sus, în locul ținut de consolă.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { apiFetchWithMeta, useActiveGuild } from "../../../hooks/use-moderation-api";
import { useToast } from "../../../hooks/use-toast";
import type { PanelApi } from "./context";
import { Ico, Spinner } from "./fields";
import { deepEqual, getAt } from "./model";

export const RESET_SLOT = "cx-reset-slot";
/** Valorile de bază: setările de moderare, ale botului și ale paginilor cu setările lor. */
export type PanelDefaults = { config: any; bot: any; dailyXp: any; voiceAi: any; staffBoard: any };

/** Pune în ciornă valorile de bază pe căile date; spune dacă s-a schimbat ceva. */
export function resetPaths(api: Pick<PanelApi, "config" | "set">, defaults: any, paths: readonly string[]): boolean {
  let changed = false;
  for (const path of paths) {
    const parts = path.split(".");
    const value = getAt(defaults, parts);
    if (deepEqual(getAt(api.config, parts), value)) continue;
    changed = true;
    api.set(parts, value === undefined ? undefined : structuredClone(value));
  }
  return changed;
}

type Props = { name: string; testId?: string; label?: string } & (
  | { api: Pick<PanelApi, "config" | "set">; source: "config" | "bot"; paths: readonly string[] }
  /** Paginile cu setările lor; întoarce false dacă erau deja cele de început. */
  | { onReset: (defaults: PanelDefaults) => boolean | void }
);

export function PageReset(props: Props) {
  const { guildId } = useActiveGuild();
  const { toast } = useToast();
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  // Scris lângă buton, nu în colț: acolo ar acoperi „Salvează”.
  const [note, setNote] = useState("");
  const latest = useRef({ props, guildId });
  latest.current = { props, guildId };
  useEffect(() => { setSlot(document.getElementById(RESET_SLOT)); }, []);
  useEffect(() => { setAsking(false); setNote(""); }, [props.name, guildId]);
  if (!slot || !guildId || ("paths" in props && !props.paths.length)) return null;

  const run = async () => {
    const { name } = props;
    setBusy(true);
    try {
      const { data } = await apiFetchWithMeta<PanelDefaults>(`/guilds/${guildId}/defaults`);
      const now = latest.current;
      // Între timp s-a deschis altă pagină sau alt server: nu se atinge nimic.
      if (now.guildId !== guildId || now.props.name !== name) return;
      const changed = "paths" in now.props ? resetPaths(now.props.api, data[now.props.source], now.props.paths) : now.props.onReset(data) !== false;
      setNote(changed ? "Am pus setările de început. Apasă „Salvează” ca să rămână așa." : "Pagina are deja setările de început.");
      setAsking(false);
    } catch (error) {
      toast({ variant: "destructive", title: "Nu am putut citi setările de început", description: error instanceof Error ? error.message : "Încearcă din nou." });
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div className="pn pn-reset" data-testid={props.testId ?? "page-reset"}>
      {asking ? (
        <>
          <span role="alert">Ștergi tot ce ai setat la <b>{props.name}</b>?</span>
          <button type="button" className="pn-btn-ghost pn-btn-sm" disabled={busy} onClick={() => setAsking(false)}>Nu</button>
          <button type="button" className="pn-btn pn-btn-sm" disabled={busy} data-testid="page-reset-yes" onClick={() => void run()}>{busy ? <Spinner /> : null}Da, ca la început</button>
        </>
      ) : <>{note ? <span role="status">{note}</span> : null}<button type="button" className="pn-btn-ghost pn-btn-sm" data-testid="page-reset-ask" onClick={() => { setNote(""); setAsking(true); }}><Ico name="trash" />{props.label ?? "Revino la setările de început"}</button></>}
    </div>,
    slot,
  );
}
