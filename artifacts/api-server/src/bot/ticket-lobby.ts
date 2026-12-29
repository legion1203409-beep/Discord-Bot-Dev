/**
 * Tichete deschise de Oracol: o categorie făcută automat, cu un canal public
 * („deschide-ticket”) în care stă panoul. Butonul din panou deschide pentru
 * fiecare membru un canal privat, văzut doar de el, de bot și de staff.
 */
import { ChannelType, PermissionFlagsBits, type Guild, type OverwriteResolvable } from "discord.js";
import type { OracleTicketKind } from "./oracle-chat";

/** Topicul canalului public cu panoul: îl citesc și membrii, sus în canal. */
export const TICKET_LOBBY_TOPIC = "🎫 Apasă butonul de mai jos ca să deschizi un tichet. Îl vedeți doar tu și staff-ul.";
/** Cel dinainte, un cod; canalele care îl au primesc textul de mai sus la prima reîmprospătare. */
export const OLD_TICKET_LOBBY_TOPIC = "oracle-ticket-lobby:v1";

const KIND_NAMES: Record<OracleTicketKind, { category: string; lobby: string; prefix: string }> = {
  staff: { category: "🎫・Aplicații staff", lobby: "📨・aplica-staff", prefix: "aplicatie" },
  partnership: { category: "🎫・Parteneriate", lobby: "📨・parteneriat", prefix: "parteneriat" },
  help_report: { category: "🎫・Ajutor și raportări", lobby: "📨・cere-ajutor", prefix: "ajutor" },
  appeal: { category: "🎫・Contestații", lobby: "📨・contestatii", prefix: "contestatie" },
};

export const ticketKindNames = (kind: OracleTicketKind) => KIND_NAMES[kind];

export const isTicketLobbyTopic = (topic: string | null | undefined): boolean => [TICKET_LOBBY_TOPIC, OLD_TICKET_LOBBY_TOPIC].includes((topic ?? "").trim());

/**
 * Canalul public cu panoul, chiar dacă cineva i-a schimbat topicul: toți îl văd și nimeni nu scrie.
 * Altfel ar fi luat drept un tichet uitat și șters la termen.
 */
export function isTicketLobby(channel: unknown): boolean {
  const target = channel as { topic?: string | null; guild?: { roles?: { everyone?: { id: string } } }; permissionOverwrites?: { cache?: { get?: (id: string) => { allow?: { has?: (bit: bigint) => boolean }; deny?: { has?: (bit: bigint) => boolean } } | undefined } } } | null | undefined;
  if (isTicketLobbyTopic(target?.topic)) return true;
  const everyone = target?.guild?.roles?.everyone?.id;
  const rule = everyone ? target?.permissionOverwrites?.cache?.get?.(everyone) : undefined;
  return rule?.allow?.has?.(PermissionFlagsBits.ViewChannel) === true && rule.deny?.has?.(PermissionFlagsBits.SendMessages) === true;
}

/** Un canal pe care îl vede tot serverul nu e tichetul nimănui, oriunde ar sta. */
export function seenByEveryone(channel: unknown): boolean {
  const target = channel as { guild?: { roles?: { everyone?: unknown } }; permissionsFor?: (who: unknown) => { has(bit: bigint): boolean } | null } | null | undefined;
  const everyone = target?.guild?.roles?.everyone;
  return isTicketLobby(channel) || Boolean(everyone && target?.permissionsFor?.(everyone)?.has(PermissionFlagsBits.ViewChannel));
}

/** Topicul unui ticket privat; contestațiile își păstrează formatul vechi. */
export function ownedTicketTopic(kind: OracleTicketKind, userId: string): string {
  return kind === "appeal" ? `moderation-appeal:v1:${userId}` : `oracle-ticket:v1:${kind}:${userId}`;
}

