import { useCallback, useEffect, useRef, useState } from "react";
import { API_BASE } from "../../lib/public-constants";

export interface Walker { id: string; name: string; x: number; z: number; wave: boolean }
const URL_WALKERS = `${API_BASE}/api/moderation/map/walkers`;
const send = (body: object, last = false) => fetch(URL_WALKERS, { method: "POST", credentials: "same-origin", keepalive: last, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/**
 * Oamenii care se plimbă acum. Cât mergi, spui în fiecare secundă unde ești; cât
 * doar te uiți, întreabă rar și numai dacă e cineva. `count` = câți zice harta; null = oprit.
 */
export function useWalkers({ count, walking, where, onPeople }: { count: number | null; walking: boolean; where: () => readonly [number, number] | null; onPeople: (list: Walker[]) => void }) {
  const [state, setState] = useState<{ name: string; others: number }>({ name: "", others: 0 });
  const latest = useRef({ where, onPeople }), waving = useRef(false);
  latest.current = { where, onPeople };
  const on = count !== null, anyone = Boolean(count);
  useEffect(() => {
    if (!on || (!walking && !anyone)) { latest.current.onPeople([]); return; }
    let alive = true, token: string | null = null, timer = 0;
    const show = (people: Walker[]) => { if (!alive || !Array.isArray(people)) return; latest.current.onPeople(people); setState((old) => (old.others === people.length ? old : { ...old, others: people.length })); };
    const tick = async () => {
      let wait = walking ? 1_000 : 3_500;
      try {
        const at = walking ? latest.current.where() : null;
        if (document.hidden) wait = 2_500;
        else if (at) {
          const wave = waving.current; waving.current = false;
          const response = await send({ token, x: Number(at[0].toFixed(2)), z: Number(at[1].toFixed(2)), wave });
          if (!response.ok) throw new Error(String(response.status));
          const data = await response.json() as { token: string | null; name: string; people: Walker[] };
          if (!alive) { if (data.token) void send({ token: data.token, x: 0, z: 0, leave: true }, true).catch(() => undefined); return; }
          token = data.token; show(data.people); setState((old) => (old.name === data.name ? old : { ...old, name: data.name }));
        } else if (!walking) { const response = await fetch(URL_WALKERS, { credentials: "same-origin" }); if (response.ok) show((await response.json() as { people: Walker[] }).people); }
      } catch { wait = 8_000; }
      if (alive) timer = window.setTimeout(() => void tick(), wait);
    };
    void tick();
    const bye = () => { if (token) { void send({ token, x: 0, z: 0, leave: true }, true).catch(() => undefined); token = null; } };
    window.addEventListener("pagehide", bye);
    return () => { alive = false; window.clearTimeout(timer); window.removeEventListener("pagehide", bye); bye(); latest.current.onPeople([]); };
  }, [on, walking, walking || anyone]);
  const wave = useCallback(() => { waving.current = true; }, []);
  return { ...state, wave };
}
