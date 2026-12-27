/** Date și formatări pentru „Profilul meu” (/profil). */
export type ProfileRole = { id: string; name: string; color: string | null };

export type ChatDay = { day: string; messages: number; minutes: number };

export type ChatActivity = {
  messages: number; voiceMinutes: number; messages7: number; voice7: number; messagesToday: number; voiceToday: number;
  messageRank: number | null; voiceRank: number | null; activeDays: number; bestDay: ChatDay | null; since: string | null; days: ChatDay[];
};

export type ProfileBadge = { id: string; name: string; emoji: string; description: string; group?: string; earnedAt: string | null; image?: string; tier?: number; secret?: boolean };

export const BADGE_TIER_LABELS: Record<number, string> = { 1: "Bronz", 2: "Argint", 3: "Aur", 4: "Jar", 5: "Legendar", 6: "Secret" };

export type ProfileSuggestion = { id: number; body: string; status: "open" | "accepted" | "rejected"; up: number; down: number; at: string; url: string | null };

export const SUGGESTION_LABELS: Record<ProfileSuggestion["status"], string> = { open: "La vot", accepted: "Acceptată", rejected: "Respinsă" };

/** Cât la sută vor ideea; null fără voturi. */
export function voteShare(item: Pick<ProfileSuggestion, "up" | "down">): number | null {
  const total = item.up + item.down;
  return total ? Math.round((item.up / total) * 100) : null;
}

export type ProfileListEntry = { id: string; name: string; username: string; avatar: string | null; monthlyXp?: number };

export type MemberProfile = {
  self: boolean;
  user: { id: string; name: string; username: string; avatar: string | null };
  guild: { id: string; name: string | null; icon: string | null };
  member: { inGuild: boolean; displayName: string; joinedAt: string | null; boostingSince: string | null; roles: ProfileRole[] };
  activity: { level: number; maxLevel: boolean; totalXp: number; progressXp: number; requiredXp: number; monthlyXp: number; monthlyPlace: number | null };
  daily: { streak: number; bestStreak: number; canClaim: boolean | null; nextAt: string | null };
  invites: { verified: number };
  thanks?: { total: number; latest: Array<{ from: string; reason: string | null; at: string }> };
  suggestions?: { total: number; items: ProfileSuggestion[] };
  chat: ChatActivity;
  badges?: ProfileBadge[];
};

export type ProfileSession = { authenticated: false } | { authenticated: true; profile: MemberProfile };

export const PROFILE_ERRORS: Record<string, string> = {
  cancelled: "Ai anulat conectarea cu Discord. Poți încerca din nou oricând.",
  oauth_failed: "Conectarea cu Discord n-a reușit. Încearcă din nou.",
};

export const PROFILE_LOGIN_URL = "/api/moderation/oauth/discord?profile=1";

const DAY = 86_400_000;

export const fmt = (value: number) => value.toLocaleString("ro-RO");

