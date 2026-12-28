/**
 * 🚨 „Raportează”: click dreapta pe un mesaj → Aplicații → Raportează. Staff-ul
 * primește mesajul, autorul și ultimele lui sancțiuni, cu butoane de Warn, Mute,
 * Șterge și Ignoră. Cine a raportat se vede doar pe canalul staff-ului.
 */
import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags, ModalBuilder, PermissionFlagsBits, TextInputBuilder, TextInputStyle,
  type ButtonInteraction, type Guild, type GuildMember, type MessageContextMenuCommandInteraction, type ModalSubmitInteraction,
} from "discord.js";
import { pool } from "@workspace/db";
import { logger } from "../lib/logger";
import { moderationStore } from "../moderation/store";
import { getConfigCached } from "./config-cache";
import { ensureBotStateTable } from "./db";
import { canAnalyzeMembers, sanctionCountsText, sanctionLineText } from "./member-analysis";
import { quoteBlock } from "./moderation/automod-embed";
import { moderationCommandErrorText } from "./moderation/commands";
import { executeModerationAction } from "./moderation/engine";
import { summarizeSanctions } from "./staff-copilot";

export const REPORT_COMMAND = "Raportează";
const DRAFT_MS = 15 * 60_000;
const LIMIT = { count: 5, windowMs: 10 * 60_000 };
const KEEP_DAYS = 30;

type Snapshot = { messageId: string; channelId: string; url: string; authorId: string; content: string; files: Array<{ name: string; url: string; image: boolean }> };
type Report = Omit<Snapshot, "files"> & {
  status: "open" | "busy" | "done"; deleted: boolean; reporters: Array<{ id: string; reason: string }>; alert: { channelId: string; messageId: string } | null;
};

/* ------------------------------------------------------------------ */
/* Ce se ține minte                                                     */
/* ------------------------------------------------------------------ */

const keyOf = (guildId: string, messageId: string) => `msgreport:${guildId}:${messageId}`;

export async function loadReport(guildId: string, messageId: string): Promise<Report | null> {
  const { rows } = await pool.query<{ value: string }>("SELECT value FROM bot_state WHERE key = $1", [keyOf(guildId, messageId)]);
  return rows[0] ? JSON.parse(rows[0].value) as Report : null;
}

/** true doar pentru primul raport al mesajului. */
async function createReport(guildId: string, report: Report): Promise<boolean> {
  await ensureBotStateTable();
  await pool.query("DELETE FROM bot_state WHERE key LIKE 'msgreport:%' AND updated_at < now() - make_interval(days => $1)", [KEEP_DAYS]);
  const { rowCount } = await pool.query("INSERT INTO bot_state (key, value, updated_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO NOTHING", [keyOf(guildId, report.messageId), JSON.stringify(report)]);
  return Boolean(rowCount);
}

/** Schimbă raportul doar dacă e încă în starea așteptată, ca doi oameni din staff să nu dea două sancțiuni. */
async function patchReport(guildId: string, messageId: string, patch: Partial<Report>, from?: Report["status"]): Promise<boolean> {
  const { rowCount } = await pool.query(
    "UPDATE bot_state SET value = (value::jsonb || $2::jsonb)::text, updated_at = now() WHERE key = $1 AND ($3::text IS NULL OR value::jsonb->>'status' = $3)",
    [keyOf(guildId, messageId), JSON.stringify(patch), from ?? null],
  );
  return Boolean(rowCount);
}

/** Adaugă omul la un raport deschis; false dacă raportase deja. */
async function addReporter(guildId: string, messageId: string, reporter: Report["reporters"][number]): Promise<boolean> {
  const { rowCount } = await pool.query(
    `UPDATE bot_state SET value = jsonb_set(value::jsonb, '{reporters}', (value::jsonb->'reporters') || $2::jsonb)::text, updated_at = now()
      WHERE key = $1 AND NOT (value::jsonb->'reporters') @> $3::jsonb`,
    [keyOf(guildId, messageId), JSON.stringify([reporter]), JSON.stringify([{ id: reporter.id }])],
  );
  return Boolean(rowCount);
}

/* ------------------------------------------------------------------ */
/* Membrul raportează                                                   */
/* ------------------------------------------------------------------ */

const drafts = new Map<string, { at: number; snapshot: Snapshot }>();
const recent = new Map<string, number[]>();
export const __reports = { drafts, recent };

