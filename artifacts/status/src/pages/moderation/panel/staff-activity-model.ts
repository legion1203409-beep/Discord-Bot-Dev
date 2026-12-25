/**
 * Pagina „Activitatea staffului” (/activitate-staff), fără React: scara de
 * grade, cerințele scrise pentru om și ce vine de la bot.
 */
export const STAFF_ACTIVITY_ROUTE = "/activitate-staff";
export const STAFF_ACTIVITY_SECTIONS = [{ key: "staffRanks", label: "Gradele staffului" }] as const;

export type StaffRank = {
  id: string;
  name: string;
  roleId: string;
  keepMessages: number;
  keepVoiceMinutes: number;
  keepActions: number;
  promoteMessages: number;
  promoteVoiceMinutes: number;
  promoteActions: number;
  promoteThanks?: number;
};

export type StaffRanksSettings = {
  enabled: boolean;
  reportChannelId: string | null;
  announceChannelId?: string | null;
  announceImage?: boolean;
  promoteMessage?: string;
  demoteMessage?: string;
  mode: "any" | "all";
  ranks: StaffRank[];
};

export type WeekStats = { messages: number; voiceMinutes: number; actions: number; thanks?: number };
export type Standing = "ok" | "below" | "promote";

export type LastSeen = { at: string | null; day: string | null };
export type StaffDetails = {
  presence: "online" | "idle" | "dnd" | "offline" | null;
  inVoice: string | null;
  joinedAt: string | null;
  lastActive: LastSeen & { kind: "message" | "voice" | "action" | null };
  lastMessage: LastSeen & { channelId: string | null; channelName: string | null; url: string | null };
  lastVoice: LastSeen;
  lastAction: { at: string; type: string } | null;
  today: WeekStats;
  previous: WeekStats;
  month: WeekStats & { activeDays: number };
  days: Array<{ day: string; messages: number; voiceMinutes: number }>;
};

export type ActivityRow = {
  userId: string; name: string; avatarUrl: string | null; rankId: string; rankIndex: number; stats: WeekStats; standing: Standing;
  details?: StaffDetails | null;
};

export type Proposal = {
  id: string; userId: string; name: string; kind: "promote" | "demote"; fromRank: string; toRank: string | null;
  period: string; stats: WeekStats; reason: string; status: "pending" | "approved" | "rejected" | "expired";
  createdAt: string; decidedBy: string | null; decidedAt: string | null;
};

export type StaffActivityData = { period: string | null; rows: ActivityRow[]; proposals: Proposal[] };

export const STANDING_LABEL: Record<Standing, string> = {
  ok: "Își ține gradul",
  below: "Sub cerințe",
  promote: "Poate urca",
};

const fmt = (value: number) => value.toLocaleString("ro-RO");

