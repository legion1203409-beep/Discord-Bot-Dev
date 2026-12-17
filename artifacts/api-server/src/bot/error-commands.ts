import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  botErrorManager,
  getOwnerIds,
  type BotErrorRecord,
  type BotErrorSeverity,
} from "./error-manager";

export const errorCommands = [
  new SlashCommandBuilder()
    .setName("errors")
    .setDescription("Vezi și gestionează jurnalul de erori al botului.")
    .addSubcommand((sub) => sub.setName("latest").setDescription("Arată erorile recente din acest server.")
      .addIntegerOption((option) => option.setName("numar").setDescription("Numărul de erori (1–10)").setMinValue(1).setMaxValue(10)))
    .addSubcommand((sub) => sub.setName("view").setDescription("Vezi o eroare după cod.")
      .addStringOption((option) => option.setName("error_id").setDescription("Codul ERR-XXXXXX").setRequired(true).setMinLength(10).setMaxLength(10)))
    .addSubcommand((sub) => sub.setName("stats").setDescription("Rezumatul erorilor din acest server."))
    .addSubcommand((sub) => sub.setName("acknowledge").setDescription("Marchează o eroare ca verificată.")
      .addStringOption((option) => option.setName("error_id").setDescription("Codul ERR-XXXXXX").setRequired(true).setMinLength(10).setMaxLength(10)))
    .addSubcommand((sub) => sub.setName("clear").setDescription("Șterge erorile după confirmare.")
      .addBooleanOption((option) => option.setName("all").setDescription("Owner: include toate serverele."))),
].map((command) => command.toJSON());

function isOwner(userId: string): boolean {
  return getOwnerIds().includes(userId);
}

function isAdministrator(interaction: ChatInputCommandInteraction | ButtonInteraction): boolean {
  return interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) ?? false;
}

function canManageErrors(interaction: ChatInputCommandInteraction | ButtonInteraction): boolean {
  return isOwner(interaction.user.id) || isAdministrator(interaction);
}

function severityEmoji(severity: BotErrorSeverity): string {
  switch (severity) {
    case "CRITICAL": return "🔴";
    case "ERROR": return "🟠";
    case "WARNING": return "🟡";
    case "INFO": return "🔵";
  }
}

function listLine(record: BotErrorRecord): string {
  const state = record.acknowledgedAt ? "verificată" : "neconfirmată";
  return `${severityEmoji(record.severity)} \`${record.errorId}\` · **${record.component}** · ${state} · ${record.technicalMessage.slice(0, 180)}`;
}

function canViewRecord(interaction: ChatInputCommandInteraction, record: BotErrorRecord): boolean {
  return isOwner(interaction.user.id) || record.guildId === interaction.guildId;
}

