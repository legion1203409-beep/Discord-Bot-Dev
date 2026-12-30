/** Tema pozelor botului (api-server/src/bot/card-theme.ts). */
export type ScrollTheme = { name: string; roll: string; seal: string; glow: string; sparks: string; motion: "embers" | "snow" | "stars" | "none" };
/** Teme gata făcute; prima e cea implicită din bot. */
export const SCROLL_THEMES: readonly ScrollTheme[] = [
  { name: "Regat", roll: "#e6bb80", seal: "#a01612", glow: "#8f1511", sparks: "#ff7d4d", motion: "embers" },
  { name: "Jar", roll: "#e6b480", seal: "#9e1e1a", glow: "#a83c14", sparks: "#ffb060", motion: "embers" },
  { name: "Gheață", roll: "#8fc4e8", seal: "#1f6fb2", glow: "#1f5f96", sparks: "#e8f6ff", motion: "snow" },
  { name: "Noapte", roll: "#8b6fd6", seal: "#c9a23c", glow: "#4a2f9a", sparks: "#d9c8ff", motion: "stars" },
  { name: "Pădure", roll: "#7d9a56", seal: "#2f6b3a", glow: "#2f6b2a", sparks: "#d6ff8a", motion: "embers" },
  { name: "Cenușă", roll: "#cf9468", seal: "#d4551f", glow: "#c2410c", sparks: "#ff9a4d", motion: "embers" },
  { name: "Crăciun", roll: "#c9a24a", seal: "#1f7a45", glow: "#a01f28", sparks: "#ffffff", motion: "snow" },
];
/** Sălile cu lumină caldă iau culoarea temei, celelalte o păstrează pe a lor (api-server/src/bot/card-theme.ts). */
const WARM_HALLS = new Set(["general", "staff", "verify", "rules", "respect", "ads", "crown", "ticket", "profile", "eye", "scroll", "hourglass", "ghid"]);
export const hallColor = (theme: ScrollTheme, scene: string, own: string): string =>
  WARM_HALLS.has(scene) && theme.glow !== SCROLL_THEMES[0]!.glow ? theme.glow : own;
export const MOTIONS: ReadonlyArray<readonly [ScrollTheme["motion"], string]> = [["embers", "Scântei"], ["snow", "Fulgi"], ["stars", "Stele"], ["none", "Nimic"]];
