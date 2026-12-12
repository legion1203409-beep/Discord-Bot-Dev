/**
 * /voiceai — comenzile AI Voice Assistant. Configurarea și pornirea: doar ownerul,
 * administratorii, proprietarul botului și rolurile autorizate din site.
 * `/voiceai privacy` și `/voiceai sterge-datele-mele` sunt pentru oricine.
 */
import {
  ChannelType, EmbedBuilder, MessageFlags, PermissionFlagsBits, SlashCommandBuilder,
  type ButtonInteraction, type ChatInputCommandInteraction, type GuildMember,
} from "discord.js";
import { SUPER_ADMIN_ID } from "./constants";
import { canManageVoiceAi, VOICE_LIMITS } from "./voice-ai-core";
import { voiceAi, type VoiceResult } from "./voice-ai";

export const voiceAiCommand = new SlashCommandBuilder()
  .setName("voiceai")
  .setDescription("Oracolul în canalele vocale: transcriere cu acord, răspunsuri pe voce, rezumat pentru staff.")
  .setDMPermission(false)
  .addSubcommand((s) => s.setName("join").setDescription("Botul intră în canalul vocal (al tău sau cel ales).")
    .addChannelOption((o) => o.setName("canal").setDescription("Canalul vocal").addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice)))
  .addSubcommand((s) => s.setName("start").setDescription("Pornește transcrierea (doar pentru cine și-a dat acordul)."))
  .addSubcommand((s) => s.setName("stop").setDescription("Oprește transcrierea și trimite rezumatul staff-ului."))
  .addSubcommand((s) => s.setName("leave").setDescription("Oprește tot și scoate botul din canal."))
  .addSubcommand((s) => s.setName("status").setDescription("Ce face acum Oracolul în voce."))
  .addSubcommand((s) => s.setName("summary").setDescription("Rezumatul de până acum, doar pentru tine."))
  .addSubcommand((s) => s.setName("settings").setDescription("Setările curente (se schimbă din site)."))
  .addSubcommand((s) => s.setName("note").setDescription("Notiță privată pentru staff, în sesiunea curentă.")
    .addStringOption((o) => o.setName("text").setDescription("Ce vrei să notezi").setRequired(true).setMaxLength(1000)))
  .addSubcommand((s) => s.setName("privacy").setDescription("Ce ascultă botul, ce păstrează și cum oprești."))
  .addSubcommand((s) => s.setName("sterge-datele-mele").setDescription("Șterge tot ce ai spus în sesiunile vocale de pe server."))
  .addSubcommand((s) => s.setName("delete-session").setDescription("Șterge o sesiune, cu transcrierea și rezumatul ei.")
    .addIntegerOption((o) => o.setName("id").setDescription("Numărul sesiunii").setRequired(true).setMinValue(1)))
  .addSubcommand((s) => s.setName("add-knowledge").setDescription("Adaugă o informație pe care Oracolul o poate spune.")
    .addStringOption((o) => o.setName("titlu").setDescription("De exemplu: Regula 3").setRequired(true).setMaxLength(VOICE_LIMITS.knowledgeTitle))
    .addStringOption((o) => o.setName("text").setDescription("Informația").setRequired(true).setMaxLength(VOICE_LIMITS.knowledgeText)))
  .addSubcommand((s) => s.setName("remove-knowledge").setDescription("Scoate o informație.")
    .addStringOption((o) => o.setName("id").setDescription("Id-ul din /voiceai settings").setRequired(true).setMaxLength(24)))
  .addSubcommand((s) => s.setName("reload-knowledge").setDescription("Recitește informațiile salvate în site."));

const PUBLIC = new Set(["privacy", "sterge-datele-mele"]);
const reply = (result: VoiceResult) => (result.ok ? `✅ ${result.message}` : `⚠️ ${result.error}`);

export async function isVoiceManager(interaction: ChatInputCommandInteraction | ButtonInteraction): Promise<boolean> {
  if (!interaction.inGuild() || !interaction.guild) return false;
  const member = interaction.member as GuildMember;
  const settings = await voiceAi.settingsOf(interaction.guildId);
  return canManageVoiceAi({
    userId: interaction.user.id,
    isBotOwner: interaction.user.id === SUPER_ADMIN_ID,
    isGuildOwner: interaction.guild.ownerId === interaction.user.id,
    isAdministrator: Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)),
    roleIds: member?.roles?.cache?.keys?.() ?? [],
  }, settings);
}

