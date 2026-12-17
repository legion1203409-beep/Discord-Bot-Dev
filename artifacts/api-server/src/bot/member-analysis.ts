/**
 * `/analiza` — tot ce știe botul despre un membru, într-un singur mesaj:
 * contul, de când e pe server, activitatea (mesaje, voice, XP), invitațiile,
 * tichetele și sancțiunile (avertismente, timeout, kick, ban). E pentru staff,
 * mai ales când se uită peste un ticket.
 */
import {
  EmbedBuilder, MessageFlags, PermissionFlagsBits,
  type ChatInputCommandInteraction, type Guild, type GuildMember,
} from "discord.js";
import { pool } from "@workspace/db";
import { logger } from "../lib/logger";
import { moderationStore } from "../moderation/store";
import type { ModerationCase } from "../moderation/store";
import { getChatActivity } from "../moderation/member-profile";
import type { ChatActivity } from "../moderation/member-profile-core";
import { getActivityMonthlyPlace, getActivityRank } from "./activity-ranks";
import { ACTIVITY_MAX_LEVEL, getActivityLevelProgress, getUtcActivityPeriods } from "./activity-ranks-core";
import { dailyStreaksFor, loadDailyXpConfig } from "./daily-xp";
import { ensureSupportTicketTables } from "./support-tickets";
import { getRecruitmentVerifiedCount } from "./invite-recruitment";
import { RISK_META, sanctionRisk, summarizeSanctions, type RiskLevel, type SanctionSummary } from "./staff-copilot";
import { getTicketConfig } from "./ticket-config";

const DAY_MS = 86_400_000;
const NEW_ACCOUNT_DAYS = 30;
const MAX_ROLES_SHOWN = 12;

export const fmt = (value: number) => value.toLocaleString("ro-RO");

/** Pluralul românesc cu „de”: o zi, 5 zile, 23 de zile; `article` pentru masculin („un ticket”). */
export function plural(count: number, one: string, few: string, article: "o" | "un" = "o"): string {
  const rest = Math.abs(count) % 100;
  if (count === 1) return `${article} ${one}`;
  if (rest >= 20 || rest === 0) return `${fmt(count)} de ${few}`;
  return `${fmt(count)} ${few}`;
}

/** „2026-12-14” → „14 dec.” */
export function dayText(day: string | null): string {
  if (!day) return "—";
  const date = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return new Intl.DateTimeFormat("ro-RO", { day: "numeric", month: "short", timeZone: "UTC" }).format(date);
}

const SANCTION_WORDS: Record<string, [string, string]> = {
  warn: ["avertisment", "avertismente"],
  mute: ["timeout", "timeout-uri"],
  kick: ["kick", "kick-uri"],
  ban: ["ban", "banuri"],
};

/** „1 avertisment · 2 timeout-uri” */
export function sanctionCountsText(counts: Record<string, number>): string {
  return Object.entries(counts)
    .filter(([, count]) => count > 0)
    .map(([type, count]) => {
      const words = SANCTION_WORDS[type];
      return words ? `${fmt(count)} ${count === 1 ? words[0] : words[1]}` : `${fmt(count)} ${type}`;
    })
    .join(" · ");
}

export function daysBetween(from: Date | null, now: Date): number | null {
  if (!from) return null;
  const days = Math.floor((now.getTime() - from.getTime()) / DAY_MS);
  return Number.isFinite(days) ? Math.max(0, days) : null;
}

/** Ziua și ora, așa cum le arată Discord fiecăruia în fusul lui. */
export function stamp(date: Date | null, style: "D" | "R" | "f" = "D"): string {
  return date ? `<t:${Math.floor(date.getTime() / 1_000)}:${style}>` : "—";
}

export function voiceText(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  if (total < 60) return `${total} min`;
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (hours >= 10 || rest === 0) return `${fmt(hours)} h`;
  return `${hours} h ${rest} min`;
}

export type MemberAnalysisInput = {
  subject: { id: string; name: string; username: string; avatarUrl: string | null; createdAt: Date };
  member: {
    inGuild: boolean;
    joinedAt: Date | null;
    /** Prima intrare reținută de bot: arată dacă a mai fost pe server. */
    firstJoinAt: Date | null;
    boostingSince: Date | null;
    roles: Array<{ id: string; name: string; position: number }>;
  };
  activity: { level: number; totalXp: number; monthlyXp: number; monthlyPlace: number | null };
  chat: ChatActivity;
  daily: { streak: number; bestStreak: number };
  invites: number;
  tickets: { open: number; closed: number; lastAt: Date | null; lastLabel: string | null };
  sanctions: SanctionSummary;
  cases: { open: number; appeals: number };
  now: Date;
};

