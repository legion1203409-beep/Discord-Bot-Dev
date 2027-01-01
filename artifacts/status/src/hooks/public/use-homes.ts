import { useEffect, useState } from "react";
import { API_BASE } from "../../lib/public-constants";

export interface PublicHome {
  id: string; name: string; level: number; theme: string; boost: boolean;
  /** Culorile alese de membru; null = cele obișnuite. */
  roof?: string | null; flag?: string | null; light?: string | null; /** Modelul de casă ales. */ model?: string;
  gifts?: { torta: number; floare: number }; star?: boolean;
  /** Ce și-a construit din mesaje. */
  built?: string[];
}
/** Doar ce mută casele: un dar sau o culoare nouă nu refac harta sub ochii tăi, apar la următoarea intrare. */
const shape = (homes: readonly PublicHome[]) => JSON.stringify(homes.map(({ id, name, level, theme, boost }) => [id, name, level, theme, boost]));

/** Casele membrilor; se reîmprospătează rar, ca insulele să nu se refacă sub ochii tăi. `ready` e adevărat și când n-au venit. */
export function useHomes(everyMs = 600_000): { homes: PublicHome[]; ready: boolean } {
  const [state, setState] = useState<{ homes: PublicHome[]; ready: boolean }>({ homes: [], ready: false });
  useEffect(() => {
    let alive = true;
    const load = () => {
      if (document.hidden && alive) return;
      fetch(`${API_BASE}/api/discord/homes`)
        .then((response) => (response.ok ? response.json() as Promise<{ homes: PublicHome[] }> : Promise.reject(new Error(String(response.status)))))
        .then(({ homes }) => { if (alive) setState((old) => (Array.isArray(homes) && (!old.ready || shape(homes) !== shape(old.homes)) ? { homes, ready: true } : { ...old, ready: true })); })
        .catch(() => { if (alive) setState((old) => ({ ...old, ready: true })); });
    };
    load();
    const timer = window.setInterval(load, everyMs), late = window.setTimeout(() => { if (alive) setState((old) => ({ ...old, ready: true })); }, 4_000);
    return () => { alive = false; window.clearInterval(timer); window.clearTimeout(late); };
  }, [everyMs]);
  return state;
}
