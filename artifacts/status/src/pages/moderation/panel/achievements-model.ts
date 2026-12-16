/**
 * Lista realizărilor, pentru pagina din panou.
 * Ține-o la fel cu `api-server/src/bot/achievements-core.ts` — acolo le verifică botul.
 */
export type AchievementGroup = "nivel" | "mesaje" | "voice" | "zilnic" | "regat" | "recorduri" | "secrete";

export type AchievementDef = {
  id: string; name: string; emoji: string; description: string; group: AchievementGroup; tier: 1 | 2 | 3 | 4 | 5 | 6;
  /** Ascunsă de membri până o ia cineva; tu o vezi întreagă aici. */
  secret?: boolean;
  hint?: string;
};

export const ACHIEVEMENT_GROUPS: ReadonlyArray<{ id: AchievementGroup; label: string; hint: string }> = [
  { id: "nivel", label: "Niveluri", hint: "Se iau pe măsură ce urcă în nivel." },
  { id: "mesaje", label: "Mesaje", hint: "După câte mesaje a scris pe server." },
  { id: "voice", label: "Pe voice", hint: "După cât timp a stat pe canalele de voce." },
  { id: "zilnic", label: "Zi de zi", hint: "XP-ul zilnic multe zile la rând și zilele în care e activ." },
  { id: "regat", label: "Regat", hint: "Invitații, vechime, boost și locul lunii." },
  { id: "recorduri", label: "Recorduri", hint: "Cât a scris sau a stat pe voice într-o singură zi." },
  { id: "secrete", label: "Secrete", hint: "Membrii văd doar un indiciu până le descoperă. Cele cu ore și zile se iau chiar când scriu mesajul." },
];

