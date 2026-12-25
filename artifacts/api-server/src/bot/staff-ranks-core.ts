/**
 * Gradele staffului, fără Discord și fără bază de date: cine își ține gradul,
 * cine poate urca, cine ar coborî. Botul doar propune; aprobă un om.
 */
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
  mode: "any" | "all";
  announceChannelId?: string | null;
  /** Imaginea făcută automat (avatar, siglă, gradul nou) sub anunț. */
  announceImage?: boolean;
  promoteMessage?: string;
  demoteMessage?: string;
  ranks: StaffRank[];
};

/** `thanks` lipsește la propunerile salvate înainte de /multumesc. */
export type WeekStats = { messages: number; voiceMinutes: number; actions: number; thanks?: number };

export type Requirement = WeekStats;

export type StaffStanding = "ok" | "below" | "promote";

export type StaffProposalKind = "promote" | "demote";

export type StaffProposalDraft = {
  userId: string;
  kind: StaffProposalKind;
  /** ID-ul gradului de acum. */
  fromRank: string;
  /** ID-ul gradului nou; null = iese din staff. */
  toRank: string | null;
  stats: WeekStats;
  reason: string;
};

export function keepRequirement(rank: StaffRank): Requirement {
  return { messages: rank.keepMessages, voiceMinutes: rank.keepVoiceMinutes, actions: rank.keepActions };
}

export function promoteRequirement(rank: StaffRank): Requirement {
  return { messages: rank.promoteMessages, voiceMinutes: rank.promoteVoiceMinutes, actions: rank.promoteActions, thanks: rank.promoteThanks ?? 0 };
}

function parts(requirement: Requirement): Array<keyof Requirement> {
  return (["messages", "voiceMinutes", "actions", "thanks"] as const).filter((key) => (requirement[key] ?? 0) > 0);
}

/** Cere ceva cerința asta? (toate 0 = nu) */
export function hasRequirement(requirement: Requirement): boolean {
  return parts(requirement).length > 0;
}

/** Le îndeplinește? Fără nicio cerință: da. „any” = măcar una, „all” = toate. */
export function meets(stats: WeekStats, requirement: Requirement, mode: "any" | "all"): boolean {
  const keys = parts(requirement);
  if (!keys.length) return true;
  const ok = keys.map((key) => (stats[key] ?? 0) >= (requirement[key] ?? 0));
  return mode === "all" ? ok.every(Boolean) : ok.some(Boolean);
}

const fmt = (value: number) => value.toLocaleString("ro-RO");

