/**
 * Detaliile de pe pagina „Activitatea staffului”: ultimul mesaj, ultima dată pe
 * voice, ultima acțiune de moderare, zilele active și comparația cu săptămâna
 * dinainte. Doar citește; ora exactă vine din discord_member_activity.
 */
import type { Guild, GuildMember } from "discord.js";
import { pool } from "@workspace/db";
import { ensureDailyStatsTables, ensureMemberActivityTable, shiftStatsDay, statsDay } from "./daily-stats";
import { thanksReceived } from "./thanks";
import type { WeekStats } from "./staff-ranks-core";

const STATS_TIME_ZONE = process.env.DISCORD_STATS_TIMEZONE || "Europe/Bucharest";
const HISTORY_DAYS = 30;

/** `at` = ora exactă; `day` = doar ziua, pentru activitatea dinainte să ținem minte ora. */
export type LastSeen = { at: string | null; day: string | null };

export type StaffDetails = {
  presence: "online" | "idle" | "dnd" | "offline" | null;
  inVoice: string | null;
  joinedAt: string | null;
  lastActive: LastSeen & { kind: "message" | "voice" | "action" | null };
  lastMessage: LastSeen & { channelId: string | null; channelName: string | null; url: string | null };
  lastVoice: LastSeen;
  lastAction: { at: string; type: string } | null;
  today: WeekStats;
  previous: WeekStats;
  month: WeekStats & { activeDays: number };
  /** Cele 7 zile încheiate și azi, în ordine. */
  days: Array<{ day: string; messages: number; voiceMinutes: number }>;
};

type DayRow = { user_id: string; day: string; total: string };
const zero = (): WeekStats => ({ messages: 0, voiceMinutes: 0, actions: 0, thanks: 0 });

/** Ora exactă câștigă, afară de cazul în care statistica pe zile știe o zi mai nouă. */
export function lastSeen(at: Date | null, day: string | null): LastSeen {
  if (at && (!day || statsDay(at.getTime()) >= day)) return { at: at.toISOString(), day: statsDay(at.getTime()) };
  return { at: null, day };
}

/** Cel mai nou moment dintre toate; la aceeași zi câștigă cel cu oră exactă. */
export function newest(items: Array<LastSeen & { kind: "message" | "voice" | "action" }>): StaffDetails["lastActive"] {
  const known = items.filter((item) => item.day);
  known.sort((a, b) => b.day!.localeCompare(a.day!) || (b.at ?? "").localeCompare(a.at ?? ""));
  return known[0] ?? { at: null, day: null, kind: null };
}

