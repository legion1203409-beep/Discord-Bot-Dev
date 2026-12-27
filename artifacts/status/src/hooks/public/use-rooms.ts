import { useEffect, useState } from "react";
import { API_BASE } from "../../lib/public-constants";

export interface PublicRoom { id: string; name: string; people: number; limit: number; locked: boolean; game: string | null; missing: number; url: string }
export interface PublicRooms { enabled: boolean; hubUrl: string | null; rooms: PublicRoom[] }

/** Camerele vocale deschise acum; se reîmprospătează la 20 de secunde cât pagina e la vedere. */
export function useRooms(): PublicRooms | null {
  const [data, setData] = useState<PublicRooms | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => {
      if (document.hidden) return;
      fetch(`${API_BASE}/api/discord/rooms`)
        .then((response) => (response.ok ? response.json() as Promise<PublicRooms> : null))
        .then((value) => { if (alive && value && Array.isArray(value.rooms)) setData(value); })
        .catch(() => undefined);
    };
    load();
    const timer = window.setInterval(load, 20_000);
    document.addEventListener("visibilitychange", load);
    return () => { alive = false; window.clearInterval(timer); document.removeEventListener("visibilitychange", load); };
  }, []);
  return data;
}
