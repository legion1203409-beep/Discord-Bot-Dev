/**
 * Realizările din Regatul Cenușii: ce poate câștiga un membru și când.
 * Partea asta nu atinge baza de date și nu știe de Discord, ca să poată fi
 * verificată singură. Rolurile se leagă de realizări din panou.
 */
export type AchievementGroup = "nivel" | "mesaje" | "voice" | "zilnic" | "regat" | "recorduri" | "secrete";

export type AchievementMetric =
  | "level" | "messages" | "voiceMinutes" | "streak" | "invites" | "days" | "boost" | "monthlyPlace"
  | "activeDays" | "bestDayMessages" | "bestDayVoice"
  /** Se ia la un moment anume (ora sau ziua unui mesaj), nu din cifre. */
  | "event";

export type Achievement = {
  id: string;
  name: string;
  emoji: string;
  /** Ce trebuie făcut, scris pentru membru. */
  description: string;
  group: AchievementGroup;
  metric: AchievementMetric;
  /** Pragul de atins; la „monthlyPlace” e locul maxim, la „boost” și „event” e 1. */
  goal: number;
  /** Ascunsă până o ia cineva: numele și ce trebuie făcut nu se văd. */
  secret?: boolean;
  /** Ce vede membrul despre o realizare secretă încă neluată. */
  hint?: string;
};

export const ACHIEVEMENT_GROUP_LABELS: Record<AchievementGroup, string> = {
  nivel: "Niveluri",
  mesaje: "Mesaje",
  voice: "Pe voice",
  zilnic: "Zi de zi",
  regat: "Regat",
  recorduri: "Recorduri",
  secrete: "Secrete",
};

