import { pool } from "@workspace/db";
import type { GuildMember } from "discord.js";

export type MemberTicketHistory = {
  total: number;
  open: number;
  latest: Array<{ category: string; status: "open" | "closed"; openedAt: Date | string }>;
};

export type MemberRecentActivity = {
  messages: number;
  activeDays: number;
  voiceMinutes: number;
  voiceActiveDays: number;
};

export type MemberInsights = {
  tickets: MemberTicketHistory | null;
  activity: MemberRecentActivity | null;
};

type TicketRow = {
  category_label: string;
  status: "open" | "closed";
  opened_at: Date | string;
  total_count: number;
  open_count: number;
};

type ActivityRow = {
  messages: number;
  active_days: number;
};

type VoiceRow = {
  voice_minutes: number;
  active_days: number;
};

function dayInStatsTimezone(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: process.env.DISCORD_STATS_TIMEZONE || "Europe/Bucharest",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "00";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function daysBefore(day: string, count: number): string {
  const date = new Date(`${day}T12:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - count);
  return dayInStatsTimezone(date);
}

/** Load only bounded aggregate history for a member; never fetch or retain old message content. */
export async function loadMemberInsights(guildId: string, userId: string, now = new Date()): Promise<MemberInsights> {
  const endDay = dayInStatsTimezone(now);
  const startDay = daysBefore(endDay, 29);
  const [ticketResult, activityResult, voiceResult] = await Promise.all([
    pool.query<TicketRow>(
      `SELECT category_label, status, opened_at,
              COUNT(*) OVER()::int AS total_count,
              COUNT(*) FILTER (WHERE status = 'open') OVER()::int AS open_count
         FROM support_tickets
        WHERE guild_id = $1 AND opener_id = $2
        ORDER BY opened_at DESC
        LIMIT 5`,
      [guildId, userId],
    ).catch(() => null),
    pool.query<ActivityRow>(
      `SELECT COALESCE(SUM(message_count), 0)::int AS messages,
              COUNT(*) FILTER (WHERE message_count > 0)::int AS active_days
         FROM discord_daily_users
        WHERE guild_id = $1 AND user_id = $2 AND day >= $3 AND day <= $4`,
      [guildId, userId, startDay, endDay],
    ).catch(() => null),
    pool.query<VoiceRow>(
      `SELECT COALESCE(SUM(minutes), 0)::int AS voice_minutes,
              COUNT(*) FILTER (WHERE minutes > 0)::int AS active_days
         FROM discord_daily_voice
        WHERE guild_id = $1 AND user_id = $2 AND day >= $3 AND day <= $4`,
      [guildId, userId, startDay, endDay],
    ).catch(() => null),
  ]);

  const ticketRows = ticketResult?.rows ?? [];
  const first = ticketRows[0];
  return {
    tickets: ticketResult
      ? {
          total: Number(first?.total_count ?? 0),
          open: Number(first?.open_count ?? 0),
          latest: ticketRows.map((row) => ({
            category: row.category_label,
            status: row.status,
            openedAt: row.opened_at,
          })),
        }
      : null,
    activity: activityResult && voiceResult
      ? {
          messages: Number(activityResult.rows[0]?.messages ?? 0),
          activeDays: Number(activityResult.rows[0]?.active_days ?? 0),
          voiceMinutes: Number(voiceResult.rows[0]?.voice_minutes ?? 0),
          voiceActiveDays: Number(voiceResult.rows[0]?.active_days ?? 0),
        }
      : null,
  };
}

export function memberRoleNames(member: GuildMember | null | undefined, everyoneRoleId: string): string[] {
  if (!member) return [];
  return member.roles.cache
    .filter((role) => role.id !== everyoneRoleId)
    .map((role) => role.name)
    .sort((a, b) => a.localeCompare(b, "ro"))
    .slice(0, 12);
}

function timestamp(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  const seconds = Math.floor(date.getTime() / 1_000);
  return Number.isFinite(seconds) ? `<t:${seconds}:R>` : "dată necunoscută";
}

export function formatTicketHistory(history: MemberTicketHistory | null | undefined): string {
  if (!history) return "Istoricul tichetelor nu este disponibil.";
  if (!history.total) return "Niciun tichet înregistrat.";
  const lines = [
    `**Total:** ${history.total} · **Deschise:** ${history.open} · **Închise:** ${Math.max(0, history.total - history.open)}`,
    ...history.latest.slice(0, 5).map((ticket) =>
      `• ${ticket.category || "Tichet"} · ${ticket.status === "open" ? "deschis" : "închis"} · ${timestamp(ticket.openedAt)}`,
    ),
  ];
  return lines.join("\n").slice(0, 1_024);
}

export function formatRecentActivity(activity: MemberRecentActivity | null | undefined): string {
  if (!activity) return "Datele de activitate nu sunt disponibile.";
  return [
    `**Ultimele 30 de zile:** ${activity.messages} mesaje în ${activity.activeDays} zile active.`,
    `**Voce:** ${activity.voiceMinutes} minute în ${activity.voiceActiveDays} zile.`,
    "Valorile depind de perioadele în care botul a înregistrat activitatea.",
  ].join("\n");
}

export function formatRoleNames(roles: string[] | null | undefined): string {
  if (!roles?.length) return "Niciun rol suplimentar sau membrul nu mai este pe server.";
  const visible = roles.slice(0, 10).map((role) => role.replace(/@/g, "@\u200b")).join(", ");
  const extra = roles.length > 10 ? ` și încă ${roles.length - 10}` : "";
  return `${visible}${extra}`.slice(0, 1_024);
}
