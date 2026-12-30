/**
 * Tichetele botului: un panou cu butoane (sau un meniu) pentru categorii (alese din panoul site-ului),
 * iar la alegere botul creează singur un canal privat pentru membru și staff, cu
 * butoanele „Preia” și „Închide”. La închidere păstrează o transcriere în canalul
 * de jurnal și îl întreabă pe membru „Cum ai evalua ajutorul primit?” (⭐ 1–5, cu
 * comentariu dacă vrea). Din evaluări iese reputația staff-ului: /topstaff și pagina
 * din panou.
 *
 * E separat de tichetele vechi (ticket-config.ts / ticket-ui.ts), care pun formulare
 * în canalele create de alt bot; ambele pot merge în același timp. Butoanele de aici
 * încep cu „tichet_”, ca să nu se amestece cu „ticket_”.
 */
import { BRAND_HEX, brandColor, CRIMSON } from "./brand";
import {
  ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, MessageFlags, ModalBuilder, OverwriteType,
  PermissionFlagsBits, StringSelectMenuBuilder, UserSelectMenuBuilder, TextInputBuilder, TextInputStyle,
  type ButtonInteraction, type ChatInputCommandInteraction, type Client, type Guild, type GuildMember, type Message, type ModalSubmitInteraction,
  type OverwriteResolvable, type StringSelectMenuInteraction, type TextChannel, type UserSelectMenuInteraction,
} from "discord.js";
import { pool } from "@workspace/db";
import { editPanel } from "./panel-view";
import { TICKET_SCENES, openButton, openLabel, sceneFor, scenePanel, ticketPanelView } from "./ticket-panel-view";
import { hallColor } from "./card-theme";
import { logger } from "../lib/logger";
import { addCard, avatarOf, canAttach, ensureAttach, renderCard, steadyCard, type CardFile } from "./cards";
import { DEFAULT_TICKET_CONFIG, getTicketConfig } from "./ticket-config";
import { botTicketOpener, botTicketTopic } from "./ticket-lobby";
import { loadSupportTicketsSetting, saveSupportTicketsSetting } from "./db";

/* ------------------------------------------------------------------ */
/* Setări                                                               */
/* ------------------------------------------------------------------ */

export type SupportTicketCategory = {
  /** Stable id (letters, digits, dash), used in the menu and in the database. */
  id: string;
  label: string;
  emoji: string;
  description: string;
  /** The Discord category the channels go under; empty = the one of the panel's channel. */
  parentId: string;
  /** Its own panel in another channel; empty = the main panel. */
  panelChannelId: string;
  /** Staff roles of this category; empty = the general staff roles. */
  staffRoleIds: string[];
  /** The first message in the ticket; {user} is the member. */
  welcome: string;
  /** Ask the member to say what it is about before the channel opens. */
  askReason: boolean;
};

/** Un panou separat, publicat; ține bot-ul evidența lui. */
export type TicketPanelRef = { channelId: string; messageId: string };

export type SupportTicketsConfig = {
  enabled: boolean;
  panelChannelId: string;
  panelMessageId: string;
  extraPanels: TicketPanelRef[];
  panelTitle: string;
  panelDescription: string;
  color: string;
  staffRoleIds: string[];
  /** Transcripts, closings and ratings. */
  logChannelId: string;
  maxOpenPerUser: number;
  /** Delete the channel a little after it is closed (the transcript stays in the log). */
  deleteAfterClose: boolean;
  /** Staff only reads until one of them presses „Preia”; then only that one writes. */
  staffWriteAfterClaim: boolean;
  rating: SupportTicketRatingConfig;
  categories: SupportTicketCategory[];
};

/** Where the rating question goes: private first and the ticket if that fails, only private, or the ticket first. */
export type RatingWhere = "auto" | "dm" | "ticket";
/** The ticket categories run by another bot (aplicații, parteneriate, ajutor, contestații). */
export type ExternalTicketKind = "staff" | "partnership" | "help_report" | "appeal";
export const EXTERNAL_TICKET_KINDS: readonly ExternalTicketKind[] = ["staff", "partnership", "help_report", "appeal"];
export const EXTERNAL_TICKET_LABELS: Record<ExternalTicketKind, string> = {
  staff: "Aplicație de staff", partnership: "Parteneriat", help_report: "Ajutor / raport", appeal: "Contestație",
};

export type SupportTicketRatingConfig = {
  enabled: boolean;
  question: string;
  where: RatingWhere;
  /** Which of the other bot's ticket categories also ask for stars when they close. */
  external: Record<ExternalTicketKind, boolean>;
};

export const MAX_TICKET_CATEGORIES = 25;
/** Peste atâtea categorii, panoul folosește meniul în loc de butoane. */
export const MAX_PANEL_BUTTONS = 10;

const DEFAULT_CATEGORIES: SupportTicketCategory[] = [
  { id: "ajutor", label: "Ajutor general", emoji: "🙋", description: "Te-ai blocat undeva? Te ajutăm pas cu pas.", parentId: "", panelChannelId: "", staffRoleIds: [], welcome: "Salut, {user}! Spune-ne cu ce te putem ajuta, iar cineva din staff îți răspunde cât mai repede.", askReason: false },
  { id: "raport", label: "Raportează un membru", emoji: "🚨", description: "Cineva încalcă regulile? Spune-ne, rămâne între noi.", parentId: "", panelChannelId: "", staffRoleIds: [], welcome: "{user}, mulțumim că ne anunți. Scrie cine, ce s-a întâmplat și, dacă poți, pune capturi.", askReason: true },
  { id: "tehnic", label: "Problemă tehnică", emoji: "🛠️", description: "Un bot, un rol sau un canal nu merge cum trebuie.", parentId: "", panelChannelId: "", staffRoleIds: [], welcome: "{user}, descrie problema și ce ai încercat deja.", askReason: false },
  { id: "intrebari", label: "Întrebări despre server", emoji: "❓", description: "Reguli, roluri, evenimente: orice vrei să afli.", parentId: "", panelChannelId: "", staffRoleIds: [], welcome: "Salut, {user}! Pune întrebarea, te ajutăm imediat.", askReason: false },
];

export const DEFAULT_SUPPORT_TICKETS_CONFIG: SupportTicketsConfig = {
  enabled: false,
  panelChannelId: "",
  panelMessageId: "",
  extraPanels: [],
  panelTitle: "🎫 Deschide un tichet",
  panelDescription: "## ✨ Cu ce te putem ajuta?\nAlege mai jos și se deschide **un canal doar al tău**. Ne scrii acolo, iar staff-ul îți răspunde.",
  color: BRAND_HEX,
  staffRoleIds: [],
  logChannelId: "",
  maxOpenPerUser: 1,
  deleteAfterClose: true,
  staffWriteAfterClaim: true,
  rating: {
    enabled: true, question: "Cum ai evalua ajutorul primit?", where: "auto",
    external: { staff: true, partnership: true, help_report: true, appeal: true },
  },
  categories: DEFAULT_CATEGORIES,
};

/** Textele din start de dinainte: cine le-a păstrat le primește singur pe cele noi; ce a scris serverul rămâne. */
const OLD_PANEL_DESCRIPTIONS = ["Alege mai jos ce te aduce aici. Se deschide un canal privat doar pentru tine și staff.", "Alege mai jos ce te aduce aici și apasă butonul."];
const NEW_DESCRIPTIONS: Record<string, string> = {
  "Ai o întrebare sau ai nevoie de ajutor.": "Te-ai blocat undeva? Te ajutăm pas cu pas.",
  "Cineva încalcă regulile.": "Cineva încalcă regulile? Spune-ne, rămâne între noi.",
  "Un bot, un rol sau un canal nu merge.": "Un bot, un rol sau un canal nu merge cum trebuie.",
  "Reguli, roluri, evenimente.": "Reguli, roluri, evenimente: orice vrei să afli.",
  "Ai o problemă sau cineva încalcă regulile.": "Ai o problemă sau cineva încalcă regulile? Rămâne între noi.",
  "Crezi că ai fost sancționat greșit.": "Crezi că pedeapsa nu e dreaptă? Spune-ne varianta ta.",
  "Vrei o alianță între servere.": "Ai un server? Hai să creștem împreună.",
  "Vrei să ajuți serverul.": "Vrei să aperi regatul? Arată-ne cine ești.",
};
/** Cele puse de panou la formulare: pe canalul lor primesc textul întreg al formularului. */
const FORM_DESCRIPTIONS = new Set(["", ...Object.values(NEW_DESCRIPTIONS).slice(4)]);
const freshDescription = (value: string) => NEW_DESCRIPTIONS[value] ?? value;
const isSnowflake = (value: unknown): value is string => typeof value === "string" && /^\d{5,25}$/.test(value);
const text = (value: unknown, fallback: string, max: number) => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : fallback);
const roleList = (value: unknown) => (Array.isArray(value) ? [...new Set(value.filter(isSnowflake))].slice(0, 10) : []);

export function categorySlug(value: string): string {
  return value.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32);
}

