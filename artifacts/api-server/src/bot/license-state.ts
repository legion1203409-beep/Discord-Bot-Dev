/**
 * Lista serverelor activate cu un cod, în memorie. Separată de license.ts ca s-o
 * poată citi orice modul fără să tragă după el baza de date sau discord.js.
 */
import { MAIN_GUILD_ID } from "./license-core";

const activeGuilds = new Map<string, string>();
let loaded = false;

/** Înlocuiește toată lista (la pornire, din baza de date). */
export function setLicensedGuilds(rows: ReadonlyArray<{ guildId: string; code: string }>): void {
  activeGuilds.clear();
  for (const row of rows) activeGuilds.set(row.guildId, row.code);
  loaded = true;
}
export function markGuildLicensed(guildId: string, code: string): void { activeGuilds.set(guildId, code); }
export function unmarkGuildLicensed(guildId: string): void { activeGuilds.delete(guildId); }
export function licenseCodeOf(guildId: string): string | null { return activeGuilds.get(guildId) ?? null; }

/** Botul are voie să lucreze pe server? Până se citește lista din baza de date, da (nu blocăm din greșeală). */
export function isGuildLicensed(guildId: string): boolean {
  return guildId === MAIN_GUILD_ID || !loaded || activeGuilds.has(guildId);
}
