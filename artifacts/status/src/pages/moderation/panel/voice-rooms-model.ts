/** Setările paginii „Camera ta” și ce le lipsește înainte de salvare. */
import { isValidInteger } from "./model";
import { isMessageImageUrl } from "./verification-model";

export type Settings = {
  categoryId?: string | null; panelChannelId?: string | null; panelTitle?: string | null; panelText?: string | null; panelButton?: string | null; panelImageUrl?: string;
  enabled?: boolean; hubChannelId?: string | null; lfgChannelId?: string | null; lfgRoleId?: string | null; defaultLimit?: number; maxRooms?: number; cooldownSeconds?: number;
};

export function voiceRoomsProblem(settings: Settings | undefined): string {
  if (!settings) return "";
  if (settings.enabled && !settings.hubChannelId && !settings.panelChannelId) return "Alege canalul panoului „Creează voice” sau canalul vocal înainte să pornești.";
  if ([settings.panelTitle, settings.panelText, settings.panelButton].some((value) => value?.trim() === "")) return "Titlul, textul și butonul panoului nu pot fi goale.";
  if (!isMessageImageUrl((settings.panelImageUrl ?? "").trim())) return "Imaginea panoului trebuie să fie un link HTTPS sau una încărcată aici.";
  const limits = [[settings.defaultLimit, 0, 99], [settings.maxRooms, 1, 45], [settings.cooldownSeconds, 0, 600]] as const;
  return limits.some(([value, min, max]) => value !== undefined && !isValidInteger(value, min, max)) ? "Un număr e în afara limitelor. Verifică rândurile cu roșu." : "";
}