export function normalizeSupportTicketsConfig(value: unknown): SupportTicketsConfig {
  const raw = (value && typeof value === "object" ? value : {}) as Record<string, any>;
  const defaults = DEFAULT_SUPPORT_TICKETS_CONFIG;
  const seen = new Set<string>();
  const categories = (Array.isArray(raw.categories) ? raw.categories : defaults.categories)
    .filter((item: unknown): item is Record<string, any> => Boolean(item) && typeof item === "object")
    .map((item: Record<string, any>) => {
      const label = text(item.label, "", 80);
      let id = categorySlug(typeof item.id === "string" && item.id ? item.id : label) || "categorie";
      while (seen.has(id)) id = `${id.slice(0, 28)}-${seen.size + 1}`;
      seen.add(id);
      return {
        id, label,
        emoji: text(item.emoji, "🎫", 32),
        description: typeof item.description === "string" ? freshDescription(item.description.trim().slice(0, 100)) : "",
        parentId: isSnowflake(item.parentId) ? item.parentId : "",
        panelChannelId: isSnowflake(item.panelChannelId) ? item.panelChannelId : "",
        staffRoleIds: roleList(item.staffRoleIds),
        welcome: text(item.welcome, "Salut, {user}! Spune-ne cu ce te putem ajuta.", 1_500),
        askReason: item.askReason === true,
      };
    })
    .filter((item: SupportTicketCategory) => item.label)
    .slice(0, MAX_TICKET_CATEGORIES);
  const maxOpen = Number(raw.maxOpenPerUser);
  return {
    enabled: raw.enabled === true,
    panelChannelId: isSnowflake(raw.panelChannelId) ? raw.panelChannelId : "",
    panelMessageId: isSnowflake(raw.panelMessageId) ? raw.panelMessageId : "",
    extraPanels: (Array.isArray(raw.extraPanels) ? raw.extraPanels : [])
      .filter((item: any) => isSnowflake(item?.channelId) && isSnowflake(item?.messageId))
      .map((item: any) => ({ channelId: item.channelId, messageId: item.messageId })).slice(0, MAX_TICKET_CATEGORIES),
    panelTitle: text(raw.panelTitle, defaults.panelTitle, 256),
    // Textul implicit de dinainte, salvat odată cu alte setări, se schimbă singur.
    panelDescription: text(OLD_PANEL_DESCRIPTIONS.includes(raw.panelDescription) ? "" : raw.panelDescription, defaults.panelDescription, 2_000),
    color: typeof raw.color === "string" && /^#[0-9a-f]{6}$/i.test(raw.color) ? brandColor(raw.color) : defaults.color,
    staffRoleIds: roleList(raw.staffRoleIds),
    logChannelId: isSnowflake(raw.logChannelId) ? raw.logChannelId : "",
    maxOpenPerUser: Number.isInteger(maxOpen) && maxOpen >= 1 && maxOpen <= 5 ? maxOpen : defaults.maxOpenPerUser,
    deleteAfterClose: raw.deleteAfterClose !== false,
    staffWriteAfterClaim: raw.staffWriteAfterClaim !== false,
    rating: {
      enabled: raw.rating?.enabled !== false,
      question: text(raw.rating?.question, defaults.rating.question, 200),
      where: raw.rating?.where === "dm" || raw.rating?.where === "ticket" ? raw.rating.where : "auto",
      external: Object.fromEntries(EXTERNAL_TICKET_KINDS.map((kind) => [kind, raw.rating?.external?.[kind] !== false])) as Record<ExternalTicketKind, boolean>,
    },
    categories,
  };
}

export async function loadSupportTicketsConfig(guildId: string): Promise<SupportTicketsConfig> {
  return normalizeSupportTicketsConfig(await loadSupportTicketsSetting(guildId));
}

export async function saveSupportTicketsConfig(guildId: string, value: unknown): Promise<SupportTicketsConfig> {
  const config = normalizeSupportTicketsConfig(value);
  await saveSupportTicketsSetting(guildId, config);
  return config;
}

/* ------------------------------------------------------------------ */
/* Baza de date                                                         */
/* ------------------------------------------------------------------ */

export type SupportTicketRow = {
  id: number; guild_id: string; channel_id: string; opener_id: string; category_id: string; category_label: string;
  reason: string | null; status: "open" | "closed"; claimed_by: string | null; opened_at: Date; closed_at: Date | null;
  closed_by: string | null; rating: number | null; rating_comment: string | null; rated_staff_id: string | null;
};

export async function ensureSupportTicketTables(): Promise<void> {
  // Schema creation is handled by @workspace/db and Publish, not at runtime.
}

async function ticketById(id: number): Promise<SupportTicketRow | null> {
  await ensureSupportTicketTables();
  const result = await pool.query<SupportTicketRow>(`SELECT * FROM support_tickets WHERE id = $1`, [id]);
  return result.rows[0] ?? null;
}

/* ------------------------------------------------------------------ */
/* Cine e staff                                                         */
/* ------------------------------------------------------------------ */

export function staffRolesFor(config: SupportTicketsConfig, category: SupportTicketCategory | undefined): string[] {
  return category?.staffRoleIds.length ? category.staffRoleIds : config.staffRoleIds;
}

export function isTicketStaff(member: GuildMember | null | undefined, roleIds: string[]): boolean {
  if (!member) return false;
  if (member.permissions?.has?.(PermissionFlagsBits.ManageGuild) || member.permissions?.has?.(PermissionFlagsBits.Administrator)) return true;
  return roleIds.some((roleId) => member.roles?.cache?.has(roleId));
}

/* ------------------------------------------------------------------ */
/* Panoul                                                               */
/* ------------------------------------------------------------------ */

const colorOf = (config: SupportTicketsConfig) => Number.parseInt(config.color.slice(1), 16);

/** Culoarea aleasă de server; cât e cea obișnuită, panoul ia culoarea sălii din imagine. */
const panelColor = (config: SupportTicketsConfig, scene: keyof typeof TICKET_SCENES) => (config.color.toLowerCase() === BRAND_HEX ? TICKET_SCENES[scene].color : colorOf(config));
const HOW_IT_WORKS = "> 📨 Apeși butonul  ➜  🔓 se deschide tichetul  ➜  💬 vorbim acolo";

/** Panoul mare. Până la 10 feluri de tichet, fiecare are rândul și butonul lui; mai multe încap doar în meniu. */
export function buildTicketPanel(config: SupportTicketsConfig, image: string | null = null) {
  const styles = [ButtonStyle.Success, ButtonStyle.Danger, ButtonStyle.Primary, ButtonStyle.Secondary];
  const base = { color: panelColor(config, "general"), image, alt: config.panelTitle, title: image ? "" : config.panelTitle, body: config.panelDescription };
  if (config.categories.length <= MAX_PANEL_BUTTONS) {
    return ticketPanelView({
      ...base, blocks: [HOW_IT_WORKS],
      rows: config.categories.map((category, index) => ({ title: `${category.emoji} ${category.label}`, text: category.description, button: openButton(`tichet_open_${category.id}`, openLabel(category.label), styles[index % styles.length]!) })),
    });
  }
  return ticketPanelView({
    ...base, blocks: [config.categories.map((category) => `${category.emoji} **${category.label}**${category.description ? ` · ${category.description}` : ""}`).join("\n")],
    actions: new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(new StringSelectMenuBuilder()
      .setCustomId("tichet_open").setPlaceholder("Alege categoria tichetului")
      .addOptions(config.categories.map((category) => ({ label: category.label.slice(0, 100), value: category.id, description: category.description.slice(0, 100) || undefined, emoji: category.emoji })))),
  });
}

/** Panoul de pe canalul propriu al unui singur fel de tichet; dacă în tichet îl așteaptă un formular, vorbește despre el. */
export function buildSinglePanel(guildId: string, config: SupportTicketsConfig, category: SupportTicketCategory, image: string | null) {
  const form = formKindOf(guildId, category.parentId), scene = form ?? sceneFor(category.label);
  const flow = form ? getTicketConfig(guildId).flows[form] : null, words = flow && FORM_DESCRIPTIONS.has(category.description) ? (flow.mode === "custom" ? flow : DEFAULT_TICKET_CONFIG.flows[form!]) : null;
  const open = openLabel(category.label), label = words?.startButtonLabel.replace(/<a?:\w+:\d+>/g, "").trim() || (open === "Deschide" ? "Deschide tichetul" : open);
  return scenePanel(scene, words ?? { title: `${category.emoji} ${category.label}`, panelDescription: category.description || "Apasă butonul și spune-ne despre ce e vorba." }, {
    image, alt: category.label, form: Boolean(form), color: panelColor(config, scene),
    actions: new ActionRowBuilder<ButtonBuilder>().addComponents(openButton(`tichet_open_${category.id}`, label, scene === "appeal" ? ButtonStyle.Danger : scene === "partnership" ? ButtonStyle.Primary : ButtonStyle.Success).setEmoji(category.emoji)),
  });
}

/** Categoriile care stau pe același panou: cele fără canal propriu pe panoul mare, restul pe canalul lor. */
export function panelGroups(config: SupportTicketsConfig): Array<{ channelId: string; own: boolean; categories: SupportTicketCategory[] }> {
  const groups = new Map<string, SupportTicketCategory[]>();
  for (const category of config.categories) {
    const channelId = category.panelChannelId && category.panelChannelId !== config.panelChannelId ? category.panelChannelId : "";
    groups.set(channelId, [...groups.get(channelId) ?? [], category]);
  }
  return [...groups].map(([channelId, categories]) => ({ channelId: channelId || config.panelChannelId, own: Boolean(channelId), categories }));
}

