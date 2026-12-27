/** Emoji-ul capitolelor, la fel ca în bot (api-server/src/bot/rulebook.ts). */
const CHAPTER_LOOK: ReadonlyArray<readonly [RegExp, string]> = [
  [/respect|comport|civiliz|limbaj|politet/, "🤝"], [/voce|vocal|voice|microfon/, "🎙️"], [/reclam|promov|link|publicit/, "📢"], [/sigur|protec|date|confiden|varst/, "🛡️"],
  [/staff|echip|moder|admin/, "👑"], [/tichet|ajutor|suport/, "🎫"], [/partener|alian/, "🤝"], [/profil|nume|poz|identit|avatar/, "🪪"], [/bot|comenz/, "🤖"], [/joc|event|eveniment/, "🎲"], [/chat|mesaj|scris|canal|text|spam/, "💬"],
];

/** Titlul cu emoji: al omului dacă a pus unul, altfel unul potrivit. */
export function decoratedTitle(title: string): string {
  if (/^\p{Extended_Pictographic}/u.test(title)) return title;
  const key = title.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return `${CHAPTER_LOOK.find(([pattern]) => pattern.test(key))?.[1] ?? "📖"} ${title}`;
}

export type ScrollTheme = { name: string; paper: string; ink: string; roll: string; seal: string; glow: string; sparks: string; motion: "embers" | "snow" | "stars" | "none" };
/** Teme gata făcute; prima e cea implicită din bot. */
export const SCROLL_THEMES: readonly ScrollTheme[] = [
  { name: "Pergament", paper: "#dec292", ink: "#422210", roll: "#e6b480", seal: "#9e1e1a", glow: "#a83c14", sparks: "#ffb060", motion: "embers" },
  { name: "Gheață", paper: "#d6ebf7", ink: "#12324a", roll: "#8fc4e8", seal: "#1f6fb2", glow: "#1f5f96", sparks: "#e8f6ff", motion: "snow" },
  { name: "Noapte", paper: "#2a2440", ink: "#efe6ff", roll: "#8b6fd6", seal: "#c9a23c", glow: "#4a2f9a", sparks: "#d9c8ff", motion: "stars" },
  { name: "Pădure", paper: "#dfe3bd", ink: "#22361c", roll: "#7d9a56", seal: "#2f6b3a", glow: "#2f6b2a", sparks: "#d6ff8a", motion: "embers" },
  { name: "Cenușă", paper: "#3a3532", ink: "#f3e3cf", roll: "#8d7a6b", seal: "#d4551f", glow: "#c2410c", sparks: "#ff9a4d", motion: "embers" },
  { name: "Crăciun", paper: "#f4ead6", ink: "#4a1414", roll: "#c9a24a", seal: "#1f7a45", glow: "#a01f28", sparks: "#ffffff", motion: "snow" },
];
export const MOTIONS: ReadonlyArray<readonly [ScrollTheme["motion"], string]> = [["embers", "Scântei"], ["snow", "Fulgi"], ["stars", "Stele"], ["none", "Nimic"]];
