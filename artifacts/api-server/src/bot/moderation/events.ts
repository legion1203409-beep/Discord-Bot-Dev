import { isOwnDelete } from "../own-deletes";
import { isVoiceRoom } from "../voice-rooms";
import {
  AuditLogEvent,
  ChannelType,
  EmbedBuilder,
  Events,
  PermissionFlagsBits,
  type Client,
  type Guild,
  type GuildMember,
  type Message,
  type PartialGuildMember,
  type PartialMessage,
} from "discord.js";
import type { AutoModerationActionExecution } from "discord.js";
import type { ActivityLogCategory, ModerationConfig } from "../../moderation/config";
import { logger } from "../../lib/logger";
import { buildActivityLogPresentation, renderMemberActivityTemplate } from "./activity-log-presentation";
import { ACTIVITY_LOG_TEMPLATES, activityLogTemplateKey } from "../../moderation/activity-log-template-definitions";
import { renderActivityLogTemplate } from "./activity-log-templates";
import { activityStyle, categoryEmoji } from "./activity-log-style";
import { logPictures } from "./log-media";
import { describeMemberActions, planEventRuleActions, type RuleActionPlan } from "./rule-actions";

export type ModerationEventActionInput = {
  guildId: string;
  actorId: string;
  /** Stable gateway-event or bounded-burst incident key required by the engine. */
  idempotencyKey: string;
  type: "warn" | "mute" | "kick" | "ban" | "unmute" | "purge" | "slowmode" | "lock" | "unlock" | "nick" | "role" | "delete";
  targetId?: string;
  messageId?: string;
  reason?: string;
  durationMinutes?: number;
  channelId?: string;
  roleId?: string;
  nickname?: string;
  amount?: number;
  source?: "manual" | "automod" | "raid";
  evidence?: unknown[];
  /**
   * False for a warning that goes out together with a stronger sanction, so one
   * incident does not move the member two steps up the escalation ladder.
   */
  countsAsOffense?: boolean;
};

/**
 * Deliberately public dependency boundary for the event adapter.  The engine
 * passes its live implementation; this file does not import engine internals,
 * which keeps the adapter testable and prevents an engine/event import cycle.
 */
export type ModerationEventHelpers = {
  getConfig(guildId: string): Promise<ModerationConfig>;
  executeModerationAction(input: ModerationEventActionInput): Promise<unknown>;
  handleMessage(client: Client, message: Message): Promise<boolean>;
  handleNativeAutoModerationExecution(client: Client, execution: AutoModerationActionExecution): Promise<void>;
  notify(
    config: ModerationConfig,
    guild: Guild,
    title: string,
    description: string,
    preferredChannelId?: string | null,
    templateContext?: {
      memberId?: string | null;
      moderatorId?: string | null;
      channelId?: string | null;
      durationMinutes?: number | null;
    },
    /** Only passed when the rule ticks "Anunță staff-ul". */
    options?: { pingStaff?: boolean },
  ): Promise<void>;
  auditExternal(guildId: string, eventType: string, targetType: string, targetId: string, detail: Record<string, unknown>): Promise<void>;
  recordMemberJoin(guildId: string, userId: string, joinedAt: Date): Promise<void>;
  getMemberJoinAt(guildId: string, userId: string): Promise<Date | null>;
  /** Intrările și ieșirile de dinainte ale membrului (opțional: fără el, jurnalul nu le arată). */
  getMemberPresenceHistory?(guildId: string, userId: string): Promise<{ joins: number; leaves: number; lastLeftAt: Date | null; firstJoinAt: Date | null }>;
  clearMemberJoinAt(guildId: string, userId: string, joinedAt: Date): Promise<void>;
};

/** Cât a mai intrat și ieșit membrul până acum; nimic dacă jurnalul nu poate fi citit. */
async function presenceHistory(helpers: ModerationEventHelpers, guildId: string, userId: string): Promise<Record<string, unknown>> {
  if (!helpers.getMemberPresenceHistory) return {};
  try {
    const history = await helpers.getMemberPresenceHistory(guildId, userId);
    return {
      previousJoins: history.joins,
      previousLeaves: history.leaves,
      lastLeftAt: history.lastLeftAt?.toISOString() ?? null,
      firstSeenAt: history.firstJoinAt?.toISOString() ?? null,
    };
  } catch (error) {
    logger.warn({ error, guildId, memberId: userId }, "Failed to read member join/leave history");
    return {};
  }
}

type AuditActor = { id: string; bot: boolean; staff: boolean | null; verified: boolean };
type RateSample = { at: number; count: number };

const MAX_RATE_KEYS = 2_048;
const MAX_SAMPLES_PER_KEY = 1_024;
const AUDIT_CORRELATION_MS = 12_000;

/** A bounded, per-key sliding count. Keys always include the guild ID. */
class BoundedRateMap {
  private readonly samples = new Map<string, RateSample[]>();

  hit(key: string, limit: number, windowMs: number, amount = 1, now = Date.now()): { count: number; exceeded: boolean } {
    const existing = this.samples.get(key) ?? [];
    const since = now - windowMs;
    const retained = existing.filter((sample) => sample.at >= since);
    retained.push({ at: now, count: Math.max(1, Math.min(amount, MAX_SAMPLES_PER_KEY)) });
    while (retained.length > MAX_SAMPLES_PER_KEY) retained.shift();
    if (!this.samples.has(key) && this.samples.size >= MAX_RATE_KEYS) {
      const oldest = this.samples.keys().next().value;
      if (oldest) this.samples.delete(oldest);
    }
    this.samples.set(key, retained);
    const count = retained.reduce((total, sample) => total + sample.count, 0);
    return { count, exceeded: count > limit };
  }
}

const joinRates = new BoundedRateMap();
const joinLeaveRates = new BoundedRateMap();
const editRates = new BoundedRateMap();
const deleteRates = new BoundedRateMap();
const nicknameRates = new BoundedRateMap();
const roleRates = new BoundedRateMap();
const unusualRates = new BoundedRateMap();
const incidentCooldowns = new Map<string, number>();

/** Claims one alert/enforcement signal for a bounded incident window. */
function claimIncident(key: string, cooldownMs: number, now = Date.now()): boolean {
  if ((incidentCooldowns.get(key) ?? 0) > now) return false;
  if (!incidentCooldowns.has(key) && incidentCooldowns.size >= MAX_RATE_KEYS) {
    const oldest = incidentCooldowns.keys().next().value;
    if (oldest) incidentCooldowns.delete(oldest);
  }
  incidentCooldowns.set(key, now + Math.max(1_000, Math.min(cooldownMs, 120_000)));
  return true;
}

