/**
 * Două mesaje pe care botul le ține într-un canal ales pe site: panoul cu
 * „Creează voice” și ghidul staff-ului. Textele stau în setări, iar unde e
 * mesajul se ține minte aici; publicarea îl schimbă pe cel vechi.
 */
import { pool } from "@workspace/db";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, PermissionFlagsBits as P, type Guild, type OverwriteResolvable, type TextChannel } from "discord.js";
import { logger } from "../lib/logger";
import type { ModerationConfig } from "../moderation/config";
import { hallColor } from "./card-theme";
import { ensureAttach, renderCard, steadyCard } from "./cards";
import { ensureBotStateTable } from "./db";
import { publicMessageImageUrl } from "./message-media";
import { editPanel, panelView } from "./panel-view";
import { staffBoard } from "./staff-board";
import type { StaffBoardConfig } from "./staff-board-core";
import { hasRequirement, promoteRequirement, requirementText } from "./staff-ranks-core";
import { GUIDE_COLOR, GUIDE_COMMANDS, GUIDE_HALL, GUIDE_TEXTS, climbBlock, guideBlocks, type GuideRank } from "./staff-guide-text";
import { VOICE_PANEL_COLOR, VOICE_PANEL_FOOT, VOICE_PANEL_HALL, VOICE_PANEL_LIST, VOICE_PANEL_TEXTS, voicePanelBlocks } from "./voice-panel-text";

export type KeptKind = "voice-panel" | "staff-guide";
export type Kept = { channelId: string; messageId: string };
export class KeptPanelError extends Error { constructor(readonly status: number, message: string) { super(message); } }

const keyOf = (kind: KeptKind, guildId: string) => `${kind}:${guildId}`;
export async function loadKept(guildId: string, kind: KeptKind): Promise<Kept | null> {
  await ensureBotStateTable();
  const { rows } = await pool.query<{ value: string }>("SELECT value FROM bot_state WHERE key = $1", [keyOf(kind, guildId)]);
  const [channelId, messageId] = (rows[0]?.value ?? "").split(":");
  return channelId && messageId ? { channelId, messageId } : null;
}
async function saveKept(guildId: string, kind: KeptKind, place: Kept): Promise<void> {
  await pool.query(
    "INSERT INTO bot_state (key, value, updated_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()",
    [keyOf(kind, guildId), `${place.channelId}:${place.messageId}`],
  );
}

/** Cum se ajunge la grad, din scara de la Activitatea staff-ului: primul prin cerere, celelalte cu cerința gradului de sub ele. */
function wayTo(roleIds: readonly string[], { enabled, ranks, mode }: ModerationConfig["staffRanks"]): Pick<GuideRank, "how" | "counted"> {
  const index = enabled ? ranks.findIndex(({ roleId }) => roleIds.includes(roleId)) : -1;
  if (index === 0) return { how: "trimiți o cerere de staff la tichete și ești acceptat" };
  const need = index > 0 ? promoteRequirement(ranks[index - 1]!) : null;
  return need && hasRequirement(need) ? { how: requirementText(need, mode), counted: true } : { how: "te alege conducerea, nu se cere" };
}

/** Gradele din Staff Hall, cu ce comenzi are fiecare acum. Ownerii pot oricum tot, deci nu apar. */
export function guideRanks(board: Pick<StaffBoardConfig, "categories">, config: Pick<ModerationConfig, "manualTools" | "roles" | "staffRanks">): GuideRank[] {
  return board.categories.filter((category) => category.id !== "owners" && !category.hidden && category.roleIds.length).map((category) => {
    const special = category.roleIds.some((id) => config.roles.specialPermissionRoleIds.includes(id));
    return {
      id: category.id, name: category.name, icon: category.icon, roleIds: category.roleIds,
      commands: GUIDE_COMMANDS.map(([name]) => name).filter((name) => special || category.roleIds.some((id) => config.manualTools.commandGrants[name]?.includes(id))),
      ...wayTo(category.roleIds, config.staffRanks),
    };
  });
}

/** `hall` = sala 3D, când serverul nu a pus o poză a lui. */
export function voicePanelView(settings: ModerationConfig["voiceRooms"], hall: string | null) {
  return panelView({
    color: Number.parseInt(VOICE_PANEL_COLOR.slice(1), 16), image: publicMessageImageUrl(settings.panelImageUrl) ?? hall, alt: VOICE_PANEL_HALL.title,
    title: settings.panelTitle ?? VOICE_PANEL_TEXTS.title, body: settings.panelText ?? VOICE_PANEL_TEXTS.text, blocks: voicePanelBlocks(settings), foot: VOICE_PANEL_FOOT,
    actions: new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId("room_make").setLabel(settings.panelButton ?? VOICE_PANEL_TEXTS.button).setEmoji("🔊").setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId("room_list").setLabel(VOICE_PANEL_LIST).setEmoji("👀").setStyle(ButtonStyle.Secondary),
    ),
  });
}

