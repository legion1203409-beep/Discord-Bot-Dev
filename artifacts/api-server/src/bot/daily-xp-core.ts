import { BRAND_HEX, brandColor } from "./brand";
/**
 * Daily XP: reguli pure (fără Discord, fără bază de date), ca să poată fi
 * testate direct. XP-ul propriu-zis se dă prin `awardActivityXp`, deci intră
 * în rangul de activitate, în nivel, în roluri și în clasamente.
 */

/** Serverul original; doar el primește un canal inițial pentru panou. */
export const DAILY_XP_ORIGINAL_GUILD_ID = "1382035307607883816";
export const DAILY_XP_ORIGINAL_CHANNEL_ID = "1382042144717410385";

export const DAILY_XP_CLAIM_BUTTON_ID = "daily_xp_claim";
export const DAILY_XP_TOP_BUTTON_ID = "daily_xp_top";
/** Butonul personal din răspunsul de la al N-lea mesaj: `daily_xp_me:<userId>`. */
export const DAILY_XP_ME_PREFIX = "daily_xp_me:";

export interface DailyXpConfig {
  enabled: boolean;
  channelId: string;
  baseXp: number;
  cooldownHours: number;
  streakEnabled: boolean;
  /** XP în plus pentru fiecare zi de streak după prima. */
  streakBonusXp: number;
  /** După câte zile bonusul nu mai crește; 0 = crește la nesfârșit. */
  streakMaxDays: number;
  title: string;
  description: string;
  color: string;
  /** Câte mesaje trebuie scrise în fereastra de 24 h ca recompensa să se deblocheze (0 = fără condiție). */
  messagesRequired: number;
  /** Anunț public la praguri de streak: la fiecare 7 zile până la 35 (culoarea focului se schimbă), apoi la 50, 100 și din 100 în 100. */
  announceStreaks: boolean;
  /** Unde apar anunțurile; gol = canalul anunțurilor de nivel nou (sau al panoului, dacă nu e setat). */
  announceChannelId: string;
  /** Mesajul permanent al panoului; îl ține botul, nu se editează din site. */
  messageId: string;
}

export const DAILY_XP_LIMITS = {
  baseXp: { min: 1, max: 1_000 },
  cooldownHours: { min: 1, max: 168 },
  streakBonusXp: { min: 0, max: 500 },
  streakMaxDays: { min: 0, max: 365 },
  messagesRequired: { min: 0, max: 1_000 },
  title: 256,
  description: 1_500,
} as const;

export const DEFAULT_DAILY_XP_CONFIG: DailyXpConfig = {
  enabled: false,
  channelId: "",
  baseXp: 50,
  cooldownHours: 24,
  streakEnabled: true,
  streakBonusXp: 10,
  streakMaxDays: 0,
  title: "Daily XP Reward",
  description: "Revendică-ți recompensa zilnică. Revino în fiecare zi ca să-ți crească streak-ul 🔥 și bonusul.",
  color: BRAND_HEX,
  messagesRequired: 50,
  announceStreaks: true,
  announceChannelId: "",
  messageId: "",
};

const snowflake = (value: unknown) => (typeof value === "string" && /^\d{5,25}$/.test(value.trim()) ? value.trim() : "");
const int = (value: unknown, fallback: number, { min, max }: { min: number; max: number }) =>
  typeof value === "number" && Number.isInteger(value) ? Math.min(max, Math.max(min, value)) : fallback;
const text = (value: unknown, fallback: string, max: number) =>
  typeof value === "string" && value.trim() ? value.trim().slice(0, max) : fallback;

