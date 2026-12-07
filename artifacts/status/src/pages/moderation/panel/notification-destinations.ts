import { ACTIVITY_CATEGORIES } from "./logs-model";

export type NotificationChannel = { id: string; name: string; type: number | string };
export type NotificationDestinationProblem = {
  channelId: string;
  channelName: string;
  path: readonly string[];
  page: string;
  route: string;
  selector: string;
  reason: "unavailable" | "not-text";
};

export function notificationChannelTargetId(path: readonly (string | number)[]): string {
  return `notification-channel-${path.join("-")}`;
}

export const NOTIFICATION_CHANNEL_TARGET_CHANGE_EVENT = "notification-channel-target-change";

type DestinationDefinition = {
  path: string[];
  page: string;
  route: string;
  selector: string;
};

const DESTINATIONS: DestinationDefinition[] = [
  { path: ["autoMod", "logChannelId"], page: "AutoMod", route: "/automod", selector: "Canal jurnal AutoMod" },
  { path: ["antiSpam", "logChannelId"], page: "Anti-spam", route: "/anti-spam", selector: "Canal jurnal anti-spam" },
  { path: ["antiFlood", "logChannelId"], page: "Anti-flood", route: "/anti-flood", selector: "Canal jurnal Anti-Flood" },
  { path: ["antiRaid", "alertChannelId"], page: "Anti-raid", route: "/anti-raid", selector: "Canal alerte raid" },
  { path: ["suspiciousBehavior", "alertChannelId"], page: "Comportament suspect", route: "/comportament-suspect", selector: "Canal alerte comportament suspect" },
  { path: ["ai", "logChannelId"], page: "Judecător AI", route: "/ai", selector: "Canal jurnal AI" },
  { path: ["audit", "channelId"], page: "Audit", route: "/jurnale/audit", selector: "Canal de audit" },
  ...ACTIVITY_CATEGORIES.map(({ key, label }) => ({
    path: ["activityLog", "channelIds", key],
    page: "Jurnale de activitate",
    route: "/jurnale/activitate",
    selector: `Canal ${label}`,
  })),
];

const SELECTABLE_NOTIFICATION_TYPES = new Set([
  "0", "5", "text", "announcement", "GuildText", "GuildAnnouncement", "GuildNews",
]);

/** Keep availability checks consistent with the notification channel selector. */
export function isNotificationDestinationChannel(type: number | string): boolean {
  return SELECTABLE_NOTIFICATION_TYPES.has(String(type));
}

function valueAt(config: unknown, path: string[]): unknown {
  return path.reduce<unknown>((current, key) => {
    if (current && typeof current === "object") return (current as Record<string, unknown>)[key];
    return undefined;
  }, config);
}

/** Lists configured notification destinations that cannot be selected for this server. */
export function findNotificationDestinationProblems(
  config: unknown,
  channels: readonly NotificationChannel[] | undefined,
): NotificationDestinationProblem[] {
  if (!channels) return [];
  const channelsById = new Map(channels.map((channel) => [channel.id, channel]));
  const problems: NotificationDestinationProblem[] = [];
  for (const destination of DESTINATIONS) {
    const configured = valueAt(config, destination.path);
    if (typeof configured !== "string" || !configured.trim()) continue;

    const { path, ...details } = destination;
    const channel = channelsById.get(configured);
    if (!channel) {
      problems.push({
        ...details,
        path,
        route: `${destination.route}#${notificationChannelTargetId(path)}`,
        channelId: configured,
        channelName: configured,
        reason: "unavailable",
      });
      continue;
    }
    if (!isNotificationDestinationChannel(channel.type)) {
      problems.push({
        ...details,
        path,
        route: `${destination.route}#${notificationChannelTargetId(path)}`,
        channelId: configured,
        channelName: `#${channel.name}`,
        reason: "not-text",
      });
    }
  }
  return problems;
}
