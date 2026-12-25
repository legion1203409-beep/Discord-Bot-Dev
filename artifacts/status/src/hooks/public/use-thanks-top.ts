import { useEffect, useState } from "react";
import { API_BASE } from "../../lib/public-constants";

export interface ThanksTop {
  enabled: boolean;
  total: number;
  top: Array<{ name: string; avatarUrl: string; count: number }>;
}

/** Cine a primit cele mai multe mulțumiri (GET /api/discord/thanks). null cât se încarcă sau dacă nu merge. */
export function useThanksTop(): ThanksTop | null {
  const [data, setData] = useState<ThanksTop | null>(null);
  useEffect(() => {
    let alive = true;
    fetch(`${API_BASE}/api/discord/thanks`)
      .then((response) => (response.ok ? response.json() as Promise<ThanksTop> : null))
      .then((value) => { if (alive && value && Array.isArray(value.top)) setData(value); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, []);
  return data;
}