/** Semnalele care merită spuse din prima, înainte de cifre. */
export function analysisFlags(input: MemberAnalysisInput): string[] {
  const flags: string[] = [];
  const accountDays = daysBetween(input.subject.createdAt, input.now);
  const memberDays = daysBetween(input.member.joinedAt, input.now);
  if (!input.member.inGuild) flags.push("⛔ Nu mai e pe server");
  if (accountDays !== null && accountDays < NEW_ACCOUNT_DAYS) flags.push(`🆕 Cont nou, de ${plural(accountDays, "zi", "zile")}`);
  if (input.member.inGuild && memberDays !== null && memberDays < 7) flags.push("🚪 A intrat pe server săptămâna asta");
  if (input.member.firstJoinAt && input.member.joinedAt && input.member.firstJoinAt.getTime() < input.member.joinedAt.getTime() - DAY_MS) {
    flags.push("🔁 A mai fost pe server și a revenit");
  }
  if (input.sanctions.hard > 0) flags.push("⚠️ Are kick sau ban în istoric");
  else if (input.sanctions.recent > 0) flags.push(`⚠️ ${plural(input.sanctions.recent, "sancțiune recentă", "sancțiuni recente")}`);
  if (input.cases.open > 0) flags.push(`📂 ${plural(input.cases.open, "cauză deschisă", "cauze deschise")}`);
  if (input.member.inGuild && input.chat.messages === 0 && input.chat.voiceMinutes === 0) flags.push("💤 Nicio activitate numărată");
  if (input.member.boostingSince) flags.push("💜 Susține serverul cu boost");
  if (input.tickets.open > 0) flags.push(`🎫 ${plural(input.tickets.open, "ticket deschis", "tichete deschise", "un")}`);
  return flags;
}

export function analysisRisk(input: MemberAnalysisInput): { level: RiskLevel; why: string } {
  const history = sanctionRisk(input.sanctions);
  if (history.level !== "scazut") return { level: history.level, why: history.why ?? "istoricul de sancțiuni" };
  const accountDays = daysBetween(input.subject.createdAt, input.now);
  if (accountDays !== null && accountDays < NEW_ACCOUNT_DAYS) return { level: "mediu", why: `contul are doar ${plural(accountDays, "zi", "zile")}` };
  return { level: "scazut", why: "fără sancțiuni și fără semnale" };
}

function roleLine(roles: MemberAnalysisInput["member"]["roles"], guildId: string): string {
  const named = roles.filter((role) => role.id !== guildId).sort((a, b) => b.position - a.position);
  if (!named.length) return "Niciun rol";
  const shown = named.slice(0, MAX_ROLES_SHOWN).map((role) => `<@&${role.id}>`).join(" ");
  return named.length > MAX_ROLES_SHOWN ? `${shown} +${named.length - MAX_ROLES_SHOWN}` : shown;
}

/** Rândurile cu ultimele sancțiuni, cu tipul scris pe românește. */
export function sanctionLineText(line: string): string {
  return line.replace(/\*\*([a-z]+)\*\*/i, (whole, type: string) => {
    const words = SANCTION_WORDS[type.toLowerCase()];
    return words ? `**${words[0]}**` : whole;
  });
}