/** Topicul tichetelor cu „Preia” și „Închide” (support-tickets.ts). */
export const botTicketTopic = (label: string, tag: string, userId: string): string => `Tichet ${label} · ${tag} (${userId})`;
/** Cine a deschis un tichet de-al botului, după topic; null pentru orice alt canal. */
export const botTicketOpener = (topic: string | null | undefined): string | null => /^Tichet .+ · .+ \((\d{5,25})\)$/.exec((topic ?? "").trim())?.[1] ?? null;

/** Al cui e ticketul privat, după topic; null pentru orice alt canal. */
export function ticketOwnerFromTopic(topic: string | null | undefined): { kind: OracleTicketKind; userId: string } | null {
  const text = (topic ?? "").trim();
  const appeal = text.match(/^moderation-appeal:v1:(\d+)$/);
  if (appeal) return { kind: "appeal", userId: appeal[1]! };
  const owned = text.match(/^oracle-ticket:v1:(staff|partnership|help_report):(\d+)$/);
  return owned ? { kind: owned[1] as OracleTicketKind, userId: owned[2]! } : null;
}

/** Numele canalului privat: „aplicatie-nume”. */
export function privateTicketName(kind: OracleTicketKind, username: string): string {
  const slug = username.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 18);
  return `${KIND_NAMES[kind].prefix}-${slug || "membru"}`;
}

/** Cine vede ticketul privat: doar membrul, botul și rolul staff-ului. */
export function privateTicketOverwrites(guild: Guild, botId: string, userId: string, staffRoleId: string | null | undefined): OverwriteResolvable[] {
  const allow = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles];
  const overwrites: OverwriteResolvable[] = [
    { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
    { id: botId, allow: [...allow, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.EmbedLinks] },
    { id: userId, allow },
  ];
  if (staffRoleId && /^\d{5,25}$/.test(staffRoleId)) overwrites.push({ id: staffRoleId, allow });
  return overwrites;
}

/** Pasul 1: categoria aleasă deja în panou, dacă mai există; altfel una făcută acum (sau cea veche cu același nume). */
export async function ensureTicketCategory(guild: Guild, kind: OracleTicketKind, reason: string, chosenId?: string | null, wantedName?: string): Promise<{ id: string; name: string; created: boolean }> {
  const name = KIND_NAMES[kind].category;
  const channels = await guild.channels.fetch();
  const chosen = chosenId ? channels.get(chosenId) : null;
  if (chosen?.type === ChannelType.GuildCategory) return { id: chosen.id, name: chosen.name, created: false };
  const existing = [...channels.values()].find((channel) => channel?.type === ChannelType.GuildCategory && channel.name === name);
  if (existing) return { id: existing.id, name: existing.name, created: false };
  const category = await guild.channels.create({ name: wantedName || name, type: ChannelType.GuildCategory, reason });
  return { id: category.id, name: category.name, created: true };
}

/**
 * Pasul 2, după ce categoria e salvată în setări: canalul public cu panoul.
 * Botul pune panoul singur când vede canalul nou în categorie.
 */
export async function ensureTicketLobby(guild: Guild, kind: OracleTicketKind, categoryId: string, botId: string, reason: string, wantedName?: string): Promise<{ id: string; name: string; created: boolean }> {
  const channels = await guild.channels.fetch();
  const existing = [...channels.values()].find((channel) =>
    channel?.type === ChannelType.GuildText && channel.parentId === categoryId && isTicketLobbyTopic(channel.topic));
  if (existing) return { id: existing.id, name: existing.name, created: false };
  const lobby = await guild.channels.create({
    name: wantedName || KIND_NAMES[kind].lobby,
    type: ChannelType.GuildText,
    parent: categoryId,
    topic: TICKET_LOBBY_TOPIC,
    permissionOverwrites: [
      { id: guild.roles.everyone.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory], deny: [PermissionFlagsBits.SendMessages, PermissionFlagsBits.CreatePublicThreads, PermissionFlagsBits.CreatePrivateThreads, PermissionFlagsBits.AddReactions] },
      { id: botId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.ManageMessages] },
    ],
    reason,
  });
  return { id: lobby.id, name: lobby.name, created: true };
}
