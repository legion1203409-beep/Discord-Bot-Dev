/**
 * Scrisul ghidului pentru staff: ce face fiecare grad, ce comenzi are și ce e
 * blocat. Fără nimic din Discord sau din bază, fiindcă previzualizarea din
 * panou folosește o copie a fișierului:
 * status/src/pages/moderation/panel/staff-guide-text.ts
 * (guide-text.test.ts din panou verifică să fie identice).
 */
export const GUIDE_COLOR = "#e08a24";
/** Sala 3D de sus: cartea ale cărei pagini se întorc. */
export const GUIDE_HALL = { scene: "ghid", title: "Ghidul staff-ului" };
export const GUIDE_TEXTS = {
  title: "📖 Ghidul staff-ului",
  text: "Aici vezi **ce poate fiecare grad** și cum se scriu comenzile.\nSancțiunile se dau **doar cu comenzile botului**, ca să rămână în dosar.",
  tips: "🎫 La un tichet nou apeși **Preia**, apoi răspunzi\n📝 Scrii mereu **motivul**, clar și scurt\n🧊 Întâi vorbești calm, apoi sancționezi\n🙋 Nu ești sigur? Întrebi un grad mai mare",
};
/** `id` = categoria din Staff Hall; ce scrie aici se poate schimba din panou. */
export const GUIDE_DUTIES: Readonly<Record<string, string>> = {
  owners: "Conduc regatul și hotărăsc ultimii.",
  admins: "Conduc echipa și au grijă de setări.",
  "head-mods": "Conduc moderatorii și hotărăsc la cazurile grele.",
  mods: "Dau sancțiuni și rezolvă contestațiile.",
  helpers: "Răspund la tichete și la întrebări.",
  trial: "Sunt în probă: învață și îi ajută pe ceilalți.",
  support: "Ajută membrii la tichete.",
};
/** Comenzile, în ordinea din ghid: numele, ce face și cum se scrie. */
export const GUIDE_COMMANDS = [
  ["warn", "avertisment", "/warn membru motiv"],
  ["mute", "mute", "/mute membru timp unitate motiv"],
  ["unmute", "scoate mute", "/unmute membru"],
  ["purge", "șterge mesaje", "/purge câte"],
  ["slowmode", "pauză între mesaje", "/slowmode secunde"],
  ["nick", "schimbă porecla", "/nick membru poreclă"],
  ["kick", "dă afară", "/kick membru motiv"],
  ["ban", "ban", "/ban membru motiv, opțional timp"],
  ["lock", "închide canalul", "/lock"],
  ["unlock", "deschide canalul", "/unlock"],
  ["role", "dă un rol", "/role membru rol"],
] as const;
/** `how` = cum se ajunge la grad; `counted` = o cerință din Activitatea staff-ului, numărată de bot. */
export type GuideRank = { id: string; name: string; icon: string; roleIds: string[]; commands: string[]; how?: string; counted?: boolean };

/** Scara gradelor, de jos în sus, cu ce trebuie pentru fiecare; `climb` = textele schimbate din panou. */
export function climbBlock(ranks: readonly GuideRank[], climb: Readonly<Record<string, string>> = {}): string {
  const rows = ranks.map((rank) => ({ ...rank, how: (climb[rank.id] ?? rank.how ?? "").trim() })).filter((rank) => rank.how).reverse();
  if (!rows.length) return "";
  return [
    "### 📈 Cum urci în grad", ...rows.map((rank) => `> ${rank.icon} **${rank.name}:** ${rank.how}`),
    rows.some((rank) => rank.counted && climb[rank.id] === undefined) ? "-# Se numără ultimele 7 zile. Lunea botul te propune, iar conducerea hotărăște." : "",
  ].filter(Boolean).join("\n");
}

/** Un bloc pentru fiecare grad, apoi comenzile și regulile de lucru. `off` = comenzile oprite pe tot serverul. */
export function guideBlocks(ranks: readonly GuideRank[], duties: Readonly<Record<string, string>>, tips: string, off: readonly string[] = [], role: (id: string) => string = (id) => `<@&${id}>`, climb: Readonly<Record<string, string>> = {}): string[] {
  const all = GUIDE_COMMANDS.filter(([name]) => !off.includes(name));
  const list = (items: ReadonlyArray<(typeof GUIDE_COMMANDS)[number]>) => items.map(([, what]) => what).join(", ");
  const blocks = ranks.map((rank) => {
    const can = all.filter(([name]) => rank.commands.includes(name)), cannot = all.filter(([name]) => !rank.commands.includes(name));
    const duty = (duties[rank.id] ?? GUIDE_DUTIES[rank.id] ?? "").trim();
    return [
      `### ${rank.icon} ${rank.name}`, rank.roleIds.length ? `-# ${rank.roleIds.map(role).join(" ")}` : "", duty,
      `> ✅ **Poate:** ${!cannot.length ? "toate comenzile" : list(can) || "doar să răspundă la tichete"}`, cannot.length ? `> 🚫 **Blocat:** ${list(cannot)}` : "",
    ].filter(Boolean).join("\n");
  });
  return [
    ...blocks,
    all.length ? `### ⌨️ Cum se scriu\n${all.map(([, what, usage]) => `> \`${usage}\` ${what}`).join("\n")}` : "",
    tips.trim() ? `### ⚖️ Cum lucrăm\n${tips.trim().split("\n").filter((row) => row.trim()).map((row) => `> ${row.trim()}`).join("\n")}` : "",
    climbBlock(ranks, climb),
  ].filter(Boolean);
}