export async function staffDetailsFor(guild: Guild, members: readonly GuildMember[], now = new Date()): Promise<Map<string, StaffDetails>> {
  const out = new Map<string, StaffDetails>();
  if (!members.length) return out;
  await ensureDailyStatsTables();
  await ensureMemberActivityTable();
  const ids = members.map((member) => member.id);
  const today = statsDay(now.getTime());
  const monthStart = shiftStatsDay(today, -(HISTORY_DAYS - 1));
  const weekStart = shiftStatsDay(today, -7);
  const previousStart = shiftStatsDay(today, -14);

  const [exact, messages, voice, lastMessageDays, lastVoiceDays, actions, lastActions, thanks] = await Promise.all([
    pool.query<{ user_id: string; last_message_at: Date | null; last_message_channel_id: string | null; last_message_id: string | null; last_voice_at: Date | null }>(
      "SELECT * FROM discord_member_activity WHERE guild_id = $1 AND user_id = ANY($2::text[])", [guild.id, ids]),
    pool.query<DayRow>(
      `SELECT user_id, day, message_count AS total FROM discord_daily_users
       WHERE guild_id = $1 AND user_id = ANY($2::text[]) AND day BETWEEN $3 AND $4`, [guild.id, ids, monthStart, today]),
    pool.query<DayRow>(
      `SELECT user_id, day, minutes AS total FROM discord_daily_voice
       WHERE guild_id = $1 AND user_id = ANY($2::text[]) AND day BETWEEN $3 AND $4`, [guild.id, ids, monthStart, today]),
    pool.query<{ user_id: string; day: string }>(
      `SELECT user_id, MAX(day) AS day FROM discord_daily_users
       WHERE guild_id = $1 AND user_id = ANY($2::text[]) AND message_count > 0 GROUP BY user_id`, [guild.id, ids]),
    pool.query<{ user_id: string; day: string }>(
      `SELECT user_id, MAX(day) AS day FROM discord_daily_voice
       WHERE guild_id = $1 AND user_id = ANY($2::text[]) AND minutes > 0 GROUP BY user_id`, [guild.id, ids]),
    pool.query<DayRow>(
      `SELECT actor_id AS user_id, to_char(created_at AT TIME ZONE $4, 'YYYY-MM-DD') AS day, COUNT(*) AS total FROM moderation_cases
       WHERE guild_id = $1 AND actor_id = ANY($2::text[]) AND (created_at AT TIME ZONE $4)::date >= $3::date GROUP BY 1, 2`,
      [guild.id, ids, monthStart, STATS_TIME_ZONE]).catch(() => ({ rows: [] as DayRow[] })),
    pool.query<{ actor_id: string; action_type: string; created_at: Date }>(
      `SELECT DISTINCT ON (actor_id) actor_id, action_type, created_at FROM moderation_cases
       WHERE guild_id = $1 AND actor_id = ANY($2::text[]) ORDER BY actor_id, created_at DESC`, [guild.id, ids],
    ).catch(() => ({ rows: [] as Array<{ actor_id: string; action_type: string; created_at: Date }> })),
    thanksReceived(guild.id, ids, monthStart, today, STATS_TIME_ZONE),
  ]);

  const perDay = new Map<string, WeekStats>();
  const add = (rows: DayRow[], key: keyof WeekStats) => {
    for (const row of rows) {
      const id = `${row.user_id}:${row.day}`;
      const entry = perDay.get(id) ?? zero();
      entry[key] = (entry[key] ?? 0) + Number(row.total);
      perDay.set(id, entry);
    }
  };
  add(messages.rows, "messages");
  add(voice.rows, "voiceMinutes");
  add(actions.rows, "actions");
  add(thanks, "thanks");
  const exactBy = new Map(exact.rows.map((row) => [row.user_id, row]));
  const messageDay = new Map(lastMessageDays.rows.map((row) => [row.user_id, row.day]));
  const voiceDay = new Map(lastVoiceDays.rows.map((row) => [row.user_id, row.day]));
  const actionBy = new Map(lastActions.rows.map((row) => [row.actor_id, row]));
  // Fără Presence Intent Discord nu spune nimic: nu scriem „offline” dacă nu știm.
  const presenceKnown = members.some((member) => member.presence?.status);

  for (const member of members) {
    const month = { ...zero(), activeDays: 0 };
    const previous = zero();
    const days: StaffDetails["days"] = [];
    for (let offset = -(HISTORY_DAYS - 1); offset <= 0; offset += 1) {
      const day = shiftStatsDay(today, offset);
      const stats = perDay.get(`${member.id}:${day}`) ?? zero();
      month.messages += stats.messages; month.voiceMinutes += stats.voiceMinutes; month.actions += stats.actions; month.thanks = (month.thanks ?? 0) + (stats.thanks ?? 0);
      if (stats.messages || stats.voiceMinutes || stats.actions) month.activeDays += 1;
      if (day >= previousStart && day < weekStart) {
        previous.messages += stats.messages; previous.voiceMinutes += stats.voiceMinutes; previous.actions += stats.actions; previous.thanks = (previous.thanks ?? 0) + (stats.thanks ?? 0);
      }
      if (day >= weekStart) days.push({ day, messages: stats.messages, voiceMinutes: stats.voiceMinutes });
    }
    const row = exactBy.get(member.id);
    const seenMessage = lastSeen(row?.last_message_at ?? null, messageDay.get(member.id) ?? null);
    const seenVoice = lastSeen(row?.last_voice_at ?? null, voiceDay.get(member.id) ?? null);
    const action = actionBy.get(member.id);
    const channelId = seenMessage.at ? row?.last_message_channel_id ?? null : null;
    const status = member.presence?.status;
    out.set(member.id, {
      presence: status ? (status === "invisible" ? "offline" : status) : presenceKnown ? "offline" : null,
      inVoice: member.voice?.channel?.name ?? null,
      joinedAt: member.joinedAt?.toISOString() ?? null,
      lastActive: newest([
        { ...seenMessage, kind: "message" }, { ...seenVoice, kind: "voice" },
        { ...lastSeen(action?.created_at ?? null, null), kind: "action" },
      ]),
      lastMessage: {
        ...seenMessage, channelId,
        channelName: channelId ? guild.channels.cache.get(channelId)?.name ?? null : null,
        url: channelId && row?.last_message_id ? `https://discord.com/channels/${guild.id}/${channelId}/${row.last_message_id}` : null,
      },
      lastVoice: seenVoice,
      lastAction: action ? { at: action.created_at.toISOString(), type: action.action_type } : null,
      today: perDay.get(`${member.id}:${today}`) ?? zero(),
      previous, month, days,
    });
  }
  return out;
}