export function staffGuideView(config: ModerationConfig, ranks: readonly GuideRank[], hall: string | null, color: string | null = null) {
  const { staffGuide: guide, manualTools } = config;
  return panelView({
    color: Number.parseInt((color ?? GUIDE_COLOR).slice(1), 16), image: publicMessageImageUrl(guide.imageUrl) ?? hall, alt: GUIDE_HALL.title,
    title: guide.title ?? GUIDE_TEXTS.title, body: guide.text ?? GUIDE_TEXTS.text,
    blocks: guideBlocks(ranks, guide.duties, guide.tips ?? GUIDE_TEXTS.tips, manualTools.enabled ? manualTools.disabledCommands : GUIDE_COMMANDS.map(([name]) => name), undefined, guide.climb),
    foot: "✦ Se schimbă singur când se schimbă drepturile din panou.",
  });
}

const HALLS = { "voice-panel": VOICE_PANEL_HALL, "staff-guide": GUIDE_HALL } as const;

/** Pune mesajul în canalul ales; dacă e deja acolo, îl schimbă pe el. */
export async function publishKept(guild: Guild, kind: KeptKind, config: ModerationConfig): Promise<{ url: string; edited: boolean }> {
  const voice = kind === "voice-panel", channelId = voice ? config.voiceRooms.panelChannelId : config.staffGuide.channelId;
  if (!channelId) throw new KeptPanelError(400, "Alege canalul și salvează înainte să publici.");
  if (voice && !config.voiceRooms.enabled) throw new KeptPanelError(409, "Pornește camerele și salvează înainte să publici panoul.");
  const ranks = voice ? [] : guideRanks(await staffBoard.getConfig(guild.id), config);
  if (!voice && !ranks.length) throw new KeptPanelError(409, "Alege întâi rolurile pe gradele din Staff Hall.");
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (channel?.type !== ChannelType.GuildText && channel?.type !== ChannelType.GuildAnnouncement) throw new KeptPanelError(404, "Canalul ales nu mai există sau nu e un canal de text.");
  const me = guild.members.me ?? await guild.members.fetchMe().catch(() => null);
  if (!me || !channel.permissionsFor(me).has([P.ViewChannel, P.SendMessages, P.EmbedLinks, P.ReadMessageHistory])) {
    throw new KeptPanelError(403, "Botul nu poate scrie acolo. Dă-i pe canal: Vezi canalul, Trimite mesaje, Inserează linkuri și Vezi istoricul.");
  }
  const own = publicMessageImageUrl(voice ? config.voiceRooms.panelImageUrl : config.staffGuide.imageUrl);
  const card = !own && await ensureAttach(channel) ? await steadyCard(() => renderCard({ kind: "hall", ...HALLS[kind] }, guild.id), [1_000]) : null;
  const image = card ? `attachment://${card.name}` : null;
  const view = voice ? voicePanelView(config.voiceRooms, image) : staffGuideView(config, ranks, image, await hallColor(guild.id, GUIDE_HALL.scene));
  const payload = { ...view, files: card ? [card] : [] };
  const known = await loadKept(guild.id, kind);
  const old = known?.channelId === channelId ? await channel.messages.fetch(known.messageId).catch(() => null) : null;
  let messageId: string;
  try {
    messageId = old && old.author.id === guild.client.user.id ? await editPanel(old, payload) : (await (channel as TextChannel).send(payload)).id;
  } catch (err) {
    logger.warn({ err, guildId: guild.id, kind }, "Kept panel could not be published");
    throw new KeptPanelError(502, "Discord nu a primit mesajul. Încearcă din nou peste câteva momente.");
  }
  await saveKept(guild.id, kind, { channelId, messageId });
  return { url: `https://discord.com/channels/${guild.id}/${channelId}/${messageId}`, edited: messageId === known?.messageId };
}

