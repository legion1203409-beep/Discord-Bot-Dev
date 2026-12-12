import { useCallback, useEffect, useState } from "react";
import { API_BASE } from "../../lib/public-constants";

export interface LeaderboardEntry {
  place: number;
  name: string;
  avatarUrl: string | null;
  level: number;
  monthlyXp: number;
  streak: number;
}

export interface LeaderboardResponse {
  month: string;
  entries: LeaderboardEntry[];
}

/** Clasamentul lunii; se reîmprospătează la un minut. */
export function useLeaderboard() {
  const [data, setData] = useState<LeaderboardResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const response = await fetch(`${API_BASE}/api/discord/leaderboard`);
      if (!response.ok) throw new Error("Clasamentul nu este disponibil momentan.");
      setData(await response.json() as LeaderboardResponse);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Clasamentul nu este disponibil momentan.");
    }
  }, []);
  useEffect(() => {
    void load();
    const id = window.setInterval(() => void load(), 60_000);
    return () => window.clearInterval(id);
  }, [load]);
  return { data, error, retry: load };
}
