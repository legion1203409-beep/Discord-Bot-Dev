/** Partea fără bază de date din „Profilul meu”: tipurile și rolurile afișate. */
export type ProfileRole = { id: string; name: string; color: string | null };

export type ChatDay = { day: string; messages: number; minutes: number };

export type ChatActivity = {
  messages: number;
  voiceMinutes: number;
  messages7: number;
  voice7: number;
  messagesToday: number;
  voiceToday: number;
  messageRank: number | null;
  voiceRank: number | null;
  activeDays: number;
  bestDay: ChatDay | null;
  since: string | null;
  /** Ultimele 14 zile, inclusiv azi, cu zero pe zilele fără nimic. */
  days: ChatDay[];
};

export type MemberProfileView = {
  /** True pe profilul tău; false când te uiți la altcineva. */
  self: boolean;
  user: { id: string; name: string; username: string; avatar: string | null };
  guild: { id: string; name: string | null; icon: string | null };
  member: {
    inGuild: boolean;
    displayName: string;
    joinedAt: string | null;
    boostingSince: string | null;
    roles: ProfileRole[];
  };
  activity: {
    level: number;
    maxLevel: boolean;
    totalXp: number;
    progressXp: number;
    requiredXp: number;
    monthlyXp: number;
    monthlyPlace: number | null;
  };
  /** canClaim și nextAt doar pe profilul tău (null la alții). */
  daily: { streak: number; bestStreak: number; canClaim: boolean | null; nextAt: string | null };
  invites: { verified: number };
  /** Cine a mulțumit și de ce se vede doar pe profilul tău. */
  thanks: { total: number; latest: Array<{ from: string; reason: string | null; at: string }> };
  /** Pe profilul altora, doar ideile acceptate. */
  suggestions: { total: number; items: Array<{ id: number; body: string; status: "open" | "accepted" | "rejected"; up: number; down: number; at: string; url: string | null }> };
  chat: ChatActivity;
  /** Toate realizările, în ordinea lor; `earnedAt` e null la cele încă neluate. */
  badges: ProfileBadge[];
};

export type ProfileBadge = {
  id: string; name: string; emoji: string; description: string; group: string; earnedAt: string | null;
  /** Poza: cale pe site sau link https. */
  image: string;
  tier: number;
  /** Realizare secretă; neluată, are doar indiciul. */
  secret?: boolean;
};

export type ProfileListEntry = { id: string; name: string; username: string; avatar: string | null; monthlyXp?: number };

export type GuildMemberSnapshot = {
  guildName: string | null;
  guildIcon: string | null;
  inGuild: boolean;
  isBot?: boolean;
  username?: string | null;
  avatar?: string | null;
  displayName: string | null;
  joinedAt: Date | null;
  boostingSince: Date | null;
  roles: Array<{ id: string; name: string; color: number; position: number }>;
};

const MAX_ROLES = 24;

function hexColor(color: number): string | null {
  return color > 0 ? `#${color.toString(16).padStart(6, "0")}` : null;
}
/** Rolurile vizibile, de la cel mai înalt la cel mai mic, fără @everyone. */
export function profileRoles(guildId: string, roles: GuildMemberSnapshot["roles"]): ProfileRole[] {
  return roles
    .filter((role) => role.id !== guildId && role.name.trim())
    .sort((a, b) => b.position - a.position)
    .slice(0, MAX_ROLES)
    .map((role) => ({ id: role.id, name: role.name.slice(0, 80), color: hexColor(role.color) }));
}
export const CHAT_WINDOW_DAYS = 14;

function shiftDay(day: string, amount: number): string {
  const date = new Date(`${day}T12:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

/** Din rândurile pe zile (mesaje și minute pe voice) face totalurile de pe profil. */
export function summarizeChatActivity(
  rows: ReadonlyArray<{ day: string; messages: number; minutes: number }>,
  today: string,
  ranks: { messageRank: number | null; voiceRank: number | null } = { messageRank: null, voiceRank: null },
): ChatActivity {
  const byDay = new Map<string, ChatDay>();
  for (const row of rows) {
    const prev = byDay.get(row.day) ?? { day: row.day, messages: 0, minutes: 0 };
    byDay.set(row.day, { day: row.day, messages: prev.messages + Math.max(0, row.messages), minutes: prev.minutes + Math.max(0, row.minutes) });
  }
  const all = [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
  const weekStart = shiftDay(today, -6);
  let messages = 0, voiceMinutes = 0, messages7 = 0, voice7 = 0;
  let bestDay: ChatDay | null = null;
  for (const entry of all) {
    messages += entry.messages;
    voiceMinutes += entry.minutes;
    if (entry.day >= weekStart && entry.day <= today) { messages7 += entry.messages; voice7 += entry.minutes; }
    if (entry.messages > 0 && (!bestDay || entry.messages > bestDay.messages)) bestDay = entry;
  }
  const days: ChatDay[] = [];
  for (let offset = CHAT_WINDOW_DAYS - 1; offset >= 0; offset -= 1) {
    const day = shiftDay(today, -offset);
    days.push(byDay.get(day) ?? { day, messages: 0, minutes: 0 });
  }
  const todayRow = byDay.get(today);
  return {
    messages, voiceMinutes, messages7, voice7,
    messagesToday: todayRow?.messages ?? 0,
    voiceToday: todayRow?.minutes ?? 0,
    messageRank: messages > 0 ? ranks.messageRank : null,
    voiceRank: voiceMinutes > 0 ? ranks.voiceRank : null,
    activeDays: all.length,
    bestDay,
    since: all[0]?.day ?? null,
    days,
  };
}
