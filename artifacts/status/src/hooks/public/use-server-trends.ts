import { useEffect, useState } from "react";
import { API_BASE } from "../../lib/public-constants";

export interface ServerTrends {
  days: Array<{ day: string; messages: number; joins: number; leaves: number }>;
  months: Array<{ month: string; joins: number; leaves: number }>;
  hours: number[];
  topChannels: Array<{ channelId: string; channelName: string; messages: number }>;
  activeMembers: number;
  timezone: string;
}

/** A month of activity for the public server page (GET /api/discord/server-trends). */
export function useServerTrends() {
  const [data, setData] = useState<ServerTrends | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    fetch(`${API_BASE}/api/discord/server-trends`)
      .then(async (response) => {
        if (!response.ok) throw new Error("Statisticile nu sunt disponibile momentan.");
        return response.json() as Promise<ServerTrends>;
      })
      .then((value) => { if (alive) setData(value); })
      .catch((reason: unknown) => { if (alive) setError(reason instanceof Error ? reason.message : "Statisticile nu sunt disponibile momentan."); });
    return () => { alive = false; };
  }, []);
  return { data, error, loading: !data && !error };
}
