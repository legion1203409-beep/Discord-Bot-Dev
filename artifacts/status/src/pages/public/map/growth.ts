/** Cum arată regatul: anotimpul, sărbătoarea și ce s-a construit până acum. */
export type Season = "iarna" | "primavara" | "vara" | "toamna";
export type Holiday = "craciun" | "halloween" | null;
export interface Look { season: Season; holiday: Holiday; hour: number; built: number; armor: number; /** Fundal pentru „Bine ai venit”: insula stă la mijloc, deasupra cardului. */ hello?: boolean; homes?: ReadonlyArray<{ name: string; level: number; color: string; boost: boolean }> }

export const BUILDINGS = [
  { id: "moara", name: "Moara", members: 100, text: "se învârte lângă Arenă" },
  { id: "ferma", name: "Ferma", members: 250, text: "cu hambar și lanuri, în spatele Pieței" },
  { id: "portul", name: "Portul zburător", members: 500, text: "cu o corabie care plutește" },
  { id: "farul", name: "Farul", members: 750, text: "noaptea luminează toată insula" },
  { id: "cetatea", name: "Cetatea din nori", members: 1_000, text: "pe insula ei, cu pod de frânghie" },
  { id: "cristalele", name: "Cristalele", members: 1_500, text: "cresc lângă vulcan și strălucesc" },
  { id: "flota", name: "Flota", members: 2_000, text: "două corăbii dau ocol regatului" },
  { id: "statuia", name: "Statuia de aur", members: 3_000, text: "dragonul, turnat în aur" },
  { id: "portalul", name: "Portalul", members: 5_000, text: "se deschide lângă Castel" },
  { id: "gheata", name: "Dragonul de gheață", members: 10_000, text: "al doilea dragon al regatului" },
] as const;
export type BuildingId = (typeof BUILDINGS)[number]["id"];
/** Nivelurile dragonului, după boosturile serverului. Ordinea e folosită și în dragon.js (`armor` = câte sunt atinse). */
export const ARMORS = [
  { name: "Coarne de aur", boosts: 1 },
  { name: "Scântei de aur", boosts: 3 },
  { name: "Platoșă de aur", boosts: 5 },
  { name: "Dragon mare", boosts: 8 },
  { name: "Aripi cu aur", boosts: 12 },
  { name: "Coroană", boosts: 16 },
  { name: "Foc albastru", boosts: 20 },
  { name: "Solzi negri", boosts: 25 },
  { name: "Aripi în flăcări", boosts: 30 },
  { name: "Dragonul Legendar", boosts: 40 },
] as const;

const reached = (steps: readonly number[], value: number) => steps.filter((step) => value >= step).length;
export const builtFor = (members: number) => reached(BUILDINGS.map((item) => item.members), members);
export const armorFor = (boosts: number) => reached(ARMORS.map((item) => item.boosts), boosts);

/** Dragonul acum: nivelul, câte boosturi mai trebuie și cât din drum s-a făcut. */
export function dragonState(boosts: number) {
  const level = armorFor(boosts), next = ARMORS[level] ?? null, from = level ? ARMORS[level - 1]!.boosts : 0;
  return { level, name: level ? ARMORS[level - 1]!.name : "Dragon tânăr", next, missing: next ? next.boosts - boosts : 0, done: next ? Math.round(((boosts - from) / (next.boosts - from)) * 100) : 100 };
}

/** Luna și ora sunt cele din România, oriunde ar fi vizitatorul. */
export function dateLook(now: Date, timeZone = "Europe/Bucharest"): Pick<Look, "season" | "holiday" | "hour"> {
  const part = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone, month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now).map((item) => [item.type, Number(item.value)]));
  const month = part.month!, day = part.day!;
  return {
    season: month === 12 || month < 3 ? "iarna" : month < 6 ? "primavara" : month < 9 ? "vara" : "toamna",
    holiday: month === 12 || (month === 1 && day <= 7) ? "craciun" : (month === 10 && day >= 15) || (month === 11 && day <= 2) ? "halloween" : null,
    hour: part.hour! + part.minute! / 60,
  };
}