export const ACHIEVEMENTS: readonly Achievement[] = [
  { id: "nivel_5", name: "Ucenic", emoji: "🗡️", description: "Ajungi la nivelul 5.", group: "nivel", metric: "level", goal: 5 },
  { id: "nivel_10", name: "Călit în cenușă", emoji: "⚔️", description: "Ajungi la nivelul 10.", group: "nivel", metric: "level", goal: 10 },
  { id: "nivel_15", name: "Oțelit", emoji: "🔱", description: "Ajungi la nivelul 15.", group: "nivel", metric: "level", goal: 15 },
  { id: "nivel_25", name: "Străjer", emoji: "🛡️", description: "Ajungi la nivelul 25.", group: "nivel", metric: "level", goal: 25 },
  { id: "nivel_40", name: "Mână de fier", emoji: "🪓", description: "Ajungi la nivelul 40.", group: "nivel", metric: "level", goal: 40 },
  { id: "nivel_50", name: "Cavaler al Cenușii", emoji: "🔥", description: "Ajungi la nivelul 50.", group: "nivel", metric: "level", goal: 50 },
  { id: "nivel_75", name: "Stăpân al Cenușii", emoji: "🌋", description: "Ajungi la nivelul 75.", group: "nivel", metric: "level", goal: 75 },
  { id: "nivel_100", name: "Legenda Cenușii", emoji: "👑", description: "Ajungi la nivelul 100.", group: "nivel", metric: "level", goal: 100 },

  { id: "mesaje_10", name: "Primul cuvânt", emoji: "🗨️", description: "Trimiți 10 mesaje.", group: "mesaje", metric: "messages", goal: 10 },
  { id: "mesaje_100", name: "Glas în tavernă", emoji: "💬", description: "Trimiți 100 de mesaje.", group: "mesaje", metric: "messages", goal: 100 },
  { id: "mesaje_500", name: "Gură de foc", emoji: "🗯️", description: "Trimiți 500 de mesaje.", group: "mesaje", metric: "messages", goal: 500 },
  { id: "mesaje_1000", name: "Vocea regatului", emoji: "📣", description: "Trimiți 1.000 de mesaje.", group: "mesaje", metric: "messages", goal: 1_000 },
  { id: "mesaje_5000", name: "Povestitorul", emoji: "📖", description: "Trimiți 5.000 de mesaje.", group: "mesaje", metric: "messages", goal: 5_000 },
  { id: "mesaje_10000", name: "Cronicar", emoji: "📜", description: "Trimiți 10.000 de mesaje.", group: "mesaje", metric: "messages", goal: 10_000 },
  { id: "mesaje_25000", name: "Glas fără sfârșit", emoji: "🔔", description: "Trimiți 25.000 de mesaje.", group: "mesaje", metric: "messages", goal: 25_000 },

  { id: "voice_60", name: "Ascultătorul", emoji: "🎧", description: "Stai o oră pe voice.", group: "voice", metric: "voiceMinutes", goal: 60 },
  { id: "voice_300", name: "Glas în sală", emoji: "🔊", description: "Stai 5 ore pe voice.", group: "voice", metric: "voiceMinutes", goal: 300 },
  { id: "voice_600", name: "Străjer de noapte", emoji: "🌙", description: "Stai 10 ore pe voice.", group: "voice", metric: "voiceMinutes", goal: 600 },
  { id: "voice_1800", name: "Veghetorul", emoji: "🕯️", description: "Stai 30 de ore pe voice.", group: "voice", metric: "voiceMinutes", goal: 1_800 },
  { id: "voice_6000", name: "Stâlpul sălii", emoji: "🏛️", description: "Stai 100 de ore pe voice.", group: "voice", metric: "voiceMinutes", goal: 6_000 },
  { id: "voice_30000", name: "Duhul sălii", emoji: "👁️", description: "Stai 500 de ore pe voice.", group: "voice", metric: "voiceMinutes", goal: 30_000 },

  { id: "streak_3", name: "Scânteia", emoji: "✨", description: "Iei XP-ul zilnic 3 zile la rând.", group: "zilnic", metric: "streak", goal: 3 },
  { id: "streak_7", name: "Flacără ținută", emoji: "🔥", description: "Iei XP-ul zilnic 7 zile la rând.", group: "zilnic", metric: "streak", goal: 7 },
  { id: "streak_14", name: "Două săptămâni de jar", emoji: "🪵", description: "Iei XP-ul zilnic 14 zile la rând.", group: "zilnic", metric: "streak", goal: 14 },
  { id: "streak_30", name: "Foc nestins", emoji: "🕯️", description: "Iei XP-ul zilnic 30 de zile la rând.", group: "zilnic", metric: "streak", goal: 30 },
  { id: "streak_100", name: "Jar veșnic", emoji: "☄️", description: "Iei XP-ul zilnic 100 de zile la rând.", group: "zilnic", metric: "streak", goal: 100 },

  { id: "activ_30", name: "Statornic", emoji: "📆", description: "Ești activ 30 de zile pe server.", group: "zilnic", metric: "activeDays", goal: 30 },
  { id: "activ_100", name: "Mereu aici", emoji: "🗓️", description: "Ești activ 100 de zile pe server.", group: "zilnic", metric: "activeDays", goal: 100 },
  { id: "activ_365", name: "Nelipsitul", emoji: "⏳", description: "Ești activ 365 de zile pe server.", group: "zilnic", metric: "activeDays", goal: 365 },

  { id: "invitatii_1", name: "Chemătorul", emoji: "🔗", description: "Aduci primul membru verificat.", group: "regat", metric: "invites", goal: 1 },
  { id: "invitatii_5", name: "Vestitorul", emoji: "📨", description: "Aduci 5 membri verificați.", group: "regat", metric: "invites", goal: 5 },
  { id: "invitatii_10", name: "Mâna dreaptă", emoji: "🤝", description: "Aduci 10 membri verificați.", group: "regat", metric: "invites", goal: 10 },
  { id: "invitatii_25", name: "Chemarea regatului", emoji: "📯", description: "Aduci 25 de membri verificați.", group: "regat", metric: "invites", goal: 25 },
  { id: "zile_30", name: "O lună în regat", emoji: "🌑", description: "Împlinești o lună pe server.", group: "regat", metric: "days", goal: 30 },
  { id: "zile_180", name: "Jumătate de an", emoji: "🌘", description: "Împlinești șase luni pe server.", group: "regat", metric: "days", goal: 180 },
  { id: "zile_365", name: "Veteran", emoji: "🏰", description: "Împlinești un an pe server.", group: "regat", metric: "days", goal: 365 },
  { id: "zile_730", name: "Piatră de temelie", emoji: "🗿", description: "Împlinești doi ani pe server.", group: "regat", metric: "days", goal: 730 },
  { id: "boost", name: "Susținătorul", emoji: "💜", description: "Dai boost serverului.", group: "regat", metric: "boost", goal: 1 },
  { id: "podium", name: "Pe podium", emoji: "🏆", description: "Intri în primii 3 ai lunii.", group: "regat", metric: "monthlyPlace", goal: 3 },
  { id: "podium_1", name: "Regele lunii", emoji: "👑", description: "Ieși pe locul 1 al lunii.", group: "regat", metric: "monthlyPlace", goal: 1 },

  { id: "zi_100_mesaje", name: "Zi cu foc", emoji: "💥", description: "Trimiți 100 de mesaje într-o singură zi.", group: "recorduri", metric: "bestDayMessages", goal: 100 },
  { id: "zi_300_mesaje", name: "Furtună de vorbe", emoji: "🌪️", description: "Trimiți 300 de mesaje într-o singură zi.", group: "recorduri", metric: "bestDayMessages", goal: 300 },
  { id: "zi_3h_voice", name: "Seară lungă", emoji: "🌆", description: "Stai 3 ore pe voice într-o singură zi.", group: "recorduri", metric: "bestDayVoice", goal: 180 },
  { id: "zi_8h_voice", name: "Noapte albă", emoji: "🌃", description: "Stai 8 ore pe voice într-o singură zi.", group: "recorduri", metric: "bestDayVoice", goal: 480 },

  // Secretele: stau la urmă, ca lanțurile de mai sus să rămână crescătoare.
  { id: "secret_bufnita", name: "Bufnița", emoji: "🦉", description: "Ai scris pe server între 3 și 4 noaptea.", group: "secrete", metric: "event", goal: 1, secret: true, hint: "Unii nu dorm niciodată." },
  { id: "secret_zori", name: "Primul cocoș", emoji: "🐓", description: "Ai scris pe server între 5 și 6 dimineața.", group: "secrete", metric: "event", goal: 1, secret: true, hint: "Cine se trezește devreme…" },
  { id: "secret_an_nou", name: "Primele artificii", emoji: "🎆", description: "Ai scris pe server în prima oră a anului nou.", group: "secrete", metric: "event", goal: 1, secret: true, hint: "O singură oră pe an." },
  { id: "secret_craciun", name: "Colindătorul", emoji: "🎄", description: "Ai scris pe server în ziua de Crăciun.", group: "secrete", metric: "event", goal: 1, secret: true, hint: "O zi cu colinde." },
  { id: "secret_halloween", name: "Dovleacul", emoji: "🎃", description: "Ai scris pe server de Halloween.", group: "secrete", metric: "event", goal: 1, secret: true, hint: "O noapte cu dovleci." },
  { id: "secret_ziua_regatului", name: "Ziua regatului", emoji: "🎂", description: "Ai scris pe server în ziua în care a fost creat.", group: "secrete", metric: "event", goal: 1, secret: true, hint: "Și regatul are o zi a lui." },
  { id: "secret_maraton", name: "Maratonul", emoji: "🎙️", description: "Ai stat 12 ore pe voice într-o singură zi.", group: "secrete", metric: "bestDayVoice", goal: 720, secret: true, hint: "O zi întreagă cu căștile pe urechi." },
  { id: "secret_potop", name: "Potopul", emoji: "⛈️", description: "Ai trimis 500 de mesaje într-o singură zi.", group: "secrete", metric: "bestDayMessages", goal: 500, secret: true, hint: "Degetele nu se mai opresc." },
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
  /** Zile în care a scris sau a stat pe voice. */
  activeDays: number;
  /** Cele mai multe mesaje într-o zi. */
  bestDayMessages: number;
  /** Cele mai multe minute pe voice într-o zi. */
  bestDayVoice: number;
};

