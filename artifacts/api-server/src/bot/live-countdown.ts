import { PermissionFlagsBits } from "discord.js";
import type { GuildMember, Message, TextChannel } from "discord.js";
import type { LiveCountdownState } from "./db";

export const LIVE_COUNTDOWN_TIME_ZONE = "Europe/Bucharest";
const MAX_SCHEDULE_AHEAD_MS = 365 * 24 * 60 * 60 * 1000;

function partsAt(timestamp: number): Record<string, number> {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: LIVE_COUNTDOWN_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(timestamp));

  return Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, Number(part.value)]),
  );
}

function localTimeAsUtc(parts: Record<string, number>): number {
  return Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
}

/** Parse a Romanian-local date and time, rejecting invalid dates and DST gaps. */
export function parseLiveCountdownTarget(
  dateInput: string,
  timeInput: string,
  now = Date.now(),
): number | null {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateInput.trim());
  const timeMatch = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(timeInput.trim());
  if (!dateMatch || !timeMatch) return null;

  const [, yearText, monthText, dayText] = dateMatch;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  const localUtc = Date.UTC(year, month - 1, day, hour, minute);
  const calendar = new Date(localUtc);
  if (
    calendar.getUTCFullYear() !== year ||
    calendar.getUTCMonth() + 1 !== month ||
    calendar.getUTCDate() !== day
  ) {
    return null;
  }

  // Convert the requested Bucharest wall-clock time to an instant by correcting
  // the UTC guess against Intl's IANA timezone rules (including DST).
  let target = localUtc;
  for (let attempt = 0; attempt < 4; attempt++) {
    const displayed = partsAt(target);
    const correction = localUtc - localTimeAsUtc(displayed);
    if (correction === 0) break;
    target += correction;
  }

  const resolved = partsAt(target);
  if (
    resolved.year !== year ||
    resolved.month !== month ||
    resolved.day !== day ||
    resolved.hour !== hour ||
    resolved.minute !== minute ||
    resolved.second !== 0
  ) {
    return null;
  }

  if (target <= now || target - now > MAX_SCHEDULE_AHEAD_MS) return null;
  return target;
}

export function liveCountdownMessage(targetTimestamp: number): string {
  const timestampSeconds = Math.floor(targetTimestamp / 1000);
  return (
    `🔴 **Următorul live începe:** <t:${timestampSeconds}:F>\n` +
    `⏳ **Numărătoare inversă:** <t:${timestampSeconds}:R>`
  );
}

export class LiveCountdownPublishError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LiveCountdownPublishError";
  }
}

export type LiveCountdownPublishResult = {
  state: LiveCountdownState;
  oldAnnouncementCouldNotBeRemoved: boolean;
};

function errorCode(error: unknown): number | null {
  if (!error || typeof error !== "object" || !("code" in error)) return null;
  const code = Number((error as { code: unknown }).code);
  return Number.isFinite(code) ? code : null;
}

function requireChannelPermissions(
  channel: TextChannel,
  botMember: GuildMember,
  permissions: bigint[],
  explanation: string,
): void {
  if (!channel.permissionsFor(botMember)?.has(permissions)) {
    throw new LiveCountdownPublishError(explanation);
  }
}

async function fetchTrackedMessage(channel: TextChannel, messageId: string): Promise<Message | null> {
  try {
    return await channel.messages.fetch(messageId);
  } catch (error) {
    if (errorCode(error) === 10008) return null;
    throw new LiveCountdownPublishError(
      "Nu pot citi anunțul live existent. Verifică permisiunile „Vezi canalul” și „Citește istoricul mesajelor”, apoi încearcă din nou.",
    );
  }
}

/**
 * Publishes a new countdown or updates the guild's tracked announcement.
 * When the administrator omits a channel on later runs, the saved channel is
 * retained; the current channel is the default only for the first countdown.
 */
export async function publishLiveCountdown(input: {
  guildId: string;
  targetTimestamp: number;
  selectedChannel: TextChannel | null;
  currentChannel: TextChannel | null;
  previous: LiveCountdownState | null;
  fetchChannel: (channelId: string) => Promise<TextChannel | null>;
  botMember: GuildMember;
  saveState: (state: LiveCountdownState) => Promise<void>;
}): Promise<LiveCountdownPublishResult> {
  const { guildId, targetTimestamp, previous, botMember } = input;
  let oldChannel: TextChannel | null = null;
  if (previous) {
    oldChannel = await input.fetchChannel(previous.channelId);
    if (!oldChannel || oldChannel.guildId !== guildId) {
      throw new LiveCountdownPublishError(
        "Canalul countdown-ului salvat nu este accesibil. Restabilește permisiunile botului sau verifică anunțul vechi înainte să schimbi canalul.",
      );
    }
  }

  const channel = input.selectedChannel ?? oldChannel ?? input.currentChannel;
  if (!channel || channel.guildId !== guildId) {
    throw new LiveCountdownPublishError("Alege un canal text din acest server pentru anunțul live.");
  }

  const sameChannel = Boolean(previous && previous.channelId === channel.id);
  requireChannelPermissions(
    channel,
    botMember,
    [
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.SendMessages,
      ...(sameChannel && previous ? [PermissionFlagsBits.ReadMessageHistory] : []),
    ],
    sameChannel
      ? "Botul nu poate actualiza anunțul din canalul salvat. Verifică permisiunile „Vezi canalul”, „Trimite mesaje” și „Citește istoricul mesajelor”."
      : "Botul nu poate trimite mesaje în canalul ales. Verifică permisiunile „Vezi canalul” și „Trimite mesaje”.",
  );

  let previousMessage: Message | null = null;
  if (previous && oldChannel) {
    if (!sameChannel) {
      requireChannelPermissions(
        oldChannel,
        botMember,
        [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory],
        "Botul nu poate citi anunțul din canalul vechi. Restabilește accesul înainte să schimbi canalul.",
      );
    }
    previousMessage = await fetchTrackedMessage(oldChannel, previous.messageId);
  }

  const content = liveCountdownMessage(targetTimestamp);
  let message: Message | null = null;
  if (sameChannel && previousMessage) {
    try {
      message = await previousMessage.edit({ content });
    } catch (error) {
      if (errorCode(error) !== 10008) {
        throw new LiveCountdownPublishError(
          "Botul nu a putut modifica anunțul live salvat. Verifică dacă are voie să citească și să trimită mesaje în canal.",
        );
      }
    }
  }

  const createdNewMessage = !message;
  if (!message) {
    try {
      message = await channel.send({ content });
    } catch {
      throw new LiveCountdownPublishError(
        "Botul nu a putut publica anunțul live. Verifică permisiunile „Vezi canalul” și „Trimite mesaje” în canalul ales.",
      );
    }
  }

  const state = { channelId: channel.id, messageId: message.id, targetTimestamp };
  try {
    await input.saveState(state);
  } catch {
    if (createdNewMessage) await message.delete().catch(() => undefined);
    throw new LiveCountdownPublishError(
      "Anunțul a fost publicat, dar starea lui nu a putut fi salvată. Încearcă din nou; verifică înainte dacă nu a apărut un mesaj duplicat.",
    );
  }

  let oldAnnouncementCouldNotBeRemoved = false;
  if (previousMessage && oldChannel && !sameChannel) {
    try {
      await previousMessage.delete();
    } catch {
      oldAnnouncementCouldNotBeRemoved = true;
    }
  }

  return { state, oldAnnouncementCouldNotBeRemoved };
}