/** Setările unui server. Fără setări salvate, serverul original pornește cu canalul lui. */
export function normalizeDailyXpConfig(value: unknown, guildId?: string): DailyXpConfig {
  const stored = value && typeof value === "object";
  const input = stored ? value as Record<string, unknown> : {};
  const d = DEFAULT_DAILY_XP_CONFIG;
  const channelId = stored
    ? snowflake(input.channelId)
    : guildId === DAILY_XP_ORIGINAL_GUILD_ID ? DAILY_XP_ORIGINAL_CHANNEL_ID : "";
  return {
    enabled: typeof input.enabled === "boolean" ? input.enabled : d.enabled,
    channelId,
    baseXp: int(input.baseXp, d.baseXp, DAILY_XP_LIMITS.baseXp),
    cooldownHours: int(input.cooldownHours, d.cooldownHours, DAILY_XP_LIMITS.cooldownHours),
    streakEnabled: typeof input.streakEnabled === "boolean" ? input.streakEnabled : d.streakEnabled,
    streakBonusXp: int(input.streakBonusXp, d.streakBonusXp, DAILY_XP_LIMITS.streakBonusXp),
    streakMaxDays: int(input.streakMaxDays, d.streakMaxDays, DAILY_XP_LIMITS.streakMaxDays),
    title: text(input.title, d.title, DAILY_XP_LIMITS.title),
    description: text(input.description, d.description, DAILY_XP_LIMITS.description),
    color: typeof input.color === "string" && /^#[0-9a-f]{6}$/i.test(input.color) ? brandColor(input.color) : d.color,
    messagesRequired: int(input.messagesRequired, d.messagesRequired, DAILY_XP_LIMITS.messagesRequired),
    announceStreaks: typeof input.announceStreaks === "boolean" ? input.announceStreaks : d.announceStreaks,
    announceChannelId: snowflake(input.announceChannelId),
    messageId: snowflake(input.messageId),
  };
}

/** XP-ul pentru o revendicare cu streak-ul dat (1 = prima zi). */
export function dailyXpReward(config: Pick<DailyXpConfig, "baseXp" | "streakEnabled" | "streakBonusXp" | "streakMaxDays">, streak: number): number {
  if (!config.streakEnabled) return config.baseXp;
  const days = Math.max(1, Math.floor(streak));
  const counted = (config.streakMaxDays > 0 ? Math.min(days, config.streakMaxDays) : days) - 1;
  // Fără limită de zile; plafonul doar ține numărul în coloana int a bazei de date.
  return Math.min(1_000_000, config.baseXp + counted * config.streakBonusXp);
}

const HOUR = 3_600_000;

/** Streak-ul continuă dacă revendicarea vine înainte să treacă încă o perioadă întreagă după ce s-a deschis. */
export function streakAlive(lastClaimAt: Date | null, cooldownHours: number, now: Date): boolean {
  return Boolean(lastClaimAt) && now.getTime() < lastClaimAt!.getTime() + 2 * cooldownHours * HOUR;
}

export interface DailyXpState {
  lastClaimAt: Date | null;
  streak: number;
}

export interface DailyXpStatus {
  canClaim: boolean;
  /** Când se poate revendica din nou (null dacă se poate acum). */
  nextAt: Date | null;
  /** Streak-ul care încă ține (0 dacă s-a pierdut sau nu există). */
  streak: number;
  /** Streak-ul și XP-ul de la următoarea revendicare. */
  nextStreak: number;
  nextReward: number;
  /** Până când trebuie revendicat ca streak-ul să nu se piardă (null fără streak activ). */
  streakEndsAt: Date | null;
}

export function dailyXpStatus(config: DailyXpConfig, state: DailyXpState | null, now: Date): DailyXpStatus {
  const last = state?.lastClaimAt ?? null;
  const openAt = last ? new Date(last.getTime() + config.cooldownHours * HOUR) : null;
  const canClaim = !openAt || openAt.getTime() <= now.getTime();
  const alive = streakAlive(last, config.cooldownHours, now);
  const streak = alive ? state!.streak : 0;
  const nextStreak = streak + 1;
  return {
    canClaim,
    nextAt: canClaim ? null : openAt,
    streak,
    nextStreak,
    nextReward: dailyXpReward(config, nextStreak),
    streakEndsAt: alive ? new Date(last!.getTime() + 2 * config.cooldownHours * HOUR) : null,
  };
}

