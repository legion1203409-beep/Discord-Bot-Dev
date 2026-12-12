/**
 * Codurile de activare, partea fără Discord și fără baza de date: forma
 * codului, citirea lui așa cum îl scrie omul și din ce server vine un eveniment.
 */
import { randomBytes } from "node:crypto";

/** Serverul principal: e activ mereu, nu are nevoie de cod. */
export const MAIN_GUILD_ID = "1382035307607883816";

/** Fără 0/O și 1/I/L, ca un cod dictat sau copiat de mână să nu se încurce. */
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const GROUPS = 3;
const GROUP = 4;

export function generateLicenseCode(random: (size: number) => Uint8Array = randomBytes): string {
  const bytes = random(GROUPS * GROUP);
  let raw = "";
  for (const byte of bytes) raw += ALPHABET[byte % ALPHABET.length];
  return `RC-${raw.match(new RegExp(`.{${GROUP}}`, "g"))!.join("-")}`;
}

/**
 * Codul scris de om, adus la forma păstrată: majuscule, fără spații, cu sau fără
 * cratime și cu sau fără „RC”. Întoarce null pentru orice nu poate fi un cod.
 */
export function normalizeLicenseCode(input: string): string | null {
  let flat = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (flat.length === GROUPS * GROUP + 2 && flat.startsWith("RC")) flat = flat.slice(2);
  if (flat.length !== GROUPS * GROUP) return null;
  for (const char of flat) if (!ALPHABET.includes(char)) return null;
  return `RC-${flat.match(new RegExp(`.{${GROUP}}`, "g"))!.join("-")}`;
}

/** Evenimentele care trec mereu, oricare ar fi serverul (conexiunea, ieșirea de pe server). */
export const ALWAYS_PASS_EVENTS = new Set([
  "ready", "clientReady", "guildDelete", "guildUnavailable", "error", "warn", "debug", "invalidated",
  "shardReady", "shardResume", "shardDisconnect", "shardError", "shardReconnecting", "cacheSweep",
]);

type Loose = { [key: string]: unknown } | null | undefined;

/** Serverul unui eveniment Discord, din primele lui argumente. `isGuild` recunoaște obiectul Guild. */
export function guildIdFromEventArgs(args: readonly unknown[], isGuild: (value: unknown) => boolean): string | null {
  for (const arg of args.slice(0, 2)) {
    if (!arg || typeof arg !== "object") continue;
    if (isGuild(arg)) return String((arg as { id: unknown }).id);
    const value = arg as Loose;
    if (typeof value?.guildId === "string") return value.guildId;
    const guild = value?.guild as Loose;
    if (guild && typeof guild.id === "string") return guild.id;
    const message = value?.message as Loose;
    if (message && typeof message.guildId === "string") return message.guildId;
    const data = value?.d as Loose;
    if (data && typeof data.guild_id === "string") return data.guild_id;
  }
  return null;
}

/** Câte încercări greșite de /activare are un server, într-o fereastră. */
export class AttemptLimiter {
  private readonly hits = new Map<string, number[]>();
  constructor(private readonly max = 5, private readonly windowMs = 10 * 60_000) {}
  blocked(key: string, now = Date.now()): boolean {
    const recent = (this.hits.get(key) ?? []).filter((at) => now - at < this.windowMs);
    this.hits.set(key, recent);
    return recent.length >= this.max;
  }
  fail(key: string, now = Date.now()): void {
    this.hits.set(key, [...(this.hits.get(key) ?? []).filter((at) => now - at < this.windowMs), now]);
  }
}
