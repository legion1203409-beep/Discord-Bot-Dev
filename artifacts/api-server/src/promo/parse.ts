/**
 * Postările din canalul de promovare, pe înțelesul site-ului: din textul unui
 * mesaj scoatem invitația, descrierea și pozele.
 *
 * Fără discord.js și fără bază de date, ca să se poată testa singur. Pe site
 * nu ajunge niciodată un link scris de membru: butonul „Intră pe server” e
 * făcut de aici, doar din codul invitației, deci doar spre discord.gg.
 */

export const PROMO_LIMITS = {
  title: 100,
  description: 2_000,
  excerpt: 240,
  images: 4,
  invitesPerMessage: 5,
} as const;

export interface PromoAttachmentLike {
  url: string;
  name?: string | null;
  contentType?: string | null;
}

export interface PromoEmbedLike {
  image?: { url?: string | null; proxyURL?: string | null } | null;
}

/**
 * Un mesaj, cât ne trebuie din el. discord.js îl dă ca Message, iar testele ca
 * obiect simplu.
 */
export interface PromoMessageLike {
  id: string;
  guildId: string | null;
  channelId: string;
  /** Textul cu mențiunile transformate în nume (Message#cleanContent). */
  cleanContent: string;
  createdTimestamp: number;
  editedTimestamp?: number | null;
  author: { id: string; bot: boolean; username: string; globalName?: string | null };
  member?: { displayName?: string | null } | null;
  attachments: { values(): Iterable<PromoAttachmentLike> };
  embeds: ReadonlyArray<PromoEmbedLike>;
}

export interface PromoDraft {
  guildId: string;
  channelId: string;
  messageId: string;
  authorId: string;
  /** Doar pentru panou; pe site nu se arată. */
  authorName: string;
  inviteCodes: string[];
  /** Textul curățat, fără linkurile de invitație (le înlocuiește butonul). */
  text: string;
  images: string[];
  /** Când expiră cel dintâi link de poză (Discord le semnează cu o dată de expirare). */
  imagesExpireAt: Date | null;
  postedAt: Date;
  editedAt: Date | null;
}

/**
 * discord.gg/cod, discord.com/invite/cod, discordapp.com/invite/cod. Marginea
 * din față oprește „evildiscord.gg/x”; codul are doar litere, cifre și liniuță.
 */
const INVITE_PATTERN =
  /(?<![\w.-])(?:https?:\/\/)?(?:www\.)?(?:discord\.gg|discord(?:app)?\.com\/invite)\/([A-Za-z0-9-]{2,32})(?![A-Za-z0-9-])/gi;

export function extractInviteCodes(text: string): string[] {
  const codes: string[] = [];
  const seen = new Set<string>();
  for (const match of text.matchAll(INVITE_PATTERN)) {
    const code = match[1]!;
    const key = code.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    codes.push(code);
    if (codes.length >= PROMO_LIMITS.invitesPerMessage) break;
  }
  return codes;
}

/** Singurul link spre un server pe care îl scoate site-ul. */
export const inviteUrl = (code: string) => `https://discord.gg/${code}`;

export const discordMessageUrl = (guildId: string, channelId: string, messageId: string) =>
  `https://discord.com/channels/${guildId}/${channelId}/${messageId}`;

/**
 * Textul unui mesaj, bun de arătat pe site: fără linkurile de invitație,
 * emoji-uri personalizate sau semne de formatare, cu rânduri goale puține și
 * tăiat la limită.
 */
export function cleanPromoText(raw: string, max: number = PROMO_LIMITS.description): string {
  const text = raw
    .replace(/​/g, "")
    .replace(INVITE_PATTERN, "")
    // Ce a rămas din <link> după ce linkul a plecat.
    .replace(/<\s*>/g, "")
    .replace(/<a?:\w+:\d+>/g, "")
    .replace(/(\*\*|__|~~|\|\|)/g, "")
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:#{1,3}\s+|>\s?)/, "").replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

/** Începutul textului, într-o singură bucată, pentru cardul din listă. */
export function promoExcerpt(text: string, max: number = PROMO_LIMITS.excerpt): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

/** Prima linie a textului, dacă nu avem numele serverului din invitație. */
export function deriveTitle(text: string, fallback: string): string {
  const firstLine = text
    .split("\n")
    .map((line) => line.replace(/https?:\/\/\S+/g, "").trim())
    .find((line) => line.length > 0);
  if (!firstLine) return fallback;
  return promoExcerpt(firstLine, PROMO_LIMITS.title);
}

const IMAGE_NAME = /\.(?:png|jpe?g|gif|webp)(?:$|\?)/i;

/**
 * Pozele se iau doar de pe serverele Discord: nu punem pe site imagini de pe
 * oriunde (urmăritoare sau nepotrivite) doar pentru că a pus cineva un link.
 */
function isDiscordImageHost(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  return host === "cdn.discordapp.com" || host === "media.discordapp.net" || /^images-ext-\d+\.discordapp\.net$/.test(host);
}

/** Data de expirare dintr-un link de atașament Discord (?ex=, secunde în hexazecimal), dacă există. */
export function attachmentExpiry(url: string): Date | null {
  try {
    const ex = new URL(url).searchParams.get("ex");
    if (!ex || !/^[0-9a-f]{1,12}$/i.test(ex)) return null;
    const seconds = Number.parseInt(ex, 16);
    return Number.isFinite(seconds) && seconds > 0 ? new Date(seconds * 1000) : null;
  } catch {
    return null;
  }
}

export function extractImages(message: Pick<PromoMessageLike, "attachments" | "embeds">): { urls: string[]; expiresAt: Date | null } {
  const urls: string[] = [];
  const add = (value: string | null | undefined) => {
    if (!value || urls.length >= PROMO_LIMITS.images) return;
    let parsed: URL;
    try {
      parsed = new URL(value);
    } catch {
      return;
    }
    if (parsed.protocol !== "https:" || !isDiscordImageHost(parsed) || parsed.pathname.includes("/emojis/")) return;
    if (!urls.includes(parsed.toString())) urls.push(parsed.toString());
  };
  for (const attachment of message.attachments.values()) {
    // Pozele marcate „spoiler” de autor nu se arată public.
    if ((attachment.name ?? "").startsWith("SPOILER_")) continue;
    const isImage = (attachment.contentType ?? "").startsWith("image/") || IMAGE_NAME.test(attachment.name ?? attachment.url);
    if (isImage) add(attachment.url);
  }
  for (const embed of message.embeds) add(embed.image?.proxyURL ?? embed.image?.url);

  let expiresAt: Date | null = null;
  for (const url of urls) {
    const expiry = attachmentExpiry(url);
    if (expiry && (!expiresAt || expiry < expiresAt)) expiresAt = expiry;
  }
  return { urls, expiresAt };
}

export function parsePromoMessage(message: PromoMessageLike): PromoDraft {
  const images = extractImages(message);
  const authorName = message.member?.displayName || message.author.globalName || message.author.username;
  return {
    guildId: message.guildId ?? "",
    channelId: message.channelId,
    messageId: message.id,
    authorId: message.author.id,
    authorName: authorName.slice(0, 100),
    inviteCodes: extractInviteCodes(message.cleanContent),
    text: cleanPromoText(message.cleanContent),
    images: images.urls,
    imagesExpireAt: images.expiresAt,
    postedAt: new Date(message.createdTimestamp),
    editedAt: message.editedTimestamp ? new Date(message.editedTimestamp) : null,
  };
}