/** Primul grad primit în tichet: ghidul lui, doar cu ce poate el, și linkul spre cel întreg. Null = rolurile date nu sunt grade de staff. */
export async function rankGuide(guild: Guild, config: ModerationConfig, userId: string, given: readonly string[], attach: boolean) {
  const ranks = guideRanks(await staffBoard.getConfig(guild.id), config), rank = ranks.find(({ roleIds }) => roleIds.some((id) => given.includes(id)));
  if (!rank) return null;
  const { staffGuide: guide, manualTools } = config, off = manualTools.enabled ? manualTools.disabledCommands : GUIDE_COMMANDS.map(([name]) => name);
  const own = publicMessageImageUrl(guide.imageUrl), known = await loadKept(guild.id, "staff-guide").catch(() => null);
  const card = !own && attach ? await steadyCard(() => renderCard({ kind: "hall", ...GUIDE_HALL }, guild.id), [1_000]) : null;
  const view = panelView({
    color: Number.parseInt((await hallColor(guild.id, GUIDE_HALL.scene) ?? GUIDE_COLOR).slice(1), 16), image: own ?? (card ? `attachment://${card.name}` : null), alt: GUIDE_HALL.title,
    title: "📖 Bun venit în echipă!", body: `<@${userId}>, acesta e ghidul gradului tău. Citește-l înainte să începi.`,
    blocks: [
      ...guideBlocks([rank], guide.duties, "", off).slice(0, 1),
      ...guideBlocks([], {}, guide.tips ?? GUIDE_TEXTS.tips, GUIDE_COMMANDS.map(([name]) => name).filter((name) => off.includes(name) || !rank.commands.includes(name))),
      climbBlock(ranks, guide.climb),
    ],
    foot: "✦ Ai o întrebare? Scrie-o aici, în tichet.",
    ...(known ? { actions: new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setLabel("Ghidul întreg").setEmoji("📖").setStyle(ButtonStyle.Link).setURL(`https://discord.com/channels/${guild.id}/${known.channelId}/${known.messageId}`)) } : {}),
  });
  return { ...view, files: card ? [card] : [] };
}

/** Drepturile s-au schimbat în panou: ghidul postat le arată pe cele noi. Dacă nu e postat, nu face nimic. */
export async function refreshStaffGuide(guild: Guild, config: ModerationConfig): Promise<void> {
  const known = await loadKept(guild.id, "staff-guide");
  if (!known || known.channelId !== config.staffGuide.channelId) return;
  const channel = await guild.channels.fetch(known.channelId).catch(() => null);
  // Șters de cineva: nu îl punem înapoi pe ascuns.
  if (!channel?.isTextBased() || !await channel.messages.fetch(known.messageId).catch(() => null)) return;
  await publishKept(guild, "staff-guide", config);
}

/** Canalele făcute din panou: cel cu butonul îl văd toți, ghidul doar staff-ul; în niciunul nu scrie nimeni. */
export async function provisionKeptChannel(guild: Guild, kind: KeptKind, config: ModerationConfig): Promise<{ id: string; name: string; created: boolean }> {
  const voice = kind === "voice-panel", savedId = voice ? config.voiceRooms.panelChannelId : config.staffGuide.channelId;
  const saved = savedId ? guild.channels.cache.get(savedId) : null;
  if (saved?.type === ChannelType.GuildText) return { id: saved.id, name: saved.name, created: false };
  const bot: OverwriteResolvable = { id: guild.client.user.id, allow: [P.ViewChannel, P.SendMessages, P.EmbedLinks, P.AttachFiles, P.ReadMessageHistory] };
  const quiet = [P.SendMessages, P.CreatePublicThreads, P.CreatePrivateThreads];
  if (voice) {
    const near = guild.channels.cache.get(config.voiceRooms.hubChannelId ?? config.voiceRooms.lfgChannelId ?? "");
    // Cine nu vede camerele (de exemplu neverificații) nu vede nici panoul.
    const base = near && "permissionOverwrites" in near ? [...near.permissionOverwrites.cache.values()].filter((item) => item.id !== guild.id && item.id !== guild.client.user.id) : [];
    const hidden = near && "permissionOverwrites" in near && near.permissionOverwrites.cache.get(guild.id)?.deny.has(P.ViewChannel);
    const made = await guild.channels.create({
      name: "🎙️・creează-voice", type: ChannelType.GuildText, parent: near?.parentId ?? null, topic: "Apeși butonul și primești camera ta de voce.",
      permissionOverwrites: [
        { id: guild.id, deny: hidden ? [P.ViewChannel, ...quiet] : quiet }, bot,
        ...base.map((item) => ({ id: item.id, type: item.type, allow: item.allow.has(P.ViewChannel) ? [P.ViewChannel, P.ReadMessageHistory] : [], deny: item.deny.has(P.ViewChannel) ? [P.ViewChannel, ...quiet] : quiet })),
      ],
      reason: "Panoul „Creează voice”, din panou",
    });
    return { id: made.id, name: made.name, created: true };
  }
  const roles = (await staffBoard.getConfig(guild.id)).categories.filter((category) => !category.hidden).flatMap((category) => category.roleIds).filter((id) => guild.roles.cache.has(id));
  const made = await guild.channels.create({
    name: "📖・ghid-staff", type: ChannelType.GuildText, topic: "Ce poate fiecare grad și cum se scriu comenzile.",
    permissionOverwrites: [
      { id: guild.id, deny: [P.ViewChannel, ...quiet] }, bot,
      ...[...new Set(roles)].map((id) => ({ id, allow: [P.ViewChannel, P.ReadMessageHistory], deny: quiet })),
    ],
    reason: "Ghidul staff-ului, din panou",
  });
  return { id: made.id, name: made.name, created: true };
}
