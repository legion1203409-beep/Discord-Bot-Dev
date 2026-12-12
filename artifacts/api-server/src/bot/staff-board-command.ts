/**
 * /staffboard — configurarea rapidă din Discord. Restul setărilor (roluri,
 * culori, ordine) sunt pe site, la Staff Hall. Doar ownerul serverului,
 * administratorii și proprietarul botului pot folosi comenzile.
 */
import {
  ChannelType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { SUPER_ADMIN_ID } from "./constants";
import { buildBoardComponents } from "./staff-board-message";
import { staffBoard, type StaffBoardResult } from "./staff-board";

export const staffBoardCommand = new SlashCommandBuilder()
  .setName("staffboard")
  .setDescription("Panoul cu statusul live al staff-ului (Staff Hall).")
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
  .setDMPermission(false)
  .addSubcommand((sub) => sub.setName("setup").setDescription("Alege canalul panoului și pornește-l.")
    .addChannelOption((option) => option.setName("canal").setDescription("Canalul în care apare panoul").addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setRequired(true)))
  .addSubcommand((sub) => sub.setName("publish").setDescription("Publică sau reface panoul în canalul ales."))
  .addSubcommand((sub) => sub.setName("refresh").setDescription("Actualizează panoul acum."))
  .addSubcommand((sub) => sub.setName("preview").setDescription("Arată panoul doar ție, fără să-l publici."))
  .addSubcommand((sub) => sub.setName("status").setDescription("Starea panoului: canal, membri, ultima actualizare."))
  .addSubcommand((sub) => sub.setName("disable").setDescription("Oprește panoul (mesajul rămâne, marcat ca oprit)."));

const ACTIONS: Record<string, string> = {
  created: "Panoul a fost creat.", edited: "Panoul a fost actualizat.", unchanged: "Panoul era deja la zi.",
  recreated: "Panoul a fost refăcut.", skipped: "Panoul nu e publicat încă. Folosește `/staffboard publish`.", disabled: "Panoul a fost oprit.",
};
const describe = (result: StaffBoardResult) => (result.ok ? `✅ ${ACTIONS[result.action] ?? "Gata."}` : `⚠️ ${result.error}`);

function allowed(interaction: ChatInputCommandInteraction): boolean {
  return interaction.user.id === SUPER_ADMIN_ID
    || interaction.guild?.ownerId === interaction.user.id
    || Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.Administrator));
}

export async function handleStaffBoardCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  const guild = interaction.guild;
  if (!guild) { await interaction.reply({ content: "Comanda merge doar pe un server.", flags: MessageFlags.Ephemeral }); return; }
  if (!allowed(interaction)) {
    await interaction.reply({ content: "🔒 Doar ownerul serverului și administratorii pot configura panoul staff-ului.", flags: MessageFlags.Ephemeral });
    return;
  }
  const sub = interaction.options.getSubcommand();
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  if (sub === "setup") {
    const channel = interaction.options.getChannel("canal", true);
    let config = await staffBoard.getConfig(guild.id);
    config = staffBoard.suggest(guild, { ...config, channelId: channel.id, enabled: true });
    await staffBoard.configure(guild.id, config);
    const roles = config.categories.filter((c) => c.roleIds.length).map((c) => `${c.icon} ${c.name}: ${c.roleIds.map((id) => `<@&${id}>`).join(", ")}`);
    const result = roles.length ? await staffBoard.publish(guild.id) : null;
    await interaction.editReply({
      content: [
        `🏰 Canalul panoului: <#${channel.id}>.`,
        roles.length ? `Rolurile găsite după nume:\n${roles.join("\n")}` : "Nu am găsit roluri de staff după nume. Alege-le pe site, la **Staff Hall**.",
        result ? describe(result) : "",
        "Rolurile, culorile și ordinea categoriilor le schimbi pe site, la **Staff Hall**.",
      ].filter(Boolean).join("\n\n"),
      allowedMentions: { parse: [] },
    });
    return;
  }
  if (sub === "publish") { await interaction.editReply({ content: describe(await staffBoard.publish(guild.id)) }); return; }
  if (sub === "refresh") { await interaction.editReply({ content: describe(await staffBoard.update(guild.id, { force: true })) }); return; }
  if (sub === "disable") { await interaction.editReply({ content: describe(await staffBoard.disable(guild.id)) }); return; }
  if (sub === "preview") {
    const preview = await staffBoard.preview(guild.id);
    if (!preview || !preview.view.categories.length) { await interaction.editReply({ content: "Nu e niciun membru de staff de arătat. Alege rolurile pe site, la **Staff Hall**." }); return; }
    const { components } = buildBoardComponents(preview.view, { guildName: guild.name, iconUrl: preview.iconUrl, banner: false, updatedAt: new Date() });
    await interaction.editReply({ components, flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } } as never);
    return;
  }
  const info = await staffBoard.info(guild.id);
  const t = info.totals;
  await interaction.editReply({
    content: [
      `🏰 **Staff Hall** — ${info.config.enabled ? "pornit" : "oprit"}`,
      info.config.channelId ? `Canal: <#${info.config.channelId}>` : "Canal: neales",
      info.messageUrl ? `Panou: ${info.messageUrl}` : "Panou: nepublicat",
      t ? `Staff: 🟢 ${t.present} online · ⚫ ${t.offline} offline${t.unknown ? ` · ❔ ${t.unknown} necunoscut` : ""}` : "",
      info.lastUpdateAt ? `Ultima editare: <t:${Math.floor(Date.parse(info.lastUpdateAt) / 1000)}:R>` : "",
      `Refresh: la ${info.config.refreshSeconds} s`,
      info.presenceIntent ? "" : "⚠️ Botul nu primește statusurile (Presence Intent oprit): toți apar cu „Status necunoscut”.",
      info.config.lastError ? `⚠️ ${info.config.lastError}` : "",
    ].filter(Boolean).join("\n"),
    allowedMentions: { parse: [] },
  });
}
