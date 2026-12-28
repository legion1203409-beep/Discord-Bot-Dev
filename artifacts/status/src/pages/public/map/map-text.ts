import type { PublicMap, PublicPlace } from "../../../hooks/public/use-map";
import { ARMORS, BUILDINGS, armorFor, builtFor } from "./growth";
import { plural } from "../home/trends";

/** Cât de plin e un loc, de la 0 la 100; la voce contează oamenii. Aceeași socoteală ca lumina din world.js. */
export const fullness = (place: Pick<PublicPlace, "messages" | "people">, voice = false): number =>
  Math.round((1 - Math.exp(-(voice ? place.people / 4.5 : place.messages / 42))) * 100);

export function agoText(at: number | null, now: number): string {
  if (!at) return "–";
  const seconds = Math.max(1, Math.round((now - at) / 1000));
  return seconds < 60 ? `${seconds} s` : seconds < 3_600 ? `${Math.round(seconds / 60)} min` : "peste o oră";
}

/** Când a trecut un vizitator: ore, apoi zile. */
export function visitText(at: number, now: number): string {
  const hours = Math.floor((now - at) / 3_600_000), days = Math.floor(hours / 24);
  return hours < 1 ? "acum" : hours === 1 ? "acum o oră" : hours < 20 ? `acum ${hours} ore` : hours < 24 ? `acum ${hours} de ore` : days === 1 ? "acum o zi" : `acum ${days} zile`;
}

/** Rândul de sub titlu. */
export function nowText(map: PublicMap | null, failed: boolean, names: Record<string, string>): string {
  if (!map) return failed ? "Nu pot afla acum ce se vorbește. Mai încerc." : "Regatul se trezește…";
  const people = map.places.reduce((sum, place) => sum + place.people, 0);
  const rank = (place: PublicPlace) => fullness(place, place.id === "hanul");
  const top = [...map.places].sort((a, b) => rank(b) - rank(a))[0];
  if (!people || !top || !rank(top)) return "E liniște acum. Fii tu primul care aprinde luminile.";
  return `${plural(people, "om e", "oameni sunt")} prin regat acum. Cel mai plin loc e ${names[top.id] ?? top.channel}.`;
}

/** La ce nivel e regatul, ce urmează și ce poartă dragonul. */
export function growthText(members: number, boosts: number): { title: string; done: number; next: string; dragon: string } {
  const level = builtFor(members), next = BUILDINGS[level], from = level ? BUILDINGS[level - 1]!.members : 0;
  const armor = armorFor(boosts), better = ARMORS[armor], worn = armor ? ARMORS[armor - 1]!.name : null;
  return {
    title: `Regatul, nivelul ${level} din ${BUILDINGS.length}`,
    done: next ? Math.round(((members - from) / (next.members - from)) * 100) : 100,
    next: next ? `Urmează ${next.name}, la ${next.members.toLocaleString("ro-RO")} de membri. Mai lipsesc ${(next.members - members).toLocaleString("ro-RO")}.` : "S-a construit tot ce se putea.",
    dragon: `${worn ? `Dragonul poartă: ${worn}.` : "Dragonul n-are încă armură."}${better ? ` La ${plural(better.boosts, "boost", better.boosts < 20 ? "boosturi" : "de boosturi")}: ${better.name}.` : ""}`,
  };
}