async function publishOnePanel(client: Client, guildId: string, config: SupportTicketsConfig, messageId: string, group: ReturnType<typeof panelGroups>[number]): Promise<string> {
  const single = group.own && group.categories.length === 1 ? group.categories[0]! : null;
  const where = single ? ` pentru „${single.label}”` : "";
  const channel = await client.channels.fetch(group.channelId).catch(() => null);
  if (!channel?.isTextBased() || !("send" in channel) || ("guildId" in channel && channel.guildId !== guildId)) {
    throw new Error(`Canalul panoului${where} nu e un canal text al serverului sau botul nu îl vede.`);
  }
  const scene = single ? formKindOf(guildId, single.parentId) ?? sceneFor(single.label) : "general";
  const card = await ensureAttach(channel) ? await steadyCard(() => renderCard({ kind: "hall", scene, title: single?.label ?? config.panelTitle }, guildId), [1_000]) : null;
  const image = card ? `attachment://${card.name}` : null;
  const view = { ...config, categories: group.categories, color: config.color.toLowerCase() === BRAND_HEX ? await hallColor(guildId, scene) ?? config.color : config.color };
  // Un panou cu o singură categorie vorbește doar despre ea.
  const payload = { ...(single ? buildSinglePanel(guildId, view, single, image) : buildTicketPanel(view, image)), files: card ? [card] : [] };
  const existing = messageId && "messages" in channel ? await channel.messages.fetch(messageId).catch(() => null) : null;
  return existing ? editPanel(existing, payload) : (await channel.send(payload)).id;
}

export type TicketPlaceKind = "category" | "channel" | "panel" | "log";
/** Unde stau canalele cu butoane când nu există încă un panou mare lângă care să fie puse. */
const PLACES_HOME = "🎫 Tichete";

/**
 * Un loc nou pentru un fel de tichet, făcut din panou: o categorie Discord privată (acolo se deschid
 * tichetele) sau un canal pentru buton, cu aceleași drepturi ca panoul mare, în care membrii doar citesc.
 */
export async function createTicketPlace(guild: Guild, config: SupportTicketsConfig, kind: TicketPlaceKind, want: { id: string; label: string; emoji: string }): Promise<{ id: string; name: string; type: number; created: boolean }> {
  const type = kind === "category" ? ChannelType.GuildCategory : ChannelType.GuildText;
  const name = kind === "panel" ? "🎫・deschide-tichet" : kind === "log" ? "📜・jurnal-tichete" : kind === "category" ? `${want.emoji} ${want.label}`.trim().slice(0, 100) : `${want.emoji}・${categorySlug(want.label) || "tichete"}`.slice(0, 100);
  // Apăsat de două ori, nu face două.
  const existing = guild.channels.cache.find((channel) => channel.type === type && channel.name === name);
  if (existing) return { id: existing.id, name: existing.name, type, created: false };
  const everyone = guild.roles.everyone.id, bot = guild.client.user!.id;
  const reason = `Loc pentru tichete: ${want.label}`;
  if (kind === "category") {
    const staff = staffRolesFor(config, config.categories.find((category) => category.id === want.id)).filter((roleId) => guild.roles.cache.has(roleId));
    const made = await guild.channels.create({
      name, type: ChannelType.GuildCategory, reason,
      permissionOverwrites: [
        { id: everyone, deny: [PermissionFlagsBits.ViewChannel] },
        { id: bot, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageChannels] },
        ...staff.map((id) => ({ id, allow: [PermissionFlagsBits.ViewChannel] })),
      ],
    });
    return { id: made.id, name: made.name, type, created: true };
  }
  const main = guild.channels.cache.get(config.panelChannelId) as TextChannel | undefined;
  const parent = main ? main.parentId : (guild.channels.cache.find((channel) => channel.type === ChannelType.GuildCategory && channel.name === PLACES_HOME)
    ?? await guild.channels.create({ name: PLACES_HOME, type: ChannelType.GuildCategory, reason })).id;
  if (kind === "log") {
    const staff = config.staffRoleIds.filter((roleId) => guild.roles.cache.has(roleId));
    const made = await guild.channels.create({
      name, type: ChannelType.GuildText, reason: "Jurnalul tichetelor", ...(parent ? { parent } : {}),
      permissionOverwrites: [
        { id: everyone, deny: [PermissionFlagsBits.ViewChannel] },
        { id: bot, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.ReadMessageHistory] },
        ...staff.map((id) => ({ id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory] })),
      ],
    });
    return { id: made.id, name: made.name, type, created: true };
  }
  // De la panoul mare se ia doar cine vede canalul; de scris nu scrie nimeni, ca panoul să rămână curat.
  const seen = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory];
  const copied = [...main?.permissionOverwrites?.cache.values() ?? []].filter((rule) => rule.id !== bot && rule.id !== everyone)
    .map((rule) => ({ id: rule.id, type: rule.type, allow: seen.filter((bit) => rule.allow.has(bit)), deny: seen.filter((bit) => rule.deny.has(bit)) }))
    .filter((rule) => rule.allow.length || rule.deny.length);
  const base = main?.permissionOverwrites?.cache.get(everyone);
  const made = await guild.channels.create({
    name, type: ChannelType.GuildText, reason, ...(parent ? { parent } : {}),
    permissionOverwrites: [
      { id: everyone, allow: seen.filter((bit) => base?.allow.has(bit)), deny: [PermissionFlagsBits.SendMessages, ...seen.filter((bit) => base?.deny.has(bit))] },
      { id: bot, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.ReadMessageHistory] },
      ...copied,
    ],
  });
  return { id: made.id, name: made.name, type, created: true };
}

/** Pune sau actualizează toate panourile. Ce a reușit se întoarce chiar dacă altul a picat, ca să nu apară dubluri la următoarea încercare. */
export async function publishSupportTicketPanels(client: Client, guildId: string, config: SupportTicketsConfig): Promise<{ panelMessageId: string; extraPanels: TicketPanelRef[]; error: string | null }> {
  const groups = panelGroups(config);
  let panelMessageId = config.panelMessageId;
  let error: string | null = groups.length ? null : "Adaugă cel puțin o categorie.";
  const extraPanels: TicketPanelRef[] = [];
  for (const group of groups) {
    const known = group.own ? config.extraPanels.find((panel) => panel.channelId === group.channelId)?.messageId ?? "" : panelMessageId;
    try {
      if (!group.channelId) throw new Error("Alege canalul panoului de tichete.");
      const messageId = await publishOnePanel(client, guildId, config, known, group);
      if (group.own) extraPanels.push({ channelId: group.channelId, messageId });
      else panelMessageId = messageId;
    } catch (caught) {
      error ??= caught instanceof Error ? caught.message : "Panoul nu s-a putut publica.";
      if (group.own && known) extraPanels.push({ channelId: group.channelId, messageId: known });
    }
  }
  // Dacă fiecare tichet are canalul lui, pe panoul mare nu mai e nimic de apăsat.
  if (panelMessageId && groups.length && groups.every((group) => group.own) && !error) {
    const channel = await client.channels.fetch(config.panelChannelId).catch(() => null);
    if (channel?.isTextBased() && "messages" in channel) await channel.messages.delete(panelMessageId).catch(() => undefined);
    panelMessageId = "";
  }
  // Panourile mutate în alt canal nu rămân în urmă.
  for (const old of config.extraPanels.filter((panel) => !groups.some((group) => group.own && group.channelId === panel.channelId))) {
    const channel = await client.channels.fetch(old.channelId).catch(() => null);
    if (channel?.isTextBased() && "messages" in channel) await channel.messages.delete(old.messageId).catch(() => undefined);
  }
  return { panelMessageId, extraPanels, error };
}

/* ------------------------------------------------------------------ */
/* Deschiderea                                                          */
/* ------------------------------------------------------------------ */

export function ticketChannelName(category: SupportTicketCategory, username: string): string {
  const who = categorySlug(username) || "membru";
  return `${category.emoji}・${categorySlug(category.label) || "tichet"}-${who}`.slice(0, 90);
}

/** Formularul legat de categoria din Discord a tichetului (aplicație, parteneriat…), dacă e vreunul. */
function formKindOf(guildId: string, parentId: string | null | undefined): ExternalTicketKind | null {
  if (!parentId) return null;
  const categories = getTicketConfig(guildId).categories;
  return EXTERNAL_TICKET_KINDS.find((kind) => categories[kind] === parentId) ?? null;
}

const WRITER_ACCESS = { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true, EmbedLinks: true };

function ticketButtons(id: number, claimedBy: string | null) {
  const release = claimedBy ? [new ButtonBuilder().setCustomId(`tichet_release_${id}`).setStyle(ButtonStyle.Secondary).setLabel("Eliberează").setEmoji("↩️")] : [];
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`tichet_claim_${id}`).setStyle(ButtonStyle.Success)
      .setLabel(claimedBy ? "Preluat" : "Preia").setEmoji("🙋").setDisabled(Boolean(claimedBy)),
    ...release,
    new ButtonBuilder().setCustomId(`tichet_add_${id}`).setStyle(ButtonStyle.Secondary).setLabel("Adaugă pe cineva").setEmoji("➕"),
    new ButtonBuilder().setCustomId(`tichet_close_${id}`).setStyle(ButtonStyle.Danger).setLabel("Închide").setEmoji("🔒"),
  );
}

