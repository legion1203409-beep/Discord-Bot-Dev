import type { PublicMap, PublicPlace } from "../../../hooks/public/use-map";
import { plural } from "../home/trends";

/** Cât de plin e un loc, de la 0 la 100; la voce contează oamenii. Aceeași socoteală ca lumina din world.js. */
export const fullness = (place: Pick<PublicPlace, "messages" | "people">, voice = false): number =>
  Math.round((1 - Math.exp(-(voice ? place.people / 4.5 : place.messages / 42))) * 100);

export function agoText(at: number | null, now: number): string {
  if (!at) return "–";
  const seconds = Math.max(1, Math.round((now - at) / 1000));
  return seconds < 60 ? `${seconds} s` : seconds < 3_600 ? `${Math.round(seconds / 60)} min` : "peste o oră";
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