function threshold(rule: { thresholds: Record<string, number> }, fallback: number): number {
  for (const key of ["limit", "changes", "edits", "deletes", "joins"]) {
    const value = rule.thresholds[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return fallback;
}

function windowMs(rule: { thresholds: Record<string, number> }, fallbackSeconds = 60): number {
  const seconds = rule.thresholds.windowSeconds ?? rule.thresholds.window ?? rule.thresholds.windowMs;
  return (typeof seconds === "number" && Number.isFinite(seconds) ? seconds : fallbackSeconds) * 1_000;
}

function sensitivityThreshold(
  rule: { thresholds: Record<string, number>; severity: "soft" | "normal" | "hard" },
  sensitivity: ModerationConfig["suspiciousBehavior"]["sensitivity"],
  fallback: number,
): number {
  let value = threshold(rule, fallback);
  if (sensitivity === "low") value = Math.ceil(value * 1.5);
  if (sensitivity === "high") value = Math.max(1, Math.floor(value * 0.75));
  if (rule.severity === "soft") value = Math.ceil(value * 1.5);
  if (rule.severity === "hard") value = Math.max(1, Math.floor(value * 0.75));
  return value;
}

function isExcludedChannel(config: ModerationConfig, channelId: string | null | undefined): boolean {
  return !channelId || config.channels.ignoredChannelIds.includes(channelId) || config.channels.protectedChannelIds.includes(channelId);
}

function isExcludedMember(config: ModerationConfig, member: GuildMember | null | undefined): boolean {
  return !member || member.user.bot || member.roles.cache.some((role) =>
    config.roles.ignoredAutoModRoleIds.includes(role.id) || config.roles.protectedRoleIds.includes(role.id),
  );
}

async function resolveMessage(message: Message | PartialMessage): Promise<Message | null> {
  if (!message.partial) return message as Message;
  return message.fetch().catch(() => null);
}

async function findAuditActor(
  guild: Guild,
  config: ModerationConfig,
  action: AuditLogEvent,
  targetId: string,
  channelId?: string | null,
): Promise<AuditActor | null> {
  try {
    const logs = await guild.fetchAuditLogs({ type: action, limit: 6 });
    const now = Date.now();
    const entry = logs.entries.find((candidate) => {
      if (now - candidate.createdTimestamp > AUDIT_CORRELATION_MS) return false;
      if (candidate.targetId === targetId) return true;
      // Discord represents a bulk deletion's target as its channel in some
      // gateway/audit combinations. Never use a merely recent, unrelated row.
      const extra = candidate.extra as { channel?: { id?: string } } | null;
      return action === AuditLogEvent.MessageBulkDelete && Boolean(channelId) &&
        (candidate.targetId === channelId || extra?.channel?.id === channelId);
    });
    if (!entry?.executorId || !entry.executor) return null;
    let staff: boolean | null = null;
    if (!entry.executor.bot) {
      try {
        const executor = await guild.members.fetch(entry.executorId);
        staff = executor.roles.cache.some((role) =>
          config.permissions.staffRoleIds.includes(role.id) || config.roles.specialPermissionRoleIds.includes(role.id)
          // Cine are măcar o comandă de moderare e tot staff, chiar dacă nu le are pe toate.
          || Object.values(config.manualTools.commandGrants).some((roleIds) => roleIds?.includes(role.id)),
        ) || executor.permissions.has(PermissionFlagsBits.Administrator) ||
          executor.permissions.has(PermissionFlagsBits.ManageGuild);
      } catch {
        // Attribution remains reliable, but staff status is intentionally
        // unknown rather than guessed from a stale cache.
      }
    }
    return { id: entry.executorId, bot: entry.executor.bot, staff, verified: true };
  } catch (error) {
    logger.debug({ error, guildId: guild.id, action, targetId }, "Discord audit actor correlation unavailable");
    return null;
  }
}

async function actorCanBeSanctioned(guild: Guild, config: ModerationConfig, actor: AuditActor | null): Promise<boolean> {
  if (!actor || actor.bot || actor.staff === true) return false;
  try {
    const member = await guild.members.fetch(actor.id);
    return !isExcludedMember(config, member);
  } catch (error) {
    logger.debug({ error, guildId: guild.id, actorId: actor.id }, "Audit actor membership could not be safely verified");
    return false;
  }
}

function auditDetail(
  config: ModerationConfig,
  actor: AuditActor | null,
  standard: Record<string, unknown>,
  verbose?: Record<string, unknown>,
): Record<string, unknown> {
  const base: Record<string, unknown> = {
    actorVerified: Boolean(actor?.verified),
    actorId: actor?.id ?? null,
    actorBot: actor?.bot ?? false,
    actorStaff: actor?.staff ?? null,
  };
  if (config.audit.detailLevel === "minimal" && !config.activityLog.enabled) return base;
  Object.assign(base, standard);
  if ((config.audit.detailLevel === "verbose" || config.activityLog.enabled) && verbose) {
    Object.assign(base, verbose);
  }
  return base;
}

async function recordAudit(
  helpers: ModerationEventHelpers,
  config: ModerationConfig,
  guild: Guild,
  eventType: string,
  targetType: string,
  targetId: string,
  detail: Record<string, unknown>,
  activityDisplayDetail: Record<string, unknown> = {},
): Promise<void> {
  try {
    await helpers.auditExternal(guild.id, eventType, targetType, targetId, detail);
  } catch (error) {
    // Persisting the audit and posting to Discord are separate destinations.
    // A temporary database outage must not suppress a member join/leave log.
    logger.error(
      { error, guildId: guild.id, eventType, targetType, targetId },
      "Moderation audit persistence failed; continuing with activity log delivery",
    );
  }
  // Message text is only sent to the configured Discord activity channel; it
  // is intentionally kept out of the persisted moderation audit record.
  const displayDetail = { ...detail, ...activityDisplayDetail };
  await deliverActivityLog(guild, config, eventType, targetType, targetId, displayDetail);
  if (config.audit.enabled && config.audit.channelId) {
    const actor = detail.actorVerified === true && typeof detail.actorId === "string"
      ? `<@${detail.actorId}>`
      : "Neverificat de Discord";
    const channel = typeof detail.channelId === "string" ? `<#${detail.channelId}>` : "—";
    const normalizedEventType = eventType.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLocaleLowerCase();
    const presentation = buildActivityLogPresentation(
      normalizedEventType,
      targetType,
      targetId,
      displayDetail,
      actor,
      channel,
    );
    const eventTitle = activityEventTitle(eventType, displayDetail) ??
      normalizedEventType.split(".").at(-1)?.replace(/_/g, " ") ??
      "Eveniment de moderare";
    const description = [
      presentation.description,
      ...presentation.fields.map((field) => `**${field.name}:**\n${field.value}`),
    ].filter(Boolean).join("\n\n").slice(0, 1_900);
    await helpers.notify(
      config,
      guild,
      eventTitle.charAt(0).toLocaleUpperCase() + eventTitle.slice(1),
      description || "Evenimentul de moderare a fost înregistrat.",
      config.audit.channelId,
      {
        memberId: targetType === "member" || targetType === "user" ? targetId : null,
        moderatorId: detail.actorVerified === true && typeof detail.actorId === "string" ? detail.actorId : null,
        channelId: typeof displayDetail.channelId === "string" ? displayDetail.channelId : null,
        durationMinutes: typeof displayDetail.durationMinutes === "number" ? displayDetail.durationMinutes : null,
      },
    );
  }
}

const ACTIVITY_CATEGORY_LABELS: Record<ActivityLogCategory, string> = {
  messages: "Mesaje",
  members: "Membri",
  channels: "Canale",
  roles: "Roluri",
  voice: "Activitate vocală",
  moderation: "Moderare",
  security: "Securitate",
  invites: "Invitații",
};

function isMemberRoleChange(eventType: string, detail: Record<string, unknown>): boolean {
  const normalized = eventType.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLocaleLowerCase();
  if (normalized !== "discord.member_update") return false;
  return detail.rolesChanged === true ||
    ["addedRoles", "removedRoles"].some((key) =>
      Array.isArray(detail[key]) && detail[key].length > 0,
    );
}

function activityEventTitle(eventType: string, detail: Record<string, unknown>): string | null {
  const key = activityLogTemplateKey(eventType, detail);
  return ACTIVITY_LOG_TEMPLATES.find((item) => item.key === key)?.title ?? null;
}

function activityCategory(eventType: string, detail: Record<string, unknown>): ActivityLogCategory | null {
  const normalized = eventType.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLocaleLowerCase();
  if (normalized.startsWith("discord.message_")) return "messages";
  if (isMemberRoleChange(eventType, detail)) return "roles";
  if (normalized.startsWith("discord.invite_")) return "invites";
  if (normalized.startsWith("discord.member_")) return "members";
  if (normalized.startsWith("discord.guild_ban_")) return "moderation";
  if (/^discord\.(channel_|thread_|emoji_|guild_update$)/.test(normalized)) return "channels";
  if (normalized.startsWith("discord.guild_role_")) return "roles";
  if (normalized.startsWith("discord.voice_")) return "voice";
  if (normalized.startsWith("action.")) return "moderation";
  if (/^(raid\.|suspicious\.|spam\.|automod\.|ai\.|event\.)/.test(normalized)) return "security";
  return null;
}

function memberActivityLogSelected(config: ModerationConfig): boolean {
  return config.activityLog.enabled && config.activityLog.categories.members;
}

function joinedAtForMember(member: GuildMember): Date {
  const timestamp = member.joinedTimestamp;
  return typeof timestamp === "number" && Number.isFinite(timestamp) && timestamp > 0
    ? new Date(timestamp)
    : new Date();
}

function memberActivityIdentity(member: { displayName: string; user: GuildMember["user"] }): {
  memberDisplayName: string;
  memberUsername: string;
  accountCreatedAt: string;
  accountAgeDays: number;
} {
  const now = Date.now();
  const createdAt = member.user.createdTimestamp;
  return {
    memberDisplayName: member.displayName || member.user.globalName || member.user.username,
    memberUsername: member.user.username,
    accountCreatedAt: new Date(createdAt).toISOString(),
    accountAgeDays: Math.max(0, Math.floor((now - createdAt) / 86_400_000)),
  };
}

/** Delivers a readable, mobile-first embed to the configured activity channel. */
export async function deliverActivityLog(
  guild: Guild,
  config: ModerationConfig,
  eventType: string,
  targetType: string,
  targetId: string,
  detail: Record<string, unknown>,
): Promise<void> {
  const category = activityCategory(eventType, detail);
  if (!config.activityLog.enabled || !category || !config.activityLog.categories[category]) return;
  // A server that has not chosen an invites channel yet keeps getting invites with the members, as before.
  const channelId = config.activityLog.channelIds[category]
    ?? (category === "invites" ? config.activityLog.channelIds.members : null);
  if (!channelId) return;
  try {
    const channel = guild.channels.cache.get(channelId) ?? await guild.channels.fetch(channelId);
    if (!channel?.isTextBased() || !("send" in channel) || channel.guildId !== guild.id) {
      logger.warn({ guildId: guild.id, channelId, category }, "Discord activity log destination is unavailable");
      return;
    }
    const verified = detail.actorVerified === true && typeof detail.actorId === "string";
    const actor = verified ? `<@${detail.actorId}>` : "Neverificat de Discord";
    const channelTarget = typeof detail.channelId === "string" ? `<#${detail.channelId}>` : "—";
    const normalizedEventType = eventType.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLocaleLowerCase();
    const presentation = buildActivityLogPresentation(
      normalizedEventType,
      targetType,
      targetId,
      detail,
      actor,
      channelTarget,
    );
    const memberTemplates = normalizedEventType === "discord.member_join"
      ? {
        title: config.activityLog.memberJoinTitleTemplate,
        description: config.activityLog.memberJoinDescriptionTemplate,
      }
      : normalizedEventType === "discord.member_leave"
        ? {
          title: config.activityLog.memberLeaveTitleTemplate,
          description: config.activityLog.memberLeaveDescriptionTemplate,
        }
        : null;
    const defaultTitle = activityEventTitle(eventType, detail) ?? eventType.replace(/[._-]+/g, " ");
    const templateKey = activityLogTemplateKey(eventType, detail);
    const customTemplate = templateKey ? config.activityLog.templates?.[templateKey] : undefined;
    const renderCustom = (template: string) => renderActivityLogTemplate(template, {
      guildName: guild.name, category, eventType: normalizedEventType, defaultTitle,
      targetType, targetId, detail, presentation,
    });
    const title = customTemplate?.title.trim()
      ? renderCustom(customTemplate.title).trim().slice(0, 256) || defaultTitle
      : memberTemplates?.title.trim()
      ? renderMemberActivityTemplate(memberTemplates.title, normalizedEventType, targetId, detail).slice(0, 256)
      : defaultTitle;
    const description = customTemplate?.description.trim()
      ? renderCustom(customTemplate.description).slice(0, 2_000)
      : memberTemplates?.description.trim()
      ? renderMemberActivityTemplate(memberTemplates.description, normalizedEventType, targetId, detail).slice(0, 2_000)
      : presentation.description;
    const customDescription = customTemplate?.description.trim() ?? memberTemplates?.description.trim() ?? "";
    const isMessageLog = normalizedEventType === "discord.message_update"
      || normalizedEventType === "discord.message_delete"
      || normalizedEventType === "discord.message_bulk_delete";
    const detailsWrittenInline = /\{details\}/i.test(customDescription)
      || (isMessageLog && /\{(?:before|after|content)\}/i.test(customDescription));
    const style = activityStyle(normalizedEventType, category);
    const usesCustomTitle = Boolean(customTemplate?.title.trim() || memberTemplates?.title.trim());
    // Who did it: their name and photo on top, when the bot already knows them; otherwise the server.
    const actorUser = verified ? guild.client?.users?.cache?.get(String(detail.actorId)) : undefined;
    const guildIcon = guild.iconURL?.() ?? undefined;
    const embed = new EmbedBuilder()
      .setColor(style.color)
      .setAuthor(actorUser
        ? { name: actorUser.globalName ?? actorUser.username, iconURL: actorUser.displayAvatarURL?.() }
        : { name: guild.name, ...(guildIcon ? { iconURL: guildIcon } : {}) })
      .setTitle(usesCustomTitle || title.startsWith(style.emoji) ? title : `${style.emoji} ${title}`.slice(0, 256))
      .setFooter({ text: `${categoryEmoji(category)} ${ACTIVITY_CATEGORY_LABELS[category]} · ${guild.name}`, ...(guildIcon ? { iconURL: guildIcon } : {}) })
      .setTimestamp();
    if (description) embed.setDescription(description);
    // A message's log shows who wrote it, when the bot already knows them.
    const messageAuthor = isMessageLog && typeof detail.displayMessageAuthorId === "string"
      ? guild.client?.users?.cache?.get(detail.displayMessageAuthorId) : undefined;
    const thumbnail = presentation.thumbnailUrl ?? messageAuthor?.displayAvatarURL?.();
    if (thumbnail) embed.setThumbnail(thumbnail);
    // The pictures go at the bottom of the log, kept inside it as files (a deleted message's links stop working
    // after a while), or shown from their links when they cannot be taken. Up to four show together as a gallery.
    const pictureUrls = [presentation.imageUrl, ...(presentation.galleryUrls ?? [])].filter((url): url is string => Boolean(url)).slice(0, 4);
    const { files, images } = await logPictures(pictureUrls);
    const extraEmbeds: EmbedBuilder[] = [];
    if (images.length) {
      embed.setImage(images[0]!);
      if (images.length > 1) {
        // Discord joins embeds that share a link into one message with several pictures.
        const anchor = `https://discord.com/channels/${guild.id}/${typeof detail.channelId === "string" && /^\d{5,25}$/.test(detail.channelId) ? detail.channelId : ""}`.replace(/\/$/, "");
        embed.setURL(anchor);
        for (const image of images.slice(1)) extraEmbeds.push(new EmbedBuilder().setURL(anchor).setImage(image));
      }
    }
    if (!customDescription || (isMessageLog && !detailsWrittenInline)) {
      embed.addFields(...presentation.fields);
    }
    await channel.send({ embeds: [embed, ...extraEmbeds], ...(files.length ? { files } : {}), allowedMentions: { parse: [] } });
    if (normalizedEventType === "discord.member_join" || normalizedEventType === "discord.member_leave") {
      logger.info(
        { guildId: guild.id, channelId, eventType: normalizedEventType },
        "Discord member activity log posted",
      );
    }
  } catch (error) {
    // Logging must never block moderation/event processing. Setup failures are
    // surfaced by the configuration route; later permission/channel changes
    // are recorded here so they remain diagnosable in server logs.
    logger.warn({ error, guildId: guild.id, channelId, category }, `Discord activity log post failed (${category})`);
  }
}

async function alert(
  helpers: ModerationEventHelpers,
  config: ModerationConfig,
  guild: Guild,
  title: string,
  description: string,
  channelId: string | null,
  templateContext?: {
    memberId?: string | null;
    moderatorId?: string | null;
    channelId?: string | null;
    durationMinutes?: number | null;
  },
  options?: { pingStaff?: boolean },
): Promise<void> {
  // The extra arguments are only passed when they are needed, so a rule that
  // does not ask for anything special behaves exactly as it always did.
  if (options?.pingStaff) {
    await helpers.notify(config, guild, title, description, channelId, templateContext, { pingStaff: true });
  } else if (templateContext) {
    await helpers.notify(config, guild, title, description, channelId, templateContext);
  } else {
    await helpers.notify(config, guild, title, description, channelId);
  }
}

async function sanction(
  helpers: ModerationEventHelpers,
  client: Client,
  guild: Guild,
  config: ModerationConfig,
  actorId: string,
  action: ModerationEventActionInput["type"] | null,
  reason: string,
  evidence: unknown[],
  idempotencyKey: string,
  source: "automod" | "raid" = "automod",
  options: { durationMinutes?: number | null; countsAsOffense?: boolean } = {},
): Promise<boolean> {
  if (!action || !client.user?.id) return false;
  try {
    const channelId = evidence
      .find((entry): entry is { channelId: string } =>
        !!entry && typeof entry === "object" && "channelId" in entry && typeof entry.channelId === "string")
      ?.channelId;
    await helpers.executeModerationAction({
      guildId: guild.id, actorId: client.user.id, targetId: actorId, type: action,
      reason, evidence, source, idempotencyKey, channelId,
      ...(action === "mute" && options.durationMinutes ? { durationMinutes: options.durationMinutes } : {}),
      ...(options.countsAsOffense === false ? { countsAsOffense: false } : {}),
    });
    return true;
  } catch (error) {
    logger.warn({ error, guildId: guild.id, actorId, action }, "Automatic moderation action failed");
    await recordAudit(helpers, config, guild, "event.action_failed", "member", actorId, {
      ...auditDetail(config, { id: actorId, bot: false, staff: false, verified: true }, { action, reason }),
      error: error instanceof Error ? error.message.slice(0, 300) : "unknown action failure",
    });
    return false;
  }
}

/**
 * Carries out what the operator ticked for a rule that reacts to a Discord
 * event: a warning (alone or next to a stronger sanction), then the timeout,
 * removal or ban. The warning gets its own idempotency key and does not count
 * as a second offense. Returns true when at least one of them went through.
 */
async function applyEventPlan(
  helpers: ModerationEventHelpers,
  client: Client,
  guild: Guild,
  config: ModerationConfig,
  targetId: string,
  plan: RuleActionPlan,
  reason: string,
  evidence: unknown[],
  idempotencyKey: string,
  source: "automod" | "raid" = "automod",
  options: { countsAsOffense?: boolean } = {},
): Promise<boolean> {
  let warned = false;
  if (plan.extraWarning) {
    warned = await sanction(
      helpers, client, guild, config, targetId, "warn", reason, evidence, `${idempotencyKey}:warn`, source,
      { countsAsOffense: false },
    );
  }
  const primary = await sanction(
    helpers, client, guild, config, targetId, plan.primary, reason, evidence, idempotencyKey, source,
    { durationMinutes: plan.muteMinutes, ...(options.countsAsOffense === false ? { countsAsOffense: false } : {}) },
  );
  return warned || primary;
}

async function unusualActivity(
  helpers: ModerationEventHelpers,
  client: Client,
  guild: Guild,
  config: ModerationConfig,
  event: string,
  actor: AuditActor | null,
  policyExcluded: boolean,
  resource?: { channelId?: string; entityName?: string },
): Promise<void> {
  if (!config.protection.enabled) return;
  const rule = config.suspiciousBehavior.unusualActivity;
  if (!config.suspiciousBehavior.enabled || !rule.enabled || policyExcluded) return;
  // "Unusual activity" is a bounded guild-wide stream of independently
  // suspicious moderation events in 60 seconds; it is not a vague heuristic.
  const rate = unusualRates.hit(`${guild.id}:unusual`, sensitivityThreshold(rule, config.suspiciousBehavior.sensitivity, 5), windowMs(rule));
  if (!rate.exceeded) return;
  const idempotencyKey = `unusual:${guild.id}:${Math.floor(Date.now() / windowMs(rule))}`;
  if (!claimIncident(idempotencyKey, windowMs(rule))) return;
  // A rule without a warning or sanction of its own follows the module's choice.
  const plan = planEventRuleActions(rule, config.suspiciousBehavior);
  const eventLabels: Record<string, string> = {
    channelCreate: "crearea unui canal",
    channelUpdate: "modificarea unui canal",
    channelDelete: "ștergerea unui canal",
    roleCreate: "crearea unui rol",
    roleUpdate: "modificarea unui rol",
    roleDelete: "ștergerea unui rol",
    guildUpdate: "modificarea setărilor serverului",
    mass_edits: "editări repetate de mesaje",
    mass_deletes: "ștergeri repetate de mesaje",
    member_join: "intrări de membri",
    member_leave: "plecări de membri",
    nickname_changes: "schimbări repetate de nickname",
    role_changes: "schimbări repetate de roluri",
    message_delete: "ștergerea unui mesaj",
    bulk_delete: "ștergerea în masă a mesajelor",
  };
  const durationSeconds = Math.ceil(windowMs(rule) / 1_000);
  const eventLabel = eventLabels[event] ?? event.replace(/([a-z])([A-Z])/g, "$1 $2").toLocaleLowerCase("ro-RO");
  const actorDetail = actor?.verified
    ? `Actor identificat în jurnalul Discord: <@${actor.id}>.`
    : "Actorul nu a putut fi identificat în jurnalul Discord; nu se aplică sancțiune.";
  const memberActions = describeMemberActions({ ...plan, alertStaff: false });
  const actionDetail = memberActions.length
    ? `Acțiune configurată: ${memberActions.join(" + ")} (se aplică numai unui actor verificat și eligibil).`
    : "Doar alertă; nu este configurată o sancțiune.";
  const resourceDetail = resource?.entityName
    ? `Țintă: ${resource.channelId ? `#${resource.entityName}` : resource.entityName}${resource.channelId ? ` (<#${resource.channelId}>)` : ""}`
    : "";
  const description = [
    `**De ce a apărut alerta:** ${rate.count} evenimente de securitate în fluxul comun al serverului, în ${durationSeconds} secunde. Limita configurată (${sensitivityThreshold(rule, config.suspiciousBehavior.sensitivity, 5)}) a fost depășită.`,
    `**Ultimul eveniment:** ${eventLabel}${resourceDetail ? ` — ${resourceDetail}` : ""}.`,
    `**Atribuire:** ${actorDetail}`,
    `**Răspuns:** ${actionDetail}`,
  ].join("\n");
  await alert(
    helpers,
    config,
    guild,
    "Activitate suspectă",
    description,
    config.suspiciousBehavior.alertChannelId,
    {
      memberId: null,
      moderatorId: actor?.verified ? actor.id : null,
      channelId: resource?.channelId ?? null,
      durationMinutes: null,
    },
    { pingStaff: plan.alertStaff },
  );
  if (await actorCanBeSanctioned(guild, config, actor)) {
    await applyEventPlan(helpers, client, guild, config, actor!.id, plan, `Activitate suspectă: ${event}`, [{ description }], idempotencyKey);
  } else {
    await recordAudit(helpers, config, guild, "suspicious.unusual_alert_only", "guild", guild.id,
      auditDetail(config, actor, { event, count: rate.count, noSanction: "actor unverified, bot, or excluded" }));
  }
}

function memberDiff(
  oldMember: GuildMember | PartialGuildMember,
  member: GuildMember | PartialGuildMember,
): { nicknameChanged: boolean; addedRoles: string[]; removedRoles: string[] } {
  const oldRoles = oldMember.roles.cache;
  const newRoles = member.roles.cache;
  return {
    nicknameChanged: oldMember.nickname !== member.nickname,
    addedRoles: newRoles.filter((role) => !oldRoles.has(role.id)).map((role) => role.id).slice(0, 25),
    removedRoles: oldRoles.filter((role) => !newRoles.has(role.id)).map((role) => role.id).slice(0, 25),
  };
}

function readableRoleName(
  roles: GuildMember["roles"]["cache"] | PartialGuildMember["roles"]["cache"],
  roleId: string,
): string {
  const role = typeof roles.get === "function" ? roles.get(roleId) : undefined;
  return typeof role?.name === "string"
    ? role.name.replace(/@/g, "@\u200b")
    : "rol cu nume indisponibil";
}

type VoiceFlags = {
  selfMute?: boolean | null;
  serverMute?: boolean | null;
  selfDeaf?: boolean | null;
  serverDeaf?: boolean | null;
  streaming?: boolean | null;
  selfVideo?: boolean | null;
};

/** Describes only meaningful voice-state changes; returns null when none changed. */
export function voiceStateChangeText(before: VoiceFlags, after: VoiceFlags): string | null {
  const changes: string[] = [];
  const flip = (key: keyof VoiceFlags, on: string, off: string) => {
    if (Boolean(before[key]) !== Boolean(after[key])) changes.push(after[key] ? on : off);
  };
  flip("serverMute", "🔇 a primit mute de la staff", "🔊 i s-a scos mute-ul dat de staff");
  flip("serverDeaf", "🙉 a primit deafen de la staff", "👂 i s-a scos deafen-ul dat de staff");
  flip("selfMute", "🎙️ și-a oprit microfonul", "🎙️ și-a pornit microfonul");
  flip("selfDeaf", "🎧 și-a oprit sunetul", "🎧 și-a pornit sunetul");
  flip("streaming", "📺 a pornit transmisia live", "📺 a oprit transmisia live");
  flip("selfVideo", "📷 a pornit camera", "📷 a oprit camera");
  return changes.length ? changes.join("\n") : null;
}

type OverwriteLike = { id: string; type?: number; allow?: { bitfield?: bigint }; deny?: { bitfield?: bigint } };

/** Who the channel's permissions changed for: roles and members whose overwrite was added, removed or changed. */
export function permissionOverwriteChanges(before: unknown, after: unknown): { added: string[]; removed: string[]; changed: string[] } | null {
  const read = (channel: unknown): Map<string, OverwriteLike> | null => {
    const cache = (channel as { permissionOverwrites?: { cache?: { values?: () => Iterable<OverwriteLike> } } } | null)?.permissionOverwrites?.cache;
    if (!cache?.values) return null;
    return new Map([...cache.values()].map((overwrite) => [overwrite.id, overwrite]));
  };
  const old = read(before);
  const now = read(after);
  if (!old || !now) return null;
  const key = (overwrite: OverwriteLike) => `${overwrite.allow?.bitfield ?? 0n}/${overwrite.deny?.bitfield ?? 0n}`;
  const label = (overwrite: OverwriteLike) => (overwrite.type === 1 ? `<@${overwrite.id}>` : `<@&${overwrite.id}>`);
  const added = [...now.values()].filter((overwrite) => !old.has(overwrite.id)).map(label);
  const removed = [...old.values()].filter((overwrite) => !now.has(overwrite.id)).map(label);
  const changed = [...now.values()].filter((overwrite) => old.has(overwrite.id) && key(old.get(overwrite.id)!) !== key(overwrite)).map(label);
  return added.length || removed.length || changed.length ? { added, removed, changed } : null;
}

function resourceDiff(before: Record<string, unknown> | null, after: Record<string, unknown>, fields: string[]): Record<string, unknown> {
  const changed: Record<string, unknown> = {};
  for (const field of fields) {
    if (before?.[field] !== after[field]) changed[field] = { from: before?.[field] ?? null, to: after[field] ?? null };
  }
  return changed;
}

/**
 * Registers all non-messageCreate moderation events.  It is idempotent per
 * Discord client and every async EventEmitter path is explicitly caught.
 */
export function attachModerationEvents(client: Client, helpers: ModerationEventHelpers): void {
  const attached = client as Client & { __moderationEventsAttached?: boolean };
  if (attached.__moderationEventsAttached) return;
  attached.__moderationEventsAttached = true;

  const safely = (event: string, work: () => Promise<void>, guildId?: string) => {
    void work().catch((error: unknown) => logger.error({ error, event, guildId }, "Moderation event handler failed"));
  };

  client.on(Events.AutoModerationActionExecution, (execution) => safely(
    Events.AutoModerationActionExecution,
    () => helpers.handleNativeAutoModerationExecution(client, execution),
    execution.guild.id,
  ));

  client.on(Events.GuildMemberAdd, (member) => safely(Events.GuildMemberAdd, async () => {
    logger.info({ guildId: member.guild.id }, "Discord member join event received");
    const config = await helpers.getConfig(member.guild.id);
    const joinedAt = joinedAtForMember(member);
    const identity = memberActivityIdentity(member);
    const activityDisplayDetail = memberActivityLogSelected(config)
      ? { memberAvatarUrl: member.displayAvatarURL({ size: 256 }) }
      : {};
    if (memberActivityLogSelected(config)) {
      try {
        await helpers.recordMemberJoin(member.guild.id, member.id, joinedAt);
      } catch (error) {
        logger.warn({ error, guildId: member.guild.id, memberId: member.id }, "Failed to persist member join time");
      }
    }
    const history = await presenceHistory(helpers, member.guild.id, member.id);
    await recordAudit(helpers, config, member.guild, "discord.member_join", "member", member.id,
      auditDetail(config, null, {
        actorVerified: false,
        channelId: null,
        ...identity,
        serverJoinedAt: joinedAt.toISOString(),
        ...history,
      }),
      activityDisplayDetail,
    );
    if (!config.protection.enabled) return;
    const joinLeave = config.suspiciousBehavior.joinLeaveFlood;
    if (config.suspiciousBehavior.enabled && joinLeave.enabled) {
      const rate = joinLeaveRates.hit(
        `${member.guild.id}:join-leave`,
        sensitivityThreshold(joinLeave, config.suspiciousBehavior.sensitivity, 5),
        windowMs(joinLeave),
      );
      if (rate.exceeded) {
        const incidentKey = `join-leave:${member.guild.id}:${Math.floor(Date.now() / windowMs(joinLeave))}`;
        if (claimIncident(incidentKey, windowMs(joinLeave))) {
          const description = `Flux join/leave detectat: ${rate.count} intrări/plecări în fereastra configurată. Nu există un actor sancționabil.`;
          await alert(
            helpers, config, member.guild, "Activitate suspectă", description, config.suspiciousBehavior.alertChannelId,
            undefined, { pingStaff: planEventRuleActions(joinLeave, config.suspiciousBehavior).alertStaff },
          );
          await recordAudit(helpers, config, member.guild, "suspicious.join_leave_alert_only", "member", member.id,
            auditDetail(config, null, { count: rate.count, noSanction: "join/leave stream has no verified actor" }));
          await unusualActivity(helpers, client, member.guild, config, "member_join", null, false);
        }
      }
    }
    const rule = config.antiRaid.rule;
    if (!config.antiRaid.enabled || !rule.enabled || isExcludedMember(config, member)) return;
    const joins = joinRates.hit(
      `${member.guild.id}:joins`,
      threshold(rule, config.antiRaid.joinsPerMinute),
      windowMs(rule),
    );
    const young = Date.now() - member.user.createdTimestamp < config.antiRaid.accountAgeDays * 86_400_000;
    if (!joins.exceeded && !young) return;

    const cooldown = Math.max(15_000, Math.min(windowMs(rule), 120_000));
    const incidentKey = `raid:${member.guild.id}:${Math.floor(Date.now() / cooldown)}`;
    if (!claimIncident(incidentKey, cooldown)) return;

    const description = young
      ? `Cont nou detectat la intrare (< ${config.antiRaid.accountAgeDays} zile).`
      : `Rată de join suspectă (${joins.count} în fereastra configurată).`;
    const plan = planEventRuleActions(rule);
    await alert(
      helpers, config, member.guild, "Alertă anti-raid", description, config.antiRaid.alertChannelId,
      undefined, { pingStaff: plan.alertStaff },
    );
    await recordAudit(helpers, config, member.guild, "raid.detected", "member", member.id,
      auditDetail(config, null, { joins: joins.count, youngAccount: young, lockdown: config.antiRaid.lockdown }));

    if (config.antiRaid.lockdown) {
      const lockdownChannels = new Map(member.guild.channels.cache);
      try {
        const fetchedChannels = await member.guild.channels.fetch();
        for (const [channelId, channel] of fetchedChannels) {
          if (channel) lockdownChannels.set(channelId, channel);
        }
      } catch (error) {
        logger.warn({ error, guildId: member.guild.id }, "Anti-raid guild channel fetch failed; using cached channels");
      }
      for (const channel of lockdownChannels.values()) {
        if (channel.type !== ChannelType.GuildText || isExcludedChannel(config, channel.id)) continue;
        try {
          await helpers.executeModerationAction({
            guildId: member.guild.id, actorId: client.user?.id ?? "system", type: "lock",
            channelId: channel.id, reason: "Lockdown anti-raid reversibil", source: "raid",
            idempotencyKey: `${incidentKey}:lock:${channel.id}`,
          });
        } catch (error) {
          const failure = `Lockdown nereușit pentru <#${channel.id}>: ${error instanceof Error ? error.message : "eroare necunoscută"}`;
          logger.warn({ error, guildId: member.guild.id, channelId: channel.id }, "Anti-raid channel lockdown failed");
          await recordAudit(helpers, config, member.guild, "raid.lockdown_failed", "channel", channel.id,
            auditDetail(config, null, { error: failure }));
          await alert(helpers, config, member.guild, "Eroare lockdown anti-raid", failure, config.antiRaid.alertChannelId);
        }
      }
    }
    await applyEventPlan(
      helpers, client, member.guild, config, member.id, plan,
      `Anti-raid: ${description}`, [{ description }], `${incidentKey}:member:${member.id}`, "raid",
    );
  }, member.guild.id));

  client.on(Events.GuildMemberRemove, (member) => safely(Events.GuildMemberRemove, async () => {
    logger.info({ guildId: member.guild.id }, "Discord member leave event received");
    const config = await helpers.getConfig(member.guild.id);
    let recordedJoinedAt: Date | null = null;
    try {
      recordedJoinedAt = await helpers.getMemberJoinAt(member.guild.id, member.id);
    } catch (error) {
      logger.warn({ error, guildId: member.guild.id, memberId: member.id }, "Failed to read persisted member join time");
    }
    const joinedAt = recordedJoinedAt ?? (
      typeof member.joinedTimestamp === "number" && Number.isFinite(member.joinedTimestamp) && member.joinedTimestamp > 0
        ? new Date(member.joinedTimestamp)
        : null
    );
    const leftAt = new Date();
    const identity = memberActivityIdentity(member);
    const activityDisplayDetail = memberActivityLogSelected(config)
      ? { memberAvatarUrl: member.displayAvatarURL({ size: 256 }) }
      : {};
    const history = await presenceHistory(helpers, member.guild.id, member.id);
    await recordAudit(helpers, config, member.guild, "discord.member_leave", "member", member.id,
      auditDetail(config, null, {
        actorVerified: false,
        channelId: null,
        ...identity,
        serverJoinedAt: joinedAt?.toISOString() ?? null,
        serverLeftAt: leftAt.toISOString(),
        ...history,
      }),
      activityDisplayDetail,
    );
    if (recordedJoinedAt) {
      try {
        await helpers.clearMemberJoinAt(member.guild.id, member.id, recordedJoinedAt);
      } catch (error) {
        logger.warn({ error, guildId: member.guild.id, memberId: member.id }, "Failed to clear persisted member join time");
      }
    }
    if (!config.protection.enabled) return;
    const rule = config.suspiciousBehavior.joinLeaveFlood;
    if (!config.suspiciousBehavior.enabled || !rule.enabled) return;
    const rate = joinLeaveRates.hit(`${member.guild.id}:join-leave`, sensitivityThreshold(rule, config.suspiciousBehavior.sensitivity, 5), windowMs(rule));
    if (!rate.exceeded) return;
    const incidentKey = `join-leave:${member.guild.id}:${Math.floor(Date.now() / windowMs(rule))}`;
    if (!claimIncident(incidentKey, windowMs(rule))) return;
    const description = `Flux join/leave detectat: ${rate.count} plecări/intrări în fereastra configurată. Actorul nu este verificabil; fără sancțiune.`;
    await alert(
      helpers, config, member.guild, "Activitate suspectă", description, config.suspiciousBehavior.alertChannelId,
      undefined, { pingStaff: planEventRuleActions(rule, config.suspiciousBehavior).alertStaff },
    );
    await recordAudit(helpers, config, member.guild, "suspicious.join_leave_alert_only", "member", member.id,
      auditDetail(config, null, { count: rate.count, noSanction: "departure actor is unknown" }));
    await unusualActivity(helpers, client, member.guild, config, "member_leave", null, false);
  }, member.guild.id));

  client.on(Events.MessageUpdate, (oldMessage, incoming) => safely(Events.MessageUpdate, async () => {
    const message = await resolveMessage(incoming);
    if (!message?.guild || !message.guildId || message.author.bot) return;
    const contentChanged = oldMessage.content != null && oldMessage.content !== message.content;
    // Edited content has to take the same AutoMod path as a new message.
    if (oldMessage.content == null || contentChanged) await helpers.handleMessage(client, message);
    const config = await helpers.getConfig(message.guildId);
    await recordAudit(helpers, config, message.guild, "discord.message_update", "message", message.id,
      auditDetail(config, null, {
        actorVerified: false,
        targetAuthorId: message.author.id,
        channelId: message.channelId,
        contentChanged,
      }), {
        displayMessageAuthorId: message.author.id,
        displayBeforeContent: typeof oldMessage.content === "string" ? oldMessage.content : null,
        displayAfterContent: typeof message.content === "string" ? message.content : null,
        displayContentChanged: contentChanged,
        displayImageAttachments: [...(message.attachments?.values() ?? [])].slice(0, 4)
          .map((attachment) => ({ url: attachment.url, contentType: attachment.contentType })),
      });
    if (!config.protection.enabled) return;
    if (isExcludedChannel(config, message.channelId) || isExcludedMember(config, message.member)) return;

    let sanctioned = false;
    if (contentChanged && config.antiSpam.enabled && config.antiSpam.edit.enabled) {
      const rule = config.antiSpam.edit;
      const plan = planEventRuleActions(rule);
      const rate = editRates.hit(`${message.guildId}:edit:${message.author.id}`, threshold(rule, 5), windowMs(rule, 10));
      if (rate.exceeded) {
        const incidentKey = `edit:${message.guildId}:${message.author.id}:${Math.floor(Date.now() / windowMs(rule, 10))}`;
        if (claimIncident(`edit-cooldown:${message.guildId}:${message.author.id}`, windowMs(rule, 10))) {
        const description = `Spam de editări: ${rate.count} editări în fereastra configurată.`;
        await recordAudit(helpers, config, message.guild, "spam.edit_burst", "member", message.author.id,
          auditDetail(config, { id: message.author.id, bot: false, staff: false, verified: true }, { count: rate.count, messageId: message.id }));
        let deleted = false;
        if (plan.deleteMessage) {
          try {
            await helpers.executeModerationAction({
              guildId: message.guildId, actorId: client.user?.id ?? "system", targetId: message.author.id, type: "delete",
              messageId: message.id, channelId: message.channelId, reason: description, source: "automod",
              evidence: [{ messageId: message.id, channelId: message.channelId, kind: "edit-spam" }],
              idempotencyKey: `${incidentKey}:delete`,
            });
            sanctioned = true;
            deleted = true;
          } catch (error) {
            logger.warn({ error, guildId: message.guildId, messageId: message.id }, "Configured edit deletion action failed");
            await recordAudit(helpers, config, message.guild, "event.action_failed", "message", message.id, {
              ...auditDetail(config, { id: message.author.id, bot: false, staff: false, verified: true }, { action: "delete", reason: description }),
              error: error instanceof Error ? error.message.slice(0, 300) : "unknown deletion failure",
            });
          }
        }
        if (plan.primary) {
          // One incident is one offense: a deletion that went through already counted it.
          const memberActionApplied = await applyEventPlan(
            helpers, client, message.guild, config, message.author.id, plan, description,
            [{ messageId: message.id, channelId: message.channelId, kind: "edit-spam" }], incidentKey, "automod",
            { countsAsOffense: !deleted },
          );
          sanctioned = sanctioned || memberActionApplied;
        }
        if (plan.alertStaff) {
          await alert(
            helpers, config, message.guild, "Spam de editări", description, config.antiSpam.logChannelId,
            { memberId: message.author.id, moderatorId: null, channelId: message.channelId, durationMinutes: plan.muteMinutes },
            { pingStaff: true },
          );
        }
        }
      }
    }
    const massEdits = config.suspiciousBehavior.massEdits;
    if (contentChanged && config.suspiciousBehavior.enabled && massEdits.enabled) {
      const rate = editRates.hit(`${message.guildId}:mass-edit:${message.author.id}`, sensitivityThreshold(massEdits, config.suspiciousBehavior.sensitivity, 5), windowMs(massEdits));
      if (rate.exceeded) {
        const incidentKey = `mass-edit:${message.guildId}:${message.author.id}:${Math.floor(Date.now() / windowMs(massEdits))}`;
        if (!claimIncident(`mass-edit-cooldown:${message.guildId}:${message.author.id}`, windowMs(massEdits))) return;
        const description = `Editări în masă: ${rate.count} editări în fereastra configurată.`;
        const plan = planEventRuleActions(massEdits, config.suspiciousBehavior);
        await alert(
          helpers, config, message.guild, "Activitate suspectă", description, config.suspiciousBehavior.alertChannelId,
          undefined, { pingStaff: plan.alertStaff },
        );
        if (!sanctioned) {
          await applyEventPlan(helpers, client, message.guild, config, message.author.id, plan,
            description, [{ messageId: message.id, channelId: message.channelId, kind: "mass-edits" }], incidentKey);
        }
        await unusualActivity(helpers, client, message.guild, config, "mass_edits", { id: message.author.id, bot: false, staff: false, verified: true }, false);
      }
    }
  }));

  const deleted = (messages: Array<Message | PartialMessage>, guild: Guild, channelId: string | null, bulk: boolean) => safely(
    bulk ? Events.MessageBulkDelete : Events.MessageDelete,
    async () => {
      const config = await helpers.getConfig(guild.id);
      const rule = config.antiSpam.delete;
      const massDeletes = config.suspiciousBehavior.massDeletes;
      const first = messages[0];
      // A single-message audit target is the message author in Discord's audit
      // schema; this is used only to find the executor, never as the culprit.
      const targetId = bulk ? (channelId ?? guild.id) : first?.author?.id;
      const actor = targetId
        ? await findAuditActor(guild, config, bulk ? AuditLogEvent.MessageBulkDelete : AuditLogEvent.MessageDelete, targetId, channelId)
        : null;
      await recordAudit(
        helpers,
        config,
        guild,
        bulk ? "discord.message_bulk_delete" : "discord.message_delete",
        bulk ? "channel" : "message",
        bulk ? (channelId ?? guild.id) : (first?.id ?? guild.id),
        auditDetail(config, actor, {
          channelId,
          messageCount: messages.length,
          policyExcluded: isExcludedChannel(config, channelId),
        }),
        {
          displayMessageAuthorId: first?.author?.id ?? null,
          displayDeletedMessages: messages.slice(0, 5).map((message) => ({
            authorId: message.author?.id ?? null,
            content: typeof message.content === "string" ? message.content : null,
            attachmentCount: message.attachments?.size ?? 0,
            attachments: [...(message.attachments?.values() ?? [])].slice(0, 8).map((attachment) => ({
              name: attachment.name ?? "fișier", url: attachment.url, size: attachment.size, contentType: attachment.contentType ?? null,
            })),
            stickers: [...(message.stickers?.values() ?? [])].slice(0, 3).map((sticker) => sticker.name),
            embedLinks: (message.embeds ?? []).map((embed) => embed.url).filter((url): url is string => Boolean(url)).slice(0, 3),
            imageAttachments: [...(message.attachments?.values() ?? [])]
              .slice(0, 3)
              .map((attachment) => ({
                url: attachment.url,
                contentType: attachment.contentType,
              })),
          })),
        },
      );
      if (!config.protection.enabled) return;
      if ((!config.antiSpam.enabled || !rule.enabled) && (!config.suspiciousBehavior.enabled || !massDeletes.enabled)) return;
      if (isExcludedChannel(config, channelId)) return;
      const keyActor = actor?.id ?? "unverified";
      const amount = Math.max(1, messages.length);
      const antiRate = config.antiSpam.enabled && rule.enabled
        ? deleteRates.hit(`${guild.id}:delete:anti:${keyActor}`, sensitivityThreshold(rule, "medium", 5), windowMs(rule, 10), amount)
        : null;
      const massRate = config.suspiciousBehavior.enabled && massDeletes.enabled
        ? deleteRates.hit(
          `${guild.id}:delete:mass:${keyActor}`,
          sensitivityThreshold(massDeletes, config.suspiciousBehavior.sensitivity, 5),
          windowMs(massDeletes),
          amount,
        )
        : null;
      const activeRule = massRate?.exceeded ? massDeletes : antiRate?.exceeded ? rule : null;
      const rate = massRate?.exceeded ? massRate : antiRate?.exceeded ? antiRate : null;
      if (!activeRule || !rate) return;
      const incidentKey = `delete:${guild.id}:${keyActor}:${bulk ? "bulk" : "single"}:${Math.floor(Date.now() / windowMs(activeRule))}`;
      if (!claimIncident(incidentKey, windowMs(activeRule))) return;
      const description = `${bulk ? "Ștergere în masă" : "Ștergeri repetate"}: ${rate.count} mesaje. ${actor ? `Actor verificat: <@${actor.id}>.` : "Actor neverificat; alertă fără sancțiune."}`;
      // Only the suspicious-behaviour rule falls back to the module-wide choice.
      const plan = planEventRuleActions(activeRule, activeRule === massDeletes ? config.suspiciousBehavior : null);
      await alert(helpers, config, guild, "Activitate suspectă", description,
        activeRule === massDeletes ? config.suspiciousBehavior.alertChannelId : config.antiSpam.logChannelId,
        undefined, { pingStaff: plan.alertStaff });
      await recordAudit(helpers, config, guild, bulk ? "spam.bulk_delete" : "spam.message_delete", "channel", channelId ?? guild.id,
        auditDetail(config, actor, { count: rate.count, bulk, noSanction: !actor }));
      if (!actor || !await actorCanBeSanctioned(guild, config, actor)) {
        await recordAudit(helpers, config, guild, "suspicious.delete_alert_only", "channel", channelId ?? guild.id,
          auditDetail(config, actor, { count: rate.count, noSanction: "actor unverified, bot, or excluded" }));
        return;
      }
      await applyEventPlan(
        helpers, client, guild, config, actor.id, plan, description,
        [{ channelId: channelId ?? undefined, kind: bulk ? "bulk-delete" : "delete-spam" }], incidentKey,
      );
      await unusualActivity(helpers, client, guild, config, bulk ? "bulk_delete" : "message_delete", actor, false);
    },
    guild.id,
  );

  client.on(Events.MessageDelete, (message) => {
    if (message.guild && !isOwnDelete(message.id)) deleted([message], message.guild, message.channelId, false);
  });
  client.on(Events.MessageBulkDelete, (collection, channel) => {
    const messages = [...collection.values()].filter((message) => !isOwnDelete(message.id));
    if (channel.guild && messages.length) deleted(messages, channel.guild, channel.id, true);
  });

  client.on(Events.GuildMemberUpdate, (oldMember, member) => safely(Events.GuildMemberUpdate, async () => {
    const config = await helpers.getConfig(member.guild.id);
    const diff = memberDiff(oldMember, member);
    if (!diff.nicknameChanged && !diff.addedRoles.length && !diff.removedRoles.length) return;
    const auditAction = diff.nicknameChanged && !diff.addedRoles.length && !diff.removedRoles.length
      ? AuditLogEvent.MemberUpdate : AuditLogEvent.MemberRoleUpdate;
    const actor = await findAuditActor(member.guild, config, auditAction, member.id);
    await recordAudit(helpers, config, member.guild, "discord.member_update", "member", member.id,
      auditDetail(config, actor, { nicknameChanged: diff.nicknameChanged, rolesChanged: Boolean(diff.addedRoles.length || diff.removedRoles.length) },
        { oldNickname: oldMember.nickname, newNickname: member.nickname, addedRoles: diff.addedRoles, removedRoles: diff.removedRoles }), {
        addedRoles: diff.addedRoles.map((roleId) => readableRoleName(member.roles.cache, roleId)),
        removedRoles: diff.removedRoles.map((roleId) => readableRoleName(oldMember.roles.cache, roleId)),
      });
    if (!config.protection.enabled) return;
    if (!config.suspiciousBehavior.enabled || isExcludedMember(config, member)) return;

    const process = async (kind: "nickname" | "role", rule: ModerationConfig["suspiciousBehavior"]["nicknameChanges"], changed: boolean) => {
      if (!changed || !rule.enabled) return;
      const rates = kind === "nickname" ? nicknameRates : roleRates;
      const rate = rates.hit(`${member.guild.id}:${kind}:${member.id}`, sensitivityThreshold(rule, config.suspiciousBehavior.sensitivity, 3), windowMs(rule));
      if (!rate.exceeded) return;
      const incidentKey = `${kind}:${member.guild.id}:${member.id}:${Math.floor(Date.now() / windowMs(rule))}`;
      if (!claimIncident(incidentKey, windowMs(rule))) return;
      const description = `${kind === "nickname" ? "Schimbări repetate de nickname" : "Schimbări repetate de roluri"} pentru <@${member.id}> (${rate.count}).`;
      const plan = planEventRuleActions(rule, config.suspiciousBehavior);
      await alert(helpers, config, member.guild, "Activitate suspectă",
        `${description} ${actor ? `Actor verificat: <@${actor.id}>.` : "Actor neverificat; fără sancțiune."}`,
        config.suspiciousBehavior.alertChannelId, undefined, { pingStaff: plan.alertStaff });
      // Crucially, member is the target of the change, not the actor.
      if (await actorCanBeSanctioned(member.guild, config, actor)) {
        await applyEventPlan(helpers, client, member.guild, config, actor!.id, plan,
          description, [{ description: `${kind}-change target=${member.id}` }], incidentKey);
      } else {
        await recordAudit(helpers, config, member.guild, `suspicious.${kind}_alert_only`, "member", member.id,
          auditDetail(config, actor, { count: rate.count, noSanction: "target was never punished; actor unavailable" }));
      }
      await unusualActivity(helpers, client, member.guild, config, `${kind}_changes`, actor, false);
    };
    await process("nickname", config.suspiciousBehavior.nicknameChanges, diff.nicknameChanged);
    // Rolurile alese în „Roluri care nu contează” (ex. roluri de nivel sau de reacție) nu se numără.
    const uncounted = new Set(config.roles.uncountedRoleIds);
    const countedRoleChange = [...diff.addedRoles, ...diff.removedRoles].some((roleId) => !uncounted.has(roleId));
    await process("role", config.suspiciousBehavior.roleChanges, countedRoleChange);
  }, member.guild.id));

  const resource = (
    event: string,
    auditAction: AuditLogEvent,
    targetType: "channel" | "role",
    before: Record<string, unknown> | null,
    entity: { id: string; guild: Guild },
  ) => safely(event, async () => {
    const config = await helpers.getConfig(entity.guild.id);
    const excluded = targetType === "channel"
      ? isExcludedChannel(config, entity.id)
      : config.roles.protectedRoleIds.includes(entity.id) || config.roles.ignoredAutoModRoleIds.includes(entity.id);
    const actor = await findAuditActor(entity.guild, config, auditAction, entity.id);
    // Camerele membrilor apar și dispar des; nu umplem jurnalul cu ele.
    if (targetType === "channel" && isVoiceRoom(entity.id)) return;
    const fields = targetType === "channel"
      ? ["name", "type", "parentId", "topic", "nsfw", "rateLimitPerUser"]
      : ["name", "color", "hoist", "mentionable", "permissions", "position"];
    const after = entity as unknown as Record<string, unknown>;
    const changes = resourceDiff(before, after, fields);
    if (targetType === "channel" && before) {
      if (typeof before.rawPosition === "number" && typeof after.rawPosition === "number" && before.rawPosition !== after.rawPosition) {
        changes.position = { from: before.rawPosition + 1, to: after.rawPosition + 1 };
      }
      const permissions = permissionOverwriteChanges(before, after);
      if (permissions) {
        changes.permissions = [
          permissions.changed.length ? `schimbate pentru ${permissions.changed.slice(0, 5).join(", ")}` : "",
          permissions.added.length ? `adăugate pentru ${permissions.added.slice(0, 5).join(", ")}` : "",
          permissions.removed.length ? `scoase pentru ${permissions.removed.slice(0, 5).join(", ")}` : "",
        ].filter(Boolean).join("; ");
      }
    }
    const displayChanges = { ...changes };
    const parentChange = changes.parentId;
    if (
      targetType === "channel" &&
      parentChange !== null &&
      typeof parentChange === "object" &&
      !Array.isArray(parentChange)
    ) {
      const parentValues = parentChange as Record<string, unknown>;
      const parentName = (id: unknown) => {
        if (typeof id !== "string" || !id) return "fără categorie";
        const parent = entity.guild.channels.cache.get(id);
        return parent ? `#${parent.name}` : "categorie indisponibilă";
      };
      delete displayChanges.parentId;
      displayChanges.parentCategory = {
        from: parentName(parentValues.from),
        to: parentName(parentValues.to),
      };
    }
    await recordAudit(helpers, config, entity.guild, `discord.${event}`, targetType, entity.id,
      auditDetail(config, actor, {
        excludedByPolicy: excluded,
        changedFields: Object.keys(changes),
        entityName: typeof after.name === "string" ? after.name : "nume indisponibil",
        channelId: targetType === "channel" ? entity.id : null,
      }, { changes }), { changes: displayChanges });
    await unusualActivity(helpers, client, entity.guild, config, event, actor, excluded, {
      channelId: targetType === "channel" ? entity.id : undefined,
      entityName: typeof after.name === "string" ? after.name : undefined,
    });
  }, entity.guild.id);

  client.on(Events.ChannelCreate, (channel) => resource(Events.ChannelCreate, AuditLogEvent.ChannelCreate, "channel", null, channel));
  client.on(Events.ChannelUpdate, (before, channel) => {
    if (!channel.isDMBased()) resource(Events.ChannelUpdate, AuditLogEvent.ChannelUpdate, "channel", before as unknown as Record<string, unknown>, channel);
  });
  client.on(Events.ChannelDelete, (channel) => {
    if (!channel.isDMBased()) resource(Events.ChannelDelete, AuditLogEvent.ChannelDelete, "channel", null, channel);
  });
  client.on(Events.GuildRoleCreate, (role) => resource(Events.GuildRoleCreate, AuditLogEvent.RoleCreate, "role", null, role));
  client.on(Events.GuildRoleUpdate, (before, role) => resource(Events.GuildRoleUpdate, AuditLogEvent.RoleUpdate, "role", before as unknown as Record<string, unknown>, role));
  client.on(Events.GuildRoleDelete, (role) => resource(Events.GuildRoleDelete, AuditLogEvent.RoleDelete, "role", null, role));

  client.on(Events.VoiceStateUpdate, (oldState, newState) => safely(Events.VoiceStateUpdate, async () => {
    const guild = newState.guild ?? oldState.guild;
    const memberId = newState.id || oldState.id;
    const config = await helpers.getConfig(guild.id);
    const channelChanged = oldState.channelId !== newState.channelId;
    // Who joins or leaves voice is not logged; only moves between channels and changes of state.
    if (channelChanged && (!oldState.channelId || !newState.channelId)) return;
    // Botul te mută singur în camera ta.
    if (channelChanged && oldState.channelId === config.voiceRooms.hubChannelId && isVoiceRoom(newState.channelId)) return;
    const stateChange = channelChanged ? null : voiceStateChangeText(oldState, newState);
    if (!channelChanged && !stateChange) return;
    const actor = channelChanged
      ? await findAuditActor(
        guild,
        config,
        newState.channelId ? AuditLogEvent.MemberMove : AuditLogEvent.MemberDisconnect,
        memberId,
      )
      : null;
    const voiceChannelName = (channelId: string | null) => channelId
      ? `#${guild.channels.cache.get(channelId)?.name ?? "canal indisponibil"}`
      : "în afara unui canal vocal";
    const voiceDisplayDetail = channelChanged
      ? {
          channelId: null,
          oldChannelName: voiceChannelName(oldState.channelId),
          newChannelName: voiceChannelName(newState.channelId),
        }
      : {
          channelId: null,
          channelName: voiceChannelName(newState.channelId),
        };
    await recordAudit(helpers, config, guild, "discord.voice_state_update", "member", memberId,
      auditDetail(config, actor, {
        actorVerified: Boolean(actor?.verified),
        channelId: newState.channelId,
        oldChannelId: oldState.channelId,
        newChannelId: newState.channelId,
        ...(stateChange ? { voiceChange: stateChange } : {}),
        memberDisplayName: newState.member?.displayName ?? oldState.member?.displayName ?? null,
        memberUsername: newState.member?.user.username ?? oldState.member?.user.username ?? null,
      }), voiceDisplayDetail);
  }, newState.guild.id));

  // Ce nu se vedea până acum în jurnale: banurile date direct din Discord, invitațiile, firele, emoji-urile și schimbările serverului.
  const extra = (event: string, auditAction: AuditLogEvent, eventType: string, targetType: string, guild: Guild, targetId: string,
    standard: Record<string, unknown>, options: { skipBotActor?: boolean; knownActor?: { id: string; bot: boolean } | null } = {}) => safely(event, async () => {
    const config = await helpers.getConfig(guild.id);
    if (!config.activityLog.enabled) return;
    // Discord names who made an invite in the event itself, so the audit log is only a fallback there.
    const actor = options.knownActor
      ? { id: options.knownActor.id, bot: options.knownActor.bot, staff: null, verified: true }
      : await findAuditActor(guild, config, auditAction, targetId);
    // The bot's own bans are already logged as moderation actions.
    if (options.skipBotActor && actor?.bot && actor.id === guild.client.user?.id) return;
    await recordAudit(helpers, config, guild, eventType, targetType, targetId, auditDetail(config, actor, standard), standard);
  }, guild.id);

  client.on(Events.GuildBanAdd, (ban) => extra(Events.GuildBanAdd, AuditLogEvent.MemberBanAdd, "discord.guild_ban_add", "member", ban.guild, ban.user.id,
    { memberName: ban.user.username, banReason: ban.reason ?? undefined }, { skipBotActor: true }));
  client.on(Events.GuildBanRemove, (ban) => extra(Events.GuildBanRemove, AuditLogEvent.MemberBanRemove, "discord.guild_ban_remove", "member", ban.guild, ban.user.id,
    { memberName: ban.user.username }, { skipBotActor: true }));
  client.on(Events.InviteCreate, (invite) => {
    if (!invite.guild || !("id" in invite.guild)) return;
    // Linkul dat de bot celui care și-a făcut cameră nu umple jurnalul.
    if (invite.inviter?.id === client.user?.id && isVoiceRoom(invite.channelId ?? invite.channel?.id)) return;
    void extra(Events.InviteCreate, AuditLogEvent.InviteCreate, "discord.invite_create", "invite", invite.guild as Guild, invite.code, {
      inviteCode: invite.code, inviteChannelName: invite.channel?.name, inviteChannelId: invite.channelId ?? invite.channel?.id ?? null,
      maxUses: invite.maxUses ?? 0, uses: invite.uses ?? 0,
      expiresInMinutes: invite.maxAge ? Math.round(invite.maxAge / 60) : 0,
      expiresAt: invite.expiresTimestamp ? new Date(invite.expiresTimestamp).toISOString() : null,
      temporary: invite.temporary === true, inviterId: invite.inviter?.id,
    }, { knownActor: invite.inviter ? { id: invite.inviter.id, bot: invite.inviter.bot } : null });
  });
  client.on(Events.InviteDelete, (invite) => {
    if (!invite.guild || !("id" in invite.guild) || isVoiceRoom(invite.channelId ?? invite.channel?.id)) return;
    void extra(Events.InviteDelete, AuditLogEvent.InviteDelete, "discord.invite_delete", "invite", invite.guild as Guild, invite.code, {
      inviteCode: invite.code, inviteChannelName: invite.channel?.name, inviteChannelId: invite.channelId ?? invite.channel?.id ?? null,
      uses: typeof invite.uses === "number" ? invite.uses : null,
    });
  });
  client.on(Events.ThreadCreate, (thread, newlyCreated) => {
    if (!newlyCreated) return;
    void extra(Events.ThreadCreate, AuditLogEvent.ThreadCreate, "discord.thread_create", "thread", thread.guild, thread.id, {
      threadName: thread.name, parentName: thread.parent?.name, channelId: thread.id,
    });
  });
  client.on(Events.ThreadUpdate, (before, thread) => {
    const changes: Record<string, unknown> = {};
    if (before.name !== thread.name) changes.name = { from: before.name, to: thread.name };
    if (before.archived !== thread.archived) changes.archived = { from: before.archived, to: thread.archived };
    if (before.locked !== thread.locked) changes.locked = { from: before.locked, to: thread.locked };
    if (!Object.keys(changes).length) return;
    void extra(Events.ThreadUpdate, AuditLogEvent.ThreadUpdate, "discord.thread_update", "thread", thread.guild, thread.id, {
      threadName: thread.name, parentName: thread.parent?.name, threadChanges: changes, channelId: thread.id,
    });
  });
  client.on(Events.ThreadDelete, (thread) => extra(Events.ThreadDelete, AuditLogEvent.ThreadDelete, "discord.thread_delete", "thread", thread.guild, thread.id,
    { threadName: thread.name, parentName: thread.parent?.name }));
  client.on(Events.GuildEmojiCreate, (emoji) => extra(Events.GuildEmojiCreate, AuditLogEvent.EmojiCreate, "discord.emoji_create", "emoji", emoji.guild, emoji.id,
    { emojiName: emoji.name ?? "emoji", emojiUrl: emoji.imageURL?.() }));
  client.on(Events.GuildEmojiUpdate, (before, emoji) => {
    if (before.name === emoji.name) return;
    void extra(Events.GuildEmojiUpdate, AuditLogEvent.EmojiUpdate, "discord.emoji_update", "emoji", emoji.guild, emoji.id,
      { emojiName: emoji.name ?? "emoji", oldEmojiName: before.name ?? undefined, emojiUrl: emoji.imageURL?.() });
  });
  client.on(Events.GuildEmojiDelete, (emoji) => extra(Events.GuildEmojiDelete, AuditLogEvent.EmojiDelete, "discord.emoji_delete", "emoji", emoji.guild, emoji.id,
    { emojiName: emoji.name ?? "emoji" }));
  client.on(Events.GuildUpdate, (before, guild) => {
    const changes: Record<string, unknown> = {};
    if (before.name !== guild.name) changes.name = { from: before.name, to: guild.name };
    if (before.icon !== guild.icon) changes.icon = { from: before.icon ? "avea o poză" : "fără poză", to: guild.icon ? "poză nouă" : "fără poză" };
    if (before.description !== guild.description) changes.description = { from: before.description ?? "—", to: guild.description ?? "—" };
    if (before.verificationLevel !== guild.verificationLevel) changes.verificationLevel = { from: before.verificationLevel, to: guild.verificationLevel };
    if (!Object.keys(changes).length) return;
    void extra(Events.GuildUpdate, AuditLogEvent.GuildUpdate, "discord.guild_update", "guild", guild, guild.id, { serverChanges: changes, iconUrl: guild.iconURL?.() ?? undefined });
  });
}