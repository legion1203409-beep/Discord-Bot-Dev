/**
 * Anunțuri din site: textul scris în panou, postat de bot ca embed în canalul
 * ales. Verifică întâi canalul și permisiunile; nu trimite niciodată în alt canal.
 */
import { ChannelType, EmbedBuilder, PermissionFlagsBits, type Client } from "discord.js";

export interface AnnouncementInput {
  channelId: string;
  title: string;
  body: string;
  color: string;
  imageUrl: string;
  /** "" = fără ping, "everyone" = @everyone, altfel ID-ul rolului. */
  mention: string;
}

export const ANNOUNCEMENT_LIMITS = { title: 256, body: 4_000 } as const;

export type AnnouncementResult =
  | { ok: true; messageId: string; url: string }
  | { ok: false; status: number; error: string };

export function buildAnnouncement(input: AnnouncementInput) {
  const embed = new EmbedBuilder()
    .setColor(Number.parseInt(input.color.slice(1), 16))
    .setDescription(input.body.slice(0, ANNOUNCEMENT_LIMITS.body))
    .setTimestamp();
  if (input.title.trim()) embed.setTitle(input.title.trim().slice(0, ANNOUNCEMENT_LIMITS.title));
  if (input.imageUrl) embed.setImage(input.imageUrl);
  const content = input.mention === "everyone" ? "@everyone" : input.mention ? `<@&${input.mention}>` : undefined;
  return {
    content,
    embeds: [embed],
    allowedMentions: input.mention === "everyone"
      ? { parse: ["everyone" as const] }
      : { parse: [] as never[], roles: input.mention ? [input.mention] : [] },
  };
}

export async function sendAnnouncement(client: Client | null, guildId: string, input: AnnouncementInput): Promise<AnnouncementResult> {
  if (!client?.isReady()) return { ok: false, status: 503, error: "Botul nu e online acum. Încearcă din nou în câteva momente." };
  const guild = await client.guilds.fetch(guildId).catch(() => null);
  if (!guild) return { ok: false, status: 404, error: "Botul nu este în serverul selectat." };
  const channel = await guild.channels.fetch(input.channelId).catch(() => null);
  if (!channel || channel.guildId !== guildId) return { ok: false, status: 400, error: "Canalul ales nu există în acest server (sau botul nu îl vede)." };
  if (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement) {
    return { ok: false, status: 400, error: `#${channel.name} nu e un canal de text sau de anunțuri.` };
  }
  const me = guild.members.me ?? await guild.members.fetchMe().catch(() => null);
  const perms = me ? channel.permissionsFor(me) : null;
  const needed: Array<[bigint, string]> = [
    [PermissionFlagsBits.ViewChannel, "View Channel"],
    [PermissionFlagsBits.SendMessages, "Send Messages"],
    [PermissionFlagsBits.EmbedLinks, "Embed Links"],
  ];
  if (input.mention === "everyone") needed.push([PermissionFlagsBits.MentionEveryone, "Mention Everyone"]);
  if (input.mention && input.mention !== "everyone") {
    const role = await guild.roles.fetch(input.mention).catch(() => null);
    if (!role) return { ok: false, status: 400, error: "Rolul ales pentru ping nu mai există." };
    if (!role.mentionable) needed.push([PermissionFlagsBits.MentionEveryone, "Mention Everyone (rolul nu poate fi menționat de oricine)"]);
  }
  const missing = needed.filter(([flag]) => !perms?.has(flag)).map(([, name]) => name);
  if (missing.length) return { ok: false, status: 400, error: `Botului îi lipsesc în #${channel.name}: ${missing.join(", ")}.` };
  const sent = await channel.send(buildAnnouncement(input));
  return { ok: true, messageId: sent.id, url: sent.url };
}