export async function handleVoiceAiCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  const guild = interaction.guild;
  if (!guild) { await interaction.reply({ content: "Comanda merge doar pe un server.", flags: MessageFlags.Ephemeral }); return; }
  const sub = interaction.options.getSubcommand();
  if (!PUBLIC.has(sub) && !(await isVoiceManager(interaction))) {
    await interaction.reply({ content: "🔒 Doar ownerul, administratorii și rolurile autorizate din site pot folosi această comandă.", flags: MessageFlags.Ephemeral });
    return;
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const settings = await voiceAi.settingsOf(guild.id);

  switch (sub) {
    case "join": {
      const chosen = interaction.options.getChannel("canal");
      const own = (interaction.member as GuildMember).voice?.channelId ?? null;
      const channelId = chosen?.id ?? own;
      if (!channelId) { await interaction.editReply("Intră într-un canal vocal sau alege unul la `canal`."); return; }
      await interaction.editReply(reply(await voiceAi.join(guild, interaction.user.id, channelId)));
      return;
    }
    case "start": await interaction.editReply(reply(await voiceAi.start(guild.id))); return;
    case "stop": await interaction.editReply(reply(await voiceAi.end(guild.id, `Oprită de ${interaction.user.username}.`, { leave: false }))); return;
    case "leave": await interaction.editReply(reply(await voiceAi.end(guild.id, `Oprită de ${interaction.user.username}.`, { leave: true }))); return;
    case "status": {
      const s = voiceAi.status(guild.id);
      await interaction.editReply(s
        ? `🎙️ Sesiunea **#${s.id}** în <#${s.voiceChannelId}> — ${s.state === "listening" ? "🔴 transcrie" : s.state === "paused" ? "⏸️ pe pauză" : "în canal, nu ascultă"}.\nDe acord: ${s.consented} · replici: ${s.lines} · erori de transcriere: ${s.transcriptErrors}\nPornită <t:${Math.floor(Date.parse(s.startedAt) / 1000)}:R>.`
        : "Oracolul nu e în niciun canal vocal acum.");
      return;
    }
    case "summary": {
      const summary = await voiceAi.interim(guild.id);
      if (!summary) { await interaction.editReply("Nu e nicio sesiune pornită."); return; }
      const list = (items: string[]) => (items.length ? items.map((i) => `• ${i}`).join("\n") : "—");
      await interaction.editReply({ embeds: [new EmbedBuilder().setColor(0xe2b467).setTitle("🎙️ Rezumatul de până acum").setDescription(summary.overview || "—")
        .addFields({ name: "Subiecte", value: list(summary.topics).slice(0, 1000) }, { name: "Decizii", value: list(summary.decisions).slice(0, 1000) })] });
      return;
    }
    case "settings": {
      const k = settings.knowledge.map((e) => `\`${e.id}\` ${e.title}`).join("\n") || "—";
      await interaction.editReply([
        `**AI Voice Assistant** — ${settings.enabled ? "pornit" : "oprit"} · limba: ${settings.language} · voce: ${settings.voiceReplies ? settings.voice : "oprită"}`,
        `Canale vocale permise: ${settings.voiceChannelIds.map((id) => `<#${id}>`).join(", ") || "oricare"}`,
        `Status: ${settings.statusChannelId ? `<#${settings.statusChannelId}>` : "chat-ul canalului vocal"} · transcrieri: ${settings.transcriptChannelId ? `<#${settings.transcriptChannelId}>` : "—"} · rezumate: ${settings.summaryChannelId ? `<#${settings.summaryChannelId}>` : "neales"}`,
        `Durată maximă: ${settings.maxSessionMinutes} min · păstrare: ${settings.retentionDays} zile · transcrierea se păstrează: ${settings.keepTranscripts ? "da" : "nu"}`,
        `Informații (${settings.knowledge.length}):\n${k}`,
        "Le schimbi din site, la **AI Voice Assistant**.",
      ].join("\n"));
      return;
    }
    case "note": {
      const member = interaction.member as GuildMember;
      await interaction.editReply(reply(await voiceAi.note(guild.id, { id: interaction.user.id, name: member.displayName }, interaction.channelId, interaction.options.getString("text", true))));
      return;
    }
    case "privacy":
      await interaction.editReply([
        "🔒 **Ce face Oracolul în canalele vocale**",
        "• Ascultă **doar** după `/voiceai start` și **doar** pe cine apasă „Sunt de acord”. Ceilalți nu sunt ascultați deloc.",
        "• Când ascultă, are 🔴 în nume și mesajul din canal spune asta.",
        "• Audio-ul nu se salvează: fiecare bucată scurtă e transcrisă (OpenAI) și ștearsă imediat.",
        "• Tokenuri, parole, emailuri și numere de telefon sau card sunt ascunse din text.",
        `• Rezumatul ajunge doar la staff. ${settings.keepTranscripts ? `Transcrierea se păstrează ${settings.retentionDays} zile, doar pentru staff.` : "Transcrierea nu se păstrează după sesiune."}`,
        "• Oracolul nu dă sancțiuni: orice problemă semnalată e doar o recomandare.",
        "• Îți retragi acordul cu butonul „Nu / retrag acordul” și ștergi tot ce ai spus cu `/voiceai sterge-datele-mele`.",
      ].join("\n"));
      return;
    case "sterge-datele-mele": await interaction.editReply(reply(await voiceAi.forgetUser(guild.id, interaction.user.id))); return;
    case "delete-session": await interaction.editReply(reply(await voiceAi.deleteSession(guild.id, interaction.options.getInteger("id", true)))); return;
    case "add-knowledge": {
      if (settings.knowledge.length >= VOICE_LIMITS.knowledge) { await interaction.editReply(`⚠️ Sunt deja ${VOICE_LIMITS.knowledge} informații. Scoate una întâi.`); return; }
      let n = settings.knowledge.length + 1;
      while (settings.knowledge.some((k) => k.id === `k${n}`)) n += 1;
      const entry = { id: `k${n}`, title: interaction.options.getString("titlu", true), text: interaction.options.getString("text", true) };
      await voiceAi.saveSettings(guild.id, { ...settings, knowledge: [...settings.knowledge, entry] });
      await interaction.editReply(`✅ Adăugat \`${entry.id}\` — ${entry.title}. Oracolul o folosește de la următoarea întrebare.`);
      return;
    }
    case "remove-knowledge": {
      const id = interaction.options.getString("id", true).trim();
      if (!settings.knowledge.some((k) => k.id === id)) { await interaction.editReply(`⚠️ Nu există informația \`${id}\`. Vezi lista cu \`/voiceai settings\`.`); return; }
      await voiceAi.saveSettings(guild.id, { ...settings, knowledge: settings.knowledge.filter((k) => k.id !== id) });
      await interaction.editReply(`✅ Am scos \`${id}\`.`);
      return;
    }
    case "reload-knowledge": {
      const fresh = await voiceAi.reload(guild.id);
      await interaction.editReply(`✅ Am recitit setările: ${fresh.knowledge.length} informații.`);
      return;
    }
  }
}