const quiet = (content: string) => ({ content, flags: MessageFlags.Ephemeral as const });

export async function handleReportCommand(interaction: MessageContextMenuCommandInteraction): Promise<void> {
  const message = interaction.targetMessage;
  const { messageReports: settings } = await getConfigCached(interaction.guildId!);
  if (!settings.enabled || !settings.channelId) return void await interaction.reply(quiet("🚨 Raportarea mesajelor nu e pornită pe serverul ăsta. Deschide un tichet sau scrie-i cuiva din staff."));
  if (message.author.bot || message.webhookId) return void await interaction.reply(quiet("🤖 Mesajele boților nu se pot raporta."));
  if (message.author.id === interaction.user.id) return void await interaction.reply(quiet("Ăsta e mesajul tău. Dacă nu-l mai vrei, îl poți șterge."));
  const now = Date.now();
  for (const [key, draft] of drafts) if (now - draft.at > DRAFT_MS) drafts.delete(key);
  // Se păstrează de acum: mesajul poate fi șters cât timp omul scrie motivul.
  drafts.set(`${interaction.user.id}:${message.id}`, {
    at: now,
    snapshot: {
      messageId: message.id, channelId: message.channelId, url: message.url, authorId: message.author.id, content: (message.content ?? "").slice(0, 1_500),
      files: [...message.attachments.values()].slice(0, 5).map((file) => ({ name: file.name, url: file.url, image: Boolean(file.contentType?.startsWith("image/")) })),
    },
  });
  await interaction.showModal(new ModalBuilder().setCustomId(`report_send_${message.id}`).setTitle("Raportează mesajul").addComponents(
    new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("reason").setLabel("Ce e în neregulă cu el?")
      .setPlaceholder("De exemplu: mă jignește, trimite reclame").setStyle(TextInputStyle.Paragraph).setMinLength(3).setMaxLength(300)),
  ));
}

const reporterLines = (reporters: Report["reporters"]) => {
  const lines = reporters.slice(0, 6).map((item) => `<@${item.id}>: ${item.reason.replace(/\s+/g, " ").slice(0, 140)}`);
  return `${lines.join("\n")}${reporters.length > 6 ? `\nși încă ${reporters.length - 6}` : ""}`.slice(0, 1_024);
};
const reporterField = (reporters: Report["reporters"]) => ({ name: reporters.length === 1 ? "Raportat de" : `Raportat de ${reporters.length} membri`, value: reporterLines(reporters) });

export function reportButtons(report: Pick<Report, "messageId" | "url" | "status" | "deleted">) {
  const button = (action: string, label: string, emoji: string, style: ButtonStyle) => new ButtonBuilder().setCustomId(`report_${action}_${report.messageId}`).setLabel(label).setEmoji(emoji).setStyle(style);
  const row = new ActionRowBuilder<ButtonBuilder>();
  const open = report.status !== "done";
  if (open) row.addComponents(button("warn", "Warn", "⚠️", ButtonStyle.Primary), button("mute", "Mute", "🔇", ButtonStyle.Danger));
  if (!report.deleted) row.addComponents(button("del", "Șterge mesajul", "🗑️", ButtonStyle.Secondary));
  if (open) row.addComponents(button("ok", "Ignoră", "✅", ButtonStyle.Success));
  if (!report.deleted) row.addComponents(new ButtonBuilder().setLabel("Vezi mesajul").setStyle(ButtonStyle.Link).setURL(report.url));
  return row.components.length ? [row] : [];
}

