/** Tema pozelor botului (api-server/src/bot/card-theme.ts). */
export type ScrollTheme = { name: string; paper: string; ink: string; roll: string; seal: string; glow: string; sparks: string; motion: "embers" | "snow" | "stars" | "none" };
/** Teme gata făcute; prima e cea implicită din bot. */
export const SCROLL_THEMES: readonly ScrollTheme[] = [
  { name: "Regat", paper: "#e2caa2", ink: "#3b1210", roll: "#e6bb80", seal: "#a01612", glow: "#8f1511", sparks: "#ff7d4d", motion: "embers" },
  { name: "Pergament", paper: "#dec292", ink: "#422210", roll: "#e6b480", seal: "#9e1e1a", glow: "#a83c14", sparks: "#ffb060", motion: "embers" },
  { name: "Gheață", paper: "#d6ebf7", ink: "#12324a", roll: "#8fc4e8", seal: "#1f6fb2", glow: "#1f5f96", sparks: "#e8f6ff", motion: "snow" },
  { name: "Noapte", paper: "#2a2440", ink: "#efe6ff", roll: "#8b6fd6", seal: "#c9a23c", glow: "#4a2f9a", sparks: "#d9c8ff", motion: "stars" },
  { name: "Pădure", paper: "#dfe3bd", ink: "#22361c", roll: "#7d9a56", seal: "#2f6b3a", glow: "#2f6b2a", sparks: "#d6ff8a", motion: "embers" },
  { name: "Cenușă", paper: "#3a3532", ink: "#f3e3cf", roll: "#cf9468", seal: "#d4551f", glow: "#c2410c", sparks: "#ff9a4d", motion: "embers" },
  { name: "Crăciun", paper: "#f4ead6", ink: "#4a1414", roll: "#c9a24a", seal: "#1f7a45", glow: "#a01f28", sparks: "#ffffff", motion: "snow" },
];
export const MOTIONS: ReadonlyArray<readonly [ScrollTheme["motion"], string]> = [["embers", "Scântei"], ["snow", "Fulgi"], ["stars", "Stele"], ["none", "Nimic"]];
