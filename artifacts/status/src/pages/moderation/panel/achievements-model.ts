/**
 * Lista realizărilor, pentru pagina din panou.
 * Ține-o la fel cu `api-server/src/bot/achievements-core.ts` — acolo le verifică botul.
 */
export type AchievementGroup = "nivel" | "mesaje" | "voice" | "zilnic" | "regat";

export type AchievementDef = { id: string; name: string; emoji: string; description: string; group: AchievementGroup };

export const ACHIEVEMENT_GROUPS: ReadonlyArray<{ id: AchievementGroup; label: string; hint: string }> = [
  { id: "nivel", label: "Niveluri", hint: "Se iau pe măsură ce urcă în nivel." },
  { id: "mesaje", label: "Mesaje", hint: "După câte mesaje a scris pe server." },
  { id: "voice", label: "Pe voice", hint: "După cât timp a stat pe canalele de voce." },
  { id: "zilnic", label: "Zi de zi", hint: "Pentru cine ia XP-ul zilnic multe zile la rând." },
  { id: "regat", label: "Regat", hint: "Invitații, vechime, boost și locul lunii." },
];

export const ACHIEVEMENTS: readonly AchievementDef[] = [
  { id: "nivel_5", name: "Ucenic", emoji: "🗡️", description: "Ajunge la nivelul 5.", group: "nivel" },
  { id: "nivel_10", name: "Călit în cenușă", emoji: "⚔️", description: "Ajunge la nivelul 10.", group: "nivel" },
  { id: "nivel_25", name: "Străjer", emoji: "🛡️", description: "Ajunge la nivelul 25.", group: "nivel" },
  { id: "nivel_50", name: "Cavaler al Cenușii", emoji: "🔥", description: "Ajunge la nivelul 50.", group: "nivel" },
  { id: "nivel_100", name: "Legenda Cenușii", emoji: "👑", description: "Ajunge la nivelul 100.", group: "nivel" },
  { id: "mesaje_100", name: "Glas în tavernă", emoji: "💬", description: "Trimite 100 de mesaje.", group: "mesaje" },
  { id: "mesaje_1000", name: "Vocea regatului", emoji: "📣", description: "Trimite 1.000 de mesaje.", group: "mesaje" },
  { id: "mesaje_10000", name: "Cronicar", emoji: "📜", description: "Trimite 10.000 de mesaje.", group: "mesaje" },
  { id: "voice_60", name: "Ascultătorul", emoji: "🎧", description: "Stă o oră pe voice.", group: "voice" },
  { id: "voice_600", name: "Străjer de noapte", emoji: "🌙", description: "Stă 10 ore pe voice.", group: "voice" },
  { id: "voice_6000", name: "Stâlpul sălii", emoji: "🏛️", description: "Stă 100 de ore pe voice.", group: "voice" },
  { id: "streak_7", name: "Flacără ținută", emoji: "🔥", description: "Ia XP-ul zilnic 7 zile la rând.", group: "zilnic" },
  { id: "streak_30", name: "Foc nestins", emoji: "🕯️", description: "Ia XP-ul zilnic 30 de zile la rând.", group: "zilnic" },
  { id: "invitatii_1", name: "Chemătorul", emoji: "🔗", description: "Aduce primul membru verificat.", group: "regat" },
  { id: "invitatii_10", name: "Mâna dreaptă", emoji: "🤝", description: "Aduce 10 membri verificați.", group: "regat" },
  { id: "zile_365", name: "Veteran", emoji: "🏰", description: "Împlinește un an pe server.", group: "regat" },
  { id: "boost", name: "Susținătorul", emoji: "💜", description: "Dă boost serverului.", group: "regat" },
  { id: "podium", name: "Pe podium", emoji: "🏆", description: "Intră în primii 3 ai lunii.", group: "regat" },
];

export const ACHIEVEMENTS_SECTIONS = [{ key: "achievements", label: "Realizări" }] as const;

export type AchievementsConfig = {
  enabled: boolean;
  announceChannelId: string | null;
  dmMember: boolean;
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