async function openTicket(
  interaction: ButtonInteraction | StringSelectMenuInteraction | ModalSubmitInteraction, config: SupportTicketsConfig, category: SupportTicketCategory, reason: string | null,
): Promise<void> {
  const guild = interaction.guild!;
  await ensureSupportTicketTables();
  const open = await pool.query<{ channel_id: string; category_id?: string }>(
    `SELECT channel_id, category_id FROM support_tickets WHERE guild_id = $1 AND opener_id = $2 AND status = 'open' AND category_id NOT LIKE 'ext:%' ORDER BY opened_at`,
    [guild.id, interaction.user.id],
  );
  // A ticket whose channel was deleted by hand does not count.
  // Each panel counts on its own: an open help ticket does not block a partnership from its separate panel.
  const elsewhere = panelGroups(config).filter((group) => !group.categories.some((item) => item.id === category.id)).flatMap((group) => group.categories.map((item) => item.id));
  const alive = open.rows.filter((row) => guild.channels.cache.has(row.channel_id) && !elsewhere.includes(row.category_id ?? ""));
  if (alive.length >= config.maxOpenPerUser) {
    await interaction.editReply(`🎫 Ai deja ${alive.length === 1 ? "un tichet deschis" : `${alive.length} tichete deschise`}: ${alive.map((row) => `<#${row.channel_id}>`).join(", ")}. Închide-l înainte să deschizi altul.`);
    return;
  }
  const staff = staffRolesFor(config, category).filter((roleId) => guild.roles.cache.has(roleId));
  const panelChannelId = category.panelChannelId || config.panelChannelId;
  const parentId = category.parentId
    || (panelChannelId ? (guild.channels.cache.get(panelChannelId) as TextChannel | undefined)?.parentId ?? undefined : undefined);
  const access = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks];
  const overwrites: OverwriteResolvable[] = [
    { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
    { id: interaction.client.user!.id, allow: [...access, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageMessages] },
    { id: interaction.user.id, allow: access },
    ...staff.map((roleId) => config.staffWriteAfterClaim
      ? { id: roleId, allow: access.filter((bit) => bit !== PermissionFlagsBits.SendMessages), deny: [PermissionFlagsBits.SendMessages] }
      : { id: roleId, allow: access }),
  ];
  const channel = await guild.channels.create({
    name: ticketChannelName(category, interaction.user.username),
    type: ChannelType.GuildText,
    ...(parentId ? { parent: parentId } : {}),
    topic: botTicketTopic(category.label, interaction.user.tag ?? interaction.user.username, interaction.user.id),
    permissionOverwrites: overwrites,
    reason: `Tichet deschis de ${interaction.user.id}`,
  });
  const inserted = await pool.query<{ id: number }>(
    `INSERT INTO support_tickets (guild_id, channel_id, opener_id, category_id, category_label, reason) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [guild.id, channel.id, interaction.user.id, category.id, category.label, reason],
  );
  const id = inserted.rows[0]!.id;
  const embed = new EmbedBuilder()
    .setColor(colorOf(config))
    .setAuthor({ name: interaction.user.globalName ?? interaction.user.username, iconURL: interaction.user.displayAvatarURL() })
    .setTitle(`${category.emoji} ${category.label}`)
    .setDescription(category.welcome.replaceAll("{user}", `<@${interaction.user.id}>`).slice(0, 4_000))
    .setFooter({ text: `Tichet #${id} · ${config.staffWriteAfterClaim ? "Staff: apasă „Preia” ca să poți scrie" : "„Preia” e pentru staff"} · „Închide” e pentru oricine din tichet` })
    .setTimestamp();
  if (reason) embed.addFields({ name: "📝 Despre ce e vorba", value: reason.slice(0, 1_024) });
  const sent = await channel.send({
    content: [`<@${interaction.user.id}>`, ...staff.map((roleId) => `<@&${roleId}>`)].join(" "),
    embeds: [embed],
    components: [ticketButtons(id, null)],
    allowedMentions: { users: [interaction.user.id], roles: staff },
  });
  if (canAttach(channel)) addCard(sent, async () => renderCard({
    kind: "ticket", id, type: formKindOf(guild.id, parentId) ?? category.id, label: category.label, avatar: await avatarOf(interaction.user),
    name: (interaction.member as GuildMember | null)?.displayName ?? interaction.user.globalName ?? interaction.user.username,
  }, guild.id));
  await interaction.editReply(`✅ Tichetul tău e gata: <#${channel.id}>`);
}

/* ------------------------------------------------------------------ */
/* Închiderea, transcrierea și evaluarea                                */
/* ------------------------------------------------------------------ */

export function transcriptLine(message: { createdAt: Date; author: { username: string; bot?: boolean }; content: string; attachments?: Map<string, { url: string }> | { values(): Iterable<{ url: string }> }; embeds?: Array<{ title?: string | null; description?: string | null }> }): string {
  const time = message.createdAt.toISOString().replace("T", " ").slice(0, 16);
  const files = message.attachments ? [...message.attachments.values()].map((item) => item.url) : [];
  const embeds = (message.embeds ?? []).map((embed) => [embed.title, embed.description].filter(Boolean).join(" — ")).filter(Boolean);
  const body = [message.content, ...embeds.map((value) => `[embed] ${value}`), ...files.map((url) => `[fișier] ${url}`)].filter(Boolean).join("\n    ");
  return `[${time}] ${message.author.username}${message.author.bot ? " (bot)" : ""}: ${body || "(fără text)"}`;
}

async function buildTranscript(channel: TextChannel, isHelper: (member: GuildMember | null) => boolean): Promise<{ text: string; count: number; lastHelper: string | null }> {
  const messages: Array<Parameters<typeof transcriptLine>[0] & { member?: GuildMember | null }> = [];
  let before: string | undefined;
  for (let page = 0; page < 10; page += 1) {
    const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) }).catch(() => null);
    if (!batch?.size) break;
    messages.push(...batch.values());
    before = batch.last()?.id;
    if (batch.size < 100) break;
  }
  messages.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  // Fără „Preia”: a ajutat ultimul din staff care a scris.
  const helped = messages.filter((message) => !message.author.bot && isHelper(message.member ?? null)).at(-1);
  return { text: messages.map(transcriptLine).join("\n"), count: messages.length, lastHelper: helped?.member?.id ?? null };
}

export function ratingRow(id: number) {
  return new ActionRowBuilder<ButtonBuilder>().addComponents([1, 2, 3, 4, 5].map((stars) =>
    new ButtonBuilder().setCustomId(`tichet_rate_${id}_${stars}`).setStyle(stars >= 4 ? ButtonStyle.Success : stars === 3 ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setLabel(`${stars}`).setEmoji("⭐"),
  ));
}

export const stars = (count: number) => "⭐".repeat(Math.max(0, Math.min(5, count))) + "☆".repeat(Math.max(0, 5 - count));

function minutesText(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `${hours} h ${minutes % 60} min` : `${Math.floor(hours / 24)} zile`;
}

async function logChannelOf(guild: Guild, config: SupportTicketsConfig): Promise<TextChannel | null> {
  if (!config.logChannelId) return null;
  const channel = await guild.channels.fetch(config.logChannelId).catch(() => null);
  return channel?.isTextBased() && "send" in channel ? channel as TextChannel : null;
}

function ticketReviewEmbed(row: SupportTicketRow, value: number): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(value >= 4 ? 0x36a878 : value === 3 ? 0xd8a964 : 0xd95050)
    .setTitle(`${stars(value)} · Recenzie tichet #${row.id}`)
    .setDescription(`<@${row.opener_id}> a evaluat ajutorul lui <@${row.rated_staff_id}>.`)
    .addFields(
      { name: "Categorie", value: row.category_label, inline: true },
      { name: "Evaluare", value: `${value}/5`, inline: true },
    )
    .setTimestamp();
}

function ticketReviewCommentEmbed(row: SupportTicketRow, comment: string): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(row.rating !== null && row.rating >= 4 ? 0x36a878 : row.rating === 3 ? 0xd8a964 : 0xd95050)
    .setTitle(`💬 Comentariu · tichet #${row.id}`)
    .setDescription(`<@${row.opener_id}> a adăugat un comentariu la evaluarea pentru <@${row.rated_staff_id}>.`)
    .addFields(
      { name: "Evaluare", value: `${stars(row.rating ?? 0)} (${row.rating}/5)`, inline: true },
      { name: "Comentariu", value: comment.trim().slice(0, 1_024) },
    )
    .setTimestamp();
}

async function postTicketReview(
  client: Client,
  row: SupportTicketRow,
  value: number,
  comment?: string,
): Promise<boolean> {
  const guild = client.guilds.cache.get(row.guild_id);
  if (!guild) return false;
  const fetched = await guild.channels.fetch(row.channel_id).catch(() => null);
  if (!fetched?.isTextBased() || !("send" in fetched)) return false;
  await (fetched as TextChannel).send({
    embeds: [comment ? ticketReviewCommentEmbed(row, comment) : ticketReviewEmbed(row, value)],
    allowedMentions: { parse: [] },
  });
  return true;
}