export function profileAvatarUrl(user: { id: string; avatar: string | null }, size = 256): string {
  if (!user.avatar) {
    let index = 0;
    try { index = Number((BigInt(user.id) >> 22n) % 6n); } catch { index = 0; }
    return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
  }
  const ext = user.avatar.startsWith("a_") ? "gif" : "png";
  return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${ext}?size=${size}`;
}

/** Cât din nivelul curent e făcut, între 0 și 1. */
export function levelFraction(activity: MemberProfile["activity"]): number {
  if (activity.maxLevel) return 1;
  if (activity.requiredXp <= 0) return 0;
  return Math.min(1, Math.max(0, activity.progressXp / activity.requiredXp));
}

export function levelLine(activity: MemberProfile["activity"]): string {
  if (activity.maxLevel) return `Nivel maxim, ${fmt(activity.totalXp)} XP în total`;
  const left = Math.max(0, activity.requiredXp - activity.progressXp);
  return `Încă ${fmt(left)} XP până la nivelul ${activity.level + 1}`;
}

/** „în regat de 287 de zile”, „de azi”, „de o zi”. */
export function daysInKingdom(joinedAt: string | null, now = Date.now()): string | null {
  if (!joinedAt) return null;
  const days = Math.floor((now - Date.parse(joinedAt)) / DAY);
  if (!Number.isFinite(days) || days < 1) return "În regat de azi";
  if (days === 1) return "În regat de o zi";
  return `În regat de ${fmt(days)} ${days % 100 >= 20 || days % 100 === 0 ? "de zile" : "zile"}`;
}

/** „5 h 20 min”, „40 min”. */
export function untilText(iso: string | null, now = Date.now()): string | null {
  if (!iso) return null;
  const minutes = Math.max(1, Math.ceil((Date.parse(iso) - now) / 60_000));
  if (!Number.isFinite(minutes)) return null;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

export function dailyLine(daily: MemberProfile["daily"], now = Date.now()): string | null {
  if (daily.canClaim === null) return null;
  if (daily.canClaim) return daily.streak > 0 ? "XP-ul zilnic te așteaptă pe server. Ia-l ca să nu pierzi zilele la rând." : "XP-ul zilnic te așteaptă pe server.";
  const wait = untilText(daily.nextAt, now);
  return wait ? `Ai luat XP-ul zilnic. Următorul e gata în ${wait}.` : "Ai luat XP-ul zilnic.";
}

export function formatDate(iso: string | null): string {
  return iso ? new Intl.DateTimeFormat("ro-RO", { day: "numeric", month: "long", year: "numeric" }).format(new Date(iso)) : "";
}

/** „45 min”, „3 h 20 min”, „128 h”. */
export function formatVoice(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} min`;
  const hours = Math.floor(m / 60);
  const rest = m % 60;
  if (hours >= 10 || rest === 0) return `${fmt(hours)} h`;
  return `${hours} h ${rest} min`;
}

const WEEKDAYS = ["Du", "Lu", "Ma", "Mi", "Jo", "Vi", "Sâ"];

/** Eticheta unei zile din grafic: „Mi 16”. */
export function chartDayLabel(day: string): { weekday: string; date: string } {
  const date = new Date(`${day}T12:00:00Z`);
  return { weekday: WEEKDAYS[date.getUTCDay()] ?? "", date: String(date.getUTCDate()) };
}

export function formatDay(day: string): string {
  return new Intl.DateTimeFormat("ro-RO", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
}

export function rankLine(rank: number | null): string | null {
  return rank ? `Locul ${fmt(rank)} pe server` : null;
}

export function profilePath(userId: string): string {
  return `/profil/${userId}`;
}

/** Cât de sus urcă fiecare bară (0–1); zilele cu ceva au măcar o bară mică. */
export function barHeights(values: readonly number[]): number[] {
  const max = Math.max(0, ...values);
  if (max <= 0) return values.map(() => 0);
  return values.map((value) => (value <= 0 ? 0 : Math.max(0.04, value / max)));
}

export const BADGE_GROUPS: ReadonlyArray<{ id: string; label: string }> = [
  { id: "all", label: "Toate" },
  { id: "nivel", label: "Niveluri" },
  { id: "mesaje", label: "Mesaje" },
  { id: "voice", label: "Voice" },
  { id: "zilnic", label: "Zi de zi" },
  { id: "regat", label: "Regat" },
  { id: "recorduri", label: "Recorduri" },
  { id: "secrete", label: "Secrete" },
];

/** Realizările de arătat: cele luate primele (cele mai noi întâi), apoi cele încă neluate, în ordinea lor. */
export function sortedBadges(badges: ProfileBadge[] | undefined, group = "all"): ProfileBadge[] {
  const list = (badges ?? []).filter((badge) => group === "all" || badge.group === group);
  const earned = list.filter((badge) => badge.earnedAt).sort((a, b) => Date.parse(b.earnedAt!) - Date.parse(a.earnedAt!));
  const locked = list.filter((badge) => !badge.earnedAt);
  return [...earned, ...locked];
}

export function earnedCount(badges: ProfileBadge[] | undefined): number {
  return (badges ?? []).filter((badge) => badge.earnedAt).length;
}
