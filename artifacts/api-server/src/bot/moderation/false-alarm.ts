/**
 * „❌ A fost greșeală”: butonul de sub alertele AutoMod. Închide cazurile făcute
 * pentru mesajul acela, scade abaterea, scoate mute-ul sau banul dat și îi
 * scrie membrului că a fost o eroare. Mesajul șters nu se poate pune la loc.
 */
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags, PermissionFlagsBits, type ButtonInteraction, type GuildMember } from "discord.js";
import { pool } from "@workspace/db";
import { logger } from "../../lib/logger";
import { moderationStore } from "../../moderation/store";
import { canAnalyzeMembers } from "../member-analysis";

export const falseAlarmRow = (userId: string, messageId: string) => new ActionRowBuilder<ButtonBuilder>().addComponents(
  new ButtonBuilder().setCustomId(`falsealarm_${userId}_${messageId}`).setLabel("A fost greșeală").setEmoji("❌").setStyle(ButtonStyle.Secondary),
);

export type UndoneCase = { id: string; actionType: string; outcome: string | null };

/** Închide cazurile mesajului și scade o singură abatere, oricâte acțiuni s-au dat pentru el. null = deja anulat sau negăsit. */
export async function undoIncident(guildId: string, userId: string, messageId: string, staffId: string): Promise<UndoneCase[] | null> {
  await moderationStore.ensureSchema();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query<{ id: string; action_type: string; outcome: string | null }>(
      `UPDATE moderation_cases
          SET status = 'closed', closed_at = now(), closed_by = $4, updated_at = now(), metadata = metadata || jsonb_build_object('falseAlarm', true, 'falseAlarmBy', $4::text)
        WHERE guild_id = $1 AND subject_id = $2 AND evidence @> $3::jsonb AND metadata->>'falseAlarm' IS NULL
        RETURNING id, action_type, metadata->>'outcome' AS outcome`,
      [guildId, userId, JSON.stringify([{ messageId }]), staffId],
    );
    if (!rows.length) { await client.query("ROLLBACK"); return null; }
    if (rows.some((row) => row.outcome === "applied")) {
      await client.query("UPDATE moderation_offenses SET count = count - 1 WHERE guild_id = $1 AND user_id = $2 AND count > 0", [guildId, userId]);
    }
    await client.query("COMMIT");
    return rows.map((row) => ({ id: row.id, actionType: row.action_type, outcome: row.outcome }));
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

const say = (interaction: ButtonInteraction, content: string) => interaction.reply({ content, flags: MessageFlags.Ephemeral });

export async function handleFalseAlarmButton(interaction: ButtonInteraction): Promise<boolean> {
  const match = interaction.customId.match(/^falsealarm_(\d{5,25})_(\d{5,25})$/);
  if (!match || !interaction.guild) return false;
  const [, userId, messageId] = match as unknown as [string, string, string];
  if (!canAnalyzeMembers(interaction.member as GuildMember | null, interaction.memberPermissions, interaction.guildId)) {
    await say(interaction, "🛡️ Butonul e doar pentru staff.");
    return true;
  }
  if (interaction.user.id === userId) {
    await say(interaction, "🛡️ Nu-ți poți anula singur sancțiunea. Roagă pe altcineva din staff.");
    return true;
  }
  const guild = interaction.guild;
  // Un ban îl anulează doar cine ar putea da și scoate un ban.
  const { rows } = await pool.query<{ found: number }>(
    `SELECT count(*)::int AS found FROM moderation_cases WHERE guild_id = $1 AND subject_id = $2 AND evidence @> $3::jsonb AND action_type = 'ban' AND metadata->>'outcome' = 'applied'`,
    [guild.id, userId, JSON.stringify([{ messageId }])],
  );
  if (rows[0]?.found && !interaction.memberPermissions?.has(PermissionFlagsBits.BanMembers)) {
    await say(interaction, "🛡️ Pentru asta s-a dat ban, deci poate anula doar cine are permisiunea Ban Members.");
    return true;
  }
  await interaction.deferUpdate();
  const undone = await undoIncident(guild.id, userId, messageId, interaction.user.id);
  if (!undone) {
    await interaction.followUp({ content: "Nu mai e nimic de anulat: alerta a fost deja anulată sau nu a ajuns să dea vreo sancțiune.", flags: MessageFlags.Ephemeral });
    return true;
  }
  const applied = new Set(undone.filter((item) => item.outcome === "applied").map((item) => item.actionType));
  const done = ["cazul închis", "abaterea scoasă"];
  const failed: string[] = [];
  const why = `Alarmă falsă, anulată de ${interaction.user.id}`;
  const member = await guild.members.fetch(userId).catch(() => null);
  if (applied.has("mute") && member?.isCommunicationDisabled()) {
    await member.timeout(null, why).then(() => done.push("mute scos"), (error) => { failed.push("mute-ul"); logger.warn({ error, guildId: guild.id, userId }, "False alarm mute not lifted"); });
  }
  if (applied.has("ban")) {
    await guild.bans.remove(userId, why).then(() => done.push("ban scos"), (error) => { failed.push("banul"); logger.warn({ error, guildId: guild.id, userId }, "False alarm ban not lifted"); });
  }
  const user = member?.user ?? await interaction.client.users.fetch(userId).catch(() => null);
  const told = await user?.send({
    embeds: [new EmbedBuilder().setColor(0x36a878).setTitle("✅ A fost o greșeală")
      .setDescription(`Pe **${guild.name}**, protecția automată ți-a oprit un mesaj din greșeală. Staff-ul a verificat și a anulat tot: nu ai nicio abatere pentru el.\n\nNe pare rău și îți mulțumim pentru răbdare!${applied.has("kick") || applied.has("ban") ? "\nPoți reveni pe server cu o invitație." : ""}`)],
  }).then(() => true, () => false);
  done.push(told ? "membrul anunțat în privat" : "membrul are mesajele private închise");
  await moderationStore.writeAudit({
    guildId: guild.id, actorId: interaction.user.id, eventType: "automod.false_alarm", targetType: "member", targetId: userId,
    detail: { messageId, caseIds: undone.map((item) => item.id), lifted: [...applied], failed },
  }).catch(() => undefined);
  const [first, ...others] = interaction.message.embeds;
  const embed = (first ? EmbedBuilder.from(first) : new EmbedBuilder()).setColor(0x36a878)
    .addFields({ name: "✅ A fost greșeală", value: `Anulat de <@${interaction.user.id}>: ${done.join(", ")}.${failed.length ? `\n⚠️ Nu am putut scoate ${failed.join(" și ")}: fă-o de mână.` : ""}` });
  await interaction.editReply({ embeds: [embed, ...others], components: [] });
  return true;
}