/** „3 h 20 min”, „12 min”, „sub un minut”. */
export function formatDailyXpWait(ms: number): string {
  const minutes = Math.ceil(Math.max(0, ms) / 60_000);
  if (minutes < 1) return "sub un minut";
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `${rest} min`;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

/** Câte pătrățele de foc are cardul: zilele până la plafon, sau o săptămână când bonusul n-are limită. */
export function streakSlots(maxDays: number): number {
  return maxDays > 0 ? Math.min(10, maxDays) : 7;
}

/** Cât de mare e focul animat (0..1): crește cu streak-ul, la maxim după 35 de zile (sau la plafon). */
export function streakIntensity(streak: number, maxDays: number): number {
  const full = maxDays > 0 ? Math.min(maxDays, 35) : 35;
  // rădăcină: crește repede în prima săptămână, apoi mai încet
  return Math.sqrt(Math.max(0, Math.min(1, streak / full)));
}

/** Rândul de streak: 🔥 pentru zilele strânse, ⬛ pentru cele rămase. */
export function streakRow(streak: number, maxDays: number): string {
  const slots = streakSlots(maxDays);
  const lit = Math.min(slots, Math.max(0, streak));
  return "🔥".repeat(lit) + "⬛".repeat(slots - lit);
}

/** Bară de progres din caractere, pentru embed-uri. */
export function progressBar(progress: number, required: number, width = 12): string {
  const ratio = required > 0 ? Math.min(1, Math.max(0, progress / required)) : 1;
  const filled = Math.round(ratio * width);
  return "▰".repeat(filled) + "▱".repeat(width - filled);
}

/** Pragurile la care un streak se anunță public. */
export function isStreakMilestone(streak: number): boolean {
  return [7, 14, 21, 28, 35, 50].includes(streak) || (streak >= 100 && streak % 100 === 0);
}

/** „1 zi la rând”, „23 de zile la rând” (cu „de” de la 20 în sus, ca în română). */
export function streakDaysLabel(streak: number): string {
  if (streak <= 0) return "streak pierdut";
  if (streak === 1) return "1 zi la rând";
  const de = streak % 100 >= 20 || streak % 100 === 0 ? "de " : "";
  return `${streak} ${de}zile la rând`;
}

/**
 * Fereastra de 24 h (cooldown-ul) în care se numără mesajele pentru recompensă.
 * Începe când recompensa se redeschide (ultimul claim + cooldown) și se mută din
 * 24 în 24 de ore. null = încă în cooldown, mesajele nu se numără.
 * Fără niciun claim, ferestrele sunt zilele UTC.
 */
export function dailyXpWindowStart(lastClaimAt: Date | null, cooldownHours: number, now: Date): Date | null {
  const length = cooldownHours * HOUR;
  const anchor = lastClaimAt ? lastClaimAt.getTime() + length : 0;
  if (now.getTime() < anchor) return null;
  return new Date(anchor + Math.floor((now.getTime() - anchor) / length) * length);
}

/** „7 mesaje”, „50 de mesaje” (cu „de” de la 20 în sus). */
export function countWord(n: number, one: string, many: string): string {
  if (n === 1) return `1 ${one}`;
  return `${n} ${n % 100 >= 20 || (n >= 100 && n % 100 === 0) ? "de " : ""}${many}`;
}

/** Culoarea focului după zilele la rând; aceleași praguri ca în daily-xp/render.py. */
export const FIRE_TIERS = [
  { from: 35, name: "legendar", emoji: "⚪" },
  { from: 28, name: "smarald", emoji: "🟢" },
  { from: 21, name: "violet", emoji: "🟣" },
  { from: 14, name: "albastru", emoji: "🔵" },
  { from: 7, name: "auriu", emoji: "🟡" },
  { from: 0, name: "portocaliu", emoji: "🟠" },
] as const;

export function fireTier(days: number) {
  return FIRE_TIERS.find((tier) => days >= tier.from) ?? FIRE_TIERS[FIRE_TIERS.length - 1]!;
}

/** Ziua în care focul tocmai și-a schimbat culoarea: din 7 în 7 zile, până la 35. */
export const isFireTierStart = (days: number) => FIRE_TIERS.some((tier) => tier.from > 0 && tier.from === days);
