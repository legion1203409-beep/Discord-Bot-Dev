/**
 * Scrisul panoului „Creează voice”. Fără nimic din Discord sau din bază,
 * fiindcă previzualizarea din panou folosește o copie a fișierului:
 * status/src/pages/moderation/panel/voice-panel-text.ts
 * (guide-text.test.ts din panou verifică să fie identice).
 */
export const VOICE_PANEL_COLOR = "#7a5cff";
/** Sala 3D de sus: microfonul și coloanele care joacă după sunet. */
export const VOICE_PANEL_HALL = { scene: "camera", title: "Camera ta de voce" };
export const VOICE_PANEL_TEXTS = {
  title: "🎙️ Fă-ți camera ta de voce",
  text: "Apeși un buton și primești o **cameră doar a ta**.\nTu îi pui numele și tu hotărăști cine intră!",
  button: "Creează voice",
};
export const VOICE_PANEL_LIST = "Camere deschise";
export const VOICE_PANEL_FOOT = "🧹 Camera se șterge singură când pleacă toată lumea.";
/** Cât așteaptă camera goală pe cine a făcut-o din buton. */
export const VOICE_WAIT_MINUTES = 3;

/** Ce adaugă botul sub text, luat din setările camerelor. */
export function voicePanelBlocks(rules: { defaultLimit: number; lfgChannelId: string | null }, channel: (id: string) => string = (id) => `<#${id}>`): string[] {
  return [
    `### 📜 Cum merge\n> 🔊 Ești deja pe voce? Te mut direct în camera ta\n> 🚪 Nu ești? Primești linkul și ai **${VOICE_WAIT_MINUTES} minute** să intri\n> 💾 Numele, limita și prietenii rămân pentru data viitoare`,
    `### 🎛️ Ce poți face în ea\n> ✏️ Schimbi numele și limita${rules.defaultLimit ? ` (pornește cu ${rules.defaultLimit} locuri)` : ""}\n> 🔒 O încui sau o ascunzi\n> ➕ Inviți prieteni sau dai afară pe cine deranjează${rules.lfgChannelId ? `\n> 🎮 Cauți coechipieri în ${channel(rules.lfgChannelId)}` : ""}`,
  ];
}
