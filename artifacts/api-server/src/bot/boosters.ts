/** Animația cu toți cei care dau boost acum, trimisă din panou pe canalul ales. */
import type { Client } from "discord.js";
import { logger } from "../lib/logger";
import { avatarOf, canAttach, gateLook, renderCard } from "./cards";

export class BoostersPostError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
const SHOWN = 24;

export async function postBoosters(client: Client | null, guildId: string, channelId: string): Promise<{ url: string; count: number }> {
  const channel = await client?.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased() || !("guild" in channel) || channel.guild.id !== guildId || !("send" in channel)) throw new BoostersPostError(404, "Nu găsesc canalul ales pe server.");
  if (!canAttach(channel)) throw new BoostersPostError(403, "Botul nu poate pune imagini acolo. Dă-i pe canal: Vezi canalul, Trimite mesaje și Atașează fișiere.");
  const guild = channel.guild;
  await guild.members.fetch().catch(() => null);
  const all = [...guild.members.cache.values()].filter((member) => member.premiumSince && !member.user.bot).sort((a, b) => a.premiumSince!.getTime() - b.premiumSince!.getTime());
  if (!all.length) throw new BoostersPostError(409, "Nimeni nu dă boost serverului acum.");
  const people = await Promise.all(all.slice(0, SHOWN).map(async (member) => ({ name: member.displayName, avatar: await avatarOf(member) })));
  const card = await renderCard({ kind: "boosters", people, more: all.length - people.length, look: gateLook() }, guildId);
  if (!card) throw new BoostersPostError(503, "Animația n-a ieșit acum. Mai încearcă o dată.");
  try {
    // Îi numește fără să le trimită notificare.
    const names = all.slice(0, 60).map((member) => `<@${member.id}>`).join(" ");
    const sent = await channel.send({ content: `💎 Mulțumim celor care dau boost serverului!\n${names}`, files: [card], allowedMentions: { parse: [] } });
    return { url: sent.url, count: all.length };
  } catch (err) {
    logger.warn({ err, guildId, channelId }, "Boosters message could not be sent");
    throw new BoostersPostError(403, "Botul nu poate scrie acolo. Dă-i pe canal: Vezi canalul, Trimite mesaje și Atașează fișiere.");
  }
}
