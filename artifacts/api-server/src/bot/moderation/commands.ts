import {
  ChannelType,
  DiscordAPIError,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { logger } from "../../lib/logger";
import { getModerationWebsiteUrl } from "../../moderation/oauth";
import { executeModerationAction, type ModerationActionInput } from "./engine";
import { handleDossierCommand } from "./dossier";
import { commandDuration, DURATION_UNITS, MAX_SANCTION_MINUTES } from "./timed-sanctions";

/** 12 luni, în secunde: cel mai mare număr care are sens la vreo unitate. */
const MAX_AMOUNT = MAX_SANCTION_MINUTES * 60;

/** A warn, mute or ban needs a reason the member and the staff can read later. */
export const REASON_REQUIRED_ACTIONS = new Set(["warn", "mute", "ban"]);
export const REQUIRED_REASON_MIN = 3;

/** Null when the reason is good enough, otherwise what the staff member is told. */
export function missingReasonText(type: string, reason: string | null | undefined): string | null {
  if (!REASON_REQUIRED_ACTIONS.has(type)) return null;
  const text = (reason ?? "").trim();
  if (text.length >= REQUIRED_REASON_MIN) return null;
  return `Scrie motivul pentru /${type} (cel puțin ${REQUIRED_REASON_MIN} caractere). Fără motiv, sancțiunea nu se aplică.`;
}

export const moderationCommands = [
  new SlashCommandBuilder()
    .setName("moderare")
    .setDescription("Acces securizat la panoul de moderare")
    .addSubcommand((sub) => sub.setName("login").setDescription("Deschide autentificarea Discord pentru site")),
  new SlashCommandBuilder().setName("dosar").setDescription("Dosar public în canal pentru staff: sancțiuni, contestații și starea membrului")
    .addUserOption((o) => o.setName("membru").setDescription("Membrul").setRequired(true)),
  new SlashCommandBuilder().setName("warn").setDescription("Avertizează un membru")
    .addUserOption((o) => o.setName("user").setDescription("Membrul").setRequired(true))
    .addStringOption((o) => o.setName("reason").setDescription("Motivul (obligatoriu)").setRequired(true).setMinLength(REQUIRED_REASON_MIN).setMaxLength(500)),
  new SlashCommandBuilder().setName("mute").setDescription("Aplică timeout unui membru")
    .addUserOption((o) => o.setName("user").setDescription("Membrul").setRequired(true))
    .addIntegerOption((o) => o.setName("timp").setDescription("Cât timp, de exemplu 2").setRequired(true).setMinValue(1).setMaxValue(MAX_AMOUNT))
    .addStringOption((o) => o.setName("unitate").setDescription("Secunde, minute, ore, zile, săptămâni sau luni").setRequired(true).addChoices(...DURATION_UNITS))
    .addStringOption((o) => o.setName("reason").setDescription("Motivul (obligatoriu)").setRequired(true).setMinLength(REQUIRED_REASON_MIN).setMaxLength(500)),
  new SlashCommandBuilder().setName("unmute").setDescription("Ridică timeout-ul unui membru")
    .addUserOption((o) => o.setName("user").setDescription("Membrul").setRequired(true))
    .addStringOption((o) => o.setName("reason").setDescription("Motivul").setMaxLength(500)),
  new SlashCommandBuilder().setName("kick").setDescription("Elimină un membru")
    .addUserOption((o) => o.setName("user").setDescription("Membrul").setRequired(true))
    .addStringOption((o) => o.setName("reason").setDescription("Motivul").setMaxLength(500)),
  new SlashCommandBuilder().setName("ban").setDescription("Banează un membru, definitiv sau pentru un timp")
    .addUserOption((o) => o.setName("user").setDescription("Membrul").setRequired(true))
    .addStringOption((o) => o.setName("reason").setDescription("Motivul (obligatoriu)").setRequired(true).setMinLength(REQUIRED_REASON_MIN).setMaxLength(500))
    .addIntegerOption((o) => o.setName("timp").setDescription("Cât timp, de exemplu 2. Gol = definitiv").setMinValue(1).setMaxValue(MAX_AMOUNT))
    .addStringOption((o) => o.setName("unitate").setDescription("Secunde, minute, ore, zile, săptămâni sau luni").addChoices(...DURATION_UNITS)),
  new SlashCommandBuilder().setName("purge").setDescription("Șterge mesaje recente din canal")
    .addIntegerOption((o) => o.setName("amount").setDescription("1–100 mesaje").setRequired(true).setMinValue(1).setMaxValue(100))
    .addStringOption((o) => o.setName("reason").setDescription("Motivul").setMaxLength(500)),
  new SlashCommandBuilder().setName("slowmode").setDescription("Setează slowmode-ul canalului")
    .addIntegerOption((o) => o.setName("seconds").setDescription("0–21600 secunde").setRequired(true).setMinValue(0).setMaxValue(21_600))
    .addChannelOption((o) => o.setName("channel").setDescription("Canalul (implicit acesta)").addChannelTypes(ChannelType.GuildText))
    .addStringOption((o) => o.setName("reason").setDescription("Motivul").setMaxLength(500)),
  new SlashCommandBuilder().setName("lock").setDescription("Blochează trimiterea mesajelor în canal")
    .addChannelOption((o) => o.setName("channel").setDescription("Canalul (implicit acesta)").addChannelTypes(ChannelType.GuildText))
    .addStringOption((o) => o.setName("reason").setDescription("Motivul").setMaxLength(500)),
  new SlashCommandBuilder().setName("unlock").setDescription("Restaurează permisiunile canalului")
    .addChannelOption((o) => o.setName("channel").setDescription("Canalul (implicit acesta)").addChannelTypes(ChannelType.GuildText))
    .addStringOption((o) => o.setName("reason").setDescription("Motivul").setMaxLength(500)),
  new SlashCommandBuilder().setName("nick").setDescription("Schimbă nickname-ul unui membru")
    .addUserOption((o) => o.setName("user").setDescription("Membrul").setRequired(true))
    .addStringOption((o) => o.setName("nickname").setDescription("Noul nickname").setRequired(true).setMinLength(1).setMaxLength(32))
    .addStringOption((o) => o.setName("reason").setDescription("Motivul").setMaxLength(500)),
  new SlashCommandBuilder().setName("role").setDescription("Adaugă un rol neprivilegiat unui membru")
    .addUserOption((o) => o.setName("user").setDescription("Membrul").setRequired(true))
    .addRoleOption((o) => o.setName("role").setDescription("Rolul").setRequired(true))
    .addStringOption((o) => o.setName("reason").setDescription("Motivul").setMaxLength(500)),
].map((command) => command.toJSON());

const actionNames = new Set<ModerationActionInput["type"]>([
  "warn", "mute", "kick", "ban", "unmute", "purge", "slowmode", "lock", "unlock", "nick", "role",
]);

export async function handleModerationCommand(interaction: ChatInputCommandInteraction): Promise<boolean> {
  if (await handleDossierCommand(interaction)) return true;
  if (interaction.commandName === "moderare") {
    if (interaction.options.getSubcommand() !== "login") return false;
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await interaction.editReply(
      `Deschide panoul de moderare și autentifică-te cu Discord: ${getModerationWebsiteUrl()}\n` +
      "Accesul este verificat din nou pentru serverele în care botul este prezent.",
    );
    return true;
  }
  if (!actionNames.has(interaction.commandName as ModerationActionInput["type"])) return false;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const type = interaction.commandName as ModerationActionInput["type"];
  // Discord asks for the reason already; this also stops an old cached command or a reason of spaces.
  const reasonProblem = missingReasonText(type, interaction.options.getString("reason"));
  if (reasonProblem) {
    await interaction.editReply(`❌ ${reasonProblem}`);
    return true;
  }
  // „minutes” e varianta veche, pe care o aplicație Discord neactualizată o mai poate trimite.
  const length = commandDuration(interaction.options.getInteger("timp"), interaction.options.getString("unitate"));
  if (length.problem) {
    await interaction.editReply(`❌ ${length.problem}`);
    return true;
  }
  const target = interaction.options.getUser("user");
  const channel = interaction.options.getChannel("channel");
  const role = interaction.options.getRole("role");
  let result: Awaited<ReturnType<typeof executeModerationAction>>;
  try {
    result = await executeModerationAction({
      guildId: interaction.guildId!,
      actorId: interaction.user.id,
      type,
      targetId: target?.id,
      channelId: channel?.id ?? (["warn", "purge", "slowmode", "lock", "unlock"].includes(type) ? interaction.channelId : undefined),
      roleId: role?.id,
      nickname: interaction.options.getString("nickname") ?? undefined,
      amount: interaction.options.getInteger("amount") ?? interaction.options.getInteger("seconds") ?? undefined,
      durationMinutes: length.minutes ?? interaction.options.getInteger("minutes") ?? undefined,
      reason: interaction.options.getString("reason") ?? undefined,
      idempotencyKey: `discord:${interaction.id}`,
    });
  } catch (error) {
    // The reply was deferred: without an answer, the person would only see the
    // bot "thinking" until Discord gives up. Say why the command was refused.
    logger.warn({ error, guildId: interaction.guildId, command: type }, "Moderation slash command was refused or failed");
    await interaction.editReply(`❌ ${moderationCommandErrorText(error)}`).catch(() => undefined);
    return true;
  }
  await interaction.editReply(`${result.pending ? "⏳" : "✅"} ${result.summary ?? "Acțiunea de moderare a fost aplicată."}${result.caseId ? ` Caz: \`${result.caseId}\`.` : ""}`);
  return true;
}

/**
 * What the person who used a staff command is told when it does not go
 * through. The bot's own refusals (permissions, hierarchy, a switched-off
 * command, …) are written for people and are shown as they are; anything
 * unexpected gets a general sentence, with the details left in the logs.
 */
export function moderationCommandErrorText(error: unknown): string {
  if (error instanceof DiscordAPIError) return `Discord a refuzat acțiunea: ${(error as Error).message}`.slice(0, 500);
  if (error instanceof Error && error.message) {
    const code = (error as { code?: unknown }).code;
    // Plain errors with a code (ECONNREFUSED, …) come from the system, not from the bot.
    const ownRefusal = (error.constructor === Error && code === undefined) || (typeof code === "string" && code.startsWith("MODERATION_"));
    if (ownRefusal) return error.message.slice(0, 500);
  }
  return "Acțiunea de moderare nu a putut fi aplicată. Încearcă din nou peste puțin timp.";
}

/** Discord's default member permissions provide UI guidance; engine checks remain authoritative. */
export const MODERATION_COMMAND_DEFAULT_PERMISSION = PermissionFlagsBits.ModerateMembers;