import { useEffect, useState } from "react";
import { API_BASE } from "../../lib/public-constants";

export interface PublicHome { id: string; name: string; level: number; theme: string; boost: boolean }

/** Casele membrilor; se reîmprospătează rar, ca insulele să nu se refacă sub ochii tăi. `ready` e adevărat și când n-au venit. */
export function useHomes(everyMs = 600_000): { homes: PublicHome[]; ready: boolean } {
  const [state, setState] = useState<{ homes: PublicHome[]; ready: boolean }>({ homes: [], ready: false });
  useEffect(() => {
    let alive = true;
    const load = () => {
      if (document.hidden && alive) return;
      fetch(`${API_BASE}/api/discord/homes`)
        .then((response) => (response.ok ? response.json() as Promise<{ homes: PublicHome[] }> : Promise.reject(new Error(String(response.status)))))
        .then(({ homes }) => { if (alive) setState((old) => (Array.isArray(homes) && JSON.stringify(homes) !== JSON.stringify(old.homes) ? { homes, ready: true } : { ...old, ready: true })); })
        .catch(() => { if (alive) setState((old) => ({ ...old, ready: true })); });
    };
    load();
    const timer = window.setInterval(load, everyMs), late = window.setTimeout(() => { if (alive) setState((old) => ({ ...old, ready: true })); }, 4_000);
    return () => { alive = false; window.clearInterval(timer); window.clearTimeout(late); };
  }, [everyMs]);
  return state;
}
