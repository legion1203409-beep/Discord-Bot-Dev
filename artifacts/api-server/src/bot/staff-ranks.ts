/**
 * Gradele staffului: numără activitatea pe 7 zile, face propunerile de luni,
 * le trimite cu butoane și, la aprobare, schimbă rolurile. Nimic nu se
 * schimbă fără un om care apasă „Aprobă”.
 */
import type { ButtonInteraction, Guild, GuildMember } from "discord.js";
import { pool } from "@workspace/db";
import { logger } from "../lib/logger";
import { moderationStore } from "../moderation/store";
import { getConfig } from "./moderation/engine";
import { ensureBotStateTable } from "./db";
import { ensureDailyStatsTables, statsDay } from "./daily-stats";
import { thanksReceived } from "./thanks";
import { staffDetailsFor, type StaffDetails } from "./staff-activity-details";

/** Zilele din statistici sunt zile din România; la fel și pentru acțiunile de moderare. */
const STATS_TIME_ZONE = process.env.DISCORD_STATS_TIMEZONE || "Europe/Bucharest";
import {
  isWeeklyCheckTime, periodKey, periodLabel, previousWeekDays, proposeChanges, rankIndexFor, roleChanges, standingFor, statsText,
  type StaffProposalDraft, type StaffRanksSettings, type StaffStanding, type WeekStats,
} from "./staff-ranks-core";

export type StaffProposal = StaffProposalDraft & {
  id: string;
  guildId: string;
  period: string;
  status: "pending" | "approved" | "rejected" | "expired";
  createdAt: Date;
  decidedBy: string | null;
  decidedAt: Date | null;
  note: string | null;
};

let tableReady: Promise<void> | null = null;
export function ensureStaffRanksTable(): Promise<void> {
  tableReady ??= pool.query(`
    CREATE TABLE IF NOT EXISTS staff_rank_proposals (
      id bigserial PRIMARY KEY,
      guild_id text NOT NULL,
      user_id text NOT NULL,
      kind text NOT NULL,
      from_rank text NOT NULL,
      to_rank text,
      period text NOT NULL,
      stats jsonb NOT NULL DEFAULT '{}'::jsonb,
      reason text NOT NULL DEFAULT '',
      status text NOT NULL DEFAULT 'pending',
      created_at timestamptz NOT NULL DEFAULT now(),
      decided_by text,
      decided_at timestamptz,
      note text
    );
    CREATE INDEX IF NOT EXISTS staff_rank_proposals_guild_idx ON staff_rank_proposals (guild_id, status, created_at DESC);
  `).then(() => undefined).catch((error) => {
    tableReady = null;
    throw error;
  });
  return tableReady;
}

type ProposalRow = {
  id: string; guild_id: string; user_id: string; kind: string; from_rank: string; to_rank: string | null; period: string;
  stats: WeekStats; reason: string; status: string; created_at: Date; decided_by: string | null; decided_at: Date | null; note: string | null;
};

function fromRow(row: ProposalRow): StaffProposal {
  return {
    id: String(row.id), guildId: row.guild_id, userId: row.user_id, kind: row.kind as StaffProposal["kind"],
    fromRank: row.from_rank, toRank: row.to_rank, period: row.period, stats: row.stats, reason: row.reason,
    status: row.status as StaffProposal["status"], createdAt: row.created_at, decidedBy: row.decided_by, decidedAt: row.decided_at, note: row.note,
  };
}

export async function listStaffProposals(guildId: string, limit = 40): Promise<StaffProposal[]> {
  await ensureStaffRanksTable();
  const rows = await pool.query<ProposalRow>(
    `SELECT * FROM staff_rank_proposals WHERE guild_id = $1
     ORDER BY (status = 'pending') DESC, created_at DESC LIMIT $2`,
    [guildId, limit],
  );
  return rows.rows.map(fromRow);
}

