/**
 * Scrisul cutiei cu sugestii: mesajul cu butonul și regulile de sub el. Fără
 * nimic din Discord sau din bază, fiindcă previzualizarea din panou folosește o
 * copie a fișierului: status/src/pages/moderation/panel/suggestions-text.ts
 * (suggestions-text.test.ts din panou verifică să fie identice).
 */
import { howMany } from "./recruitment-text";

export type SuggestionRules = { threshold: number; threads: boolean; cooldownMinutes: number; postChannelId: string | null; staffChannelId: string | null };

export const SUGGESTIONS_COLOR = "#ffc23a";
/** Sala 3D de sus: cutia din care se aprinde ideea. */
export const SUGGESTIONS_HALL = { scene: "idea", title: "Ai o idee?" };
export const SUGGESTIONS_TEXTS = {
  title: "💡 Cutia cu sugestii",
  text: "Cele mai bune schimbări pornesc de la o **idee**.\nPune-o pe a ta în cutie, iar regatul o votează!",
};
export const SUGGESTIONS_BUTTONS = { propose: "Propune o idee", list: "Ce se votează?" };
export const SUGGESTIONS_FOOT = "👀 Ideile se văd de toată lumea, cu numele tău.";

/** Ce adaugă botul sub text, luat din setările sugestiilor, ca să fie mereu adevărat. */
export function suggestionsBlocks(rules: SuggestionRules, channel: (id: string) => string = (id) => `<#${id}>`): string[] {
  const good = [
    rules.postChannelId ? `💬 Ideile apar în ${channel(rules.postChannelId)}${rules.threads ? ", fiecare cu discuția ei" : ""}` : rules.threads ? "💬 Fiecare idee are discuția ei" : "",
    rules.cooldownMinutes > 0 ? `⏳ Poți trimite câte o idee la **${howMany(rules.cooldownMinutes, "un minut", "minute")}**` : "",
    "🚫 Propria idee nu o poți vota",
  ].filter(Boolean);
  return [
    `### 📜 Cum merge\n> ✍️ Apeși butonul și scrii ideea\n> 🗳️ Toată lumea votează cu 👍 sau 👎\n> 🛡️ ${rules.staffChannelId ? `Cu **${howMany(rules.threshold, "un vot", "voturi")}** 👍 peste 👎 ajunge la staff` : "Staff-ul o acceptă sau o respinge"}\n> 📬 Afli în privat ce s-a hotărât`,
    `### 📌 Bine de știut\n${good.map((line) => `> ${line}`).join("\n")}`,
  ];
}
