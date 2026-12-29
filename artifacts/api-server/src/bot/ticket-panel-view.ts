/**
 * Mesajul din care se deschide un tichet: ce sală 3D apare, ce scrie pe ea,
 * pașii și butoanele. Forma mesajului e în panel-view.ts.
 */
import { ButtonBuilder, type ActionRowBuilder, type ButtonStyle, type StringSelectMenuBuilder } from "discord.js";
import { clip, panelView, type PanelView } from "./panel-view";

export type TicketScene = "general" | "staff" | "partnership" | "help_report" | "appeal";

/** Culoarea sălii, titlul de pe imagine, apoi pașii de sub text. */
export const TICKET_SCENES: Record<TicketScene, { color: number; title: string; steps: readonly [string, string, string] }> = {
  general: { color: 0xe0563a, title: "Deschide un tichet", steps: ["📨 Apeși butonul și se deschide tichetul tău", "💬 Ne scrii ce ai nevoie", "✅ Vorbim acolo până se rezolvă"] },
  staff: { color: 0xffb43c, title: "Intră în staff", steps: ["📨 Apeși butonul și se deschide tichetul tău", "✍️ Răspunzi pe rând la întrebări", "👑 Staff-ul hotărăște și primești răspunsul"] },
  partnership: { color: 0x3f8cff, title: "Parteneriate", steps: ["📨 Apeși butonul și se deschide tichetul tău", "🏰 Ne spui despre serverul tău", "📣 Verificăm totul, apoi apare anunțul"] },
  help_report: { color: 0x25c98a, title: "Ajutor și raportări", steps: ["📨 Apeși butonul și se deschide tichetul tău", "📸 Ne spui ce s-a întâmplat, cu poze dacă ai", "🤝 Cineva din staff te ajută acolo"] },
  appeal: { color: 0x9a5cff, title: "Contestații", steps: ["📨 Apeși butonul și se deschide tichetul tău", "📜 Scrii ID-ul cazului și varianta ta", "⚖️ Staff-ul recitește cazul și îți răspunde"] },
};
/** Pașii, ca un citat cu bara lui în stânga. */
export const stepsBlock = (scene: TicketScene) => `### 📜 Cum merge\n${TICKET_SCENES[scene].steps.map((step) => `> ${step}`).join("\n")}`;

const plain = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** Scena potrivită după nume, când categoria nu e legată de un formular. */
export function sceneFor(label: string): TicketScene {
  const name = plain(label);
  if (/contest|unban|debanare|apel\b/.test(name)) return "appeal";
  if (/parten|alian|colabor|pact/.test(name)) return "partnership";
  if (/staff|aplic|recrut|candidat|echipa/.test(name)) return "staff";
  if (/ajutor|raport|reclam|problem|suport|support|tehnic|intreb|sesiz/.test(name)) return "help_report";
  return "general";
}
/** Ce scrie pe butonul din dreptul unui fel de tichet. */
export function openLabel(label: string): string {
  const name = plain(label);
  if (/contest|unban|debanare|apel\b/.test(name)) return "Contestă";
  if (/parten|alian|colabor|pact/.test(name)) return "Propune";
  if (/staff|aplic|recrut|candidat|echipa/.test(name)) return "Aplică";
  if (/ajutor|suport|support/.test(name)) return "Cere ajutor";
  if (/problem|tehnic|eroare|bug/.test(name)) return "Spune-ne";
  if (/raport|reclam|sesiz/.test(name)) return "Raportează";
  if (/intreb/.test(name)) return "Întreabă";
  return "Deschide";
}
export const openButton = (id: string, label: string, style: ButtonStyle) => new ButtonBuilder().setCustomId(id).setLabel(clip(label, 80)).setStyle(style);

export const PRIVATE_NOTE = "🔒 Tichetul îl vedeți doar tu și staff-ul.";
export const ticketPanelView = (view: PanelView) => panelView({ ...view, foot: PRIVATE_NOTE });

type PanelWords = { title: string; panelDescription: string; requirementsText?: string };
/** Panoul unui singur fel de tichet. `form` = în tichet îl așteaptă întrebările, deci pașii sunt ai scenei. */
export function scenePanel(scene: TicketScene, words: PanelWords, options: {
  image: string | null; actions: ActionRowBuilder<ButtonBuilder> | ActionRowBuilder<StringSelectMenuBuilder>; form: boolean; color?: number; thumbnail?: string | null; alt?: string;
}) {
  const { image, actions, form, color, thumbnail, alt } = options;
  return ticketPanelView({
    color: color ?? TICKET_SCENES[scene].color, image, thumbnail, alt, title: words.title, body: words.panelDescription, actions,
    blocks: [[stepsBlock(form ? scene : "general"), words.requirementsText?.trim()].filter(Boolean).join("\n\n")],
  });
}
