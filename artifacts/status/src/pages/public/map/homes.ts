import type { PublicHome } from "../../../hooks/public/use-homes";
import { HOMES_MAX, HOME_STEPS, ISLANDS_MAX, homeStep } from "./village";

/** Culoarea acoperișului pentru fiecare temă de la /rank (api-server/src/bot/rank-themes.ts). */
export const ROOFS: Record<string, string> = {
  cenusa: "#c04a24", gheata: "#4a9ad8", noapte: "#6a4ad0", padure: "#3f9a54", ocean: "#1a9aa8", craciun: "#c02a38", galaxie: "#c83aa8", aur: "#dca232", neon: "#ff4aa8",
};
export interface MapHome { name: string; level: number; color: string; boost: boolean }
export const mapHomes = (homes: readonly PublicHome[]): MapHome[] => homes.map(({ name, level, theme, boost }) => ({ name, level, boost, color: ROOFS[theme] ?? ROOFS.cenusa! }));

export type Resident = PublicHome & { index: number; isle: number };
/** Aceeași ordine ca în world.js: nivelul cel mai mare pe insula de lângă regat. */
export const residentsOf = (homes: readonly PublicHome[]): Resident[] =>
  homes.map((home, index) => ({ ...home, index })).sort((a, b) => b.level - a.level).slice(0, HOMES_MAX * ISLANDS_MAX).map((home, at) => ({ ...home, isle: Math.floor(at / HOMES_MAX) }));

const plain = (text: string) => text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
export const findHomes = (residents: readonly Resident[], query: string): Resident[] => {
  const wanted = plain(query);
  return wanted ? residents.filter((home) => plain(home.name).includes(wanted)).slice(0, HOMES_MAX) : [];
};

export function homeText({ level, boost }: Pick<PublicHome, "level" | "boost">): string {
  const step = homeStep(level);
  return `${HOME_STEPS[step]!.name}${boost ? ", cu steag de aur" : ""}`;
}