async function reportEmbed(guild: Guild, snapshot: Snapshot, reporter: Report["reporters"][number]): Promise<EmbedBuilder> {
  const [member, cases] = await Promise.all([
    guild.members.fetch(snapshot.authorId).catch(() => null),
    moderationStore.listCases(guild.id, { userId: snapshot.authorId, limit: 100, offset: 0 }).catch((err: unknown) => { logger.warn({ err, guildId: guild.id }, "Report history could not be read"); return null; }),
  ]);
  const user = member?.user ?? await guild.client.users.fetch(snapshot.authorId).catch(() => null);
  const history = cases ? summarizeSanctions(cases, new Date()) : null;
  const image = snapshot.files.find((file) => file.image);
  const embed = new EmbedBuilder().setColor(0xd94a2b).setTitle("🚨 Mesaj raportat")
    .setDescription(`Scris de <@${snapshot.authorId}> pe <#${snapshot.channelId}>\n${snapshot.content ? quoteBlock(snapshot.content, 1_500) : "*Fără text.*"}`)
    .addFields(
      reporterField([reporter]),
      ...(snapshot.files.length ? [{ name: "Fișiere", value: snapshot.files.map((file) => `[${file.name.replace(/[[\]]/g, "").slice(0, 60)}](${file.url})`).join("\n").slice(0, 1_024) }] : []),
      {
        name: "Istoricul lui",
        value: !history ? "Nu l-am putut citi acum. Încearcă `/dosar`."
          : history.total ? `${sanctionCountsText(history.counts)}\n${history.lines.slice(0, 3).map(sanctionLineText).join("\n")}`.slice(0, 1_024) : "🟢 Nicio sancțiune până acum.",
      },
      { name: "Pe server din", value: member?.joinedTimestamp ? `<t:${Math.floor(member.joinedTimestamp / 1_000)}:R>` : "Nu mai e pe server." },
    )
    .setFooter({ text: "Membrul raportat nu află cine l-a raportat." }).setTimestamp();
  if (user) embed.setAuthor({ name: member?.displayName ?? user.username, iconURL: user.displayAvatarURL({ size: 128 }) });
  if (image) embed.setImage(image.url);
  return embed;
}

async function submitReport(interaction: ModalSubmitInteraction, messageId: string): Promise<void> {
  const guild = interaction.guild!;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const draftKey = `${interaction.user.id}:${messageId}`;
  const snapshot = drafts.get(draftKey)?.snapshot;
  if (!snapshot) return void await interaction.editReply("⌛ A trecut prea mult timp. Apasă din nou „Raportează” pe mesaj.");
  const { messageReports: settings } = await getConfigCached(guild.id);
  if (!settings.enabled || !settings.channelId) return void await interaction.editReply("Raportarea a fost oprită între timp.");
  const reporter = { id: interaction.user.id, reason: interaction.fields.getTextInputValue("reason").trim() };
  if (reporter.reason.length < 3) return void await interaction.editReply("Scrie în câteva cuvinte ce e în neregulă cu mesajul.");
  const now = Date.now();
  const limitKey = `${guild.id}:${interaction.user.id}`;
  const times = (recent.get(limitKey) ?? []).filter((at) => now - at < LIMIT.windowMs);
  if (times.length >= LIMIT.count) return void await interaction.editReply("Ai trimis multe rapoarte într-un timp scurt. Pentru ceva urgent, deschide un tichet.");

  const report: Report = { messageId, channelId: snapshot.channelId, url: snapshot.url, authorId: snapshot.authorId, content: snapshot.content, status: "open", deleted: false, reporters: [reporter], alert: null };
  const isNew = await createReport(guild.id, report);
  recent.set(limitKey, [...times, now]);
  drafts.delete(draftKey);
  if (recent.size > 2_000) for (const [key, list] of recent) if (now - (list.at(-1) ?? 0) > LIMIT.windowMs) recent.delete(key);
  const thanks = "✅ Mulțumim! Staff-ul a primit raportul. Cel raportat nu află că ai fost tu.";
  if (!isNew) {
    const known = await loadReport(guild.id, messageId);
    if (known?.status === "done") return void await interaction.editReply("✅ Staff-ul a verificat deja mesajul ăsta. Mulțumim!");
    if (await addReporter(guild.id, messageId, reporter)) await refreshReporters(guild, messageId);
    return void await interaction.editReply(thanks);
  }
  try {
    const channel = guild.channels.cache.get(settings.channelId) ?? await guild.channels.fetch(settings.channelId).catch(() => null);
    if (!channel?.isTextBased() || !("send" in channel)) throw new Error("report channel is missing");
    const sent = await channel.send({
      ...(settings.pingRoleId ? { content: `<@&${settings.pingRoleId}>` } : {}),
      embeds: [await reportEmbed(guild, snapshot, reporter)], components: reportButtons(report),
      allowedMentions: { parse: [], roles: settings.pingRoleId ? [settings.pingRoleId] : [] },
    });
    await patchReport(guild.id, messageId, { alert: { channelId: sent.channelId, messageId: sent.id } });
  } catch (err) {
    logger.warn({ err, guildId: guild.id, channelId: settings.channelId }, "Message report could not be delivered");
    await pool.query("DELETE FROM bot_state WHERE key = $1", [keyOf(guild.id, messageId)]);
    return void await interaction.editReply("❌ Raportul nu a ajuns la staff: canalul lor nu e accesibil. Deschide un tichet, te rog.");
  }
  await interaction.editReply(thanks);
}

