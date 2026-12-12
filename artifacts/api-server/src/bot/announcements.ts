/**
 * Anunțuri din site: textul scris în panou, postat de bot ca embed în canalul
 * ales. Verifică întâi canalul și permisiunile; nu trimite niciodată în alt canal.
 */
import { spawn } from "node:child_process";
import path from "node:path";
import { AttachmentBuilder, ChannelType, EmbedBuilder, PermissionFlagsBits, type Client, type Guild } from "discord.js";
import { logger } from "../lib/logger";

export interface AnnouncementInput {
  channelId: string;
  title: string;
  body: string;
  color: string;
  imageUrl: string;
  /** "" = fără ping, "everyone" = @everyone, altfel ID-ul rolului. */
  mention: string;
  /** Design automat: banner animat cu titlul, secțiuni separate, antet și subsol. */
  design?: boolean;
}

export interface AnnouncementSection {
  name: string;
  value: string;
}

/**
 * Împarte textul în intro + secțiuni: un paragraf care începe cu un rând
 * îngroșat („**🎁 Daily XP**”) devine o secțiune cu titlu. null dacă textul nu
 * încape în limitele Discord pentru secțiuni (atunci rămâne un singur text).
 */
export function splitSections(body: string): { intro: string; sections: AnnouncementSection[] } | null {
  const blocks = body.replace(/\r/g, "").split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  const intro: string[] = [];
  const sections: AnnouncementSection[] = [];
  for (const block of blocks) {
    const [first = "", ...rest] = block.split("\n");
    const heading = /^\*\*([^*]+)\*\*:?$/.exec(first.trim());
    if (heading && rest.join("\n").trim()) {
      sections.push({ name: heading[1]!.trim(), value: rest.join("\n").trim() });
    } else if (sections.length) {
      sections.push({ name: "\u200b", value: block });
    } else {
      intro.push(block);
    }
  }
  if (!sections.length || sections.length > 25) return null;
  if (sections.some((s) => s.name.length > 256 || s.value.length > 1_024)) return null;
  return { intro: intro.join("\n\n"), sections };
}

const BANNER = "anunt.gif";

/** Bannerul animat (Python). null dacă nu se poate desena: anunțul pleacă oricum, fără el. */
export function renderAnnouncementBanner(title: string, kicker: string): Promise<Buffer | null> {
  return new Promise((resolve) => {
    const child = spawn("python3", ["-I", path.join(import.meta.dirname, "announce", "render.py")], { stdio: ["pipe", "pipe", "pipe"] });
    const out: Buffer[] = [];
    let bytes = 0;
    const timer = setTimeout(() => child.kill("SIGKILL"), 10_000);
    child.stdout.on("data", (chunk: Buffer) => { bytes += chunk.length; if (bytes <= 4_000_000) out.push(chunk); });
    child.stderr.resume();
    child.on("error", (err) => { clearTimeout(timer); logger.warn({ err }, "Announcement banner render failed"); resolve(null); });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve(code === 0 && bytes > 0 && bytes <= 4_000_000 ? Buffer.concat(out) : null);
    });
    child.stdin.end(JSON.stringify({ title, kicker }));
  });
}

export const ANNOUNCEMENT_LIMITS = { title: 256, body: 4_000 } as const;

export type AnnouncementResult =
  | { ok: true; messageId: string; url: string }
  | { ok: false; status: number; error: string };

export function buildAnnouncement(
  input: AnnouncementInput,
  design?: { banner: Buffer | null; guildName: string; guildIcon: string | null; botName: string; botAvatar: string | null },
) {
  const embed = new EmbedBuilder()
    .setColor(Number.parseInt(input.color.slice(1), 16))
    .setTimestamp();
  const parts = design ? splitSections(input.body) : null;
  if (parts) {
    if (parts.intro) embed.setDescription(parts.intro);
    embed.addFields(parts.sections);
  } else {
    embed.setDescription(input.body.slice(0, ANNOUNCEMENT_LIMITS.body));
  }
  // Cu banner, titlul e deja pe imagine; altfel rămâne titlul embed-ului.
  if (input.title.trim() && !design?.banner) embed.setTitle(input.title.trim().slice(0, ANNOUNCEMENT_LIMITS.title));
  if (input.imageUrl) embed.setImage(input.imageUrl);
  if (design) {
    embed.setAuthor({ name: design.botName, iconURL: design.botAvatar ?? undefined });
    embed.setFooter({ text: `${design.guildName} · anunț oficial`, iconURL: design.guildIcon ?? undefined });
  }
  const content = input.mention === "everyone" ? "@everyone" : input.mention ? `<@&${input.mention}>` : undefined;
  return {
    content,
    embeds: [embed],
    // Atașamentele apar deasupra embed-ului: bannerul e „coperta” anunțului.
    files: design?.banner ? [new AttachmentBuilder(design.banner, { name: BANNER })] : [],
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
  const design = input.design === false ? undefined : await designFor(client, guild, input);
  const sent = await channel.send(buildAnnouncement(input, design));
  return { ok: true, messageId: sent.id, url: sent.url };
}

async function designFor(client: Client, guild: Guild, input: AnnouncementInput) {
  const banner = input.title.trim() ? await renderAnnouncementBanner(input.title, `Anunț · ${guild.name}`) : null;
  return {
    banner,
    guildName: guild.name,
    guildIcon: guild.iconURL({ size: 64 }),
    botName: client.user?.username ?? "Oracolul Cenușii",
    botAvatar: client.user?.displayAvatarURL({ size: 64 }) ?? null,
  };
}
