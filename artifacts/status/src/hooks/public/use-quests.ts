import { useCallback, useEffect, useRef, useState } from "react";
import { API_BASE } from "../../lib/public-constants";
import { dayKey, readProgress, saveProgress, unpaid, type Progress, type QuestKind } from "../../pages/public/map/quests";

/** După conectare te întorci pe hartă, unde se dă singur premiul câștigat. */
export const QUEST_LOGIN_URL = "/api/moderation/oauth/discord?profile=1&to=comoara";
interface Answer { xp: number; bricks: number; best: number | null; record: boolean }
export interface QuestNews { kind: QuestKind; text: string; login: boolean }

/** Ce ai făcut azi pe hartă și premiile. `paying` = premiile sunt pornite din panou. */
export function useQuests(paying: boolean, now: number) {
  const day = dayKey(new Date(now));
  const [progress, setProgress] = useState<Progress>(() => readProgress(day));
  const [news, setNews] = useState<QuestNews | null>(null);
  const [busy, setBusy] = useState(false);
  const latest = useRef(progress);
  latest.current = progress;
  const change = useCallback((patch: Partial<Progress>) => { latest.current = saveProgress({ ...latest.current, ...patch }); setProgress(latest.current); }, []);
  useEffect(() => { if (latest.current.day !== day) { latest.current = readProgress(day); setProgress(latest.current); setNews(null); } }, [day]);

  /** Trimite ce ai terminat; premiul vine o singură dată pe zi, dar recordul la zbor se poate bate de câte ori vrei. */
  const send = useCallback(async (kind: QuestKind, ms?: number) => {
    setBusy(true);
    try {
      const response = await fetch(`${API_BASE}/api/moderation/profile/quests`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, ms }) });
      const data = await response.json().catch(() => ({})) as Partial<Answer> & { error?: string };
      if (response.status === 401) { setNews({ kind, text: "", login: true }); return; }
      if (!response.ok) { setNews({ kind, text: data.error ?? "Premiul nu s-a putut da acum. Reîncarcă pagina puțin mai târziu.", login: false }); return; }
      change({ paid: [...new Set([...latest.current.paid, kind])] });
      const prize = data.xp ? `Ai primit ${data.xp} XP și ${data.bricks} de cărămizi.` : "Premiul de azi l-ai luat deja. Mâine e altul.";
      setNews({ kind, text: data.record ? `Ai recordul de azi! ${prize}` : prize, login: false });
    } catch { setNews({ kind, text: "Nu ajung la server. Verifică internetul; premiul rămâne al tău până la miezul nopții.", login: false }); } finally { setBusy(false); }
  }, [change]);
  // Ce ai terminat înainte să te conectezi se trimite singur când revii.
  const tried = useRef(false);
  useEffect(() => {
    if (!paying || tried.current) return;
    tried.current = true;
    const kind = unpaid(latest.current)[0];
    if (kind) void send(kind, latest.current.flight ?? undefined);
  }, [paying, send]);

  /** O scânteie luată; întoarce câte ai. */
  const spark = useCallback((index: number) => { const got = [...new Set([...latest.current.got, index])]; change({ got }); return got.length; }, [change]);
  const finish = useCallback((kind: QuestKind, ms?: number) => {
    setNews(null);
    if (kind === "zbor" && ms !== undefined) change({ flight: Math.min(ms, latest.current.flight ?? Infinity) });
    if (paying) void send(kind, ms);
  }, [change, paying, send]);
  /** Ai citit ce premiu ai luat; dacă mai trebuie să te conectezi, rămâne scris. */
  const seen = useCallback(() => setNews((old) => (old?.login ? old : null)), []);
  return { day, progress, news, busy, spark, finish, seen };
}