/** Al doilea om care raportează același mesaj apare pe alerta de dinainte, nu face alta. */
async function refreshReporters(guild: Guild, messageId: string): Promise<void> {
  const report = await loadReport(guild.id, messageId);
  if (!report?.alert) return;
  try {
    const channel = await guild.channels.fetch(report.alert.channelId);
    if (!channel?.isTextBased()) return;
    const alert = await channel.messages.fetch(report.alert.messageId);
    if (!alert.embeds[0]) return;
    const embed = EmbedBuilder.from(alert.embeds[0]);
    embed.spliceFields(0, 1, reporterField(report.reporters));
    await alert.edit({ embeds: [embed] });
  } catch (err) { logger.warn({ err, guildId: guild.id }, "Report alert could not be updated"); }
}

/* ------------------------------------------------------------------ */
/* Staff-ul rezolvă                                                     */
/* ------------------------------------------------------------------ */

async function gate(interaction: ButtonInteraction | ModalSubmitInteraction, messageId: string): Promise<Report | null> {
  const no = async (text: string) => { await interaction.reply(quiet(text)); return null; };
  if (!canAnalyzeMembers(interaction.member as GuildMember | null, interaction.memberPermissions, interaction.guildId)) return no("🛡️ Butoanele sunt doar pentru staff.");
  const report = await loadReport(interaction.guildId!, messageId);
  if (!report) return no("⌛ Raportul e prea vechi și nu mai poate fi rezolvat de aici.");
  if (report.authorId === interaction.user.id) return no("🛡️ Raportul e despre tine, deci îl rezolvă altcineva din staff.");
  return report;
}

async function closeAlert(interaction: ButtonInteraction | ModalSubmitInteraction, report: Report, name: string, value: string): Promise<void> {
  const [first] = interaction.message!.embeds;
  const embed = (first ? EmbedBuilder.from(first) : new EmbedBuilder().setTitle("🚨 Mesaj raportat")).addFields({ name, value });
  if (report.status === "done") embed.setColor(0x36a878);
  await interaction.editReply({ embeds: [embed], components: reportButtons(report) });
}

/** Cei care au raportat află că s-a uitat cineva, dar nu și ce sancțiune s-a dat. */
async function tellReporters(guild: Guild, report: Report): Promise<void> {
  for (const reporter of report.reporters.slice(0, 10)) {
    const user = await guild.client.users.fetch(reporter.id).catch(() => null);
    await user?.send({ embeds: [new EmbedBuilder().setColor(0x36a878).setTitle("✅ Raportul tău a fost verificat").setDescription(`Staff-ul de pe **${guild.name}** s-a uitat la mesajul raportat de tine. Mulțumim că ne-ai spus!`)] }).catch(() => undefined);
  }
}

const REMINDER = "Membrul vede motivul, deci nu scrie cine l-a raportat.";