/** Mesaje, minute pe voice și acțiuni de moderare, pe zilele date, pentru fiecare membru. */
export async function weekStatsFor(guildId: string, userIds: readonly string[], days: readonly string[]): Promise<Map<string, WeekStats>> {
  const out = new Map<string, WeekStats>(userIds.map((id) => [id, { messages: 0, voiceMinutes: 0, actions: 0, thanks: 0 }]));
  if (!userIds.length || !days.length) return out;
  await ensureDailyStatsTables();
  const ids = [...userIds];
  const [messages, voice, actions, thanks] = await Promise.all([
    pool.query<{ user_id: string; total: string }>(
      `SELECT user_id, COALESCE(SUM(message_count), 0) AS total FROM discord_daily_users
       WHERE guild_id = $1 AND user_id = ANY($2::text[]) AND day = ANY($3::text[]) GROUP BY user_id`,
      [guildId, ids, [...days]],
    ),
    pool.query<{ user_id: string; total: string }>(
      `SELECT user_id, COALESCE(SUM(minutes), 0) AS total FROM discord_daily_voice
       WHERE guild_id = $1 AND user_id = ANY($2::text[]) AND day = ANY($3::text[]) GROUP BY user_id`,
      [guildId, ids, [...days]],
    ),
    pool.query<{ actor_id: string; total: string }>(
      `SELECT actor_id, COUNT(*) AS total FROM moderation_cases
       WHERE guild_id = $1 AND actor_id = ANY($2::text[])
         AND (created_at AT TIME ZONE $5)::date BETWEEN $3::date AND $4::date
       GROUP BY actor_id`,
      [guildId, ids, days[0], days[days.length - 1], STATS_TIME_ZONE],
    ).catch(() => ({ rows: [] as Array<{ actor_id: string; total: string }> })),
    thanksReceived(guildId, ids, days[0]!, days[days.length - 1]!, STATS_TIME_ZONE),
  ]);
  for (const row of messages.rows) out.get(row.user_id)!.messages = Number(row.total);
  for (const row of voice.rows) out.get(row.user_id)!.voiceMinutes = Number(row.total);
  for (const row of actions.rows) if (out.has(row.actor_id)) out.get(row.actor_id)!.actions = Number(row.total);
  for (const row of thanks) { const entry = out.get(row.user_id)!; entry.thanks = (entry.thanks ?? 0) + Number(row.total); }
  return out;
}

/** Membrii care au un rol din scara de grade, cu cel mai mare grad al lor. */
export async function staffMembers(guild: Guild, settings: StaffRanksSettings): Promise<Array<{ member: GuildMember; rankIndex: number }>> {
  if (!settings.ranks.length) return [];
  // Toată lista dacă botul are voie; altfel cei pe care îi știe deja (staffului e de obicei activ).
  await guild.members.fetch().catch(() => null);
  const out: Array<{ member: GuildMember; rankIndex: number }> = [];
  const seen = new Set<string>();
  for (const rank of settings.ranks) {
    const role = guild.roles.cache.get(rank.roleId);
    for (const member of role?.members.values() ?? []) {
      if (seen.has(member.id) || member.user.bot) continue;
      seen.add(member.id);
      out.push({ member, rankIndex: rankIndexFor(settings.ranks, [...member.roles.cache.keys()]) });
    }
  }
  return out;
}

export type StaffActivityRow = {
  userId: string; name: string; avatarUrl: string | null; rankId: string; rankIndex: number;
  stats: WeekStats; standing: StaffStanding; details: StaffDetails | null;
};

/** Ce arată pagina: fiecare membru din staff, cifrele lui pe ultimele 7 zile încheiate și unde stă. */
export async function staffActivity(guild: Guild, settings: StaffRanksSettings, now = new Date()): Promise<{ period: string; rows: StaffActivityRow[] }> {
  const days = previousWeekDays(statsDay(now.getTime()));
  const members = await staffMembers(guild, settings);
  const stats = await weekStatsFor(guild.id, members.map((item) => item.member.id), days);
  // Detaliile sunt în plus: dacă pică, pagina arată tot ce arăta și înainte.
  const details = await staffDetailsFor(guild, members.map((item) => item.member), now).catch((err: unknown) => {
    logger.warn({ err, guildId: guild.id }, "Staff activity details failed");
    return new Map<string, StaffDetails>();
  });
  const rows = members.map(({ member, rankIndex }) => {
    const week = stats.get(member.id) ?? { messages: 0, voiceMinutes: 0, actions: 0 };
    return {
      userId: member.id, name: member.displayName, avatarUrl: member.displayAvatarURL({ size: 64 }),
      rankId: settings.ranks[rankIndex]!.id, rankIndex, stats: week,
      standing: standingFor(settings.ranks, rankIndex, week, settings.mode),
      details: details.get(member.id) ?? null,
    };
  }).sort((a, b) => b.rankIndex - a.rankIndex || b.stats.messages - a.stats.messages);
  return { period: periodKey(days), rows };
}

