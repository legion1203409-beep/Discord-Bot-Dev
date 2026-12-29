/**
 * Anunțul unei alianțe, în canalul public. Forma „card” are sala 3D cu numele și
 * iconița serverului partener, descrierea, membrii și butonul de intrare; „text”
 * și „embed” rămân pentru cine le-a ales. Toate locurile care postează sau
 * schimbă un anunț trec pe aici, ca să arate la fel.
 */
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, type APIMessageTopLevelComponent, type Message, type TextBasedChannel } from "discord.js";
import { extractInviteCodes } from "../promo/parse";
import { inviteCode } from "./alliance-rules";
import { ensureAttach, renderCard, steadyCard, type CardFile } from "./cards";
import { MAIN_GUILD_ID } from "./license-core";
import { HALL_FILE, asEdit, panelView } from "./panel-view";
import { DEFAULT_TICKET_CONFIG, type TicketConfig } from "./ticket-config";
import { ALLIANCES_SITE_URL, allianceAnnouncementMessage, allianceAnnouncementText, type AllianceInviteStats } from "./ticket-ui";

const PACT_GOLD = 0xe6b450;
/** Peste atât, descrierea nu mai încape în card (Discord: 4000 pe mesaj) și anunțul pleacă întreg, pe embed-uri. */
const CARD_TEXT = 3_300;
/** Regula din formular: sub 200 de membri nu se dă tag, decât dacă staff-ul îl pornește cu mâna. */
export const PING_MIN_MEMBERS = 200;
export const pingByDefault = (mention: string, members: number | null | undefined) => Boolean(mention) && !(typeof members === "number" && members < PING_MIN_MEMBERS);

const squash = (value: string) => value.replace(/\s+/g, " ").trim();
const withoutMembers = (value: string) => value.split("\n").filter((row) => !row.includes("{members_total}")).join("\n");
const STARTERS = new Set([DEFAULT_TICKET_CONFIG.allianceAnnouncementTemplate, withoutMembers(DEFAULT_TICKET_CONFIG.allianceAnnouncementTemplate)].map(squash));

export type AlliancePostInput = {
  guildId: string; guildName: string;
  answers: Record<string, string>; applicantId: string; applicantName: string;
  stats: AllianceInviteStats; config: TicketConfig; publishedAt?: number;
};

/** Titlul și bucățile de text ale cardului; aceleași și în previzualizarea din tichet. */
export function allianceCardText({ guildName, answers, applicantId, applicantName, stats, config, publishedAt = Date.now() }: AlliancePostInput) {
  const fill = (template: string) => allianceAnnouncementText(answers, applicantName, applicantId, template, stats, publishedAt);
  const template = config.allianceAnnouncementTemplate;
  // Un text scris de server rămâne cum l-a scris el; cardul îi pune doar sala și butoanele.
  if (template.trim() && !STARTERS.has(squash(template))) return { title: "", body: fill(template), blocks: [] as string[] };
  const count = (value: number) => new Intl.NumberFormat("ro-RO").format(value);
  const people = [
    stats.totalMembers !== null ? `👥 **${count(stats.totalMembers)}** membri` : "",
    stats.onlineMembers !== null ? `🟢 **${count(stats.onlineMembers)}** online` : "",
  ].filter(Boolean).join("  ·  ");
  return {
    title: fill("🤝 {server_name}"),
    body: `Un regat nou stă alături de **${guildName}**.`,
    blocks: [fill("{description}"), [people, fill("👤 Reprezentat de {applicant_mention}"), fill("📅 Aliați din {date}")].filter(Boolean).join("\n")],
  };
}

export const allianceCardFits = (input: AlliancePostInput) => {
  const { title, body, blocks } = allianceCardText(input);
  return [title, body, ...blocks].join("").length <= CARD_TEXT;
};
export const usesAllianceCard = (input: AlliancePostInput) => input.config.allianceAnnouncementMode === "card" && allianceCardFits(input);

/** Sala cu cele două scuturi, cu numele și iconița partenerului. */
export async function allianceHall(input: AlliancePostInput): Promise<CardFile | null> {
  const { smallImage } = await import("./staff-ranks");
  const avatar = await smallImage(input.stats.iconUrl);
  const name = allianceAnnouncementText(input.answers, input.applicantName, input.applicantId, "{server_name}", input.stats).slice(0, 60);
  return steadyCard(() => renderCard({ kind: "hall", scene: "partnership", title: name, avatar }, input.guildId), [1_000]);
}

export function allianceButtons(input: Pick<AlliancePostInput, "answers" | "guildId">): ActionRowBuilder<ButtonBuilder> | undefined {
  const typed = (input.answers.invite ?? "").trim(), code = extractInviteCodes(typed)[0] ?? (/^[\w-]+$/.test(typed) ? inviteCode(typed) : null), row = new ActionRowBuilder<ButtonBuilder>();
  if (code) row.addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(`https://discord.gg/${code}`).setLabel("Intră pe server").setEmoji("🏰"));
  if (input.guildId === MAIN_GUILD_ID) row.addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(ALLIANCES_SITE_URL).setLabel("Toate alianțele").setEmoji("🌐"));
  return row.components.length ? row : undefined;
}

