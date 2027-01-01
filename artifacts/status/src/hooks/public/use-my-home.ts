import { useCallback, useRef, useState } from "react";
import { API_BASE } from "../../lib/public-constants";

export type HomePart = "model" | "roof" | "flag" | "light";
export type Gift = "torta" | "floare";
export type HomeStyle = Record<HomePart, string>;
export interface HomeOption { id: string; label: string; color: string | null; open: boolean; need: string | null }
export interface MyHome {
  id: string; level: number; boost: boolean; hidden: boolean; style: HomeStyle;
  bricks: number; bricksADay: number; buildings: Array<{ id: string; label: string; cost: number; built: boolean; /** Îmbunătățirea cui este. */ after?: string }>;
  options: Record<HomePart, HomeOption[]>; visits: Array<{ name: string; gift: Gift; at: number }>;
}
export interface MyHomeState { login: "unknown" | "out" | "in"; home: MyHome | null; visited: string[]; busy: boolean; error: string | null; note?: string | null }

const BASE = `${API_BASE}/api/moderation/profile/home`;
/** După conectare te întorci pe hartă, la casa ta. */
export const HOME_LOGIN_URL = "/api/moderation/oauth/discord?profile=1&to=harta";

/** Casa celui logat. Se cere abia când deschizi o casă, nu la fiecare vizitator al hărții. */
export function useMyHome() {
  const [state, setState] = useState<MyHomeState>({ login: "unknown", home: null, visited: [], busy: false, error: null });
  const turn = useRef(0);
  const send = useCallback(async (path = "", init?: RequestInit): Promise<MyHomeState | null> => {
    const mine = ++turn.current;
    setState((old) => ({ ...old, busy: true, error: null }));
    let next: Partial<MyHomeState>;
    let good = false;
    try {
      const response = await fetch(`${BASE}${path}`, { credentials: "same-origin", ...init, headers: { "Content-Type": "application/json" } });
      const data = await response.json().catch(() => ({})) as { home?: MyHome | null; visited?: string[]; error?: string; note?: string };
      good = response.ok;
      next = response.ok ? { login: "in", home: data.home ?? null, visited: data.visited ?? [], note: data.note ?? null }
        : response.status === 401 ? { login: "out", home: null, visited: [] }
        : { error: data.error ?? "Nu s-a putut acum. Mai încearcă puțin.", ...(response.status === 403 && !init ? { login: "in" as const } : {}) };
    } catch { next = { error: "Nu ajung la server. Verifică internetul și încearcă iar." }; }
    if (mine === turn.current) setState((old) => ({ ...old, ...next, busy: false }));
    return good ? next as MyHomeState : null;
  }, []);
  const load = useCallback(() => send(), [send]);
  const decorate = useCallback((style: HomeStyle) => send("", { method: "PUT", body: JSON.stringify(style) }), [send]);
  const build = useCallback((id: string) => send("/build", { method: "POST", body: JSON.stringify({ id }) }), [send]);
  const visit = useCallback((id: string, gift: Gift) => send("/visit", { method: "POST", body: JSON.stringify({ id, gift }) }), [send]);
  return { ...state, load, decorate, build, visit };
}
