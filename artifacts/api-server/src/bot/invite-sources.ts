/**
 * 📈 De unde vin membrii: pe fiecare link de invitație, câți au intrat, câți au
 * rămas cel puțin 7 zile și câți au scris. Linkurile pot primi un nume
 * („Partener X”, „TikTok”), ca să se vadă ce sursă aduce oameni activi.
 */
import type { Guild, GuildMember } from "discord.js";
import { pool } from "@workspace/db";
import { ensureDailyStatsTables } from "./daily-stats";
import { ensureInviteStatsTables, recordCreatedInvite } from "./invite-stats";

const STATS_TIME_ZONE = process.env.DISCORD_STATS_TIMEZONE || "Europe/Bucharest";
const RECONCILE_MS = 10 * 60_000;
export const KEPT_DAYS = 7;
export const LABEL_MAX = 60;

export type SourceRange = "7" | "30" | "90" | "all";
export type InviteSource = {
  /** null = Discord n-a confirmat linkul. */
  code: string | null;
  label: string | null;
  inviterId: string | null;
  inviterName: string | null;
  active: boolean;
  /** Link dat unui server partener: intră în topul partenerilor. */
  partner: boolean;
  joined: number;
  here: number;
  /** Cei intrați de cel puțin 7 zile; doar despre ei se poate spune dacă au rămas. */
  mature: number;
  kept: number;
  wrote: number;
  messages: number;
};

/** Ține minte pe ce link a intrat fiecare. Aceeași intrare trimisă de două ori se scrie o dată. */
export async function recordInviteJoins(guild: Guild, members: readonly GuildMember[], codes: ReadonlyArray<string | null>): Promise<void> {
  const people = members.map((member, index) => ({ member, code: codes[index] ?? null })).filter(({ member }) => !member.user.bot);
  if (!people.length) return;
  await ensureInviteStatsTables();
  await pool.query(
    `INSERT INTO discord_invite_joins (guild_id, user_id, invite_code, joined_at, left_at, user_name)
     SELECT $1, * FROM unnest($2::text[], $3::text[], $4::timestamptz[], $5::timestamptz[], $6::text[])
     ON CONFLICT (guild_id, user_id, joined_at) DO NOTHING`,
    [
      guild.id, people.map(({ member }) => member.id), people.map(({ code }) => code),
      people.map(({ member }) => new Date(member.joinedTimestamp ?? Date.now())),
      // A ieșit înainte să apucăm să-l scriem: plecarea a trecut deja.
      people.map(({ member }) => (guild.members.cache.has(member.id) ? null : new Date())),
      people.map(({ member }) => member.displayName ?? member.user.username ?? null),
    ],
  );
}

export async function recordInviteLeave(guildId: string, userId: string, at = new Date()): Promise<void> {
  await ensureInviteStatsTables();
  await pool.query("UPDATE discord_invite_joins SET left_at = $3 WHERE guild_id = $1 AND user_id = $2 AND left_at IS NULL", [guildId, userId, at]);
}

const reconciled = new Map<string, number>();
/** Cine a plecat cât botul era oprit. Doar cu lista completă a membrilor; altfel nu ghicim. */
export async function reconcileLeavers(guild: Guild, now = Date.now()): Promise<void> {
  if (now - (reconciled.get(guild.id) ?? 0) < RECONCILE_MS) return;
  reconciled.set(guild.id, now);
  const members = await guild.members.fetch().catch(() => null);
  if (!members?.size) return;
  await ensureInviteStatsTables();
  await pool.query(
    `UPDATE discord_invite_joins SET left_at = $3::timestamptz
     WHERE guild_id = $1 AND left_at IS NULL AND joined_at < $3::timestamptz - interval '1 minute' AND NOT (user_id = ANY($2::text[]))`,
    [guild.id, [...members.keys()], new Date(now)],
  );
}