/** Mesajul gata de trimis. `tag` = mențiunea de sus, deja verificată. */
export async function alliancePost(input: AlliancePostInput, channel: unknown, tag: string | null) {
  if (!usesAllianceCard(input)) {
    const { config, answers, applicantName, applicantId, stats, publishedAt } = input;
    const text = allianceAnnouncementText(answers, applicantName, applicantId, config.allianceAnnouncementTemplate, stats, publishedAt);
    const message = allianceAnnouncementMessage(text, config.allianceAnnouncementMode === "card" ? { ...config, allianceAnnouncementMode: "embed" } : config);
    const content = "content" in message ? message.content ?? "" : "";
    return { card: false as const, payload: { ...message, ...(tag || content ? { content: [tag, content].filter(Boolean).join("\n").slice(0, 2_000) } : {}) } };
  }
  const own = input.config.allianceAnnouncementImageMode === "large" ? input.config.allianceAnnouncementImageUrl : undefined;
  const hall = !own && await ensureAttach(channel as never) ? await allianceHall(input) : null;
  const text = allianceCardText(input);
  const view = panelView({
    color: PACT_GOLD, image: own ?? (hall ? `attachment://${hall.name}` : null), alt: text.title || "Alianță nouă", thumbnail: input.config.allianceAnnouncementThumbnailUrl ?? null,
    ...text, actions: allianceButtons(input), foot: `Pact pecetluit · ${input.guildName}`,
  });
  const components = [...(tag ? [{ type: 10, content: tag }] : []), ...view.components] as unknown as APIMessageTopLevelComponent[];
  return { card: true as const, payload: { flags: MessageFlags.IsComponentsV2 as const, components, files: hall ? [hall] : [] } };
}

const isCard = (message: Pick<Message, "flags">) => message.flags?.has?.(MessageFlags.IsComponentsV2) === true;
type Piece = { type?: number; content?: string; url?: string; media?: { url?: string }; components?: Piece[]; items?: Piece[] };
const rawPieces = (message: Pick<Message, "components">) => message.components.map((part) => (typeof part.toJSON === "function" ? part.toJSON() : part) as unknown as Piece);

/** Tag-ul cu care a plecat anunțul; la o editare rămâne, fără să mai sune. */
export function allianceTagOf(message: Pick<Message, "content" | "components" | "flags">): string | null {
  const first = isCard(message) ? rawPieces(message)[0] : null;
  return /^(@everyone|@here|<@&\d+>)(?=\n|$)/.exec(first ? (first.type === 10 ? first.content ?? "" : "") : message.content)?.[1] ?? null;
}

/** Schimbă un anunț postat. Întoarce id-ul lui: altul dacă Discord nu lasă trecerea dintr-o formă în alta. */
export async function editAlliancePost(message: Message, channel: Extract<TextBasedChannel, { send: unknown }>, input: AlliancePostInput): Promise<string> {
  const quiet = { allowedMentions: { parse: [] as never[] } };
  const { card, payload } = await alliancePost(input, channel, allianceTagOf(message));
  try {
    if (!card && isCard(message)) throw Object.assign(new Error("Un card nu mai poate deveni text"), { code: 50035 });
    await message.edit((card ? { ...asEdit(payload), ...quiet } : { embeds: [], content: "", ...payload, ...quiet }) as never);
    return message.id;
  } catch (error) {
    if ((error as { code?: unknown }).code !== 50035 || card === isCard(message)) throw error;
    const sent = await channel.send({ ...payload, ...quiet } as never);
    await message.delete().catch(() => undefined);
    return sent.id;
  }
}

/** Invitația a expirat: dispare butonul de intrare și linkul din text, restul cardului rămâne. */
export function allianceCardWithoutInvite(message: Pick<Message, "components" | "flags">, clean: (text: string) => string, code: string) {
  if (!isCard(message)) return null;
  const invite = (url: string | undefined) => Boolean(code && url && extractInviteCodes(url).includes(code));
  const walk = (part: Piece): Piece[] => {
    if (part.type === 2 && invite(part.url)) return [];
    const next: Piece = { ...part };
    if (typeof part.content === "string") next.content = clean(part.content);
    // Poza e deja în mesaj; linkul ei de pe Discord expiră, numele fișierului nu.
    if (part.media?.url?.split("?")[0]?.endsWith(`/${HALL_FILE}`)) next.media = { url: `attachment://${HALL_FILE}` };
    if (part.items) next.items = part.items.flatMap(walk);
    if (part.components) next.components = part.components.flatMap(walk);
    return part.type === 1 && !next.components?.length ? [{ type: 10, content: "-# Invitația a expirat" }] : [next];
  };
  return rawPieces(message).flatMap(walk) as unknown as APIMessageTopLevelComponent[];
}