export const EMPTY_STATS: AchievementStats = {
  level: 0, messages: 0, voiceMinutes: 0, streak: 0, invites: 0, days: 0, boosting: false, monthlyPlace: null,
  activeDays: 0, bestDayMessages: 0, bestDayVoice: 0,
};

/** Cât are din ce îi trebuie, și dacă a luat-o. */
export function achievementProgress(achievement: Achievement, stats: AchievementStats): { value: number; goal: number; earned: boolean } {
  const goal = achievement.goal;
  if (achievement.metric === "boost") {
    return { value: stats.boosting ? 1 : 0, goal: 1, earned: stats.boosting };
  }
  if (achievement.metric === "event") {
    return { value: 0, goal: 1, earned: false };
  }
  if (achievement.metric === "monthlyPlace") {
    const place = stats.monthlyPlace;
    return { value: place && place <= goal ? 1 : 0, goal: 1, earned: Boolean(place && place <= goal) };
  }
  const value = Math.max(0, Math.floor(stats[achievement.metric as Exclude<AchievementMetric, "event" | "boost" | "monthlyPlace">]));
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
    if (achievement.secret) continue;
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

/** Bara de progres din mesaje: ▰▰▰▱▱ */
export function progressBar(done: number, total: number, width = 10): string {
  if (total <= 0) return "";
  const filled = Math.max(0, Math.min(width, Math.round((done / total) * width)));
  return `${"▰".repeat(filled)}${"▱".repeat(width - filled)}`;
}

const fmtNumber = (value: number) => value.toLocaleString("ro-RO");

/** „420 din 1.000” sau numele, pentru ce urmează după realizările luate. */
export function nextLine(stats: AchievementStats): string | null {
  const next = nextAchievement(stats);
  if (!next) return null;
  const amount = next.goal > 1 ? ` · ${fmtNumber(Math.min(next.value, next.goal))} din ${fmtNumber(next.goal)}` : "";
  return `${next.achievement.emoji} **${next.achievement.name}**${amount}\n${next.achievement.description}`;
}

/** Cât de rară e o realizare, după câți membri o au. */
export function rarityLine(holders: number): string {
  if (holders <= 1) return "Primul din regat care o are!";
  if (holders <= 5) return `Doar ${holders} membri o au.`;
  return `${fmtNumber(holders)} membri o au.`;
}

export type AnnouncementInput = {
  memberId: string;
  memberName: string;
  guildName: string;
  fresh: readonly Achievement[];
  /** Toate realizările pe care le are acum, inclusiv cele noi. */
  totalEarned: number;
  stats: AchievementStats;
  /** Rolurile legate de realizările noi. */
  roles: Record<string, string | undefined>;
  /** Câți membri au fiecare realizare nouă (cu el cu tot). */
  holders: ReadonlyMap<string, number>;
  /** Pentru mesajul privat: „ai câștigat” în loc de „a câștigat”. */
  direct?: boolean;
};

export type AnnouncementContent = {
  author: string;
  title: string;
  description: string;
  fields: Array<{ name: string; value: string; inline: boolean }>;
  footer: string;
};

const MAX_LISTED = 6;

/** Textul anunțului, fără Discord: titlu, descriere, câmpuri și subsol. */
export function announcementContent(input: AnnouncementInput): AnnouncementContent {
  const { fresh, stats } = input;
  const single = fresh.length === 1 ? fresh[0]! : null;
  const who = input.direct ? (single?.secret ? "Ai descoperit" : "Ai câștigat") : `${input.memberName} ${single?.secret ? "a descoperit" : "a câștigat"}`;
  const author = single ? `${who} ${single.secret ? "o realizare secretă" : "o realizare"}` : `${who} ${fresh.length} realizări`;

  let title: string;
  let description: string;
  if (single) {
    title = single.secret ? `🔓 ${single.emoji}  ${single.name}` : `${single.emoji}  ${single.name}`;
    description = [
      `> ${single.description}`,
      ...(single.secret ? ["", "*Era o realizare secretă: nimeni nu știa ce trebuie făcut.*"] : []),
      "",
      input.direct ? `Felicitări! ${rarityLine(input.holders.get(single.id) ?? 1)}` : `Felicitări, <@${input.memberId}>! ${rarityLine(input.holders.get(single.id) ?? 1)}`,
    ].join("\n");
  } else {
    title = "🏆  Realizări noi în regat";
    const listed = fresh.slice(0, MAX_LISTED).map((item) => `${item.emoji} **${item.name}** — ${item.description}`);
    const more = fresh.length > MAX_LISTED ? [`…și încă ${fresh.length - MAX_LISTED}. Le vezi pe toate cu \`/realizari\`.`] : [];
    description = [
      ...(input.direct ? [] : [`Felicitări, <@${input.memberId}>!`, ""]),
      ...listed,
      ...more,
    ].join("\n");
  }

  const fields: AnnouncementContent["fields"] = [];
  const roleIds = [...new Set(fresh.map((item) => input.roles[item.id]).filter((id): id is string => Boolean(id && /^\d{5,25}$/.test(id))))];
  if (roleIds.length) {
    fields.push({ name: roleIds.length > 1 ? "🎭 Roluri primite" : "🎭 Rol primit", value: roleIds.map((id) => `<@&${id}>`).join(" "), inline: true });
  }
  const headline = headlineAchievement(fresh);
  if (headline) {
    fields.push({ name: "💠 Treapta", value: `${TIER_LABELS[achievementTier(headline.id)]}${fresh.length > 1 ? ` · ${headline.name}` : ""}`, inline: true });
  }
  fields.push({
    name: "📊 Colecția",
    value: `${progressBar(input.totalEarned, ACHIEVEMENTS.length)}\n**${fmtNumber(input.totalEarned)}** din ${ACHIEVEMENTS.length}`,
    inline: true,
  });
  const next = nextLine(stats);
  fields.push({ name: "➡️ Urmează", value: next ?? "Le are pe toate. Legendă a Cenușii.", inline: false });

  return { author, title, description: description.slice(0, 4_000), fields, footer: `${input.guildName} · /realizari ca să le vezi pe toate` };
}

/** Treptele insignelor, de la bronz la legendar. Insigna arată tot mai bogat pe treaptă. */
export type AchievementTier = 1 | 2 | 3 | 4 | 5 | 6;
export const TIER_LABELS: Record<AchievementTier, string> = { 1: "Bronz", 2: "Argint", 3: "Aur", 4: "Jar", 5: "Legendar", 6: "Secret" };

/**
 * Treapta fiecărei realizări. În același lanț (aceeași măsură), pragul mai mare
 * înseamnă treaptă mai mare. La fel calculează și scripts/achievement-badges.py.
 */
export const ACHIEVEMENT_TIERS: ReadonlyMap<string, AchievementTier> = (() => {
  const chains = new Map<AchievementMetric, Achievement[]>();
  const out = new Map<string, AchievementTier>();
  for (const item of ACHIEVEMENTS) {
    if (item.secret) out.set(item.id, 6);
    else chains.set(item.metric, [...(chains.get(item.metric) ?? []), item]);
  }
  for (const [metric, items] of chains) {
    const sorted = [...items].sort((a, b) => (metric === "monthlyPlace" ? b.goal - a.goal : a.goal - b.goal));
    sorted.forEach((item, index) => {
      let tier: number;
      if (metric === "boost") tier = 4;
      else if (metric === "monthlyPlace") tier = item.goal > 1 ? 4 : 5;
      else if (sorted.length === 1) tier = 3;
      else if (sorted.length === 2) tier = index === 0 ? 3 : 5;
      else tier = 1 + Math.round((index * 4) / (sorted.length - 1));
      out.set(item.id, tier as AchievementTier);
    });
  }
  return out;
})();

export function achievementTier(id: string): AchievementTier {
  return ACHIEVEMENT_TIERS.get(id) ?? 1;
}

/** Insigna desenată, servită de site. */
export function badgeAssetPath(id: string): string {
  return `/api/assets/achievement-${id}.png`;
}

/** Poza realizării: a ta, dacă ai pus una, altfel insigna desenată. Cale relativă sau link https. */
export function achievementImagePath(id: string, images: Record<string, string | undefined> = {}): string {
  const custom = images[id]?.trim();
  if (custom && (/^https:\/\/\S+$/i.test(custom) || /^\/api\/storage\/objects\/[a-zA-Z0-9/_-]+$/.test(custom))) return custom;
  return badgeAssetPath(id);
}

/** Link complet pentru Discord: căile de pe site primesc domeniul site-ului. */
export function publicImageUrl(path: string, env: Record<string, string | undefined> = process.env): string | null {
  if (/^https:\/\//i.test(path)) return path;
  const domain = (env.REPLIT_DOMAINS ?? env.REPLIT_DEV_DOMAIN ?? "").split(",")[0]?.trim();
  return domain ? `https://${domain}${path}` : null;
}

/** Dintre realizările noi, cea cu treapta cea mai mare: ea dă poza anunțului. */
export function headlineAchievement(fresh: readonly Achievement[]): Achievement | null {
  let best: Achievement | null = null;
  for (const item of fresh) if (!best || achievementTier(item.id) > achievementTier(best.id)) best = item;
  return best;
}

/** Insigna pe care o vede cine n-a descoperit încă un secret. */
export const SECRET_LOCKED_BADGE = "/api/assets/achievement-secret-locked.png";

const ROMANIA = "Europe/Bucharest";

/** Ora, luna și ziua în România, oriunde ar rula botul. */
export function romaniaClock(date: Date): { hour: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: ROMANIA, hour: "2-digit", hourCycle: "h23", month: "numeric", day: "numeric" })
    .formatToParts(date);
  const pick = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? NaN);
  return { hour: pick("hour"), month: pick("month"), day: pick("day") };
}

/** Secretele pe care le deschide un mesaj trimis acum. `guildCreatedAt` e ziua regatului. */
export function secretsForMessage(at: Date, guildCreatedAt: Date | null): string[] {
  const now = romaniaClock(at);
  const out: string[] = [];
  if (now.hour === 3) out.push("secret_bufnita");
  if (now.hour === 5) out.push("secret_zori");
  if (now.month === 1 && now.day === 1 && now.hour === 0) out.push("secret_an_nou");
  if (now.month === 12 && now.day === 25) out.push("secret_craciun");
  if (now.month === 10 && now.day === 31) out.push("secret_halloween");
  if (guildCreatedAt) {
    const born = romaniaClock(guildCreatedAt);
    // Nu în anul în care a fost creat: atunci e chiar ziua creării, nu o aniversare.
    if (born.month === now.month && born.day === now.day && at.getUTCFullYear() > guildCreatedAt.getUTCFullYear()) out.push("secret_ziua_regatului");
  }
  return out;
}