async function proposalMessage(guild: Guild, settings: StaffRanksSettings, proposal: StaffProposal) {
  const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } = await import("discord.js");
  const from = settings.ranks.find((rank) => rank.id === proposal.fromRank);
  const to = proposal.toRank ? settings.ranks.find((rank) => rank.id === proposal.toRank) : null;
  const member = guild.members.cache.get(proposal.userId);
  const name = member?.displayName ?? proposal.userId;
  const title = proposal.kind === "promote"
    ? `⬆️ ${name} poate urca la ${to?.name ?? "gradul următor"}`
    : to ? `⬇️ ${name} ar coborî la ${to.name}` : `⬇️ ${name} ar ieși din staff`;
  const embed = new EmbedBuilder()
    .setTitle(title)
    .setColor(proposal.kind === "promote" ? 0x2f8f5b : 0x8f2d3d)
    .setDescription([
      `<@${proposal.userId}> · acum: **${from?.name ?? proposal.fromRank}**`,
      "",
      proposal.reason,
    ].join("\n"))
    .setFooter({ text: `Săptămâna ${periodLabel(proposal.period)} · se schimbă doar dacă aprobi` })
    .setTimestamp(proposal.createdAt);
  if (member) embed.setThumbnail(member.displayAvatarURL({ size: 128 }));
  const row = new ActionRowBuilder<InstanceType<typeof ButtonBuilder>>().addComponents(
    new ButtonBuilder().setCustomId(`staffrank_approve_${proposal.id}`).setLabel(proposal.kind === "promote" ? "Aprobă urcarea" : "Aprobă coborârea").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`staffrank_reject_${proposal.id}`).setLabel(proposal.kind === "promote" ? "Nu primește grad" : "Își păstrează gradul").setStyle(ButtonStyle.Danger),
  );
  return { embeds: [embed], components: [row], allowedMentions: { parse: [] as [] } };
}

/**
 * Verificarea săptămânii: propunerile noi înlocuiesc propunerile încă
 * nedecise pentru aceeași săptămână, apoi pleacă în canalul staffului.
 */
