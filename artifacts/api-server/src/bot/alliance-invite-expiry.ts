import { EmbedBuilder, type Client } from "discord.js";
import { allianceCardWithoutInvite } from "./alliance-post";
import { extractInviteCodes } from "../promo/parse";
import { logger } from "../lib/logger";
import { getTicketConfig } from "./ticket-config";
import {
  listTicketAllianceMaintenanceRecords,
  markTicketAllianceInviteRemoved,
  saveTicketAllianceInviteExpiry,
  type TicketAllianceMaintenanceRecord,
} from "./db";

const CHECK_INTERVAL_MS = 5 * 60_000;

let firstCheck: ReturnType<typeof setTimeout> | null = null;
let recurringCheck: ReturnType<typeof setInterval> | null = null;
let running = false;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isConfirmedMissingInvite(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const details = error as { code?: unknown; status?: unknown; httpStatus?: unknown };
  return details.code === 10006 || details.status === 404 || details.httpStatus === 404;
}

export function removeInviteFromText(text: string, rawInvite: string, inviteCode: string): string {
  let next = text;
  if (inviteCode) {
    const code = escapeRegExp(inviteCode);
    const url = `(?:https?:\\/\\/)?(?:www\\.)?(?:discord\\.gg|discord(?:app)?\\.com\\/invite)\\/${code}(?:[A-Za-z0-9/?#=&%._-]*)`;
    next = next.replace(new RegExp(`\\[([^\\]]+)\\]\\(\\s*<?${url}>?\\s*\\)`, "gi"), "$1 (invitație expirată)");
    next = next.replace(new RegExp(url, "gi"), "invitație expirată");
  }
  if (rawInvite.trim()) {
    next = next.replace(new RegExp(escapeRegExp(rawInvite.trim()), "gi"), "invitație expirată");
  }
  return next;
}

async function markAnnouncementInviteExpired(
  client: Client,
  record: TicketAllianceMaintenanceRecord,
  inviteExpiresAt: Date,
  fallbackChannelId: string | null,
): Promise<void> {
  const progress = record.progress;
  const channelId = progress.alliancePublicChannelId ?? fallbackChannelId;
  const messageId = progress.alliancePublicMessageId;
  if (!channelId) {
    logger.warn({ messageId }, "Expired partnership invite has no known announcement channel");
    return;
  }
  if (!messageId) {
    await markTicketAllianceInviteRemoved(record.sourceChannelId, record.applicantId);
    return;
  }

  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased() || !("messages" in channel)) {
    logger.warn({ channelId, messageId }, "Expired partnership invite announcement channel is unavailable");
    return;
  }
  const message = await channel.messages.fetch(messageId).catch(() => null);
  if (!message) {
    await markTicketAllianceInviteRemoved(record.sourceChannelId, record.applicantId);
    return;
  }

  const rawInvite = progress.answers?.invite ?? "";
  const inviteCode = extractInviteCodes(rawInvite)[0] ?? "";
  const card = allianceCardWithoutInvite(message, (text) => removeInviteFromText(text, rawInvite, inviteCode), inviteCode);
  if (card) {
    await message.edit({ components: card, allowedMentions: { parse: [] } });
    await markTicketAllianceInviteRemoved(record.sourceChannelId, record.applicantId);
    logger.info({ sourceChannelId: record.sourceChannelId, channelId, messageId }, "Expired partnership invite removed from its public card");
    return;
  }
  const content = removeInviteFromText(message.content, rawInvite, inviteCode);
  const embeds = message.embeds.map((source) => {
    const embed = EmbedBuilder.from(source);
    if (source.description) {
      embed.setDescription(removeInviteFromText(source.description, rawInvite, inviteCode));
    }
    if (source.fields.length) {
      embed.setFields(source.fields.map((field) => ({
        name: field.name,
        value: removeInviteFromText(field.value, rawInvite, inviteCode),
        inline: field.inline,
      })));
    }
    return embed;
  });

  if (content !== message.content || embeds.some((embed, index) => {
    const before = message.embeds[index]!;
    return JSON.stringify(embed.toJSON()) !== JSON.stringify(before.toJSON());
  })) {
    await message.edit({ content, embeds, allowedMentions: { parse: [] } });
  }
  await markTicketAllianceInviteRemoved(record.sourceChannelId, record.applicantId);
  logger.info(
    { sourceChannelId: record.sourceChannelId, channelId, messageId, expiresAt: inviteExpiresAt.toISOString() },
    "Expired partnership invite removed from its public announcement",
  );
}

export async function maintainAllianceInviteExpiries(client: Client): Promise<void> {
  if (running || !client.isReady()) return;
  running = true;
  try {
    const records = await listTicketAllianceMaintenanceRecords();
    const ownerGuild = [...client.guilds.cache.values()].find((guild) => {
      const config = getTicketConfig(guild.id);
      return config.allianceOwnerGuildId === guild.id && Boolean(config.alliancePublicChannelId);
    });
    const fallbackChannelId = ownerGuild ? getTicketConfig(ownerGuild.id).alliancePublicChannelId : null;
    for (const record of records) {
      let expiresAt = record.progress.allianceInviteExpiresAt
        ? new Date(record.progress.allianceInviteExpiresAt)
        : null;
      if (!record.progress.allianceInviteExpiryChecked) {
        const invite = record.progress.answers?.invite?.trim();
        let fetchedExpiry: Date | null = null;
        let expiryResolved = !invite;
        if (invite) {
          try {
            const fetched = await client.fetchInvite(invite);
            fetchedExpiry = fetched.expiresAt ?? null;
            expiryResolved = true;
          } catch (error) {
            // Discord's "unknown invite" cannot distinguish expired links from revoked ones.
            if (isConfirmedMissingInvite(error)) expiryResolved = true;
            else logger.warn({ error, sourceChannelId: record.sourceChannelId }, "Could not check a partnership invite expiry yet");
          }
        }
        if (!expiryResolved) continue;
        await saveTicketAllianceInviteExpiry(
          record.sourceChannelId,
          record.applicantId,
          fetchedExpiry,
          record.progress.alliancePublicChannelId ?? fallbackChannelId,
        );
        expiresAt = fetchedExpiry;
      }
      if (expiresAt && Number.isFinite(expiresAt.getTime()) && expiresAt.getTime() <= Date.now()) {
        await markAnnouncementInviteExpired(client, record, expiresAt, fallbackChannelId);
      }
    }
  } catch (error) {
    logger.warn({ error }, "Partnership invite expiry maintenance failed");
  } finally {
    running = false;
  }
}

export function stopAllianceInviteExpiryMaintenance(): void {
  if (firstCheck) clearTimeout(firstCheck);
  if (recurringCheck) clearInterval(recurringCheck);
  firstCheck = null;
  recurringCheck = null;
}

export function startAllianceInviteExpiryMaintenance(client: Client): void {
  stopAllianceInviteExpiryMaintenance();
  firstCheck = setTimeout(() => void maintainAllianceInviteExpiries(client), 60_000);
  recurringCheck = setInterval(() => void maintainAllianceInviteExpiries(client), CHECK_INTERVAL_MS);
  firstCheck.unref?.();
  recurringCheck.unref?.();
}