export const ACHIEVEMENTS: readonly AchievementDef[] = [
  { id: "nivel_5", name: "Ucenic", emoji: "🗡️", description: "Ajungi la nivelul 5.", group: "nivel", tier: 1 },
  { id: "nivel_10", name: "Călit în cenușă", emoji: "⚔️", description: "Ajungi la nivelul 10.", group: "nivel", tier: 2 },
  { id: "nivel_15", name: "Oțelit", emoji: "🔱", description: "Ajungi la nivelul 15.", group: "nivel", tier: 2 },
  { id: "nivel_25", name: "Străjer", emoji: "🛡️", description: "Ajungi la nivelul 25.", group: "nivel", tier: 3 },
  { id: "nivel_40", name: "Mână de fier", emoji: "🪓", description: "Ajungi la nivelul 40.", group: "nivel", tier: 3 },
  { id: "nivel_50", name: "Cavaler al Cenușii", emoji: "🔥", description: "Ajungi la nivelul 50.", group: "nivel", tier: 4 },
  { id: "nivel_75", name: "Stăpân al Cenușii", emoji: "🌋", description: "Ajungi la nivelul 75.", group: "nivel", tier: 4 },
  { id: "nivel_100", name: "Legenda Cenușii", emoji: "👑", description: "Ajungi la nivelul 100.", group: "nivel", tier: 5 },

  { id: "mesaje_10", name: "Primul cuvânt", emoji: "🗨️", description: "Trimiți 10 mesaje.", group: "mesaje", tier: 1 },
  { id: "mesaje_100", name: "Glas în tavernă", emoji: "💬", description: "Trimiți 100 de mesaje.", group: "mesaje", tier: 2 },
  { id: "mesaje_500", name: "Gură de foc", emoji: "🗯️", description: "Trimiți 500 de mesaje.", group: "mesaje", tier: 2 },
  { id: "mesaje_1000", name: "Vocea regatului", emoji: "📣", description: "Trimiți 1.000 de mesaje.", group: "mesaje", tier: 3 },
  { id: "mesaje_5000", name: "Povestitorul", emoji: "📖", description: "Trimiți 5.000 de mesaje.", group: "mesaje", tier: 4 },
  { id: "mesaje_10000", name: "Cronicar", emoji: "📜", description: "Trimiți 10.000 de mesaje.", group: "mesaje", tier: 4 },
  { id: "mesaje_25000", name: "Glas fără sfârșit", emoji: "🔔", description: "Trimiți 25.000 de mesaje.", group: "mesaje", tier: 5 },

  { id: "voice_60", name: "Ascultătorul", emoji: "🎧", description: "Stai o oră pe voice.", group: "voice", tier: 1 },
  { id: "voice_300", name: "Glas în sală", emoji: "🔊", description: "Stai 5 ore pe voice.", group: "voice", tier: 2 },
  { id: "voice_600", name: "Străjer de noapte", emoji: "🌙", description: "Stai 10 ore pe voice.", group: "voice", tier: 3 },
  { id: "voice_1800", name: "Veghetorul", emoji: "🕯️", description: "Stai 30 de ore pe voice.", group: "voice", tier: 3 },
  { id: "voice_6000", name: "Stâlpul sălii", emoji: "🏛️", description: "Stai 100 de ore pe voice.", group: "voice", tier: 4 },
  { id: "voice_30000", name: "Duhul sălii", emoji: "👁️", description: "Stai 500 de ore pe voice.", group: "voice", tier: 5 },

  { id: "streak_3", name: "Scânteia", emoji: "✨", description: "Iei XP-ul zilnic 3 zile la rând.", group: "zilnic", tier: 1 },
  { id: "streak_7", name: "Flacără ținută", emoji: "🔥", description: "Iei XP-ul zilnic 7 zile la rând.", group: "zilnic", tier: 2 },
  { id: "streak_14", name: "Două săptămâni de jar", emoji: "🪵", description: "Iei XP-ul zilnic 14 zile la rând.", group: "zilnic", tier: 3 },
  { id: "streak_30", name: "Foc nestins", emoji: "🕯️", description: "Iei XP-ul zilnic 30 de zile la rând.", group: "zilnic", tier: 4 },
  { id: "streak_100", name: "Jar veșnic", emoji: "☄️", description: "Iei XP-ul zilnic 100 de zile la rând.", group: "zilnic", tier: 5 },
  { id: "activ_30", name: "Statornic", emoji: "📆", description: "Ești activ 30 de zile pe server.", group: "zilnic", tier: 1 },
  { id: "activ_100", name: "Mereu aici", emoji: "🗓️", description: "Ești activ 100 de zile pe server.", group: "zilnic", tier: 3 },
  { id: "activ_365", name: "Nelipsitul", emoji: "⏳", description: "Ești activ 365 de zile pe server.", group: "zilnic", tier: 5 },

  { id: "invitatii_1", name: "Chemătorul", emoji: "🔗", description: "Aduci primul membru verificat.", group: "regat", tier: 1 },
  { id: "invitatii_5", name: "Vestitorul", emoji: "📨", description: "Aduci 5 membri verificați.", group: "regat", tier: 2 },
  { id: "invitatii_10", name: "Mâna dreaptă", emoji: "🤝", description: "Aduci 10 membri verificați.", group: "regat", tier: 4 },
  { id: "invitatii_25", name: "Chemarea regatului", emoji: "📯", description: "Aduci 25 de membri verificați.", group: "regat", tier: 5 },
  { id: "zile_30", name: "O lună în regat", emoji: "🌑", description: "Împlinești o lună pe server.", group: "regat", tier: 1 },
  { id: "zile_180", name: "Jumătate de an", emoji: "🌘", description: "Împlinești șase luni pe server.", group: "regat", tier: 2 },
  { id: "zile_365", name: "Veteran", emoji: "🏰", description: "Împlinești un an pe server.", group: "regat", tier: 4 },
  { id: "zile_730", name: "Piatră de temelie", emoji: "🗿", description: "Împlinești doi ani pe server.", group: "regat", tier: 5 },
  { id: "boost", name: "Susținătorul", emoji: "💜", description: "Dai boost serverului.", group: "regat", tier: 4 },
  { id: "podium", name: "Pe podium", emoji: "🏆", description: "Intri în primii 3 ai lunii.", group: "regat", tier: 4 },
  { id: "podium_1", name: "Regele lunii", emoji: "👑", description: "Ieși pe locul 1 al lunii.", group: "regat", tier: 5 },

  { id: "zi_100_mesaje", name: "Zi cu foc", emoji: "💥", description: "Trimiți 100 de mesaje într-o singură zi.", group: "recorduri", tier: 3 },
  { id: "zi_300_mesaje", name: "Furtună de vorbe", emoji: "🌪️", description: "Trimiți 300 de mesaje într-o singură zi.", group: "recorduri", tier: 5 },
  { id: "zi_3h_voice", name: "Seară lungă", emoji: "🌆", description: "Stai 3 ore pe voice într-o singură zi.", group: "recorduri", tier: 3 },
  { id: "zi_8h_voice", name: "Noapte albă", emoji: "🌃", description: "Stai 8 ore pe voice într-o singură zi.", group: "recorduri", tier: 5 },

  { id: "secret_bufnita", name: "Bufnița", emoji: "🦉", description: "Ai scris pe server între 3 și 4 noaptea.", group: "secrete", tier: 6, secret: true, hint: "Unii nu dorm niciodată." },
  { id: "secret_zori", name: "Primul cocoș", emoji: "🐓", description: "Ai scris pe server între 5 și 6 dimineața.", group: "secrete", tier: 6, secret: true, hint: "Cine se trezește devreme…" },
  { id: "secret_an_nou", name: "Primele artificii", emoji: "🎆", description: "Ai scris pe server în prima oră a anului nou.", group: "secrete", tier: 6, secret: true, hint: "O singură oră pe an." },
  { id: "secret_craciun", name: "Colindătorul", emoji: "🎄", description: "Ai scris pe server în ziua de Crăciun.", group: "secrete", tier: 6, secret: true, hint: "O zi cu colinde." },
  { id: "secret_halloween", name: "Dovleacul", emoji: "🎃", description: "Ai scris pe server de Halloween.", group: "secrete", tier: 6, secret: true, hint: "O noapte cu dovleci." },
  { id: "secret_ziua_regatului", name: "Ziua regatului", emoji: "🎂", description: "Ai scris pe server în ziua în care a fost creat.", group: "secrete", tier: 6, secret: true, hint: "Și regatul are o zi a lui." },
  { id: "secret_maraton", name: "Maratonul", emoji: "🎙️", description: "Ai stat 12 ore pe voice într-o singură zi.", group: "secrete", tier: 6, secret: true, hint: "O zi întreagă cu căștile pe urechi." },
  { id: "secret_potop", name: "Potopul", emoji: "⛈️", description: "Ai trimis 500 de mesaje într-o singură zi.", group: "secrete", tier: 6, secret: true, hint: "Degetele nu se mai opresc." },
];