export async function handleErrorCommand(interaction: ChatInputCommandInteraction): Promise<boolean> {
  if (interaction.commandName !== "errors") return false;
  if (!interaction.guildId) {
    await interaction.reply({ content: "Folosește această comandă într-un server.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (!canManageErrors(interaction)) {
    await interaction.reply({ content: "Doar administratorii și ownerii configurați pot vedea jurnalul de erori.", flags: MessageFlags.Ephemeral });
    return true;
  }

  const subcommand = interaction.options.getSubcommand();
  if (subcommand === "clear") {
    const all = interaction.options.getBoolean("all") === true;
    if (all && !isOwner(interaction.user.id)) {
      await interaction.reply({ content: "Doar un owner configurat poate șterge erorile tuturor serverelor.", flags: MessageFlags.Ephemeral });
      return true;
    }
    const expiresAt = Date.now() + 2 * 60_000;
    const scope = all ? "toate serverele" : "acest server";
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`errors:clear:confirm:${interaction.user.id}:${interaction.guildId}:${all ? "all" : "guild"}:${expiresAt}`)
        .setLabel("Confirmă ștergerea")
        .setStyle(ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId(`errors:clear:cancel:${interaction.user.id}:${expiresAt}`)
        .setLabel("Anulează")
        .setStyle(ButtonStyle.Secondary),
    );
    await interaction.reply({
      content: `Ștergerea va elimina definitiv jurnalul de erori din **${scope}**. Confirmi?`,
      components: [row],
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  if (subcommand === "latest") {
    const limit = interaction.options.getInteger("numar") ?? 5;
    const records = await botErrorManager.list(interaction.guildId, limit);
    await interaction.editReply(records.length
      ? `**Erori recente (${records.length}):**\n${records.map(listLine).join("\n")}`
      : "Nu există erori înregistrate pentru acest server.");
    return true;
  }

  if (subcommand === "view") {
    const errorId = interaction.options.getString("error_id", true).toUpperCase();
    const record = await botErrorManager.find(errorId, isOwner(interaction.user.id) ? undefined : interaction.guildId);
    if (!record || !canViewRecord(interaction, record)) {
      await interaction.editReply("Nu am găsit acest cod de eroare pentru serverul curent.");
      return true;
    }
    const embed = new EmbedBuilder()
      .setColor(record.severity === "CRITICAL" ? 0xc62828 : record.severity === "ERROR" ? 0xef6c00 : 0xf9a825)
      .setTitle(`${severityEmoji(record.severity)} ${record.severity} · ${record.errorId}`)
      .setDescription(record.technicalMessage.slice(0, 1_000))
      .addFields(
        { name: "Componentă", value: record.component, inline: true },
        { name: "Server", value: record.guildId ?? "Nespecificat", inline: true },
        { name: "Utilizator", value: record.userId ?? "Nespecificat", inline: true },
        { name: "Canal", value: record.channelId ?? "Nespecificat", inline: true },
        { name: "Repetări", value: String(record.repeatCount), inline: true },
        { name: "Stare", value: record.acknowledgedAt ? `Verificată de <@${record.acknowledgedBy}>` : "Neconfirmată", inline: true },
        { name: "Înregistrată", value: `<t:${Math.floor(Date.parse(record.timestamp) / 1_000)}:F>`, inline: false },
      );
    if (record.recoveryState) {
      embed.addFields({
        name: "Recuperare",
        value: `${record.recoveryState}${record.recoveryHint ? ` · ${record.recoveryHint}` : ""}`.slice(0, 1_024),
        inline: false,
      });
    }
    if (isOwner(interaction.user.id) && record.stack) {
      embed.addFields({ name: "Stack trace", value: `\`\`\`\n${record.stack.slice(0, 900)}\n\`\`\``, inline: false });
    }
    await interaction.editReply({ embeds: [embed] });
    return true;
  }

  if (subcommand === "stats") {
    const stats = await botErrorManager.stats(interaction.guildId);
    const components = stats.byComponent.length
      ? stats.byComponent.map(([name, count]) => `• ${name}: ${count}`).join("\n")
      : "Niciuna";
    const degraded = stats.degradedComponents.length ? stats.degradedComponents.join(", ") : "Niciuna";
    await interaction.editReply([
      `**Jurnalul acestui server — ${stats.total} înregistrări**`,
      `Neconfirmate: ${stats.unacknowledged}`,
      `🔴 Critice: ${stats.bySeverity.CRITICAL} · 🟠 Erori: ${stats.bySeverity.ERROR} · 🟡 Avertismente: ${stats.bySeverity.WARNING} · 🔵 Informative: ${stats.bySeverity.INFO}`,
      `Componente afectate: ${degraded}`,
      `\n**Componente frecvente:**\n${components}`,
    ].join("\n"));
    return true;
  }

  if (subcommand === "acknowledge") {
    const errorId = interaction.options.getString("error_id", true).toUpperCase();
    const record = await botErrorManager.acknowledge(errorId, interaction.user.id, isOwner(interaction.user.id) ? undefined : interaction.guildId);
    await interaction.editReply(record
      ? `Eroarea \`${record.errorId}\` a fost marcată ca verificată.`
      : "Nu am găsit acest cod de eroare pentru serverul curent.");
    return true;
  }

  await interaction.editReply("Subcomandă necunoscută.");
  return true;
}

export async function handleErrorManagerButton(interaction: ButtonInteraction): Promise<boolean> {
  if (!interaction.customId.startsWith("errors:clear:")) return false;
  const [, , action, actorId, guildId, scope, expiresRaw] = interaction.customId.split(":");
  if (actorId !== interaction.user.id) {
    await interaction.reply({ content: "Doar persoana care a cerut confirmarea o poate folosi.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (action === "cancel") {
    await interaction.update({ content: "Ștergerea a fost anulată.", components: [] });
    return true;
  }
  const expiresAt = Number(expiresRaw);
  if (action !== "confirm" || !Number.isFinite(expiresAt) || expiresAt < Date.now()) {
    await interaction.update({ content: "Confirmarea a expirat. Rulează din nou `/errors clear` dacă încă vrei să continui.", components: [] });
    return true;
  }
  if (scope !== "guild" && scope !== "all") {
    await interaction.update({ content: "Cererea de ștergere nu este validă. Rulează din nou `/errors clear`.", components: [] });
    return true;
  }
  if (!guildId || interaction.guildId !== guildId) {
    await interaction.update({ content: "Confirmarea trebuie folosită în serverul unde a fost cerută.", components: [] });
    return true;
  }
  if (!canManageErrors(interaction) || (scope === "all" && !isOwner(interaction.user.id))) {
    await interaction.update({ content: "Nu ai permisiunea necesară pentru această ștergere.", components: [] });
    return true;
  }
  const removed = await botErrorManager.clear(scope === "all" ? undefined : guildId);
  await interaction.update({
    content: `Jurnalul a fost șters după confirmare. Înregistrări eliminate: ${removed}.`,
    components: [],
  });
  return true;
}