export async function runWeeklyStaffCheck(guild: Guild, options: { now?: Date; settings?: StaffRanksSettings } = {}): Promise<StaffProposal[]> {
  const now = options.now ?? new Date();
  const settings = options.settings ?? (await getConfig(guild.id)).staffRanks;
  if (!settings.enabled || !settings.ranks.length) return [];
  await ensureStaffRanksTable();
  const days = previousWeekDays(statsDay(now.getTime()));
  const period = periodKey(days);
  const members = await staffMembers(guild, settings);
  const stats = await weekStatsFor(guild.id, members.map((item) => item.member.id), days);
  const drafts = proposeChanges(settings, members.map(({ member, rankIndex }) => ({
    userId: member.id, rankIndex, stats: stats.get(member.id) ?? { messages: 0, voiceMinutes: 0, actions: 0 },
  })));

  await pool.query("UPDATE staff_rank_proposals SET status = 'expired' WHERE guild_id = $1 AND status = 'pending' AND period <> $2", [guild.id, period]);
  await pool.query("DELETE FROM staff_rank_proposals WHERE guild_id = $1 AND status = 'pending' AND period = $2", [guild.id, period]);
  const saved: StaffProposal[] = [];
  for (const draft of drafts) {
    const row = await pool.query<ProposalRow>(
      `INSERT INTO staff_rank_proposals (guild_id, user_id, kind, from_rank, to_rank, period, stats, reason)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [guild.id, draft.userId, draft.kind, draft.fromRank, draft.toRank, period, JSON.stringify(draft.stats), draft.reason],
    );
    saved.push(fromRow(row.rows[0]!));
  }

  if (settings.reportChannelId) {
    const channel = guild.channels.cache.get(settings.reportChannelId) ?? await guild.channels.fetch(settings.reportChannelId).catch(() => null);
    if (channel?.isTextBased() && "send" in channel) {
      if (!saved.length) {
        await channel.send({ content: `📋 Verificarea staffului pentru ${periodLabel(period)}: toți își păstrează gradul, nimeni nu urcă săptămâna asta.` }).catch(() => undefined);
      }
      for (const proposal of saved) {
        await channel.send(await proposalMessage(guild, settings, proposal))
          .catch((error: unknown) => logger.warn({ error, guildId: guild.id }, "Staff rank proposal could not be sent"));
      }
    }
  }
  await moderationStore.writeAudit({
    guildId: guild.id, actorId: guild.client.user?.id ?? "bot", eventType: "staff_ranks.checked", targetType: "guild", targetId: guild.id,
    detail: { period, proposals: saved.length, staff: members.length },
  }).catch(() => undefined);
  return saved;
}

function canTouch(guild: Guild, roleId: string): boolean {
  const role = guild.roles.cache.get(roleId);
  const me = guild.members.me;
  if (!role || !me || role.managed || role.id === guild.id) return false;
  if (!me.permissions.has("ManageRoles")) return false;
  return me.roles.highest.comparePositionTo(role) > 0;
}

export class StaffRankError extends Error {}

/** Aprobă sau respinge o propunere. La aprobare, schimbă rolurile. */
export async function decideStaffProposal(guild: Guild, proposalId: string, approve: boolean, actorId: string): Promise<StaffProposal> {
  await ensureStaffRanksTable();
  const settings = (await getConfig(guild.id)).staffRanks;
  const current = (await pool.query<ProposalRow>("SELECT * FROM staff_rank_proposals WHERE guild_id = $1 AND id = $2", [guild.id, proposalId])).rows[0];
  if (!current) throw new StaffRankError("Propunerea nu mai există.");
  if (current.status !== "pending") throw new StaffRankError("Propunerea a fost deja decisă.");
  const proposal = fromRow(current);

  let note: string | null = null;
  if (approve) {
    const member = await guild.members.fetch(proposal.userId).catch(() => null);
    if (!member) throw new StaffRankError("Membrul nu mai e pe server.");
    const { add, remove } = roleChanges(settings.ranks, proposal.fromRank, proposal.toRank);
    for (const roleId of [add, remove].filter((id): id is string => Boolean(id))) {
      if (!canTouch(guild, roleId)) throw new StaffRankError("Botul nu poate schimba rolul: trebuie să fie sub rolul botului, iar botul are nevoie de „Gestionează rolurile”.");
    }
    const reason = `Grad staff aprobat de ${actorId}`;
    if (add) await member.roles.add(add, reason);
    if (remove) await member.roles.remove(remove, reason);
  } else {
    note = "respinsă";
  }

  // Doar dacă e încă nedecisă: două apăsări deodată nu schimbă de două ori.
  const updated = await pool.query<ProposalRow>(
    `UPDATE staff_rank_proposals SET status = $3, decided_by = $4, decided_at = now(), note = $5
     WHERE guild_id = $1 AND id = $2 AND status = 'pending' RETURNING *`,
    [guild.id, proposalId, approve ? "approved" : "rejected", actorId, note],
  );
  if (!updated.rows[0]) throw new StaffRankError("Propunerea a fost deja decisă.");
  await moderationStore.writeAudit({
    guildId: guild.id, actorId, eventType: approve ? "staff_ranks.approved" : "staff_ranks.rejected", targetType: "user", targetId: proposal.userId,
    detail: { kind: proposal.kind, from: proposal.fromRank, to: proposal.toRank, period: proposal.period, stats: statsText(proposal.stats) },
  }).catch(() => undefined);
  if (approve) await announceRankChange(guild, settings, proposal).catch((error) => logger.warn({ error, guildId: guild.id }, "Staff rank announcement failed"));
  return fromRow(updated.rows[0]);
}

/**
 * „Aprobă urcarea” din „Cine poate urca”: face propunerea pe loc (sau o ia pe cea
 * existentă) și o aprobă. Cerințele se verifică din nou aici, nu se ia de bun ce arată pagina.
 */
export async function promoteStaffMember(guild: Guild, userId: string, fromRank: string, actorId: string, now = new Date()): Promise<StaffProposal> {
  await ensureStaffRanksTable();
  const settings = (await getConfig(guild.id)).staffRanks;
  const days = previousWeekDays(statsDay(now.getTime()));
  const period = periodKey(days);
  const found = (await staffMembers(guild, settings)).find((item) => item.member.id === userId);
  if (!found) throw new StaffRankError("Membrul nu mai are un grad din scară.");
  // Pagina veche rămasă deschisă nu urcă omul de două ori.
  if (settings.ranks[found.rankIndex]?.id !== fromRank) throw new StaffRankError("Gradul lui s-a schimbat între timp. Reîncarcă pagina.");
  const already = await pool.query(
    "SELECT 1 FROM staff_rank_proposals WHERE guild_id = $1 AND user_id = $2 AND kind = 'promote' AND status = 'approved' AND period = $3 LIMIT 1",
    [guild.id, userId, period],
  );
  if (already.rows.length) throw new StaffRankError("A urcat deja o dată pentru săptămâna asta.");
  const stats = (await weekStatsFor(guild.id, [userId], days)).get(userId)!;
  const draft = proposeChanges(settings, [{ userId, rankIndex: found.rankIndex, stats }])[0];
  if (draft?.kind !== "promote") throw new StaffRankError("Nu mai îndeplinește cerințele de urcare.");

  const pending = (await pool.query<{ id: string }>(
    `SELECT id FROM staff_rank_proposals WHERE guild_id = $1 AND user_id = $2 AND kind = 'promote' AND status = 'pending'
       AND period = $3 AND from_rank = $4 AND to_rank = $5 LIMIT 1`,
    [guild.id, userId, period, draft.fromRank, draft.toRank],
  )).rows[0];
  const id = pending?.id ?? (await pool.query<{ id: string }>(
    `INSERT INTO staff_rank_proposals (guild_id, user_id, kind, from_rank, to_rank, period, stats, reason)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [guild.id, userId, draft.kind, draft.fromRank, draft.toRank, period, JSON.stringify(draft.stats), draft.reason],
  )).rows[0]!.id;
  let decided: StaffProposal;
  try {
    decided = await decideStaffProposal(guild, String(id), true, actorId);
  } catch (error) {
    // N-a mers (de ex. rolul e peste bot): nu lăsăm în urmă o propunere făcută doar pentru apăsarea asta.
    if (!pending) await pool.query("DELETE FROM staff_rank_proposals WHERE guild_id = $1 AND id = $2 AND status = 'pending'", [guild.id, id]).catch(() => undefined);
    throw error;
  }
  // Propunerile vechi despre același om pornesc de la gradul dinainte: nu mai sunt valabile.
  await pool.query("UPDATE staff_rank_proposals SET status = 'expired' WHERE guild_id = $1 AND user_id = $2 AND status = 'pending'", [guild.id, userId])
    .catch((error: unknown) => logger.warn({ error, guildId: guild.id }, "Old staff proposals could not be expired"));
  return decided;
}

