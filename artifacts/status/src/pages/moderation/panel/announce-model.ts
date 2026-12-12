/** Anunțuri: textul șablon pentru update-ul nou, scris cu cifrele reale din setările Daily XP. */

export interface AnnounceDraft {
  channelId: string;
  title: string;
  body: string;
  color: string;
  imageUrl: string;
  mention: string;
}

export const EMPTY_ANNOUNCE: AnnounceDraft = { channelId: "", title: "", body: "", color: "#e2b467", imageUrl: "", mention: "" };

export interface DailyXpFacts {
  enabled: boolean;
  channelId: string;
  baseXp: number;
  cooldownHours: number;
  streakEnabled: boolean;
  streakBonusXp: number;
  streakMaxDays: number;
  messagesRequired: number;
  announceStreaks: boolean;
}

const mesaje = (n: number) => (n === 1 ? "1 mesaj" : `${n} ${n % 100 >= 20 || (n >= 100 && n % 100 === 0) ? "de " : ""}mesaje`);

/** Anunțul gata scris pentru update-ul cu Daily XP, /card, clasament și nivel nou. Se poate modifica după. */
export function updateTemplate(d: DailyXpFacts): Pick<AnnounceDraft, "title" | "body"> {
  const panel = d.channelId ? ` Panoul e în <#${d.channelId}>.` : "";
  const unlock = d.messagesRequired > 0
    ? `Scrie **${mesaje(d.messagesRequired)}** pe server în ${d.cooldownHours} h, iar botul îți răspunde cu butonul **Claim Reward**.`
    : `Apasă **Claim Reward** o dată la ${d.cooldownHours} h.`;
  const bonus = d.streakEnabled && d.streakBonusXp > 0
    ? ` Pentru fiecare zi la rând primești **+${d.streakBonusXp} XP** în plus${d.streakMaxDays > 0 ? `, până în ziua ${d.streakMaxDays}` : ", fără limită"}.`
    : "";
  const lose = d.messagesRequired > 0
    ? `Dacă nu strângi cele ${mesaje(d.messagesRequired)} la timp, focul se stinge și o iei de la capăt.`
    : "Dacă sari o zi, focul se stinge și o iei de la capăt.";
  const parts = [
    "**Ce e nou în regat:**",
    `**🎁 Daily XP**\n${unlock} Primești **+${d.baseXp} XP**.${bonus}${panel}`,
    d.streakEnabled
      ? `**🔥 Focul (streak-ul)**\nCu fiecare zi la rând, focul de pe card crește. ${lose}${d.announceStreaks ? " La 7, 14, 30, 50 și 100 de zile la rând te anunțăm pe server." : ""} Apasă **🏆 Top streak** pe panou ca să vezi cine are cel mai mare foc.`
      : "",
    "**🃏 /card**\nComandă nouă: cardul tău animat, cu nivelul, locul în clasamentul lunii și focul.",
    "**⬆️ Nivel nou și /rank**\nMesajul de nivel nou are acum card animat, rolul primit și următorul rol. `/rank` îți arată și locul lunii și streak-ul.",
    "**🏆 Clasamentul lunii**\nCei mai activi membri apar acum și pe site: https://codelinked.app/server",
    "XP-ul din Daily XP intră în nivelul tău normal, în roluri și în clasament. Spor la strâns! 🔥",
  ];
  return { title: "🔥 Update nou: Daily XP, focul și /card", body: parts.filter(Boolean).join("\n\n") };
}
