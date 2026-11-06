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