export async function getInviteSources(guildId: string, range: SourceRange, now = new Date()): Promise<{ since: string | null; rows: InviteSource[] }> {
  await ensureInviteStatsTables();
  await ensureDailyStatsTables();
  const from = range === "all" ? null : new Date(now.getTime() - Number(range) * 86_400_000);
  const [sources, first] = await Promise.all([
    pool.query<{
      invite_code: string | null; label: string | null; inviter_id: string | null; inviter_name: string | null; active: boolean | null; is_partner: boolean | null;
      joined: number; here: number; mature: number; kept: number; wrote: number; messages: number;
    }>(
      `WITH people AS (
         -- Cine a ieșit și a intrat iar se numără o dată, la ultima intrare.
         SELECT DISTINCT ON (user_id) user_id, invite_code, joined_at, left_at FROM discord_invite_joins
         WHERE guild_id = $1 AND ($2::timestamptz IS NULL OR joined_at >= $2) ORDER BY user_id, joined_at DESC
       ), written AS (
         SELECT p.user_id, SUM(d.message_count)::int AS messages FROM people p
         JOIN discord_daily_users d ON d.guild_id = $1 AND d.user_id = p.user_id AND d.day >= to_char(p.joined_at AT TIME ZONE $4, 'YYYY-MM-DD')
         GROUP BY p.user_id
       )
       SELECT p.invite_code, l.label, l.inviter_id, l.inviter_name, l.active, l.is_partner,
              COUNT(*)::int AS joined,
              COUNT(*) FILTER (WHERE p.left_at IS NULL)::int AS here,
              COUNT(*) FILTER (WHERE p.joined_at <= $3::timestamptz - make_interval(days => $5))::int AS mature,
              COUNT(*) FILTER (WHERE p.joined_at <= $3::timestamptz - make_interval(days => $5)
                AND (p.left_at IS NULL OR p.left_at >= p.joined_at + make_interval(days => $5)))::int AS kept,
              COUNT(*) FILTER (WHERE w.messages > 0)::int AS wrote,
              COALESCE(SUM(w.messages), 0)::int AS messages
         FROM people p
         LEFT JOIN written w ON w.user_id = p.user_id
         LEFT JOIN discord_invite_links l ON l.guild_id = $1 AND l.invite_code = p.invite_code
        GROUP BY p.invite_code, l.label, l.inviter_id, l.inviter_name, l.active, l.is_partner
        ORDER BY wrote DESC, here DESC, joined DESC, p.invite_code LIMIT 250`,
      [guildId, from, now, STATS_TIME_ZONE, KEPT_DAYS],
    ),
    pool.query<{ since: Date | null }>("SELECT MIN(joined_at) AS since FROM discord_invite_joins WHERE guild_id = $1", [guildId]),
  ]);
  const rows = sources.rows.map((row): InviteSource => ({
    code: row.invite_code, label: row.label, inviterId: row.inviter_id, inviterName: row.inviter_name, active: row.active ?? false, partner: row.is_partner ?? false,
    joined: row.joined, here: row.here, mature: row.mature, kept: row.kept, wrote: row.wrote, messages: row.messages,
  }));
  // Linkurile cu nume apar și înainte să aducă pe cineva.
  const known = new Set(rows.map((row) => row.code));
  const named = await pool.query<{ invite_code: string; label: string; inviter_id: string | null; inviter_name: string | null; active: boolean; is_partner: boolean }>(
    "SELECT invite_code, label, inviter_id, inviter_name, active, is_partner FROM discord_invite_links WHERE guild_id = $1 AND label IS NOT NULL AND active ORDER BY label LIMIT 250", [guildId]);
  for (const row of named.rows) {
    if (!known.has(row.invite_code)) rows.push({ code: row.invite_code, label: row.label, inviterId: row.inviter_id, inviterName: row.inviter_name, active: row.active, partner: row.is_partner, joined: 0, here: 0, mature: 0, kept: 0, wrote: 0, messages: 0 });
  }
  return { since: first.rows[0]?.since?.toISOString() ?? null, rows };
}

export type InvitePerson = {
  userId: string; name: string | null; code: string | null; label: string | null; inviterName: string | null;
  joinedAt: string; leftAt: string | null; messages: number;
};

