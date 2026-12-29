/**
 * Cine se plimbă acum pe Harta Regatului. Totul stă doar în memorie: unde ești,
 * cum te cheamă și dacă faci cu mâna. La câteva secunde după ce închizi pagina dispari.
 */
import { randomUUID } from "node:crypto";
import type { Guild } from "discord.js";
import { z } from "zod";
import { getConfigCached } from "./config-cache";
import { HomeError } from "./home-style";
import { isHomeHidden } from "./homes";

const GONE_MS = 8_000, WAVE_MS = 4_000, NAME_MS = 300_000, MAX = 60, MAX_GUESTS = 25, EDGE = 90;
export interface Walker { id: string; name: string; x: number; z: number; wave: boolean }
type Entry = { token: string; id: string; userId: string | null; name: string; namedAt: number; x: number; z: number; at: number; wavedAt: number };
const people = new Map<string, Entry>();

const coord = z.number().min(-EDGE).max(EDGE);
const stepSchema = z.object({ token: z.string().max(60).nullish(), x: coord, z: coord, wave: z.boolean().default(false), leave: z.boolean().default(false) });

const clean = (now: number) => { for (const [token, entry] of people) if (now - entry.at > GONE_MS) people.delete(token); };
const isOpen = async (guild: Guild) => { const { kingdomMap } = await getConfigCached(guild.id); return kingdomMap.enabled && kingdomMap.walkers; };
async function nameOf(guild: Guild, userId: string | null): Promise<string> {
  if (!userId) return "Vizitator";
  const [hidden, member] = await Promise.all([isHomeHidden(guild.id, userId), guild.members.cache.get(userId) ?? guild.members.fetch(userId).catch(() => null)]);
  return hidden || !member ? "Un membru" : member.displayName.replace(/\s+/g, " ").trim().slice(0, 32) || "Un membru";
}
const listFor = (now: number, mine?: string): Walker[] => [...people.values()].filter((entry) => entry.token !== mine)
  .map(({ id, name, x, z: depth, wavedAt }) => ({ id, name, x, z: depth, wave: now - wavedAt < WAVE_MS }));

/** Ce văd cei care doar privesc harta. */
export async function watchWalkers(guild: Guild, now = Date.now()): Promise<Walker[]> {
  clean(now);
  return people.size && await isOpen(guild) ? listFor(now) : [];
}
export function walkerCount(now = Date.now()): number { clean(now); return people.size; }

/** Un pas: spune unde ești și primești unde sunt ceilalți. `token` e doar al tău; pe ceilalți îi știi după `id`. */
export async function stepWalker(guild: Guild, userId: string | null, input: unknown, now = Date.now()): Promise<{ token: string | null; name: string; people: Walker[] }> {
  const step = stepSchema.safeParse(input);
  if (!step.success) throw new HomeError(400, "Poziția nu s-a citit bine.");
  if (!(await isOpen(guild))) throw new HomeError(403, "Oamenii de pe hartă sunt ascunși pentru moment.");
  clean(now);
  const { x, z: depth, wave, leave } = step.data, known = step.data.token ? people.get(step.data.token) : undefined;
  // Un cont care s-a conectat între timp primește alt loc, cu numele lui.
  let entry = known?.userId === userId ? known : undefined;
  if (known && !entry) people.delete(known.token);
  if (leave) { if (entry) people.delete(entry.token); return { token: null, name: "", people: [] }; }
  if (!entry) {
    const name = await nameOf(guild, userId);
    // Același om în două file de browser apare o singură dată.
    if (userId) for (const other of [...people.values()]) if (other.userId === userId) people.delete(other.token);
    const guests = [...people.values()].filter((item) => !item.userId).length;
    if (people.size >= MAX || (!userId && guests >= MAX_GUESTS)) return { token: null, name, people: listFor(now) };
    entry = { token: randomUUID(), id: randomUUID().slice(0, 8), userId, name, namedAt: now, x, z: depth, at: now, wavedAt: -Infinity };
    people.set(entry.token, entry);
  } else if (now - entry.namedAt > NAME_MS) { entry.namedAt = now; entry.name = await nameOf(guild, userId); }
  Object.assign(entry, { x, z: depth, at: now, ...(wave ? { wavedAt: now } : {}) });
  return { token: entry.token, name: entry.name, people: listFor(now, entry.token) };
}
export const __walkers = { people };
