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

export interface WeeklyResponse { from: string; to: string; entries: Array<{ place: number; name: string; avatarUrl: string | null; messages: number }> }

function useRefreshed<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const response = await fetch(`${API_BASE}${path}`);
      if (!response.ok) throw new Error("Clasamentul nu este disponibil momentan.");
      setData(await response.json() as T);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Clasamentul nu este disponibil momentan.");
    }
  }, [path]);
  useEffect(() => {
    void load();
    const id = window.setInterval(() => void load(), 60_000);
    return () => window.clearInterval(id);
  }, [load]);
  return { data, error, retry: load };
}

/** Clasamentul lunii (XP); se reîmprospătează la un minut. */
export const useLeaderboard = () => useRefreshed<LeaderboardResponse>("/api/discord/leaderboard");
/** Cine a scris cel mai mult în ultimele 7 zile. */
export const useWeeklyTop = () => useRefreshed<WeeklyResponse>("/api/discord/leaderboard/week");
