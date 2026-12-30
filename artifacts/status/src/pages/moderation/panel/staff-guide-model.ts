/** Setările ghidului pentru staff și ce le lipsește înainte de salvare. */
import { isMessageImageUrl } from "./verification-model";

export type Settings = { channelId?: string | null; title?: string | null; text?: string | null; tips?: string | null; duties?: Record<string, string>; climb?: Record<string, string>; imageUrl?: string };

export function staffGuideProblem(settings: Settings | undefined): string {
  if (settings?.title?.trim() === "") return "Titlul ghidului nu poate fi gol.";
  if (settings?.text?.trim() === "") return "Textul ghidului nu poate fi gol.";
  if (!isMessageImageUrl((settings?.imageUrl ?? "").trim())) return "Imaginea trebuie să fie un link HTTPS sau una încărcată aici.";
  return "";
}