export function voiceText(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  if (total < 60) return `${total} min`;
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

/** „100 de mesaje sau 3 h pe voice” */
export function requirementText(requirement: Requirement, mode: "any" | "all"): string {
  const pieces = parts(requirement).map((key) => {
    if (key === "messages") return `${fmt(requirement.messages)} ${requirement.messages === 1 ? "mesaj" : "mesaje"}`;
    if (key === "voiceMinutes") return `${voiceText(requirement.voiceMinutes)} pe voice`;
    if (key === "thanks") return `${fmt(requirement.thanks!)} ${requirement.thanks === 1 ? "mulțumire" : "mulțumiri"}`;
    return `${fmt(requirement.actions)} ${requirement.actions === 1 ? "acțiune de moderare" : "acțiuni de moderare"}`;
  });
  if (!pieces.length) return "nimic";
  if (pieces.length === 1) return pieces[0]!;
  const joiner = mode === "all" ? " și " : " sau ";
  return `${pieces.slice(0, -1).join(", ")}${joiner}${pieces[pieces.length - 1]}`;
}

export function statsText(stats: WeekStats): string {
  return `${fmt(stats.messages)} mesaje, ${voiceText(stats.voiceMinutes)} pe voice, ${fmt(stats.actions)} acțiuni${stats.thanks ? `, ${fmt(stats.thanks)} ${stats.thanks === 1 ? "mulțumire" : "mulțumiri"}` : ""}`;
}

/** Cel mai mare grad pe care îl are membrul, după roluri; -1 dacă n-are niciunul. */
export function rankIndexFor(ranks: readonly StaffRank[], roleIds: ReadonlySet<string> | readonly string[]): number {
  const owned = roleIds instanceof Set ? roleIds : new Set(roleIds);
  for (let index = ranks.length - 1; index >= 0; index -= 1) {
    if (owned.has(ranks[index]!.roleId)) return index;
  }
  return -1;
}

/** Unde stă un membru din staff săptămâna asta. */
export function standingFor(ranks: readonly StaffRank[], index: number, stats: WeekStats, mode: "any" | "all"): StaffStanding {
  const rank = ranks[index];
  if (!rank) return "ok";
  if (!meets(stats, keepRequirement(rank), mode)) return "below";
  const next = ranks[index + 1];
  if (next && hasRequirement(promoteRequirement(rank)) && meets(stats, promoteRequirement(rank), mode)) return "promote";
  return "ok";
}

/** Propunerile săptămânii: câte una de membru, urcare sau coborâre, cu motivul scris. */
export function proposeChanges(
  settings: Pick<StaffRanksSettings, "ranks" | "mode">,
  members: ReadonlyArray<{ userId: string; rankIndex: number; stats: WeekStats }>,
): StaffProposalDraft[] {
  const out: StaffProposalDraft[] = [];
  for (const member of members) {
    const rank = settings.ranks[member.rankIndex];
    if (!rank) continue;
    const standing = standingFor(settings.ranks, member.rankIndex, member.stats, settings.mode);
    if (standing === "below") {
      const lower = settings.ranks[member.rankIndex - 1] ?? null;
      out.push({
        userId: member.userId, kind: "demote", fromRank: rank.id, toRank: lower?.id ?? null, stats: member.stats,
        reason: `Pentru ${rank.name} trebuia: ${requirementText(keepRequirement(rank), settings.mode)}. A avut: ${statsText(member.stats)}.`,
      });
    } else if (standing === "promote") {
      const next = settings.ranks[member.rankIndex + 1]!;
      out.push({
        userId: member.userId, kind: "promote", fromRank: rank.id, toRank: next.id, stats: member.stats,
        reason: `Pentru ${next.name} trebuia: ${requirementText(promoteRequirement(rank), settings.mode)}. A avut: ${statsText(member.stats)}.`,
      });
    }
  }
  return out;
}

/** Ce roluri se pun și se scot când se aprobă o propunere. */
export function roleChanges(ranks: readonly StaffRank[], fromRank: string, toRank: string | null): { add: string | null; remove: string | null } {
  const from = ranks.find((rank) => rank.id === fromRank) ?? null;
  const to = toRank ? ranks.find((rank) => rank.id === toRank) ?? null : null;
  return { add: to?.roleId ?? null, remove: from && from.roleId !== to?.roleId ? from.roleId : null };
}

/** Cele 7 zile încheiate dinaintea unei zile, de la cea mai veche (ziua dată nu intră). */
export function previousWeekDays(today: string): string[] {
  const days: string[] = [];
  const base = new Date(`${today}T12:00:00Z`);
  for (let back = 7; back >= 1; back -= 1) {
    const date = new Date(base);
    date.setUTCDate(base.getUTCDate() - back);
    days.push(date.toISOString().slice(0, 10));
  }
  return days;
}

/** Luni de la ora 10, ora României, botul face verificarea săptămânii. */
export function isWeeklyCheckTime(at: Date): boolean {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Bucharest", weekday: "short", hour: "2-digit", hourCycle: "h23" }).formatToParts(at);
  const weekday = parts.find((part) => part.type === "weekday")?.value;
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? NaN);
  return weekday === "Mon" && hour >= 10;
}

/** Eticheta săptămânii verificate: prima și ultima zi. */
export function periodKey(days: readonly string[]): string {
  return `${days[0]}_${days[days.length - 1]}`;
}

/** „8 – 14 decembrie” */
export function periodLabel(key: string): string {
  const [first, last] = key.split("_");
  if (!first || !last) return key;
  const format = (day: string, withMonth: boolean) => new Intl.DateTimeFormat("ro-RO", { day: "numeric", ...(withMonth ? { month: "long" } : {}), timeZone: "UTC" })
    .format(new Date(`${day}T12:00:00Z`));
  const sameMonth = first.slice(0, 7) === last.slice(0, 7);
  return `${format(first, !sameMonth)} – ${format(last, true)}`;
}
