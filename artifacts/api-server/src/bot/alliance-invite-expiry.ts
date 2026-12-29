import type { Client } from "discord.js";
import { createInviteResolver } from "../promo/discord";
import { extractInviteCodes } from "../promo/parse";
import { checkInviteTwice } from "../promo/service";
import { logger } from "../lib/logger";
import { postedAlliances } from "./posted-alliances";
import { getTicketConfig } from "./ticket-config";
import {
  listTicketAllianceMaintenanceRecords,
  markTicketAllianceInviteRemoved,
  saveTicketAllianceInviteExpiry,
} from "./db";

const CHECK_INTERVAL_MS = 5 * 60_000;

let firstCheck: ReturnType<typeof setTimeout> | null = null;
let recurringCheck: ReturnType<typeof setInterval> | null = null;
let running = false;

function isConfirmedMissingInvite(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const details = error as { code?: unknown; status?: unknown; httpStatus?: unknown };
  return details.code === 10006 || details.status === 404 || details.httpStatus === 404;
}

/**
 * Invitația nu mai merge: ca la postările membrilor, anunțul dispare din canal și de pe site.
 * Doar după două răspunsuri „nu există” de la Discord; dacă nu răspunde, anunțul rămâne.
 */
export async function removeDeadAlliance(
  client: Client,
  post: { sourceChannelId: string; applicantId: string; invite: string; channelId: string | null; messageId: string | null },
  confirmMs?: number,
): Promise<"removed" | "kept" | "unknown"> {
  const typed = post.invite.trim(), code = extractInviteCodes(typed)[0] ?? (/^[\w-]+$/.test(typed) ? typed : null);
  if (!code) return "kept";
  const { result, invalidTwice } = await checkInviteTwice({ invites: createInviteResolver(client) }, code, confirmMs);
  if (!invalidTwice) return result.status === "unknown" ? "unknown" : "kept";
  if (post.channelId && post.messageId) {
    const channel = await client.channels.fetch(post.channelId);
    if (channel?.isTextBased() && "messages" in channel) {
      await channel.messages.delete(post.messageId).catch((error: unknown) => { if ((error as { code?: unknown }).code !== 10008) throw error; });
    }
  }
  await markTicketAllianceInviteRemoved(post.sourceChannelId, post.applicantId);
  logger.info({ ...post, code }, "Partnership post removed because its invite no longer works");
  return "removed";
}

/** Când a fost verificată ultima dată fiecare alianță; la repornire se iau de la capăt, câteva pe rând. */
const checkedAt = new Map<string, number>();
const RECHECK_MS = 6 * 60 * 60_000, PER_ROUND = 20;

/** O invitație permanentă poate fi ștearsă oricând, deci toate alianțele publicate se verifică din când în când. */
async function recheckPostedAlliances(client: Client): Promise<void> {
  const due = (await Promise.all([...client.guilds.cache.values()].map((guild) => postedAlliances(guild)))).flat()
    .filter(({ key }) => Date.now() - (checkedAt.get(key) ?? 0) >= RECHECK_MS).slice(0, PER_ROUND);
  for (const { key, applicantId, state } of due) {
    try {
      const outcome = await removeDeadAlliance(client, { sourceChannelId: key.split(":")[1]!, applicantId, invite: state.answers.invite ?? "", channelId: state.alliancePublicChannelId, messageId: state.alliancePublicMessageId });
      if (outcome !== "unknown") checkedAt.set(key, Date.now());
    } catch (error) {
      logger.warn({ error, key }, "Posted alliance invite could not be checked");
    }
  }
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
        const outcome = await removeDeadAlliance(client, {
          sourceChannelId: record.sourceChannelId, applicantId: record.applicantId, invite: record.progress.answers?.invite ?? "",
          channelId: record.progress.alliancePublicChannelId ?? fallbackChannelId, messageId: record.progress.alliancePublicMessageId ?? null,
        });
        // Linkul merge totuși (serverul l-a făcut permanent): data veche nu mai contează.
        if (outcome === "kept") await saveTicketAllianceInviteExpiry(record.sourceChannelId, record.applicantId, null, record.progress.alliancePublicChannelId ?? fallbackChannelId);
      }
    }
    await recheckPostedAlliances(client);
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