export function voiceText(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  if (total < 60) return `${total} min`;
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

/** „helper”, „moderator-sef”: ID-ul gradului din nume. */
export function rankIdFrom(name: string, taken: readonly string[]): string {
  const base = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "grad";
  let id = base;
  for (let n = 2; taken.includes(id); n += 1) id = `${base}-${n}`;
  return id;
}

export function newRank(name: string, roleId: string, taken: readonly string[]): StaffRank {
  return {
    id: rankIdFrom(name, taken), name, roleId,
    keepMessages: 50, keepVoiceMinutes: 120, keepActions: 0,
    promoteMessages: 0, promoteVoiceMinutes: 0, promoteActions: 0, promoteThanks: 0,
  };
}

/** Mută un grad în sus sau în jos în scară. */
export function moveRank(ranks: readonly StaffRank[], index: number, delta: -1 | 1): StaffRank[] {
  const target = index + delta;
  if (target < 0 || target >= ranks.length) return [...ranks];
  const next = [...ranks];
  [next[index], next[target]] = [next[target]!, next[index]!];
  return next;
}

export function requirementText(req: WeekStats, mode: "any" | "all"): string {
  const pieces: string[] = [];
  if (req.messages > 0) pieces.push(`${fmt(req.messages)} ${req.messages === 1 ? "mesaj" : "mesaje"}`);
  if (req.voiceMinutes > 0) pieces.push(`${voiceText(req.voiceMinutes)} pe voice`);
  if (req.actions > 0) pieces.push(`${fmt(req.actions)} ${req.actions === 1 ? "acțiune" : "acțiuni"} de moderare`);
  if (req.thanks) pieces.push(`${fmt(req.thanks)} ${req.thanks === 1 ? "mulțumire" : "mulțumiri"}`);
  if (!pieces.length) return "nicio cerință";
  if (pieces.length === 1) return pieces[0]!;
  return `${pieces.slice(0, -1).join(", ")}${mode === "all" ? " și " : " sau "}${pieces[pieces.length - 1]}`;
}

export function keepOf(rank: StaffRank): WeekStats {
  return { messages: rank.keepMessages, voiceMinutes: rank.keepVoiceMinutes, actions: rank.keepActions };
}

export function promoteOf(rank: StaffRank): WeekStats {
  return { messages: rank.promoteMessages, voiceMinutes: rank.promoteVoiceMinutes, actions: rank.promoteActions, thanks: rank.promoteThanks ?? 0 };
}

/** Cât din cerința de păstrare are (0–1), pe cea mai bună dintre cifre („sau”) sau pe cea mai slabă („și”). */
export function keepProgress(stats: WeekStats, rank: StaffRank | undefined, mode: "any" | "all"): number {
  if (!rank) return 1;
  const req = keepOf(rank);
  const ratios = (Object.keys(req) as Array<keyof WeekStats>).filter((key) => (req[key] ?? 0) > 0).map((key) => Math.min(1, (stats[key] ?? 0) / req[key]!));
  if (!ratios.length) return 1;
  return mode === "all" ? Math.min(...ratios) : Math.max(...ratios);
}

/** Ce nu e în regulă în scară (gol = totul bine). */
export function staffRanksProblem(settings: StaffRanksSettings | undefined): string {
  if (!settings) return "";
  const roles = new Set<string>();
  for (const rank of settings.ranks ?? []) {
    if (!rank.name.trim()) return "Fiecare grad are nevoie de un nume.";
    if (!/^\d{5,25}$/.test(rank.roleId)) return `Alege rolul pentru gradul „${rank.name}”.`;
    if (roles.has(rank.roleId)) return `Rolul de la „${rank.name}” e folosit și la alt grad.`;
    roles.add(rank.roleId);
  }
  if (settings.enabled && !(settings.ranks ?? []).length) return "Adaugă măcar un grad ca să pornești verificarea.";
  return "";
}

export function staffSummary(settings: StaffRanksSettings | undefined): string {
  if (!settings?.enabled) return "Oprită. Botul nu verifică staffului.";
  const count = settings.ranks?.length ?? 0;
  return `Pornită: ${count} ${count === 1 ? "grad" : "grade"}, verificare în fiecare luni la 10. ${settings.reportChannelId ? "Propunerile vin și în Discord, cu butoane." : "Propunerile le vezi aici."}`;
}

/** „7 – 13 decembrie” */
export function periodLabel(key: string | null): string {
  if (!key) return "";
  const [first, last] = key.split("_");
  if (!first || !last) return key;
  const format = (day: string, withMonth: boolean) => new Intl.DateTimeFormat("ro-RO", { day: "numeric", ...(withMonth ? { month: "long" } : {}), timeZone: "UTC" })
    .format(new Date(`${day}T12:00:00Z`));
  return `${format(first, first.slice(0, 7) !== last.slice(0, 7))} – ${format(last, true)}`;
}

const ZONE = "Europe/Bucharest";
const dayKey = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
const count = (value: number, one: string, many: string) => (value === 1 ? one : `${value % 100 >= 20 || (value > 0 && value % 100 === 0) ? `${value} de` : value} ${many}`);

/** „acum 5 minute”, „ieri”, „acum 3 zile”; „niciodată” dacă nu știm nimic. */
export function agoText(seen: LastSeen, now = new Date()): string {
  if (seen.at) {
    const minutes = Math.max(0, Math.floor((now.getTime() - new Date(seen.at).getTime()) / 60_000));
    if (minutes < 2) return "chiar acum";
    if (minutes < 60) return `acum ${count(minutes, "un minut", "minute")}`;
    if (minutes < 24 * 60) return `acum ${count(Math.floor(minutes / 60), "o oră", "ore")}`;
  }
  const day = seen.at ? dayKey(new Date(seen.at)) : seen.day;
  if (!day) return "niciodată";
  const days = Math.max(0, Math.round((Date.parse(`${dayKey(now)}T12:00:00Z`) - Date.parse(`${day}T12:00:00Z`)) / 86_400_000));
  if (days === 0) return "azi";
  if (days === 1) return "ieri";
  return `acum ${count(days, "o zi", "zile")}`;
}

/** „24 decembrie 2026, 21:40” sau doar ziua, când ora nu se știe. */
export function whenText(seen: LastSeen): string {
  const date = { day: "numeric", month: "long", year: "numeric" } as const;
  if (seen.at) return new Intl.DateTimeFormat("ro-RO", { ...date, hour: "2-digit", minute: "2-digit", timeZone: ZONE }).format(new Date(seen.at));
  if (seen.day) return new Intl.DateTimeFormat("ro-RO", { ...date, timeZone: "UTC" }).format(new Date(`${seen.day}T12:00:00Z`));
  return "";
}

const ACTIONS: Record<string, string> = {
  warn: "avertisment", mute: "timeout", kick: "kick", ban: "ban", unmute: "timeout ridicat", unban: "ban ridicat",
  purge: "curățare de mesaje", nick: "poreclă schimbată", role: "rol dat",
};
export const actionText = (type: string) => ACTIONS[type] ?? type;

export type PromotionPart = { key: keyof WeekStats; have: number; need: number; missing: string };
export type Promotion = { row: ActivityRow; next: StaffRank; ready: boolean; blocked: boolean; progress: number; parts: PromotionPart[] };

/** Cine poate urca: întâi cei gata, apoi cei mai aproape. Fără cei de pe ultimul grad și fără gradele fără cerință. */
export function promotions(rows: readonly ActivityRow[], settings: StaffRanksSettings): Promotion[] {
  const out: Promotion[] = [];
  for (const row of rows) {
    const index = settings.ranks.findIndex((rank) => rank.id === row.rankId);
    const rank = settings.ranks[index];
    const next = settings.ranks[index + 1];
    if (!rank || !next) continue;
    const need = promoteOf(rank);
    const parts = (Object.keys(need) as Array<keyof WeekStats>).filter((key) => (need[key] ?? 0) > 0).map((key) => {
      const wanted = need[key]!;
      const have = row.stats[key] ?? 0;
      const gap = Math.max(0, wanted - have);
      return { key, have, need: wanted, missing: gap ? requirementText({ messages: 0, voiceMinutes: 0, actions: 0, [key]: gap }, "any") : "" };
    });
    if (!parts.length) continue;
    const ratios = parts.map((part) => Math.min(1, part.have / part.need));
    // Botul decide cine e gata (standing); aici doar explicăm.
    const ready = row.standing === "promote";
    const progress = settings.mode === "all" ? ratios.reduce((sum, value) => sum + value, 0) / ratios.length : Math.max(...ratios);
    out.push({ row, next, ready, blocked: row.standing === "below", progress: ready ? 1 : progress, parts });
  }
  return out.sort((a, b) => Number(b.ready) - Number(a.ready) || b.progress - a.progress);
}

/** „Mai trebuie 40 mesaje sau 1 h pe voice” */
export function missingText(item: Promotion, mode: "any" | "all"): string {
  const missing = item.parts.map((part) => part.missing).filter(Boolean);
  if (item.ready || !missing.length) return "";
  return `Mai trebuie ${missing.join(mode === "all" ? " și " : " sau ")}`;
}

/** Diferența față de săptămâna dinainte: „+40”, „−12”, „la fel”. */
export function deltaText(now: number, before: number, format: (value: number) => string = fmt): string {
  if (now === before) return "la fel";
  return `${now > before ? "+" : "−"}${format(Math.abs(now - before))}`;
}

/** Texte gata făcute pentru anunț; primul e cel implicit al botului. */
export const PROMOTE_TEXTS = [
  "👑 **Regatul are un nou {grad}!**\n\n{membru}, munca ta n-a trecut neobservată. De azi lași în urmă gradul de **{gradVechi}** și porți rangul de **{grad}**.\n\nFelicitări și mult spor! 🔥",
  "⚔️ **Avansare în grad!**\n\n{membru} trece de la **{gradVechi}** la **{grad}**. Activitatea și implicarea se văd, iar regatul îți mulțumește.\n\nLăsați-i o felicitare! 🎉",
  "🔥 Flacăra lui {membru} arde mai tare!\n\n**{gradVechi}** ➜ **{grad}**\n\nAi meritat fiecare treaptă. Ține-o tot așa! 👑",
] as const;
export const DEMOTE_TEXTS = [
  "📜 **Schimbare în staff**\n\n{membru} trece de la **{gradVechi}** la **{grad}**, fiindcă activitatea din ultima săptămână a fost sub cerințe.\n\nÎți mulțumim pentru ce ai făcut până acum. Drumul înapoi rămâne deschis! 🔥",
  "🕯️ {membru}, flacăra s-a mai domolit săptămâna asta.\n\n**{gradVechi}** ➜ **{grad}**\n\nNu e un rămas-bun: când revii la activitate, poți urca din nou.",
  "⬇️ **Actualizare de grad**\n\n{membru}: **{gradVechi}** ➜ **{grad}**\nMotiv: cerințele săptămânii nu au fost îndeplinite.\n\nMulțumim pentru timpul dedicat regatului.",
] as const;

/** Următorul text din listă; dacă omul are textul lui, începe cu primul. */
export function nextText(texts: readonly string[], current: string): string {
  return texts[(texts.indexOf(current.trim()) + 1) % texts.length]!;
}