async function closeTicket(interaction: ButtonInteraction, config: SupportTicketsConfig, ticket: SupportTicketRow): Promise<void> {
  const guild = interaction.guild!;
  const closed = await pool.query<SupportTicketRow>(
    `UPDATE support_tickets SET status = 'closed', closed_at = now(), closed_by = $2 WHERE id = $1 AND status = 'open' RETURNING *`,
    [ticket.id, interaction.user.id],
  );
  const row = closed.rows[0];
  if (!row) {
    await interaction.editReply("Tichetul e deja închis.");
    return;
  }
  const channel = interaction.channel as TextChannel;
  await channel.permissionOverwrites?.edit(row.opener_id, { SendMessages: false }).catch(() => undefined);
  // Cine a preluat și cei adăugați pe parcurs rămân doar cu cititul.
  const guests = [...channel.permissionOverwrites?.cache?.values?.() ?? []].filter((item) => item.type === OverwriteType.Member && item.id !== row.opener_id && item.id !== interaction.client.user?.id).map((item) => item.id);
  for (const id of new Set([...(row.claimed_by ? [row.claimed_by] : []), ...guests])) {
    await channel.permissionOverwrites?.edit(id, { SendMessages: false }).catch(() => undefined);
  }
  const category = config.categories.find((item) => item.id === row.category_id);
  const staffRoles = staffRolesFor(config, category);
  const transcript = await buildTranscript(channel, (member) => Boolean(member) && member!.id !== row.opener_id && isTicketStaff(member, staffRoles));
  // Who the member rates: whoever took the ticket, or the staff member who closed it.
  const closerIsStaff = interaction.user.id !== row.opener_id && isTicketStaff(interaction.member as GuildMember, staffRolesFor(config, category));
  const helper = row.claimed_by ?? (closerIsStaff ? interaction.user.id : transcript.lastHelper);
  const summary = new EmbedBuilder()
    .setColor(0x8a8f98)
    .setTitle(`🔒 Tichet închis · #${row.id} ${category?.emoji ?? "🎫"} ${row.category_label}`)
    .addFields(
      { name: "👤 Membru", value: `<@${row.opener_id}>`, inline: true },
      { name: "🙋 Preluat de", value: row.claimed_by ? `<@${row.claimed_by}>` : "nimeni", inline: true },
      { name: "🔒 Închis de", value: `<@${interaction.user.id}>`, inline: true },
      { name: "⏱️ Durata", value: minutesText(Date.now() - new Date(row.opened_at).getTime()), inline: true },
      { name: "💬 Mesaje", value: String(transcript.count), inline: true },
    )
    .setTimestamp();
  if (row.reason) summary.addFields({ name: "📝 Motiv", value: row.reason.slice(0, 1_024) });
  const log = await logChannelOf(guild, config);
  await log?.send({
    embeds: [summary],
    files: [new AttachmentBuilder(Buffer.from(transcript.text || "(tichet gol)", "utf8"), { name: `tichet-${row.id}.txt` })],
    allowedMentions: { parse: [] },
  }).catch((error) => logger.warn({ error, guildId: guild.id }, "Ticket transcript could not be posted"));

  let ratingRequested = false;
  if (config.rating.enabled && helper && helper !== row.opener_id) {
    // Membrul care închide e chiar în tichet: votul îi apare acolo, nu în privat.
    const here = interaction.user.id === row.opener_id && config.rating.where === "auto";
    const where = await askForRating(interaction.client, here ? { ...config, rating: { ...config.rating, where: "ticket" } } : config, row, helper, guild.name, channel);
    ratingRequested = where !== null;
  }
  if (!config.deleteAfterClose) {
    await interaction.editReply("🔒 Tichet închis. Transcrierea e în jurnal.");
    return;
  }
  const deleteAt = Date.now() + TICKET_DELETE_DELAY_MS;
  scheduleTicketDeletion(channel, row.id, TICKET_DELETE_DELAY_MS);
  await channel.send({
    embeds: [new EmbedBuilder().setColor(0xd95050).setTitle("🔒 Tichet închis")
      // <t:…:R> e numărat live de Discord.
      .setDescription(`Închis de <@${interaction.user.id}>.\n\n⏳ Canalul se șterge **<t:${Math.floor(deleteAt / 1000)}:R>**${ratingRequested ? "\n⭐ Până atunci, membrul poate da stele și un comentariu." : ""}`)],
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(`tichet_delete_${row.id}`).setStyle(ButtonStyle.Danger).setLabel("Șterge acum").setEmoji("🗑️"),
    )],
    allowedMentions: { parse: [] },
  }).catch(() => undefined);
  await interaction.editReply("🔒 Tichet închis. Canalul se șterge în 10 minute; transcrierea e în jurnal.");
}

/** Cât mai rămâne canalul după închidere. */
export const TICKET_DELETE_DELAY_MS = 10 * 60_000;

function scheduleTicketDeletion(channel: Pick<TextChannel, "delete">, id: number, delay: number): void {
  setTimeout(() => { void Promise.resolve(channel.delete(`Tichet #${id} închis`)).catch(() => undefined); }, Math.max(0, delay)).unref?.();
}

/** După o repornire (de ex. la Publish), numărătoarea continuă de unde a rămas. */
export async function resumeTicketDeletions(client: Client): Promise<void> {
  try {
    const result = await pool.query<{ id: number; guild_id: string; channel_id: string; closed_at: Date }>(
      `SELECT id, guild_id, channel_id, closed_at FROM support_tickets
        WHERE status = 'closed' AND category_id NOT LIKE 'ext:%' AND closed_at > now() - interval '1 day'`,
    );
    for (const row of result.rows) {
      const channel = client.channels.cache.get(row.channel_id) as TextChannel | undefined;
      if (!channel || !(await loadSupportTicketsConfig(row.guild_id)).deleteAfterClose) continue;
      scheduleTicketDeletion(channel, row.id, new Date(row.closed_at).getTime() + TICKET_DELETE_DELAY_MS - Date.now());
    }
  } catch (error) {
    logger.warn({ error }, "Ticket deletions could not be resumed");
  }
}

/** Membrul care a deschis tichetul a ieșit de pe server: staff-ul află chiar în tichet, și la cele făcute de alt bot. */
export async function announceTicketOpenerLeft(member: Pick<GuildMember, "id"> & { displayName?: string; user?: { username?: string } | null; guild: Guild }): Promise<void> {
  try {
    const open = await pool.query<{ id: number; channel_id: string; category_id: string }>(
      `SELECT id, channel_id, category_id FROM support_tickets WHERE guild_id = $1 AND opener_id = $2 AND status = 'open'`, [member.guild.id, member.id],
    );
    for (const row of open.rows) {
      const channel = member.guild.channels.cache.get(row.channel_id) as TextChannel | undefined;
      if (!channel?.isTextBased?.()) continue;
      const own = !row.category_id.startsWith("ext:");
      await channel.send({
        embeds: [new EmbedBuilder().setColor(0xd95050).setTitle("🚪 Membrul a ieșit de pe server")
          .setDescription(`**${member.displayName ?? member.user?.username ?? "Membrul"}** (<@${member.id}>), care a deschis tichetul, a ieșit <t:${Math.floor(Date.now() / 1000)}:R>.\n${own ? "Dacă nu mai e nimic de făcut, închideți tichetul." : "Puteți închide tichetul."}`)],
        components: own ? [new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder().setCustomId(`tichet_close_${row.id}`).setStyle(ButtonStyle.Danger).setLabel("Închide tichetul").setEmoji("🔒"),
        )] : [],
        allowedMentions: { parse: [] },
      }).catch((error: unknown) => logger.warn({ error, channelId: row.channel_id }, "Ticket leave notice could not be posted"));
    }
  } catch (error) {
    logger.warn({ error, guildId: member.guild.id }, "Open tickets of a member who left could not be read");
  }
}

export function ratingPrompt(config: SupportTicketsConfig, row: Pick<SupportTicketRow, "id" | "category_label">, helper: string, guildName: string) {
  return {
    embeds: [new EmbedBuilder().setColor(colorOf(config)).setTitle(`⭐ ${config.rating.question}`)
      .setDescription(`Tichetul **${row.category_label}** de pe **${guildName}** s-a închis. Te-a ajutat <@${helper}>.\nAlege de la 1 la 5 stele; răspunsul ajută echipa să se facă mai bună.`)],
    components: [ratingRow(row.id)],
  };
}

type ClosedTicket = Pick<SupportTicketRow, "id" | "category_label"> & Partial<Pick<SupportTicketRow, "guild_id" | "category_id" | "opened_at" | "closed_at">>;
/** „Te-a ajutat…”: cine a răspuns, cât a durat și stelele date (0 = încă niciuna). */
async function closedTicketCard(client: Client, row: ClosedTicket, helper: string, given: number): Promise<CardFile | null> {
  if (!row.opened_at) return null;
  const opened = new Date(row.opened_at).getTime();
  const ended = row.closed_at ? new Date(row.closed_at).getTime() : Date.now();
  const member = row.guild_id ? await client.guilds.cache.get(row.guild_id)?.members.fetch(helper).catch(() => null) : null;
  const user = member?.user ?? await client.users.fetch(helper).catch(() => null);
  return renderCard({
    kind: "ticket-done", id: row.id, type: (row.category_id ?? "").replace(/^ext:/, ""), label: row.category_label, stars: given,
    name: member?.displayName ?? user?.globalName ?? user?.username ?? "Staff-ul", duration: minutesText(ended - opened), avatar: await avatarOf(member ?? user),
  }, row.guild_id);
}

/** Whether a member still sees a channel; without the member cached, their own overwrite decides. */
export function memberCanSee(channel: TextChannel, userId: string): boolean {
  const perms = channel.permissionsFor?.(userId);
  if (perms) return perms.has(PermissionFlagsBits.ViewChannel);
  const overwrite = channel.permissionOverwrites?.cache.get(userId);
  return Boolean(overwrite?.allow.has(PermissionFlagsBits.ViewChannel) && !overwrite.deny.has(PermissionFlagsBits.ViewChannel));
}

/** The order of the places tried for the question, as the server chose it. */
export function ratingPlaces(where: RatingWhere): Array<"dm" | "ticket"> {
  return where === "dm" ? ["dm"] : where === "ticket" ? ["ticket", "dm"] : ["dm", "ticket"];
}