/** Ultimii intrați: cine, cine l-a invitat, de unde vine și dacă mai e aici. */
export async function recentInvitePeople(guildId: string, limit = 50): Promise<InvitePerson[]> {
  await ensureInviteStatsTables();
  await ensureDailyStatsTables();
  const { rows } = await pool.query<{
    user_id: string; user_name: string | null; invite_code: string | null; label: string | null; inviter_name: string | null;
    joined_at: Date; left_at: Date | null; messages: number;
  }>(
    `SELECT j.user_id, j.user_name, j.invite_code, l.label, l.inviter_name, j.joined_at, j.left_at,
            COALESCE((SELECT SUM(d.message_count) FROM discord_daily_users d
              WHERE d.guild_id = $1 AND d.user_id = j.user_id AND d.day >= to_char(j.joined_at AT TIME ZONE $3, 'YYYY-MM-DD')), 0)::int AS messages
       FROM (SELECT * FROM discord_invite_joins WHERE guild_id = $1 ORDER BY joined_at DESC LIMIT $2) j
       LEFT JOIN discord_invite_links l ON l.guild_id = $1 AND l.invite_code = j.invite_code
      ORDER BY j.joined_at DESC`,
    [guildId, limit, STATS_TIME_ZONE],
  );
  return rows.map((row) => ({
    userId: row.user_id, name: row.user_name, code: row.invite_code, label: row.label, inviterName: row.inviter_name,
    joinedAt: row.joined_at.toISOString(), leftAt: row.left_at?.toISOString() ?? null, messages: row.messages,
  }));
}

/** Serverele partenere cu alianța publicată, ca să le alegi numele dintr-o listă. */
export async function partnerServerNames(): Promise<string[]> {
  const { rows } = await pool.query<{ name: string }>(
    `SELECT DISTINCT left(btrim(value::jsonb->'answers'->>'server_name'), ${LABEL_MAX}) AS name FROM bot_state
     WHERE key LIKE 'ticket_progress:%' AND value::jsonb->>'alliancePosted' = 'true' AND btrim(COALESCE(value::jsonb->'answers'->>'server_name', '')) <> ''
     ORDER BY 1 LIMIT 200`);
  return rows.map((row) => row.name);
}

export async function inviteLabels(guildId: string, codes: ReadonlyArray<string | null>): Promise<Map<string, string>> {
  const wanted = codes.filter((code): code is string => Boolean(code));
  if (!wanted.length) return new Map();
  const { rows } = await pool.query<{ invite_code: string; label: string }>(
    "SELECT invite_code, label FROM discord_invite_links WHERE guild_id = $1 AND label IS NOT NULL AND invite_code = ANY($2::text[])", [guildId, wanted]);
  return new Map(rows.map((row) => [row.invite_code, row.label]));
}

/** Numele unui link; gol îl scoate. false dacă linkul nu e cunoscut. */
export async function labelInvite(guildId: string, code: string, label: string, partner = true): Promise<boolean> {
  await ensureInviteStatsTables();
  const name = label.trim().slice(0, LABEL_MAX) || null;
  const result = await pool.query("UPDATE discord_invite_links SET label = $3, is_partner = $4 WHERE guild_id = $1 AND invite_code = $2", [guildId, code, name, partner && name !== null]);
  return (result.rowCount ?? 0) > 0;
}

/** Un link nou, permanent, doar pentru o sursă. */
export async function createNamedInvite(guild: Guild, channelId: string, label: string, partner = true): Promise<{ code: string; url: string }> {
  const invite = await guild.invites.create(channelId, { maxAge: 0, maxUses: 0, unique: true, reason: `Link pentru: ${label}`.slice(0, 500) });
  await recordCreatedInvite(invite);
  await pool.query(
    `INSERT INTO discord_invite_links (guild_id, invite_code, channel_id, inviter_id, inviter_name, label, is_partner) VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (guild_id, invite_code) DO UPDATE SET label = EXCLUDED.label, is_partner = EXCLUDED.is_partner`,
    [guild.id, invite.code, channelId, invite.inviter?.id ?? null, invite.inviter?.username ?? null, label.trim().slice(0, LABEL_MAX), partner],
  );
  return { code: invite.code, url: `https://discord.gg/${invite.code}` };
}