/** Textul anunțului, cu {membru}, {grad}, {gradVechi} înlocuite. */
export function rankAnnouncementText(settings: Pick<StaffRanksSettings, "ranks" | "promoteMessage" | "demoteMessage">, proposal: Pick<StaffProposal, "userId" | "kind" | "fromRank" | "toRank">) {
  const name = (id: string | null) => (id ? settings.ranks.find((rank) => rank.id === id)?.name ?? id : "membru (fără grad de staff)");
  const template = (proposal.kind === "promote" ? settings.promoteMessage : settings.demoteMessage)?.trim();
  if (!template) return null;
  return template
    .replaceAll("{membru}", `<@${proposal.userId}>`)
    .replaceAll("{gradVechi}", name(proposal.fromRank))
    .replaceAll("{grad}", name(proposal.toRank))
    .slice(0, 2000);
}

async function announceRankChange(guild: Guild, settings: StaffRanksSettings, proposal: StaffProposal) {
  if (!settings.announceChannelId) return;
  const text = rankAnnouncementText(settings, proposal);
  if (!text) return;
  const channel = guild.channels.cache.get(settings.announceChannelId) ?? await guild.channels.fetch(settings.announceChannelId).catch(() => null);
  if (!channel?.isTextBased() || !("send" in channel)) return;
  const card = settings.announceImage === false ? null : await rankCardFor(guild, settings, proposal)
    .catch((error: unknown) => { logger.warn({ error, guildId: guild.id }, "Staff rank card failed"); return null; });
  await channel.send({
    content: text, allowedMentions: { users: [proposal.userId] },
    ...(card ? { files: [{ attachment: card, name: "grad.gif" }] } : {}),
  });
}

/** O poză mică de pe Discord (avatar, siglă); null dacă nu vine repede. */
export async function smallImage(url: string | null | undefined): Promise<Buffer | null> {
  if (!url) return null;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(5_000) });
    if (!response.ok) return null;
    const buffer = Buffer.from(await response.arrayBuffer());
    return buffer.length && buffer.length <= 4_000_000 ? buffer : null;
  } catch {
    return null;
  }
}

