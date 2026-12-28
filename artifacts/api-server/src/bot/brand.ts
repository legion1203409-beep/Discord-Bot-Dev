/** Culorile regatului pe Discord, aceleași ca pe site: negru, roșu închis și auriu. */
export const CRIMSON = 0xb3261e;
export const DARK_CRIMSON = 0x7d1a17;
export const GOLD = 0xe0bc7f;
export const BRAND_HEX = "#b3261e";

/** Culorile standard dinainte (auriu, jar). Rămase în setările salvate, înseamnă „n-am ales nimic”. */
const OLD_DEFAULTS = new Set(["#e2b467", "#d8a964", "#a34b2b"]);
export const brandColor = (hex: string) => (OLD_DEFAULTS.has(hex.toLowerCase()) ? BRAND_HEX : hex);
