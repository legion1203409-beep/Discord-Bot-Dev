/**
 * Scenele panourilor de tichete: ce sală apare, ce scrie pe ea, pașii și textul
 * butoanelor. Aceleași cu cele din api-server/src/bot/ticket-panel-view.ts
 * (ticket-scenes.test.ts verifică asta).
 */
export type TicketScene = "general" | "staff" | "partnership" | "help_report" | "appeal";
export const TICKET_SCENES: Record<TicketScene, { color: string; title: string; note: string; steps: readonly string[] }> = {
  general: { color: "#e0563a", title: "Deschide un tichet", note: "Poarta e deschisă. Spune-ne ce te aduce", steps: ["📨 Apeși butonul și se deschide tichetul tău", "💬 Ne scrii ce ai nevoie", "✅ Vorbim acolo până se rezolvă"] },
  staff: { color: "#ffb43c", title: "Intră în staff", note: "Scutul e greu, dar nu-l ții singur", steps: ["📨 Apeși butonul și se deschide tichetul tău", "✍️ Răspunzi pe rând la întrebări", "👑 Staff-ul hotărăște și primești răspunsul"] },
  partnership: { color: "#3f8cff", title: "Parteneriate", note: "Un regat e puternic. Două sunt de neoprit", steps: ["📨 Apeși butonul și se deschide tichetul tău", "🏰 Ne spui despre serverul tău", "📣 Verificăm totul, apoi apare anunțul"] },
  help_report: { color: "#25c98a", title: "Ajutor și raportări", note: "Cât arde felinarul, nu ești singur", steps: ["📨 Apeși butonul și se deschide tichetul tău", "📸 Ne spui ce s-a întâmplat, cu poze dacă ai", "🤝 Cineva din staff te ajută acolo"] },
  appeal: { color: "#9a5cff", title: "Contestații", note: "Balanța ascultă ambele părți", steps: ["📨 Apeși butonul și se deschide tichetul tău", "📜 Scrii ID-ul cazului și varianta ta", "⚖️ Staff-ul recitește cazul și îți răspunde"] },
};
export const stepsBlock = (scene: TicketScene) => `### 📜 Cum merge\n${TICKET_SCENES[scene].steps.map((step) => `> ${step}`).join("\n")}`;

const plain = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export function sceneFor(label: string): TicketScene {
  const name = plain(label);
  if (/contest|unban|debanare|apel\b/.test(name)) return "appeal";
  if (/parten|alian|colabor|pact/.test(name)) return "partnership";
  if (/staff|aplic|recrut|candidat|echipa/.test(name)) return "staff";
  if (/ajutor|raport|reclam|problem|suport|support|tehnic|intreb|sesiz/.test(name)) return "help_report";
  return "general";
}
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
