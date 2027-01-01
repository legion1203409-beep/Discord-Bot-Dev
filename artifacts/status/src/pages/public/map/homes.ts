import type { PublicHome } from "../../../hooks/public/use-homes";
import { HOMES_MAX, HOME_STEPS, ISLANDS_MAX, homeStep } from "./village";

/** Culoarea acoperișului pentru fiecare temă de la /rank (api-server/src/bot/rank-themes.ts). */
export const ROOFS: Record<string, string> = {
  cenusa: "#c04a24", gheata: "#4a9ad8", noapte: "#6a4ad0", padure: "#3f9a54", ocean: "#1a9aa8", craciun: "#c02a38", galaxie: "#c83aa8", aur: "#dca232", neon: "#ff4aa8",
};
export interface MapHome { name: string; level: number; color: string; boost: boolean; flag: string | null; light: string | null; model: string; gifts: { torta: number; floare: number }; star: boolean; built: readonly string[] }
export const mapHome = ({ name, level, theme, boost, roof, flag, light, model, gifts, star, built }: PublicHome): MapHome => ({ name, level, boost, color: roof ?? ROOFS[theme] ?? ROOFS.cenusa!, flag: flag ?? null, light: light ?? null, model: model ?? "clasica", gifts: gifts ?? { torta: 0, floare: 0 }, star: Boolean(star), built: built ?? [] });
export const mapHomes = (homes: readonly PublicHome[]): MapHome[] => homes.map(mapHome);

export type Resident = PublicHome & { index: number; isle: number };
/** Aceeași ordine ca în world.js: nivelul cel mai mare pe insula de lângă regat. */
export const residentsOf = (homes: readonly PublicHome[]): Resident[] =>
  homes.map((home, index) => ({ ...home, index })).sort((a, b) => b.level - a.level).slice(0, HOMES_MAX * ISLANDS_MAX).map((home, at) => ({ ...home, isle: Math.floor(at / HOMES_MAX) }));

const plain = (text: string) => text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
export const findHomes = (residents: readonly Resident[], query: string): Resident[] => {
  const wanted = plain(query);
  return wanted ? residents.filter((home) => plain(home.name).includes(wanted)).slice(0, HOMES_MAX) : [];
};

export function homeText({ level, boost, star }: Pick<PublicHome, "level" | "boost" | "star">): string {
  const step = homeStep(level);
  return `${HOME_STEPS[step]!.name}${boost ? ", dă boost" : ""}${star ? ", foarte vizitată" : ""}`;
}

type Building = { id: string; label: string; cost: number; built: boolean; after?: string };
/** Construcțiile pe rânduri: fiecare cu îmbunătățirile ei. `now` = ce ai acum, `next` = ce poți pune mai departe. */
export function buildRows<B extends Building>(buildings: readonly B[]): Array<{ id: string; level: number; levels: number; now: B | null; next: B | null }> {
  return buildings.filter((item) => !item.after).map((first) => {
    const line = [first]; for (let next = first as B | undefined; (next = buildings.find((item) => item.after === next!.id));) line.push(next);
    const level = line.filter((item) => item.built).length;
    return { id: first.id, level, levels: line.length, now: line[level - 1] ?? null, next: line[level] ?? null };
  });
}

/** „2 torțe și o floare la poartă”. */
export function giftText(gifts: PublicHome["gifts"]): string {
  const count = (n: number, one: string, many: string) => (n === 0 ? "" : n === 1 ? one : `${n} ${n % 100 >= 20 || n % 100 === 0 ? "de " : ""}${many}`);
  const parts = [count(gifts?.torta ?? 0, "o torță", "torțe"), count(gifts?.floare ?? 0, "o floare", "flori")].filter(Boolean);
  return parts.length ? `La poartă: ${parts.join(" și ")}.` : "Încă n-a trecut nimeni săptămâna asta.";
}