/**
 * Sends the rating question to the member who opened the ticket: in private,
 * in the ticket (with a tag) or both in turn, as the server chose. The ticket
 * is only used when the member can still see it. Says where it went, or null.
 */
export async function askForRating(
  client: Client, config: SupportTicketsConfig, row: ClosedTicket & Pick<SupportTicketRow, "opener_id">,
  helper: string, guildName: string, channel: TextChannel | null,
): Promise<"dm" | "ticket" | null> {
  await pool.query(`UPDATE support_tickets SET rated_staff_id = $2 WHERE id = $1`, [row.id, helper]);
  const prompt = ratingPrompt(config, row, helper, guildName);
  const card = { key: `ticket-done:${row.id}` };
  for (const place of ratingPlaces(config.rating.where)) {
    if (place === "dm") {
      const opener = await client.users.fetch(row.opener_id).catch(() => null);
      const sent = await opener?.send(prompt).catch(() => null);
      if (!sent) continue;
      addCard(sent, () => closedTicketCard(client, row, helper, 0), card);
      return "dm";
    }
    const canSee = channel ? memberCanSee(channel, row.opener_id) : false;
    const sent = channel && canSee ? await channel.send({ content: `<@${row.opener_id}>`, ...prompt, allowedMentions: { users: [row.opener_id] } }).catch(() => null) : null;
    if (!sent) continue;
    if (canAttach(channel)) addCard(sent, () => closedTicketCard(client, row, helper, 0), card);
    return "ticket";
  }
  return null;
}

