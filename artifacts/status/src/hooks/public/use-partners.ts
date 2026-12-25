import { useEffect, useState } from "react";
import { API_BASE } from "../../lib/public-constants";

export interface PublicPartners {
  top: Array<{ name: string; joined: number; here: number; wrote: number }>;
  others: string[];
}

/** Topul partenerilor (GET /api/discord/partners). null cât se încarcă sau dacă nu merge. */
export function usePartners(): PublicPartners | null {
  const [data, setData] = useState<PublicPartners | null>(null);
  useEffect(() => {
    let alive = true;
    fetch(`${API_BASE}/api/discord/partners`)
      .then((response) => (response.ok ? response.json() as Promise<PublicPartners> : null))
      .then((value) => { if (alive && value && Array.isArray(value.top) && Array.isArray(value.others)) setData(value); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, []);
  return data;
}
