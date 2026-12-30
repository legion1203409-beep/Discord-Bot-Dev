/**
 * Anunțuri din site: textul scris în panou, postat de bot ca embed în canalul
 * ales. Verifică întâi canalul și permisiunile; nu trimite niciodată în alt canal.
 */
import { CRIMSON } from "./brand";
import { spawn } from "node:child_process";
import path from "node:path";
import { AttachmentBuilder, ChannelType, EmbedBuilder, PermissionFlagsBits, type Client, type Guild } from "discord.js";
import { pool } from "@workspace/db";
import { logger } from "../lib/logger";
import { loadCardTheme } from "./card-theme";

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
  /** O imagine încărcată din panou (data URL png/jpeg/gif/webp); are întâietate față de link. */
  imageData?: string;
}

const UPLOAD_TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" };
export const ANNOUNCEMENT_IMAGE_MAX_BYTES = 8 * 1024 * 1024;

/** Imaginea încărcată, ca fișier; null dacă nu e o imagine bună. */
export function decodeAnnouncementImage(dataUrl: string): { buffer: Buffer; name: string } | null {
  const match = /^data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl);
  if (!match) return null;
  const buffer = Buffer.from(match[2]!, "base64");
  if (!buffer.length || buffer.length > ANNOUNCEMENT_IMAGE_MAX_BYTES) return null;
  return { buffer, name: `imagine.${UPLOAD_TYPES[match[1]!]}` };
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

/** Bannerul animat: crainicii cu poza botului și a serverului; la nevoie, cel simplu. null dacă nu se poate desena: anunțul pleacă oricum, fără el. */
export async function renderAnnouncementBanner(title: string, kicker: string, guild?: Pick<Guild, "id" | "name" | "iconURL">, botAvatar?: string | null): Promise<Buffer | null> {
  if (guild) {
    const [{ renderCard }, { smallImage }] = await Promise.all([import("./cards"), import("./staff-ranks")]);
    const [icon, bot] = await Promise.all([smallImage(guild.iconURL?.({ extension: "png", forceStatic: true, size: 256 })), smallImage(botAvatar)]);
    const film = await renderCard({ kind: "news", title, kicker, server: guild.name, icon, bot }, guild.id);
    if (film) return film.attachment;
  }
  return renderBanner({ title, kicker }, "render.py", guild?.id);
}

export type RankCardInput = {
  kind: "promote" | "demote"; name: string; username: string; from: string; to: string;
  avatar: Buffer | null; icon: Buffer | null;
};

/** Cardul de urcare sau coborâre în grad. null dacă nu se poate desena: anunțul pleacă doar cu text. */
export async function renderRankCard(input: RankCardInput, guildId?: string): Promise<Buffer | null> {
  if (input.kind === "promote") {
    const { renderCard } = await import("./cards");
    const film = await renderCard({ kind: "grade", name: input.name, from: input.from, to: input.to, avatar: input.avatar }, guildId);
    if (film) return film.attachment;
  }
  return renderBanner({ ...input, avatar: input.avatar?.toString("base64") ?? null, icon: input.icon?.toString("base64") ?? null }, "render.py", guildId);
}

/** Discord primește până la 10 MB de la un bot; poarta de la boost are în jur de 4. */
const MAX_BANNER_BYTES = 8_000_000;