export async function handleReportButton(interaction: ButtonInteraction): Promise<boolean> {
  const match = interaction.customId.match(/^report_(warn|mute|del|ok)_(\d{5,25})$/);
  if (!match || !interaction.guild) return false;
  const [action, messageId] = [match[1]!, match[2]!];
  const guild = interaction.guild;
  const report = await gate(interaction, messageId);
  if (!report) return true;
  if (action === "del") {
    const channel = guild.channels.cache.get(report.channelId) ?? await guild.channels.fetch(report.channelId).catch(() => null);
    const allowed = channel && (interaction.member as GuildMember).permissionsIn(channel.id).has(PermissionFlagsBits.ManageMessages);
    if (channel && !allowed) { await interaction.reply(quiet("🛡️ Ai nevoie de permisiunea Gestionează mesajele pe canalul acela.")); return true; }
    await interaction.deferUpdate();
    try {
      if (channel?.isTextBased()) await channel.messages.delete(messageId);
    } catch (err) {
      // 10008 = mesajul nu mai exista: tot ce voiam.
      if ((err as { code?: unknown }).code !== 10008) {
        logger.warn({ err, guildId: guild.id }, "Reported message could not be deleted");
        await interaction.followUp(quiet("❌ Nu am putut șterge mesajul. Botul are nevoie de Gestionează mesajele acolo."));
        return true;
      }
    }
    await patchReport(guild.id, messageId, { deleted: true });
    await moderationStore.writeAudit({ guildId: guild.id, actorId: interaction.user.id, eventType: "report.message_deleted", targetType: "member", targetId: report.authorId, detail: { messageId, channelId: report.channelId } }).catch(() => undefined);
    const fresh = await loadReport(guild.id, messageId) ?? { ...report, deleted: true };
    await closeAlert(interaction, fresh, "🗑️ Mesaj șters", `de <@${interaction.user.id}>`);
    return true;
  }
  if (report.status !== "open") { await interaction.reply(quiet("Cineva din staff se ocupă deja de raportul ăsta.")); return true; }
  if (action === "ok") {
    await interaction.deferUpdate();
    if (!await patchReport(guild.id, messageId, { status: "done" }, "open")) return true;
    await moderationStore.writeAudit({ guildId: guild.id, actorId: interaction.user.id, eventType: "report.ignored", targetType: "member", targetId: report.authorId, detail: { messageId } }).catch(() => undefined);
    await closeAlert(interaction, { ...report, status: "done" }, "✅ Verificat", `<@${interaction.user.id}>: nu e nevoie de sancțiune.`);
    await tellReporters(guild, report);
    return true;
  }
  const input = (id: string, label: string, placeholder: string) => new TextInputBuilder().setCustomId(id).setLabel(label).setPlaceholder(placeholder.slice(0, 100)).setStyle(TextInputStyle.Short);
  const modal = new ModalBuilder().setCustomId(`report_do_${action}_${messageId}`).setTitle(action === "warn" ? "Dă avertisment" : "Dă mute");
  if (action === "mute") modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input("minutes", "Câte minute?", "60 = o oră, 1440 = o zi").setValue("60").setMaxLength(5)));
  modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input("reason", "Motivul", REMINDER).setMinLength(3).setMaxLength(300)));
  await interaction.showModal(modal);
  return true;
}

export async function handleReportModal(interaction: ModalSubmitInteraction): Promise<boolean> {
  if (!interaction.guild) return false;
  const sent = interaction.customId.match(/^report_send_(\d{5,25})$/);
  if (sent) { await submitReport(interaction, sent[1]!); return true; }
  const match = interaction.customId.match(/^report_do_(warn|mute)_(\d{5,25})$/);
  if (!match || !interaction.isFromMessage()) return false;
  const type = match[1] as "warn" | "mute";
  const messageId = match[2]!;
  const guild = interaction.guild;
  const report = await gate(interaction, messageId);
  if (!report) return true;
  const minutes = type === "mute" ? Number(interaction.fields.getTextInputValue("minutes").trim()) : undefined;
  if (minutes !== undefined && (!Number.isInteger(minutes) || minutes < 1 || minutes > 40_320)) {
    await interaction.reply(quiet("Scrie minutele ca un număr întreg, între 1 și 40320 (28 de zile)."));
    return true;
  }
  const reason = interaction.fields.getTextInputValue("reason").trim();
  if (reason.length < 3) { await interaction.reply(quiet("Scrie motivul, cel puțin 3 caractere.")); return true; }
  await interaction.deferUpdate();
  if (!await patchReport(guild.id, messageId, { status: "busy" }, "open")) {
    await interaction.followUp(quiet("Altcineva din staff a rezolvat raportul înaintea ta."));
    return true;
  }
  try {
    await executeModerationAction({
      guildId: guild.id, actorId: interaction.user.id, type, targetId: report.authorId, channelId: report.channelId, reason, durationMinutes: minutes,
      evidence: [{ messageId, channelId: report.channelId, content: report.content.slice(0, 1_000) }], idempotencyKey: `discord:${interaction.id}`,
    });
  } catch (error) {
    logger.warn({ error, guildId: guild.id, type }, "Report sanction was refused or failed");
    await patchReport(guild.id, messageId, { status: "open" }, "busy");
    await interaction.followUp(quiet(`❌ ${moderationCommandErrorText(error)}`));
    return true;
  }
  await patchReport(guild.id, messageId, { status: "done" });
  const fresh = await loadReport(guild.id, messageId) ?? { ...report, status: "done" as const };
  await closeAlert(interaction, fresh, type === "warn" ? "⚠️ Avertisment dat" : `🔇 Mute ${minutes} min`, `de <@${interaction.user.id}>: ${reason}`);
  await tellReporters(guild, fresh);
  return true;
}
