/**
 * Scrisul invitațiilor: panoul cu buton și ce primește cine apasă. Fără nimic
 * din Discord sau din bază, fiindcă previzualizarea din panou folosește o copie
 * a fișierului: status/src/pages/moderation/panel/recruitment-text.ts
 * (recruitment-text.test.ts din panou verifică să fie identice).
 */
export type RecruitmentRules = {
  maxAgeDays: number; maxUses: number; dailyInviteLimit: number; verificationHours: number; rewardPoints: number;
  milestones: ReadonlyArray<{ requiredInvites: number; roleId: string }>;
};

/** „un prieten”, „5 prieteni”, „20 de prieteni”. */
export const howMany = (value: number, one: string, many: string): string =>
  value === 1 ? one : `${Number.isFinite(value) ? value : "…"} ${value > 0 && (value % 100 >= 20 || value % 100 === 0) ? "de " : ""}${many}`;
export const friends = (value: number): string => howMany(value, "un prieten", "prieteni");
export const points = (value: number): string => howMany(value, "un punct", "puncte");

export const RECRUITMENT_COLOR = "#1fb8cc";
/** Sala 3D de sus: poarta castelului prin care intră prietenii. */
export const RECRUITMENT_HALL = { scene: "invite", title: "Invită prieteni" };
export const RECRUITMENT_TEXTS = {
  title: "🏰 Adu-ți prietenii în regat",
  description: "Regatul e mai frumos cu **oamenii tăi** în el.\nCheamă-i aici: poarta se ridică pentru ei, iar tu strângi **puncte**.",
  buttonLabel: "Generează invitația mea",
};
export const RECRUITMENT_STATUS_LABEL = "Cum stau?";
export const RECRUITMENT_FOOT = "🔒 Linkul îl vezi doar tu.";

const reward = (rules: RecruitmentRules) => `> ⭐ Primești **${points(rules.rewardPoints)}** pentru fiecare care se verifică în **${howMany(rules.verificationHours, "o oră", "ore")}**`;
const perDay = (rules: RecruitmentRules) => (rules.dailyInviteLimit === 1 ? "unul" : howMany(rules.dailyInviteLimit, "", "linkuri"));

/** Ce adaugă botul sub text, luat din setările invitațiilor, ca să fie mereu adevărat. */
export function recruitmentBlocks(rules: RecruitmentRules, role: (id: string) => string = (id) => `<@&${id}>`): string[] {
  const prizes = rules.milestones.filter((milestone) => milestone.roleId);
  return [
    `### 📜 Cum merge\n> 🔗 Apeși butonul și primești linkul tău\n> 📨 Îl trimiți prietenilor\n${reward(rules)}`,
    `### 🎟️ Linkul tău\n> ⏳ Ține **${howMany(rules.maxAgeDays, "o zi", "zile")}**\n> 👥 Merge pentru **${friends(rules.maxUses)}**\n> 🔁 Poți face **${perDay(rules)} pe zi**`,
    ...(prizes.length ? [`### 🏅 Rolurile pe care le câștigi\n${prizes.map((prize) => `> **${friends(prize.requiredInvites)}** ➜ ${role(prize.roleId)}`).join("\n")}`] : []),
  ];
}

/** Răspunsul cu invitația, văzut doar de cine a cerut-o (din panou sau cu /invita). */
export const recruitmentReply = (rules: RecruitmentRules, url: string, expires: string) => ({
  title: "🎟️ Invitația ta e gata!",
  body: `### ${url}\nCopiază linkul și trimite-l prietenilor tăi.`,
  blocks: [`> ⏳ Expiră ${expires}\n> 👥 Merge pentru **${friends(rules.maxUses)}**\n${reward(rules)}`],
  foot: `🔒 Doar tu vezi linkul. Poți face ${perDay(rules)} pe zi.`,
});
