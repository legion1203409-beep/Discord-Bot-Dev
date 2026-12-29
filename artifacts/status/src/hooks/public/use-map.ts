import { useEffect, useState } from "react";
import { API_BASE } from "../../lib/public-constants";

export interface PublicPlace { id: string; channel: string; url: string; messages: number; people: number; lastAt: number | null }
/** Premiul pentru fiecare joc de pe hartă și cel mai rapid zbor de azi. */
export interface PublicQuests { xp: number; bricks: number; record: { name: string; ms: number } | null }
export interface PublicMap { enabled: boolean; places: PublicPlace[]; boostAt: number | null; members: number; boosts: number; treasure?: { id: string; hint: string } | null; quests?: PublicQuests | null; /** Câți se plimbă acum; null = oprit. */ walkers?: number | null }

/** Ce se întâmplă acum pe hartă; întreabă din nou doar cât pagina e la vedere. */
export function useMap(everyMs = 8_000): { map: PublicMap | null; failed: boolean } {
  const [state, setState] = useState<{ map: PublicMap | null; failed: boolean }>({ map: null, failed: false });
  useEffect(() => {
    let alive = true;
    const load = () => {
      if (document.hidden) return;
      fetch(`${API_BASE}/api/discord/map`)
        .then((response) => (response.ok ? response.json() as Promise<PublicMap> : Promise.reject(new Error(String(response.status)))))
        .then((map) => { if (!Array.isArray(map?.places)) throw new Error("map"); if (alive) setState({ map, failed: false }); })
        .catch(() => { if (alive) setState((now) => ({ ...now, failed: true })); });
    };
    load();
    const timer = window.setInterval(load, everyMs);
    document.addEventListener("visibilitychange", load);
    return () => { alive = false; window.clearInterval(timer); document.removeEventListener("visibilitychange", load); };
  }, [everyMs]);
  return state;
}
