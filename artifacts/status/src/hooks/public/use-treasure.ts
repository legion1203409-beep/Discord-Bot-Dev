import { useCallback, useEffect, useState } from "react";
import { API_BASE } from "../../lib/public-constants";

export const TREASURE_LOGIN_URL = "/api/moderation/oauth/discord?profile=1&to=comoara";
const URL_BASE = `${API_BASE}/api/moderation/profile/treasure`;
const ask = async <T,>(init?: RequestInit): Promise<T> => {
  const response = await fetch(URL_BASE, { credentials: "same-origin", ...init, headers: { "Content-Type": "application/json" } });
  const data = await response.json().catch(() => ({})) as { error?: string };
  if (!response.ok) throw Object.assign(new Error(data.error ?? "Nu s-a putut acum. Mai încearcă puțin."), { status: response.status });
  return data as T;
};

/** Comoara de azi. `id` se schimbă la fiecare comoară și indiciu; locul îl primesc doar membrii conectați. */
export function useTreasure(id: string | null) {
  const [spot, setSpot] = useState<string | null>(null);
  const [login, setLogin] = useState<"unknown" | "out" | "in">("unknown");
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    if (!id) { setSpot(null); return; }
    let alive = true;
    ask<{ spot: string | null }>().then(({ spot: at }) => { if (alive) { setSpot(at); setLogin("in"); setSaid(null); } })
      .catch((error: Error & { status?: number }) => { if (!alive) return; setSpot(null); setLogin(error.status === 401 ? "out" : "in"); setSaid(error.status === 401 ? null : error.message); });
    return () => { alive = false; };
  }, [id]);
  /** `true` = tu ai găsit-o. */
  const open = useCallback(async (at: string) => {
    try {
      const prize = await ask<{ xp: number; bricks: number }>({ method: "POST", body: JSON.stringify({ spot: at }) });
      setSpot(null); setSaid(`Ai găsit comoara! Ai primit ${prize.xp} XP și ${prize.bricks} de cărămizi.`);
      return true;
    } catch (error) {
      if ((error as { status?: number }).status === 409) setSpot(null);
      setSaid(error instanceof Error ? error.message : "Nu s-a putut acum.");
      return false;
    }
  }, []);
  return { spot, login, said, open };
}