export function buildMemberAnalysisEmbed(input: MemberAnalysisInput, guildId: string): EmbedBuilder {
  const { subject, member, activity, chat, daily, sanctions, tickets, now } = input;
  const risk = analysisRisk(input);
  const flags = analysisFlags(input);
  const memberDays = daysBetween(member.joinedAt, now);
  const progress = getActivityLevelProgress(activity.totalXp);

  const embed = new EmbedBuilder()
    .setTitle(`🔎 Analiză · ${subject.name}`)
    .setColor(RISK_META[risk.level].color)
    .setDescription([
      `<@${subject.id}> · \`${subject.id}\``,
      flags.length ? flags.map((flag) => `> ${flag}`).join("\n") : "> ✅ Nimic de semnalat",
    ].join("\n"))
    .addFields(
      {
        name: "👤 Contul",
        value: [
          `Creat ${stamp(subject.createdAt)} (${plural(daysBetween(subject.createdAt, now) ?? 0, "zi", "zile")})`,
          subject.username ? `Nume de cont: \`${subject.username}\`` : null,
        ].filter(Boolean).join("\n"),
        inline: true,
      },
      {
        name: "🏰 Pe server",
        value: member.inGuild
          ? [
            `Intrat ${stamp(member.joinedAt)}`,
            memberDays !== null ? `De ${plural(memberDays, "zi", "zile")}` : null,
            member.boostingSince ? `Boost din ${stamp(member.boostingSince)}` : null,
          ].filter(Boolean).join("\n")
          : "Nu mai e pe server.",
        inline: true,
      },
      {
        name: "📊 Activitate",
        value: [
          `Nivel **${activity.level}**${activity.level >= ACTIVITY_MAX_LEVEL ? " (maxim)" : ` · încă ${fmt(Math.max(0, progress.requiredXp - progress.progressXp))} XP`}`,
          `XP total: **${fmt(activity.totalXp)}**`,
          `Luna asta: ${fmt(activity.monthlyXp)} XP${activity.monthlyPlace ? ` · locul **#${activity.monthlyPlace}**` : ""}`,
          `Zile active: ${fmt(chat.activeDays)}${chat.since ? ` (numărate din ${dayText(chat.since)})` : ""}`,
        ].join("\n"),
        inline: false,
      },
      {
        name: "💬 Mesaje",
        value: [
          `Total: **${fmt(chat.messages)}**${chat.messageRank ? ` · locul **#${chat.messageRank}**` : ""}`,
          `Ultimele 7 zile: ${fmt(chat.messages7)} · azi: ${fmt(chat.messagesToday)}`,
          chat.bestDay ? `Cea mai bună zi: ${fmt(chat.bestDay.messages)} pe ${dayText(chat.bestDay.day)}` : null,
        ].filter(Boolean).join("\n"),
        inline: true,
      },
      {
        name: "🎧 Pe voice",
        value: [
          `Total: **${voiceText(chat.voiceMinutes)}**${chat.voiceRank ? ` · locul **#${chat.voiceRank}**` : ""}`,
          `Ultimele 7 zile: ${voiceText(chat.voice7)} · azi: ${voiceText(chat.voiceToday)}`,
        ].join("\n"),
        inline: true,
      },
      {
        name: "🔥 Zilnic și invitații",
        value: [
          `Zile la rând: **${fmt(daily.streak)}** · record: ${fmt(daily.bestStreak)}`,
          `Membri aduși și verificați: **${fmt(input.invites)}**`,
        ].join("\n"),
        inline: false,
      },
      {
        name: `⚖️ Sancțiuni · ${sanctions.total}`,
        value: sanctions.total
          ? [
            sanctionCountsText(sanctions.counts),
            `În ultimele 30 de zile: ${sanctions.recent}`,
            input.cases.appeals ? `Contestații: ${input.cases.appeals}` : null,
            ...sanctions.lines.map(sanctionLineText),
          ].filter(Boolean).join("\n").slice(0, 1_024)
          : "Niciuna. Fără avertismente, timeout, kick sau ban.",
        inline: false,
      },
      {
        name: "🎫 Tichete",
        value: tickets.open + tickets.closed
          ? [
            `Deschise acum: **${tickets.open}** · închise: ${tickets.closed}`,
            tickets.lastAt ? `Ultimul: ${stamp(tickets.lastAt)}${tickets.lastLabel ? ` · ${tickets.lastLabel}` : ""}` : null,
          ].filter(Boolean).join("\n")
          : "Niciun ticket deschis până acum.",
        inline: false,
      },
      {
        name: "🎭 Roluri",
        value: member.inGuild ? roleLine(member.roles, guildId).slice(0, 1_024) : "—",
        inline: false,
      },
    )
    .setFooter({ text: `Risc ${RISK_META[risk.level].label} · ${risk.why}` })
    .setTimestamp(now);
  if (subject.avatarUrl) embed.setThumbnail(subject.avatarUrl);
  return embed;
}

/** Câte tichete a deschis membrul și când a fost ultimul. */
export async function ticketHistory(guildId: string, userId: string): Promise<MemberAnalysisInput["tickets"]> {
  const empty = { open: 0, closed: 0, lastAt: null, lastLabel: null };
  try {
    await ensureSupportTicketTables();
    const rows = await pool.query<{ status: string; opened_at: Date; category_label: string }>(
      `SELECT status, opened_at, category_label FROM support_tickets
       WHERE guild_id = $1 AND opener_id = $2 ORDER BY opened_at DESC LIMIT 200`,
      [guildId, userId],
    );
    const open = rows.rows.filter((row) => row.status === "open").length;
    const last = rows.rows[0];
    return { open, closed: rows.rows.length - open, lastAt: last?.opened_at ?? null, lastLabel: last?.category_label ?? null };
  } catch (error) {
    logger.warn({ error, guildId }, "Member analysis could not read the ticket history");
    return empty;
  }
}

/** Are rolul de staff al tichetelor? (aceeași verificare ca la butoanele din ticket) */
function hasStaffReviewRole(member: GuildMember | null, roleId: string): boolean {
  if (!member) return false;
  const roles = member.roles as { cache?: { has(id: string): boolean } } | string[];
  if (Array.isArray(roles)) return roles.includes(roleId);
  return Boolean(roles.cache?.has(roleId));
}