export async function renderBanner(card: object, script: "render.py" | "cards.py" | "look.py" = "render.py", guildId?: string | null): Promise<Buffer | null> {
  const input = guildId && !("theme" in card && card.theme) ? { ...card, theme: await loadCardTheme(guildId) } : card;
  return new Promise((resolve) => {
    const child = spawn("python3", ["-I", path.join(import.meta.dirname, "announce", script)], { stdio: ["pipe", "pipe", "pipe"] });
    const out: Buffer[] = [];
    let bytes = 0;
    // Filmele 3D au zeci de cadre mari și nu se fac în fața cuiva care așteaptă un răspuns.
    const slow = script === "cards.py" && !("simple" in card && card.simple);
    // Un proces oprit poate lăsa țevile deschise și „close” să nu mai vină: nu-l așteptăm.
    const timer = setTimeout(() => {
      logger.warn({ script, kind: "kind" in card ? card.kind : undefined }, "Card render took too long and was stopped");
      child.kill("SIGKILL");
      resolve(null);
    }, slow ? 40_000 : 10_000);
    child.stdout.on("data", (chunk: Buffer) => { bytes += chunk.length; if (bytes <= MAX_BANNER_BYTES) out.push(chunk); });
    child.stderr.resume();
    child.on("error", (err) => { clearTimeout(timer); logger.warn({ err }, "Announcement banner render failed"); resolve(null); });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve(code === 0 && bytes > 0 && bytes <= MAX_BANNER_BYTES ? Buffer.concat(out) : null);
    });
    // Dacă Python moare înainte să citească tot, „close” se ocupă; fără asta ar pica procesul (EPIPE).
    child.stdin.on("error", () => undefined);
    child.stdin.end(JSON.stringify(input));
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
  const upload = input.imageData ? decodeAnnouncementImage(input.imageData) : null;
  if (upload) embed.setImage(`attachment://${upload.name}`);
  else if (input.imageUrl) embed.setImage(input.imageUrl);
  if (design) {
    embed.setAuthor({ name: design.botName, iconURL: design.botAvatar ?? undefined });
    embed.setFooter({ text: `${design.guildName} · anunț oficial`, iconURL: design.guildIcon ?? undefined });
  }
  const content = input.mention === "everyone" ? "@everyone" : input.mention ? `<@&${input.mention}>` : undefined;
  return {
    content,
    embeds: [embed],
    // Atașamentele apar deasupra embed-ului: bannerul e „coperta” anunțului.
    files: [
      ...(design?.banner ? [new AttachmentBuilder(design.banner, { name: BANNER })] : []),
      ...(upload ? [new AttachmentBuilder(upload.buffer, { name: upload.name })] : []),
    ],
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

/**
 * Editează un anunț trimis de bot: același text, altă formă. Fără imagine nouă,
 * imaginea încărcată data trecută rămâne; bannerul se desenează din nou după titlu.
 */
export async function editAnnouncement(client: Client | null, guildId: string, messageId: string, input: AnnouncementInput): Promise<AnnouncementResult> {
  if (!client?.isReady()) return { ok: false, status: 503, error: "Botul nu e online acum. Încearcă din nou în câteva momente." };
  const guild = await client.guilds.fetch(guildId).catch(() => null);
  if (!guild) return { ok: false, status: 404, error: "Botul nu este în serverul selectat." };
  const channel = await guild.channels.fetch(input.channelId).catch(() => null);
  if (!channel || channel.guildId !== guildId || !channel.isTextBased()) return { ok: false, status: 400, error: "Canalul anunțului nu mai există." };
  const message = await channel.messages.fetch(messageId).catch(() => null);
  if (!message) return { ok: false, status: 404, error: "Anunțul nu mai există (poate a fost șters)." };
  if (message.author.id !== client.user?.id) return { ok: false, status: 400, error: "Pot edita doar anunțurile trimise de bot." };
  const design = input.design === false ? undefined : await designFor(client, guild, input);
  const payload = buildAnnouncement(input, design);
  // Imaginea încărcată data trecută rămâne, dacă nu vine alta și nu e pus un link.
  const keep = !input.imageData && !input.imageUrl
    ? [...message.attachments.values()].filter((attachment) => /^imagine\.(png|jpg|gif|webp)$/.test(attachment.name))
    : [];
  if (keep[0]) payload.embeds[0]!.setImage(`attachment://${keep[0].name}`);
  const edited = await message.edit({
    content: payload.content ?? "",
    embeds: payload.embeds,
    files: payload.files,
    attachments: keep,
    allowedMentions: { parse: [] },
  });
  return { ok: true, messageId: edited.id, url: edited.url };
}

/**
 * Ultimele anunțuri trimise din panou, cu textul lor, ca să poată fi editate.
 * Cele trimise înainte ca panoul să păstreze textul sunt refăcute din mesajul
 * de pe Discord (titlul de pe banner nu se poate citi înapoi: rămâne gol).
 */
export async function listRecentAnnouncements(guildId: string, client: Client | null = null, limit = 10) {
  const { rows } = await pool.query<{ target_id: string; detail: Record<string, unknown>; created_at: Date }>(
    `SELECT target_id, detail, created_at FROM moderation_audit_logs
     WHERE guild_id = $1 AND event_type = 'announcement.published'
     ORDER BY created_at DESC LIMIT $2`,
    [guildId, limit * 2],
  ).catch(() => ({ rows: [] }));
  const seen = new Set<string>();
  const items: Array<{ channelId: string; messageId: string; sentAt: string; input: Record<string, unknown>; recovered?: boolean }> = [];
  for (const row of rows) {
    if (items.length >= limit) break;
    const detail = row.detail ?? {};
    const messageId = typeof detail.messageId === "string" ? detail.messageId : null;
    if (!messageId || seen.has(messageId)) continue;
    seen.add(messageId);
    const stored = detail.input && typeof detail.input === "object" ? detail.input as Record<string, unknown> : null;
    const input = stored ?? await recoverAnnouncement(client, guildId, row.target_id, messageId);
    if (!input) continue;
    items.push({ channelId: row.target_id, messageId, sentAt: new Date(row.created_at).toISOString(), input, ...(stored ? {} : { recovered: true }) });
  }
  return items;
}

/** Reface textul unui anunț vechi din mesajul de pe Discord; null dacă mesajul nu mai există. */
async function recoverAnnouncement(client: Client | null, guildId: string, channelId: string, messageId: string): Promise<Record<string, unknown> | null> {
  if (!client?.isReady()) return null;
  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!channel || !channel.isTextBased() || !("guildId" in channel) || channel.guildId !== guildId) return null;
  const message = await channel.messages.fetch(messageId).catch(() => null);
  const embed = message?.embeds[0];
  if (!message || !embed) return null;
  const sections = embed.fields.map((field) => `${field.name.startsWith("**") ? field.name : `**${field.name}**`}\n${field.value}`);
  const body = [embed.description ?? "", ...sections].filter(Boolean).join("\n\n").slice(0, ANNOUNCEMENT_LIMITS.body);
  const role = /<@&(\d+)>/.exec(message.content ?? "")?.[1];
  const imageUrl = embed.image?.url && !/\/imagine\.(png|jpg|gif|webp)/.test(embed.image.url) ? embed.image.url : "";
  return {
    title: embed.title ?? "",
    body,
    color: `#${(embed.color ?? CRIMSON).toString(16).padStart(6, "0")}`,
    imageUrl,
    mention: (message.content ?? "").includes("@everyone") ? "everyone" : role ?? "",
    design: Boolean(embed.author),
    hadUpload: [...message.attachments.values()].some((attachment) => /^imagine\./.test(attachment.name)),
  };
}

async function designFor(client: Client, guild: Guild, input: AnnouncementInput) {
  const banner = input.title.trim() ? await renderAnnouncementBanner(input.title, `Anunț · ${guild.name}`, guild, client.user?.displayAvatarURL({ extension: "png", forceStatic: true, size: 256 })) : null;
  return {
    banner,
    guildName: guild.name,
    guildIcon: guild.iconURL({ size: 64 }),
    botName: client.user?.username ?? "Oracolul Cenușii",
    botAvatar: client.user?.displayAvatarURL({ size: 64 }) ?? null,
  };
}