async function rankCardFor(guild: Guild, settings: StaffRanksSettings, proposal: StaffProposal): Promise<Buffer | null> {
  const member = guild.members.cache.get(proposal.userId);
  if (!member) return null;
  const { renderRankCard } = await import("./announcements");
  const name = (id: string | null) => (id ? settings.ranks.find((rank) => rank.id === id)?.name ?? id : "Membru");
  const [avatar, icon] = await Promise.all([
    smallImage(member.displayAvatarURL({ extension: "png", forceStatic: true, size: 256 })),
    smallImage(guild.iconURL({ extension: "png", forceStatic: true, size: 128 })),
  ]);
  return renderRankCard({
    kind: proposal.kind, name: member.displayName, username: member.user.username,
    from: name(proposal.fromRank), to: name(proposal.toRank), avatar, icon,
  }, guild.id);
}

/** Butoanele din canalul staffului. Doar cine poate administra serverul decide. */
export async function handleStaffRankButton(interaction: ButtonInteraction): Promise<boolean> {
  const match = interaction.customId.match(/^staffrank_(approve|reject)_(\d+)$/);
  if (!match) return false;
  const { MessageFlags, PermissionFlagsBits } = await import("discord.js");
  if (!interaction.guild) return true;
  const perms = interaction.memberPermissions;
  if (!perms?.has(PermissionFlagsBits.ManageGuild) && !perms?.has(PermissionFlagsBits.Administrator)) {
    await interaction.reply({ content: "🛡️ Doar cine administrează serverul poate schimba gradele staffului.", flags: MessageFlags.Ephemeral });
    return true;
  }
  const approve = match[1] === "approve";
  await interaction.deferUpdate();
  try {
    const decided = await decideStaffProposal(interaction.guild, match[2]!, approve, interaction.user.id);
    const settings = (await getConfig(interaction.guild.id)).staffRanks;
    const to = decided.toRank ? settings.ranks.find((rank) => rank.id === decided.toRank)?.name : null;
    const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = await import("discord.js");
    const label = approve
      ? decided.kind === "promote" ? `✅ A urcat la ${to ?? "gradul următor"}` : to ? `✅ A coborât la ${to}` : "✅ A ieșit din staff"
      : decided.kind === "promote" ? "✖️ Nu primește grad" : "✖️ Își păstrează gradul";
    await interaction.message.edit({
      components: [new ActionRowBuilder<InstanceType<typeof ButtonBuilder>>().addComponents(
        new ButtonBuilder().setCustomId(`staffrank_done_${decided.id}`).setLabel(`${label} · de ${interaction.member && "displayName" in interaction.member ? interaction.member.displayName : interaction.user.username}`)
          .setStyle(approve ? ButtonStyle.Success : ButtonStyle.Secondary).setDisabled(true),
      )],
    });
  } catch (error) {
    const message = error instanceof StaffRankError ? error.message : "Nu am putut aplica decizia. Încearcă din nou.";
    if (!(error instanceof StaffRankError)) logger.error({ error, guildId: interaction.guildId }, "Staff rank decision failed");
    await interaction.followUp({ content: `❌ ${message}`, flags: MessageFlags.Ephemeral }).catch(() => undefined);
  }
  return true;
}

/* Verificarea de luni, din oră în oră. */
const timers = new Map<string, ReturnType<typeof setInterval>>();
const STATE_KEY = (guildId: string) => `staff_ranks_period:${guildId}`;

export async function weeklyTick(guild: Guild, now = new Date()): Promise<boolean> {
  if (!isWeeklyCheckTime(now)) return false;
  const settings = (await getConfig(guild.id).catch(() => null))?.staffRanks;
  if (!settings?.enabled || !settings.ranks.length) return false;
  const period = periodKey(previousWeekDays(statsDay(now.getTime())));
  await ensureBotStateTable();
  const done = (await pool.query<{ value: string }>("SELECT value FROM bot_state WHERE key = $1", [STATE_KEY(guild.id)])).rows[0]?.value;
  if (done === period) return false;
  await pool.query(
    `INSERT INTO bot_state (key, value, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [STATE_KEY(guild.id), period],
  );
  await runWeeklyStaffCheck(guild, { now, settings });
  return true;
}

export function startStaffRanksTimer(guild: Guild): void {
  stopStaffRanksTimer(guild.id);
  const timer = setInterval(() => {
    void weeklyTick(guild).catch((error: unknown) => logger.warn({ error, guildId: guild.id }, "Weekly staff check failed"));
  }, 60 * 60 * 1_000);
  timer.unref?.();
  timers.set(guild.id, timer);
  void weeklyTick(guild).catch(() => undefined);
}

export function stopStaffRanksTimer(guildId: string): void {
  const timer = timers.get(guildId);
  if (timer) clearInterval(timer);
  timers.delete(guildId);
}