async function recordRating(interaction: ButtonInteraction, id: number, value: number): Promise<void> {
  await ensureSupportTicketTables();
  const updated = await pool.query<SupportTicketRow>(
    `UPDATE support_tickets SET rating = $3, rated_at = now()
      WHERE id = $1 AND opener_id = $2 AND status = 'closed' AND rating IS NULL AND rated_staff_id IS NOT NULL RETURNING *`,
    [id, interaction.user.id, value],
  );
  const row = updated.rows[0];
  if (!row) {
    const existing = await ticketById(id);
    await interaction.reply({
      content: !existing || existing.opener_id !== interaction.user.id ? "Doar cine a deschis tichetul îl poate evalua." : "Ai evaluat deja tichetul acesta. Mulțumim!",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  await interaction.update({
    embeds: [ticketReviewEmbed(row, value)],
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(`tichet_comment_${id}`).setStyle(ButtonStyle.Secondary).setLabel("Adaugă un comentariu").setEmoji("💬"),
    )],
  });
  const client = interaction.client;
  // Același card, acum cu stelele aprinse; îl înlocuiește și pe cel care încă se desena.
  if (!interaction.guildId || canAttach(interaction.channel)) {
    addCard({ edit: (card: Parameters<typeof interaction.editReply>[0]) => interaction.editReply(card) }, () => closedTicketCard(client, row, row.rated_staff_id!, value), { key: `ticket-done:${row.id}`, replace: true });
  }
  if (interaction.channelId !== row.channel_id) {
    await postTicketReview(client, row, value).catch((error) => {
      logger.warn({ error, guildId: row.guild_id, channelId: row.channel_id, ticketId: row.id }, "Ticket review could not be posted in its ticket channel");
      return false;
    });
  }
  const guild = client.guilds.cache.get(row.guild_id);
  if (guild) {
    const config = await loadSupportTicketsConfig(row.guild_id);
    const log = await logChannelOf(guild, config);
    await log?.send({
      embeds: [new EmbedBuilder().setColor(value >= 4 ? 0x36a878 : value === 3 ? 0xd8a964 : 0xd95050)
        .setTitle(`${stars(value)} · tichet #${row.id}`)
        .setDescription(`<@${row.opener_id}> a evaluat ajutorul lui <@${row.rated_staff_id}> (${row.category_label}).`)],
      allowedMentions: { parse: [] },
    }).catch(() => undefined);
  }
}

/* ------------------------------------------------------------------ */
/* Reputația staff-ului                                                 */
/* ------------------------------------------------------------------ */

export type StaffReputationRow = { staffId: string; ratings: number; average: number; score: number; handled: number; distribution: number[] };

/** Fewer than this many ratings and a perfect average would beat a long, very good record; the score pulls them to the middle. */
export const REPUTATION_PRIOR = { weight: 3, mean: 3.5 };

/** The average, pulled toward 3.5 while there are few ratings (a Bayesian average): one ⭐⭐⭐⭐⭐ does not top twenty ⭐⭐⭐⭐. */
export function reputationScore(average: number, ratings: number): number {
  return (average * ratings + REPUTATION_PRIOR.mean * REPUTATION_PRIOR.weight) / (ratings + REPUTATION_PRIOR.weight);
}

export async function getStaffReputation(guildId: string, sinceDays: number | null, limit = 25): Promise<StaffReputationRow[]> {
  await ensureSupportTicketTables();
  const since = sinceDays ? new Date(Date.now() - sinceDays * 86_400_000) : null;
  const [ratings, handled] = await Promise.all([
    pool.query<{ staff: string; ratings: number; average: string; s1: number; s2: number; s3: number; s4: number; s5: number }>(
      `SELECT rated_staff_id AS staff, COUNT(*)::int AS ratings, AVG(rating)::text AS average,
              COUNT(*) FILTER (WHERE rating = 1)::int AS s1, COUNT(*) FILTER (WHERE rating = 2)::int AS s2,
              COUNT(*) FILTER (WHERE rating = 3)::int AS s3, COUNT(*) FILTER (WHERE rating = 4)::int AS s4,
              COUNT(*) FILTER (WHERE rating = 5)::int AS s5
         FROM support_tickets
        WHERE guild_id = $1 AND rating IS NOT NULL AND ($2::timestamptz IS NULL OR rated_at >= $2)
        GROUP BY rated_staff_id`,
      [guildId, since],
    ),
    pool.query<{ staff: string; handled: number }>(
      `SELECT COALESCE(claimed_by, rated_staff_id) AS staff, COUNT(*)::int AS handled
         FROM support_tickets
        WHERE guild_id = $1 AND status = 'closed' AND COALESCE(claimed_by, rated_staff_id) IS NOT NULL
          AND ($2::timestamptz IS NULL OR closed_at >= $2)
        GROUP BY COALESCE(claimed_by, rated_staff_id)`,
      [guildId, since],
    ),
  ]);
  const handledBy = new Map(handled.rows.map((row) => [row.staff, Number(row.handled)]));
  return ratings.rows
    .map((row) => {
      const average = Number(row.average);
      return {
        staffId: row.staff, ratings: Number(row.ratings), average, score: reputationScore(average, Number(row.ratings)),
        handled: handledBy.get(row.staff) ?? 0, distribution: [row.s1, row.s2, row.s3, row.s4, row.s5].map(Number),
      };
    })
    .sort((a, b) => b.score - a.score || b.ratings - a.ratings)
    .slice(0, limit);
}

export function buildStaffReputationEmbed(input: { guildName: string; periodLabel: string; rows: StaffReputationRow[]; color?: number; viewerId?: string }): EmbedBuilder {
  const medal = (index: number) => ["🥇", "🥈", "🥉"][index] ?? `**${index + 1}.**`;
  const lines = input.rows.slice(0, 10).map((row, index) =>
    `${medal(index)} <@${row.staffId}> · **${row.average.toFixed(1).replace(".", ",")}** ⭐ din ${row.ratings} ${row.ratings === 1 ? "evaluare" : "evaluări"} · ${row.handled} ${row.handled === 1 ? "tichet" : "tichete"}`);
  const embed = new EmbedBuilder()
    .setColor(input.color ?? CRIMSON)
    .setAuthor({ name: `Staff · ${input.guildName.slice(0, 100)}` })
    .setTitle("🏆 Reputația staff-ului")
    .setDescription(lines.length ? lines.join("\n") : "Încă nicio evaluare în perioada asta. După fiecare tichet închis, membrul poate da 1–5 stele.")
    .addFields({ name: "📅 Perioada", value: input.periodLabel, inline: true })
    .setFooter({ text: "Ordinea ține cont și de câte evaluări are fiecare, nu doar de medie." })
    .setTimestamp();
  if (input.viewerId) {
    const place = input.rows.findIndex((row) => row.staffId === input.viewerId);
    if (place >= 0) embed.addFields({ name: "📍 Tu", value: `Locul **${place + 1}** · ${stars(Math.round(input.rows[place]!.average))}`, inline: true });
  }
  return embed;
}

export const REPUTATION_PERIODS = [
  { value: "7", label: "ultimele 7 zile", days: 7 },
  { value: "30", label: "ultimele 30 de zile", days: 30 },
  { value: "90", label: "ultimele 90 de zile", days: 90 },
  { value: "all", label: "de la început", days: null },
] as const;

export async function handleTopStaffCommand(interaction: ChatInputCommandInteraction): Promise<boolean> {
  if (interaction.commandName !== "topstaff") return false;
  if (!interaction.inGuild() || !interaction.guild) {
    await interaction.reply({ content: "Topul staff-ului se vede doar pe un server.", flags: MessageFlags.Ephemeral });
    return true;
  }
  await interaction.deferReply();
  const period = REPUTATION_PERIODS.find((item) => item.value === (interaction.options.getString("perioada") ?? "30")) ?? REPUTATION_PERIODS[1];
  const config = await loadSupportTicketsConfig(interaction.guildId!);
  const rows = await getStaffReputation(interaction.guildId!, period.days);
  await interaction.editReply({
    embeds: [buildStaffReputationEmbed({ guildName: interaction.guild.name, periodLabel: period.label, rows, color: colorOf(config), viewerId: interaction.user.id })],
    allowedMentions: { parse: [] },
  });
  return true;
}

/* ------------------------------------------------------------------ */
/* Interacțiunile                                                       */
/* ------------------------------------------------------------------ */

const reply = (interaction: ButtonInteraction | UserSelectMenuInteraction | StringSelectMenuInteraction | ModalSubmitInteraction, content: string) =>
  interaction.reply({ content, flags: MessageFlags.Ephemeral });

/** Butoanele de staff din formulare: analiza, deciziile, testul, alianța, contestația. Cele ale membrului nu sunt aici. */
const STAFF_FORM_BUTTON = /^ticket_(analyze|decide|stest_view|alliance|appeal_(decide|ask|cleanup))_/;
const CLAIM_FIRST = "🙋 Tichetul nu e preluat. Cineva din staff apasă întâi **Preia**, apoi merg și butoanele.";

/** Tichetul deschis din canalul acesta pe care nu l-a preluat încă nimeni; null = nu e tichet, e preluat sau regula e oprită. */
async function unclaimedTicket(guildId: string, channel: { id: string; topic?: string | null } | null): Promise<{ opener: string; config: SupportTicketsConfig; categoryId: string } | null> {
  const opener = botTicketOpener(channel?.topic);
  if (!opener || !channel) return null;
  const config = await loadSupportTicketsConfig(guildId);
  if (!config.staffWriteAfterClaim) return null;
  const { rows } = await pool.query<{ category_id: string }>(
    `SELECT category_id FROM support_tickets WHERE channel_id = $1 AND status = 'open' AND claimed_by IS NULL AND category_id NOT LIKE 'ext:%'`, [channel.id],
  );
  return rows[0] ? { opener, config, categoryId: rows[0].category_id } : null;
}

/** Un buton de staff apăsat într-un tichet nepreluat: spune ce lipsește și oprește apăsarea. */
export async function blockUnclaimedButton(interaction: ButtonInteraction): Promise<boolean> {
  if (!interaction.guildId || !STAFF_FORM_BUTTON.test(interaction.customId)) return false;
  if (!await unclaimedTicket(interaction.guildId, interaction.channel as TextChannel | null)) return false;
  await reply(interaction, CLAIM_FIRST);
  return true;
}

/**
 * Administratorii trec de drepturile canalului, deci pe ei Discord nu-i oprește: botul le șterge
 * mesajul scris înainte de „Preia” și li-l trimite în privat, ca să nu-l scrie din nou.
 */
export async function guardUnclaimedTicket(message: Message): Promise<void> {
  const channel = message.channel as TextChannel, opener = botTicketOpener(channel.topic);
  if (!opener || message.author.bot || message.author.id === opener || !message.guildId) return;
  const ticket = await unclaimedTicket(message.guildId, channel);
  if (!ticket || channel.permissionOverwrites?.cache?.has(message.author.id)) return;
  if (!isTicketStaff(message.member, staffRolesFor(ticket.config, ticket.config.categories.find((item) => item.id === ticket.categoryId)))) return;
  await message.delete();
  if (message.content) await message.author.send({ content: `🙋 Tichetul <#${channel.id}> nu e preluat, așa că ți-am șters mesajul. Apasă **Preia** și trimite-l din nou:\n\n${message.content}`.slice(0, 2_000), allowedMentions: { parse: [] } }).catch(() => undefined);
  const notice = await channel.send({ content: `🙋 <@${message.author.id}>, apasă întâi **Preia**, apoi poți scrie.`, allowedMentions: { users: [message.author.id] } }).catch(() => null);
  if (notice) setTimeout(() => { void notice.delete().catch(() => undefined); }, 8_000).unref?.();
}

const MAX_TICKET_GUESTS = 10;

/** Staff-ul a ales pe cine cheamă în tichet: primesc acces, iar mesajul din tichet are câte un buton de scos. */
async function addToTicket(interaction: UserSelectMenuInteraction, ticket: SupportTicketRow): Promise<void> {
  await interaction.deferUpdate();
  const channel = interaction.channel as TextChannel;
  const inside = [...channel.permissionOverwrites.cache.values()].filter((item) => item.type === OverwriteType.Member).map((item) => item.id);
  const already = (userId: string) => userId === ticket.opener_id || userId === ticket.claimed_by || inside.includes(userId);
  const room = Math.max(0, MAX_TICKET_GUESTS - inside.length);
  const added: string[] = [];
  const skipped: string[] = [];
  for (const userId of interaction.values) {
    const member = await interaction.guild!.members.fetch(userId).catch(() => null);
    if (!member || member.user.bot) skipped.push(`<@${userId}> nu e membru al serverului`);
    else if (already(userId)) skipped.push(`<@${userId}> e deja în tichet`);
    else if (added.length >= room) skipped.push(`<@${userId}>: sunt deja prea mulți în tichet`);
    else if (await channel.permissionOverwrites.edit(userId, WRITER_ACCESS).then(() => true, () => false)) added.push(userId);
    else skipped.push(`<@${userId}>: botul are nevoie de permisiunea „Gestionează rolurile” (Manage Roles)`);
  }
  if (added.length) {
    const names = await Promise.all(added.map(async (userId) => (await interaction.guild!.members.fetch(userId).catch(() => null))?.displayName ?? "membrul"));
    await channel.send({
      content: `➕ ${added.map((userId) => `<@${userId}>`).join(", ")}, <@${interaction.user.id}> ${added.length === 1 ? "te-a adăugat" : "v-a adăugat"} în tichet.`,
      components: [new ActionRowBuilder<ButtonBuilder>().addComponents(added.map((userId, index) =>
        new ButtonBuilder().setCustomId(`tichet_drop_${ticket.id}_${userId}`).setStyle(ButtonStyle.Secondary).setLabel(`Scoate-l pe ${names[index]}`.slice(0, 80)).setEmoji("➖")))],
      allowedMentions: { users: added },
    }).catch(() => undefined);
  }
  await interaction.editReply({
    content: [added.length ? `✅ ${added.length === 1 ? "Adăugat" : "Adăugați"}: ${added.map((userId) => `<@${userId}>`).join(", ")}` : "", ...skipped.map((line) => `⚠️ ${line}`)].filter(Boolean).join("\n"),
    components: [],
  });
}

export async function handleSupportTicketInteraction(interaction: ButtonInteraction | UserSelectMenuInteraction | StringSelectMenuInteraction | ModalSubmitInteraction): Promise<boolean> {
  const id = interaction.customId;
  if (!id.startsWith("tichet_")) return false;
  try {
    // Ratings arrive in private messages, outside the server.
    const rate = id.match(/^tichet_rate_(\d+)_([1-5])$/);
    if (rate && interaction.isButton()) {
      await recordRating(interaction, Number(rate[1]), Number(rate[2]));
      return true;
    }
    const comment = id.match(/^tichet_comment_(\d+)$/);
    if (comment && interaction.isButton()) {
      const ticket = await ticketById(Number(comment[1]));
      if (!ticket || ticket.opener_id !== interaction.user.id || ticket.rating === null) {
        await reply(interaction, "Comentariul se poate adăuga doar după evaluare, de cine a deschis tichetul.");
        return true;
      }
      await interaction.showModal(new ModalBuilder().setCustomId(`tichet_commentform_${ticket.id}`).setTitle("Comentariu pentru staff").addComponents(
        new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("text").setLabel("Ce a mers bine sau ce s-ar putea face mai bine?")
          .setStyle(TextInputStyle.Paragraph).setMaxLength(500).setRequired(true)),
      ));
      return true;
    }
    const commentForm = id.match(/^tichet_commentform_(\d+)$/);
    if (commentForm && interaction.isModalSubmit()) {
      const value = interaction.fields.getTextInputValue("text").trim().slice(0, 500);
      const saved = await pool.query<SupportTicketRow>(
        `UPDATE support_tickets SET rating_comment = $3 WHERE id = $1 AND opener_id = $2 AND rating IS NOT NULL AND rating_comment IS NULL RETURNING *`,
        [Number(commentForm[1]), interaction.user.id, value],
      );
      const row = saved.rows[0];
      await reply(interaction, row ? "💬 Mulțumim, comentariul a ajuns la staff și apare în canalul ticketului." : "Comentariul a fost deja trimis.");
      if (row?.rating !== null && row?.rating !== undefined) {
        await postTicketReview(interaction.client, row, row.rating, value).catch((error) => {
          logger.warn({ error, guildId: row.guild_id, channelId: row.channel_id, ticketId: row.id }, "Ticket review comment could not be posted in its ticket channel");
          return false;
        });
      }
      return true;
    }

    if (!interaction.inGuild() || !interaction.guild) return true;
    const config = await loadSupportTicketsConfig(interaction.guildId!);

    const openButton = id.match(/^tichet_open_([a-z0-9-]+)$/);
    if ((openButton && interaction.isButton()) || (id === "tichet_open" && interaction.isStringSelectMenu())) {
      const wanted = openButton?.[1] ?? (interaction as StringSelectMenuInteraction).values[0];
      const category = config.categories.find((item) => item.id === wanted);
      if (!config.enabled || !category) {
        await reply(interaction, "🎫 Tichetele nu sunt deschise acum sau categoria nu mai există.");
        return true;
      }
      if (category.askReason) {
        await interaction.showModal(new ModalBuilder().setCustomId(`tichet_reason_${category.id}`).setTitle(`${category.label}`.slice(0, 45)).addComponents(
          new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("reason").setLabel("Despre ce e vorba?")
            .setStyle(TextInputStyle.Paragraph).setMinLength(5).setMaxLength(1_000).setRequired(true)),
        ));
        return true;
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      await openTicket(interaction, config, category, null);
      return true;
    }
    const reasonForm = id.match(/^tichet_reason_([a-z0-9-]+)$/);
    if (reasonForm && interaction.isModalSubmit()) {
      const category = config.categories.find((item) => item.id === reasonForm[1]);
      if (!config.enabled || !category) {
        await reply(interaction, "🎫 Tichetele nu sunt deschise acum sau categoria nu mai există.");
        return true;
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      await openTicket(interaction, config, category, interaction.fields.getTextInputValue("reason").trim());
      return true;
    }

    const remove = id.match(/^tichet_delete_(\d+)$/);
    if (remove && interaction.isButton()) {
      const ticket = await ticketById(Number(remove[1]));
      const category = config.categories.find((item) => item.id === ticket?.category_id);
      if (!ticket || ticket.guild_id !== interaction.guildId || ticket.status !== "closed" || ticket.channel_id !== interaction.channelId) {
        await reply(interaction, "Butonul nu mai e valabil.");
        return true;
      }
      if (!isTicketStaff(interaction.member as GuildMember, staffRolesFor(config, category))) {
        await reply(interaction, "🗑️ Doar staff-ul poate șterge canalul mai devreme.");
        return true;
      }
      await reply(interaction, "🗑️ Se șterge acum.");
      await (interaction.channel as TextChannel).delete(`Tichet #${ticket.id} șters de ${interaction.user.id}`);
      return true;
    }

    const guests = id.match(/^tichet_(add|adduser|drop)_(\d+)(?:_(\d{5,25}))?$/);
    if (guests && (interaction.isButton() || (interaction as UserSelectMenuInteraction).isUserSelectMenu())) {
      const ticket = await ticketById(Number(guests[2]));
      if (!ticket || ticket.guild_id !== interaction.guildId || ticket.channel_id !== interaction.channelId || ticket.status !== "open") {
        await reply(interaction, "Tichetul nu mai e deschis.");
        return true;
      }
      if (!isTicketStaff(interaction.member as GuildMember, staffRolesFor(config, config.categories.find((item) => item.id === ticket.category_id)))) {
        await reply(interaction, "➕ Doar staff-ul poate adăuga sau scoate pe cineva din tichet.");
        return true;
      }
      if (config.staffWriteAfterClaim && !ticket.claimed_by) {
        await reply(interaction, CLAIM_FIRST);
        return true;
      }
      if (guests[1] === "adduser") {
        await addToTicket(interaction as unknown as UserSelectMenuInteraction, ticket);
        return true;
      }
      if (guests[1] === "add") {
        await interaction.reply({
          content: "Pe cine aduci în tichet? Va vedea toată conversația, și mesajele vechi.",
          components: [new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(
            new UserSelectMenuBuilder().setCustomId(`tichet_adduser_${ticket.id}`).setPlaceholder("Caută un membru").setMinValues(1).setMaxValues(5),
          )],
          flags: MessageFlags.Ephemeral,
        });
        return true;
      }
      const userId = guests[3];
      if (!userId || userId === ticket.opener_id || userId === ticket.claimed_by) {
        await reply(interaction, "Pe cine a deschis sau a preluat tichetul nu-l poți scoate de aici.");
        return true;
      }
      const gone = await (interaction.channel as TextChannel).permissionOverwrites.delete(userId).then(() => true, () => false);
      if (!gone) {
        await reply(interaction, "❌ Nu l-am putut scoate. Botul are nevoie de permisiunea „Gestionează rolurile” (Manage Roles).");
        return true;
      }
      // Ceilalți adăugați în același mesaj își păstrează butonul.
      const rows = (interaction as ButtonInteraction).message.components as Array<{ components?: Array<{ customId?: string | null; label?: string | null }> }>;
      const left = rows.flatMap((row) => row.components ?? []).filter((item) => item.customId && item.customId !== id);
      await (interaction as ButtonInteraction).update({
        components: left.length ? [new ActionRowBuilder<ButtonBuilder>().addComponents(left.map((item) =>
          new ButtonBuilder().setCustomId(item.customId!).setStyle(ButtonStyle.Secondary).setLabel(item.label ?? "Scoate-l").setEmoji("➖")))] : [],
      });
      await (interaction.channel as TextChannel).send({ content: `➖ <@${userId}> a fost scos din tichet.`, allowedMentions: { parse: [] } }).catch(() => undefined);
      return true;
    }

    const action = id.match(/^tichet_(claim|release|close|confirm)_(\d+)$/);
    if (action && interaction.isButton()) {
      const ticket = await ticketById(Number(action[2]));
      if (!ticket || ticket.guild_id !== interaction.guildId) {
        await reply(interaction, "Tichetul nu mai există.");
        return true;
      }
      if (ticket.status !== "open") {
        await reply(interaction, "Tichetul e deja închis.");
        return true;
      }
      const category = config.categories.find((item) => item.id === ticket.category_id);
      const staff = isTicketStaff(interaction.member as GuildMember, staffRolesFor(config, category));
      if (action[1] === "claim") {
        if (!staff) {
          await reply(interaction, "🙋 Doar staff-ul poate prelua un tichet.");
          return true;
        }
        const claimed = await pool.query(`UPDATE support_tickets SET claimed_by = $2 WHERE id = $1 AND claimed_by IS NULL AND status = 'open' RETURNING id`, [ticket.id, interaction.user.id]);
        if (!claimed.rowCount) {
          await reply(interaction, `Tichetul e deja preluat de <@${ticket.claimed_by}>.`);
          return true;
        }
        if (config.staffWriteAfterClaim) {
          const opened = await (interaction.channel as TextChannel | null)?.permissionOverwrites?.edit(interaction.user.id, WRITER_ACCESS).then(() => true, () => false);
          if (!opened) {
            await pool.query(`UPDATE support_tickets SET claimed_by = NULL WHERE id = $1 AND claimed_by = $2`, [ticket.id, interaction.user.id]);
            await reply(interaction, "❌ Nu ți-am putut da voie să scrii aici. Botul are nevoie de permisiunea „Gestionează rolurile” (Manage Roles).");
            return true;
          }
        }
        await interaction.update({ components: [ticketButtons(ticket.id, interaction.user.id)] });
        await (interaction.channel as TextChannel)?.send({ content: `🙋 <@${interaction.user.id}> a preluat tichetul și te ajută de acum.`, allowedMentions: { parse: [] } }).catch(() => undefined);
        return true;
      }
      if (action[1] === "release") {
        const boss = (interaction.member as GuildMember | null)?.permissions?.has?.(PermissionFlagsBits.ManageGuild);
        if (interaction.user.id !== ticket.claimed_by && !boss) {
          await reply(interaction, "↩️ Doar cine a preluat tichetul (sau un administrator) îl poate elibera.");
          return true;
        }
        const freed = await pool.query(`UPDATE support_tickets SET claimed_by = NULL WHERE id = $1 AND claimed_by = $2 AND status = 'open' RETURNING id`, [ticket.id, ticket.claimed_by]);
        if (!freed.rowCount) {
          await reply(interaction, "Tichetul nu mai e preluat de nimeni.");
          return true;
        }
        const room = interaction.channel as TextChannel | null;
        await room?.permissionOverwrites?.delete(ticket.claimed_by!).catch(() => undefined);
        await interaction.update({ components: [ticketButtons(ticket.id, null)] });
        await room?.send({ content: "↩️ Tichetul e liber. Altcineva din staff îl poate prelua.", allowedMentions: { parse: [] } }).catch(() => undefined);
        return true;
      }
      if (!staff && interaction.user.id !== ticket.opener_id) {
        await reply(interaction, "🔒 Doar cine a deschis tichetul sau staff-ul îl poate închide.");
        return true;
      }
      // Cine l-a deschis îl poate închide oricând; staff-ul, abia după ce îl preia cineva.
      if (config.staffWriteAfterClaim && !ticket.claimed_by && interaction.user.id !== ticket.opener_id) {
        await reply(interaction, CLAIM_FIRST);
        return true;
      }
      if (action[1] === "close") {
        await interaction.reply({
          content: "Sigur închizi tichetul? Se păstrează o transcriere în jurnal.",
          components: [new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder().setCustomId(`tichet_confirm_${ticket.id}`).setStyle(ButtonStyle.Danger).setLabel("Da, închide").setEmoji("🔒"),
          )],
          flags: MessageFlags.Ephemeral,
        });
        return true;
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      await closeTicket(interaction, config, ticket);
      return true;
    }
    await reply(interaction, "⌛ Butonul acesta nu mai e valabil.");
    return true;
  } catch (error) {
    logger.warn({ error, guildId: interaction.guildId, customId: id }, "Support ticket interaction failed");
    const message = "❌ N-a mers. Verifică dacă botul are permisiunea Manage Channels și încearcă din nou.";
    if (interaction.deferred || interaction.replied) await interaction.editReply(message).catch(() => undefined);
    else await reply(interaction, message).catch(() => undefined);
    return true;
  }
}