/** Analiza gata de trimis, pentru comanda /analiza și pentru butonul din ticket. */
export async function memberAnalysisEmbedFor(guild: Guild, userId: string, now = new Date()): Promise<EmbedBuilder | null> {
  const target = await guild.client.users.fetch(userId).catch(() => null);
  if (!target || target.bot) return null;
  const member = await guild.members.fetch(userId).catch(() => null);
  const dailyConfig = await loadDailyXpConfig(guild.id);
  const [rank, month, chat, invites, tickets, cases, firstJoinAt, streaks] = await Promise.all([
    getActivityRank(guild.id, userId),
    getActivityMonthlyPlace(guild.id, userId, getUtcActivityPeriods(now).monthKey),
    getChatActivity(guild.id, userId, now.getTime()),
    getRecruitmentVerifiedCount(guild.id, userId).catch(() => 0),
    ticketHistory(guild.id, userId),
    moderationStore.listCases(guild.id, { userId, limit: 100, offset: 0 }).catch(() => [] as ModerationCase[]),
    moderationStore.getMemberJoinAt(guild.id, userId).catch(() => null),
    dailyStreaksFor(guild.id, [userId], dailyConfig, now).catch(() => new Map()),
  ]);
  const input: MemberAnalysisInput = {
    subject: {
      id: userId,
      name: member?.displayName ?? target.globalName ?? target.username,
      username: target.username,
      avatarUrl: member?.displayAvatarURL({ size: 128 }) ?? target.displayAvatarURL({ size: 128 }),
      createdAt: target.createdAt,
    },
    member: {
      inGuild: Boolean(member),
      joinedAt: member?.joinedAt ?? null,
      firstJoinAt,
      boostingSince: member?.premiumSince ?? null,
      roles: [...(member?.roles.cache.values() ?? [])].map((role) => ({ id: role.id, name: role.name, position: role.position })),
    },
    activity: { level: getActivityLevelProgress(rank.totalXp).level, totalXp: rank.totalXp, monthlyXp: month.monthlyXp, monthlyPlace: month.place },
    chat,
    daily: { streak: streaks.get(userId)?.streak ?? 0, bestStreak: streaks.get(userId)?.bestStreak ?? 0 },
    invites,
    tickets,
    sanctions: summarizeSanctions(cases, now),
    cases: {
      open: cases.filter((item) => item.status === "open").length,
      appeals: cases.filter((item) => item.appealStatus).length,
    },
    now,
  };
  return buildMemberAnalysisEmbed(input, guild.id);
}

/** Cine poate cere o analiză: staffului tichetelor sau cine moderează serverul. */
export function canAnalyzeMembers(member: GuildMember | null, permissions: { has(flag: bigint): boolean } | null, guildId: string | null): boolean {
  if (permissions?.has(PermissionFlagsBits.ModerateMembers) || permissions?.has(PermissionFlagsBits.Administrator)) return true;
  return hasStaffReviewRole(member, getTicketConfig(guildId ?? undefined).staffReviewRoleId);
}

export async function handleMemberAnalysisCommand(interaction: ChatInputCommandInteraction): Promise<boolean> {
  if (interaction.commandName !== "analiza") return false;
  if (!interaction.inGuild() || !interaction.guild) {
    await interaction.reply({ content: "Comanda merge doar pe server.", flags: MessageFlags.Ephemeral });
    return true;
  }
  const guild = interaction.guild;
  if (!canAnalyzeMembers(interaction.member as GuildMember | null, interaction.memberPermissions, guild.id)) {
    await interaction.reply({ content: "🛡️ Analiza membrilor e doar pentru staff.", flags: MessageFlags.Ephemeral });
    return true;
  }

  const target = interaction.options.getUser("membru") ?? interaction.user;
  if (target.bot) {
    await interaction.reply({ content: "🤖 Boții nu au ce să fie analizați.", flags: MessageFlags.Ephemeral });
    return true;
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    const embed = await memberAnalysisEmbedFor(guild, target.id);
    if (!embed) {
      await interaction.editReply("❌ Nu am găsit contul acestui membru.");
      return true;
    }
    await interaction.editReply({ embeds: [embed], allowedMentions: { parse: [] } });
    await moderationStore.writeAudit({
      guildId: guild.id, actorId: interaction.user.id, eventType: "member.analyzed", targetType: "user", targetId: target.id,
      detail: { source: "command" },
    }).catch(() => undefined);
  } catch (error) {
    logger.error({ error, guildId: guild.id, userId: target.id }, "Member analysis failed");
    await interaction.editReply("❌ Nu am putut face analiza. Încearcă din nou peste un minut.").catch(() => undefined);
  }
  return true;
}
