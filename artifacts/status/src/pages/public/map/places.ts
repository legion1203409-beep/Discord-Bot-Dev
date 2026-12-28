/** Locurile de pe hartă: numele, vorba lor și unde stau pe insulă. Aceleași id-uri ca în bot/kingdom-map.ts. */
export interface KingdomPlace { id: string; name: string; text: string; voice?: boolean; x: number; z: number; y: number; r: number; top: number }

export const KINGDOM: readonly KingdomPlace[] = [
  { id: "castel", name: "Castelul", text: "De aici se dau veștile mari ale regatului.", x: 1, z: -12, y: 4.4, r: 4.6, top: 9.5 },
  { id: "taverna", name: "Taverna", text: "Aici se strânge toată lumea la povești.", x: 2.6, z: .8, y: .9, r: 2.8, top: 4.6 },
  { id: "piata", name: "Piața", text: "Tarabe, strigăte și glume proaste.", x: 8, z: -5, y: 1.1, r: 2.7, top: 3.2 },
  { id: "galeria", name: "Galeria", text: "Pozele cu care se laudă membrii.", x: 14.4, z: -3.6, y: 1.2, r: 2.2, top: 4 },
  { id: "arena", name: "Arena", text: "Fazan, coechipieri și revanșe.", x: 12.8, z: 4.6, y: .9, r: 3.1, top: 3.6 },
  { id: "hanul", name: "Hanul", voice: true, text: "Camerele unde se vorbește cu vocea.", x: 4.4, z: 8.4, y: .7, r: 2.6, top: 4.6 },
  { id: "poarta", name: "Poarta", text: "Pe aici intră cei noi.", x: 10.6, z: 13, y: .6, r: 2.2, top: 4.6 },
  { id: "turnul", name: "Turnul Oracolului", text: "Întrebi, iar Oracolul îți răspunde.", x: -12.6, z: 3, y: 2.2, r: 2.3, top: 7 },
  { id: "sfatul", name: "Casa Sfatului", text: "Staff-ul te ajută cu orice problemă.", x: -9.6, z: 11, y: 1, r: 2.2, top: 3.8 },
  { id: "solia", name: "Solia", text: "Aici se leagă parteneriatele.", x: -3.2, z: -5.6, y: 1.6, r: 2, top: 4.4 },
];

export const PLACE_NAMES: Record<string, string> = Object.fromEntries(KINGDOM.map((place) => [place.id, place.name]));