export const ACHIEVEMENTS_SECTIONS = [{ key: "achievements", label: "Realizări" }] as const;

export type AchievementsConfig = {
  enabled: boolean;
  announceChannelId: string | null;
  dmMember: boolean;
  /** Realizare → poza ta (link https sau imagine încărcată). */
  images?: Record<string, string | undefined>;
  roles: Record<string, string | undefined>;
};

/** Câte realizări au un rol pus, dintre cele care există. */
export function rolesSet(roles: Record<string, string | undefined> | undefined): number {
  if (!roles) return 0;
  return ACHIEVEMENTS.filter((item) => roles[item.id]).length;
}

/** Rolurile puse la mai multe realizări deodată: același rol la două trepte e de obicei o greșeală. */
export function duplicateRoles(roles: Record<string, string | undefined> | undefined): string[] {
  if (!roles) return [];
  const seen = new Map<string, number>();
  for (const item of ACHIEVEMENTS) {
    const roleId = roles[item.id];
    if (roleId) seen.set(roleId, (seen.get(roleId) ?? 0) + 1);
  }
  return [...seen.entries()].filter(([, count]) => count > 1).map(([roleId]) => roleId);
}

/** Ce nu e în regulă în setări, scris pentru om (gol = totul bine). */
export function achievementsProblem(config: AchievementsConfig | undefined): string {
  if (!config) return "";
  for (const [id, image] of Object.entries(config.images ?? {})) {
    if (image && !isAchievementImage(image)) return `Poza pusă la „${ACHIEVEMENTS.find((item) => item.id === id)?.name ?? id}” trebuie să fie un link care începe cu https:// sau o imagine încărcată.`;
  }
  for (const [id, roleId] of Object.entries(config.roles ?? {})) {
    if (roleId && !/^\d{5,25}$/.test(roleId)) return `Rolul pus la „${ACHIEVEMENTS.find((item) => item.id === id)?.name ?? id}” nu e un ID de rol valid.`;
  }
  return "";
}

/** Rezumatul de sub titlu. */
export function achievementsSummary(config: AchievementsConfig | undefined): string {
  if (!config?.enabled) return "Oprite. Membrii nu primesc realizări.";
  const withRole = rolesSet(config.roles);
  const where = config.announceChannelId ? "cu anunț pe server" : "fără anunț";
  return `Pornite, ${where}. ${withRole ? `${withRole} ${withRole === 1 ? "realizare dă" : "realizări dau"} un rol.` : "Niciun rol legat încă."}`;
}

export const TIER_LABELS = { 1: "Bronz", 2: "Argint", 3: "Aur", 4: "Jar", 5: "Legendar", 6: "Secret" } as const;

/** Link https sau imagine încărcată pe site; altfel botul n-o poate arăta. */
export function isAchievementImage(value: string): boolean {
  return /^https:\/\/\S+$/i.test(value) || /^\/api\/storage\/objects\/[a-zA-Z0-9/_-]+$/.test(value);
}

/** Insigna desenată a realizării. */
export function badgeAssetPath(id: string): string {
  return `/api/assets/achievement-${id}.png`;
}

/** Ce poză arată realizarea: a ta, dacă e bună, altfel insigna desenată. */
export function achievementImage(id: string, images: Record<string, string | undefined> | undefined): string {
  const custom = images?.[id]?.trim();
  return custom && isAchievementImage(custom) ? custom : badgeAssetPath(id);
}

/** Câte realizări au poza ta în loc de insignă. */
export function customImages(images: Record<string, string | undefined> | undefined): number {
  return ACHIEVEMENTS.filter((item) => images?.[item.id]).length;
}
