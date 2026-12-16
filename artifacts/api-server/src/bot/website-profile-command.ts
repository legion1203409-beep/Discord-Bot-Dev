import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";

export const MEMBER_PROFILE_URL = "https://codelinked.app/profil";

export const websiteProfileCommand = new SlashCommandBuilder()
  .setName("profil")
  .setDescription("Deschide profilul tău de membru pe site.");

export async function handleWebsiteProfileCommand(
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  const openProfile = new ButtonBuilder()
    .setLabel("Deschide profilul pe site")
    .setStyle(ButtonStyle.Link)
    .setURL(MEMBER_PROFILE_URL);

  await interaction.reply({
    content: "Profilul tău de membru este disponibil pe site:",
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(openProfile)],
    flags: MessageFlags.Ephemeral,
    allowedMentions: { parse: [] },
  });
}
