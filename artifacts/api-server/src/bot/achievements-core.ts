/**
 * Realizările din Regatul Cenușii: ce poate câștiga un membru și când.
 * Partea asta nu atinge baza de date și nu știe de Discord, ca să poată fi
 * verificată singură. Rolurile se leagă de realizări din panou.
 */
export type AchievementGroup = "nivel" | "mesaje" | "voice" | "zilnic" | "regat";

export type AchievementMetric = "level" | "messages" | "voiceMinutes" | "streak" | "invites" | "days" | "boost" | "monthlyPlace";

export type Achievement = {
  id: string;
  name: string;
  emoji: string;
  /** Ce trebuie făcut, scris pentru membru. */
  description: string;
  group: AchievementGroup;
  metric: AchievementMetric;
  /** Pragul de atins; la „monthlyPlace” e locul maxim, la „boost” e 1. */
  goal: number;
};

export const ACHIEVEMENT_GROUP_LABELS: Record<AchievementGroup, string> = {
  nivel: "Niveluri",
  mesaje: "Mesaje",
  voice: "Pe voice",
  zilnic: "Zi de zi",
  regat: "Regat",
};

export const ACHIEVEMENTS: readonly Achievement[] = [
  { id: "nivel_5", name: "Ucenic", emoji: "🗡️", description: "Ajungi la nivelul 5.", group: "nivel", metric: "level", goal: 5 },
  { id: "nivel_10", name: "Călit în cenușă", emoji: "⚔️", description: "Ajungi la nivelul 10.", group: "nivel", metric: "level", goal: 10 },
  { id: "nivel_25", name: "Străjer", emoji: "🛡️", description: "Ajungi la nivelul 25.", group: "nivel", metric: "level", goal: 25 },
  { id: "nivel_50", name: "Cavaler al Cenușii", emoji: "🔥", description: "Ajungi la nivelul 50.", group: "nivel", metric: "level", goal: 50 },
  { id: "nivel_100", name: "Legenda Cenușii", emoji: "👑", description: "Ajungi la nivelul 100.", group: "nivel", metric: "level", goal: 100 },

  { id: "mesaje_100", name: "Glas în tavernă", emoji: "💬", description: "Trimiți 100 de mesaje.", group: "mesaje", metric: "messages", goal: 100 },
  { id: "mesaje_1000", name: "Vocea regatului", emoji: "📣", description: "Trimiți 1.000 de mesaje.", group: "mesaje", metric: "messages", goal: 1_000 },
  { id: "mesaje_10000", name: "Cronicar", emoji: "📜", description: "Trimiți 10.000 de mesaje.", group: "mesaje", metric: "messages", goal: 10_000 },

  { id: "voice_60", name: "Ascultătorul", emoji: "🎧", description: "Stai o oră pe voice.", group: "voice", metric: "voiceMinutes", goal: 60 },
  { id: "voice_600", name: "Străjer de noapte", emoji: "🌙", description: "Stai 10 ore pe voice.", group: "voice", metric: "voiceMinutes", goal: 600 },
  { id: "voice_6000", name: "Stâlpul sălii", emoji: "🏛️", description: "Stai 100 de ore pe voice.", group: "voice", metric: "voiceMinutes", goal: 6_000 },

  { id: "streak_7", name: "Flacără ținută", emoji: "🔥", description: "Iei XP-ul zilnic 7 zile la rând.", group: "zilnic", metric: "streak", goal: 7 },
  { id: "streak_30", name: "Foc nestins", emoji: "🕯️", description: "Iei XP-ul zilnic 30 de zile la rând.", group: "zilnic", metric: "streak", goal: 30 },

  { id: "invitatii_1", name: "Chemătorul", emoji: "🔗", description: "Aduci primul membru verificat.", group: "regat", metric: "invites", goal: 1 },
  { id: "invitatii_10", name: "Mâna dreaptă", emoji: "🤝", description: "Aduci 10 membri verificați.", group: "regat", metric: "invites", goal: 10 },
  { id: "zile_365", name: "Veteran", emoji: "🏰", description: "Împlinești un an pe server.", group: "regat", metric: "days", goal: 365 },
  { id: "boost", name: "Susținătorul", emoji: "💜", description: "Dai boost serverului.", group: "regat", metric: "boost", goal: 1 },
  { id: "podium", name: "Pe podium", emoji: "🏆", description: "Intri în primii 3 ai lunii.", group: "regat", metric: "monthlyPlace", goal: 3 },
] as const;

export const ACHIEVEMENT_IDS = ACHIEVEMENTS.map((item) => item.id);

export function achievementById(id: string): Achievement | undefined {
  return ACHIEVEMENTS.find((item) => item.id === id);
}

export type AchievementStats = {
  level: number;
  messages: number;
  voiceMinutes: number;
  /** Cel mai lung șir de zile, ca să nu piardă realizarea după o zi ratată. */
  streak: number;
  invites: number;
  /** Zile de când e pe server. */
  days: number;
  boosting: boolean;
  monthlyPlace: number | null;
};

export const EMPTY_STATS: AchievementStats = {
  level: 0, messages: 0, voiceMinutes: 0, streak: 0, invites: 0, days: 0, boosting: false, monthlyPlace: null,
};

/** Cât are din ce îi trebuie, și dacă a luat-o. */
export function achievementProgress(achievement: Achievement, stats: AchievementStats): { value: number; goal: number; earned: boolean } {
  const goal = achievement.goal;
  if (achievement.metric === "boost") {
    return { value: stats.boosting ? 1 : 0, goal: 1, earned: stats.boosting };
  }
  if (achievement.metric === "monthlyPlace") {
    const place = stats.monthlyPlace;
    return { value: place && place <= goal ? 1 : 0, goal: 1, earned: Boolean(place && place <= goal) };
  }
  const value = Math.max(0, Math.floor(stats[achievement.metric]));
  return { value, goal, earned: value >= goal };
}

/** Toate realizările pe care membrul le are acum, după cifrele lui. */
export function earnedAchievements(stats: AchievementStats): Achievement[] {
  return ACHIEVEMENTS.filter((achievement) => achievementProgress(achievement, stats).earned);
}

/** Realizările noi față de ce are deja salvat. */
export function newAchievements(stats: AchievementStats, already: Iterable<string>): Achievement[] {
  const have = new Set(already);
  return earnedAchievements(stats).filter((achievement) => !have.has(achievement.id));
}

/** Următoarea realizare de prins, cea mai apropiată ca procent. */
export function nextAchievement(stats: AchievementStats): { achievement: Achievement; value: number; goal: number } | null {
  let best: { achievement: Achievement; value: number; goal: number; ratio: number } | null = null;
  for (const achievement of ACHIEVEMENTS) {
    const progress = achievementProgress(achievement, stats);
    if (progress.earned || progress.goal <= 0) continue;
    const ratio = progress.value / progress.goal;
    if (!best || ratio > best.ratio) best = { achievement, value: progress.value, goal: progress.goal, ratio };
  }
  return best ? { achievement: best.achievement, value: best.value, goal: best.goal } : null;
}

/** Rolurile de dat pentru realizările luate, fără duplicate. */
export function rolesForAchievements(achievements: readonly Achievement[], roles: Record<string, string | undefined>): string[] {
  const out = new Set<string>();
  for (const achievement of achievements) {
    const roleId = roles[achievement.id];
    if (roleId && /^\d{5,25}$/.test(roleId)) out.add(roleId);
  }
  return [...out];
}
