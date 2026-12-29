/**
 * Cutia cu sugestii.
 *
 * Membrii propun o idee (butonul din canal sau /sugestie), botul o pune în
 * canalul de sugestii cu voturi 👍 / 👎 și, dacă serverul vrea, un fir de
 * discuție. Când scorul (👍 minus 👎) atinge pragul, sugestia ajunge o dată pe
 * canalul staffului. Staff-ul o acceptă sau o respinge (cu motiv), iar autorul
 * află în privat.
 *
 * Canalul îl poate crea botul din panou, cu toate setările: membrii nu scriu
 * direct în el (doar prin buton), dar pot discuta în fire.
 */
import { CRIMSON } from "./brand";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type ForumChannel,
  type ChatInputCommandInteraction,
  type Guild,
  type GuildMember,
  type ModalSubmitInteraction,
  type OverwriteResolvable,
  type TextChannel,
  type User, type Message } from "discord.js";
import { pool } from "@workspace/db";
import { logger } from "../lib/logger";
import type { ModerationConfig } from "../moderation/config";
import { avatarOf, canAttach, renderCard } from "./cards";
import { getConfig } from "./moderation/engine";

export const SUGGESTION_PREFIX = "sugg_";
const MAX_LENGTH = 1_000;

export type SuggestionStatus = "open" | "accepted" | "rejected";

export type Suggestion = {
  id: number;
  guildId: string;
  channelId: string;
  messageId: string | null;
  authorId: string;
  body: string;
  status: SuggestionStatus;
  decidedBy: string | null;
  reason: string | null;
  forwardedAt: Date | null;
  createdAt: Date;
};

// ---------- baza de date ----------

let ready: Promise<void> | null = null;

/** Creat și de API la pornire, ca baza de date din dev să aibă tabelele înainte de Publish. */
export function ensureSuggestionsTables(): Promise<void> {
  ready ??= pool.query(`
    CREATE TABLE IF NOT EXISTS suggestions (
      id bigserial PRIMARY KEY,
      guild_id text NOT NULL,
      channel_id text NOT NULL,
      message_id text,
      author_id text NOT NULL,
      body text NOT NULL,
      status text NOT NULL DEFAULT 'open',
      decided_by text,
      reason text,
      forwarded_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      decided_at timestamptz
    );
    CREATE INDEX IF NOT EXISTS suggestions_guild_created_idx ON suggestions (guild_id, created_at);
    CREATE TABLE IF NOT EXISTS suggestion_votes (
      suggestion_id bigint NOT NULL,
      user_id text NOT NULL,
      vote smallint NOT NULL,
      CONSTRAINT suggestion_votes_pkey PRIMARY KEY (suggestion_id, user_id)
    );
  `).then(() => undefined).catch((error) => { ready = null; throw error; });
  return ready;
}

type Row = {
  id: string; guild_id: string; channel_id: string; message_id: string | null; author_id: string; body: string;
  status: SuggestionStatus; decided_by: string | null; reason: string | null; forwarded_at: Date | null; created_at: Date;
};
const fromRow = (row: Row): Suggestion => ({
  id: Number(row.id), guildId: row.guild_id, channelId: row.channel_id, messageId: row.message_id, authorId: row.author_id,
  body: row.body, status: row.status, decidedBy: row.decided_by, reason: row.reason, forwardedAt: row.forwarded_at, createdAt: row.created_at,
});

export async function getSuggestion(id: number): Promise<Suggestion | null> {
  await ensureSuggestionsTables();
  const { rows } = await pool.query<Row>("SELECT * FROM suggestions WHERE id = $1", [id]);
  return rows[0] ? fromRow(rows[0]) : null;
}

export async function voteCounts(id: number): Promise<{ up: number; down: number }> {
  const { rows } = await pool.query<{ up: string; down: string }>(
    "SELECT COUNT(*) FILTER (WHERE vote = 1) AS up, COUNT(*) FILTER (WHERE vote = -1) AS down FROM suggestion_votes WHERE suggestion_id = $1",
    [id],
  );
  return { up: Number(rows[0]?.up ?? 0), down: Number(rows[0]?.down ?? 0) };
}

/**
 * Votul unui membru: același buton încă o dată îl retrage, celălalt îl schimbă.
 * Returnează ce a rămas: 1, -1 sau 0.
 */
export async function castVote(id: number, userId: string, vote: 1 | -1): Promise<1 | -1 | 0> {
  const { rows } = await pool.query<{ vote: number }>("SELECT vote FROM suggestion_votes WHERE suggestion_id = $1 AND user_id = $2", [id, userId]);
  if (rows[0]?.vote === vote) {
    await pool.query("DELETE FROM suggestion_votes WHERE suggestion_id = $1 AND user_id = $2", [id, userId]);
    return 0;
  }
  await pool.query(
    `INSERT INTO suggestion_votes (suggestion_id, user_id, vote) VALUES ($1, $2, $3)
     ON CONFLICT (suggestion_id, user_id) DO UPDATE SET vote = EXCLUDED.vote`,
    [id, userId, vote],
  );
  return vote;
}

export type MemberSuggestion = { id: number; body: string; status: SuggestionStatus; up: number; down: number; at: string; url: string | null };

/** Pentru profil: ultimele idei ale membrului; la ceilalți se văd doar cele acceptate. */
export async function memberSuggestions(guildId: string, userId: string, onlyAccepted: boolean, limit = 5): Promise<{ total: number; items: MemberSuggestion[] }> {
  await ensureSuggestionsTables();
  const { rows } = await pool.query<Row & { up: number; down: number; total: number }>(
    `SELECT s.*, COUNT(*) OVER ()::int AS total,
            (SELECT COUNT(*) FROM suggestion_votes v WHERE v.suggestion_id = s.id AND v.vote = 1)::int AS up,
            (SELECT COUNT(*) FROM suggestion_votes v WHERE v.suggestion_id = s.id AND v.vote = -1)::int AS down
       FROM suggestions s
      WHERE s.guild_id = $1 AND s.author_id = $2 AND s.message_id IS NOT NULL AND ($3::boolean IS FALSE OR s.status = 'accepted')
      ORDER BY s.created_at DESC LIMIT $4`,
    [guildId, userId, onlyAccepted, limit],
  );
  return {
    total: rows[0]?.total ?? 0,
    items: rows.map((row) => ({
      id: Number(row.id), body: row.body.replace(/\s+/g, " ").trim().slice(0, 180), status: row.status, up: row.up, down: row.down, at: row.created_at.toISOString(),
      url: `https://discord.com/channels/${row.guild_id}/${row.channel_id}/${row.message_id}`,
    })),
  };
}

/** Când a scris membrul ultima sugestie pe server, pentru pauza dintre ele. */
async function lastSuggestionAt(guildId: string, userId: string): Promise<Date | null> {
  const { rows } = await pool.query<{ created_at: Date }>(
    "SELECT created_at FROM suggestions WHERE guild_id = $1 AND author_id = $2 ORDER BY created_at DESC LIMIT 1",
    [guildId, userId],
  );
  return rows[0]?.created_at ?? null;
}

// ---------- cum arată ----------

const COLORS: Record<SuggestionStatus, number> = { open: CRIMSON, accepted: 0x3ba55d, rejected: 0xed4245 };
const STATUS_TEXT: Record<SuggestionStatus, string> = {
  open: "🗳️ În vot",
  accepted: "✅ Acceptată",
  rejected: "⛔ Respinsă",
};

/** Bara de voturi din embed: 10 pătrățele și procentul celor care vor ideea. */
export function voteBar(votes: { up: number; down: number }): string {
  const total = votes.up + votes.down;
  if (!total) return "⬛".repeat(10);
  const share = votes.up / total;
  // Cine are măcar un vot se vede în bară.
  const green = Math.min(votes.down ? 9 : 10, Math.max(votes.up ? 1 : 0, Math.round(share * 10)));
  return `${"🟩".repeat(green)}${"🟥".repeat(10 - green)} **${Math.round(share * 100)}%**`;
}

/** Cardul de deasupra sugestiei; la hotărâre primește ștampila și rezultatul. */
async function suggestionCard(channel: Parameters<typeof canAttach>[0], suggestion: Suggestion, author: User | null, votes: { up: number; down: number }) {
  if (!canAttach(channel)) return null;
  return renderCard({
    kind: "suggestion", id: suggestion.id, status: suggestion.status, up: votes.up, down: votes.down,
    name: author?.globalName ?? author?.username ?? "Un membru", avatar: await avatarOf(author),
  }, suggestion.guildId);
}

export function suggestionEmbed(
  suggestion: Pick<Suggestion, "id" | "body" | "status" | "decidedBy" | "reason">,
  author: { name: string; avatarUrl?: string | null },
  votes: { up: number; down: number },
) {
  const score = votes.up - votes.down;
  const embed = new EmbedBuilder()
    .setColor(COLORS[suggestion.status])
    .setAuthor({ name: `Sugestie de la ${author.name}`.slice(0, 256), iconURL: author.avatarUrl ?? undefined })
    .setDescription(suggestion.body.slice(0, 4_000))
    .addFields(
      { name: "Stare", value: STATUS_TEXT[suggestion.status], inline: true },
      { name: "Voturi", value: `${voteBar(votes)}\n👍 ${votes.up} · 👎 ${votes.down} · scor **${score > 0 ? "+" : ""}${score}**`, inline: true },
    )
    .setFooter({ text: `Sugestia #${suggestion.id}` });
  if (suggestion.status !== "open") {
    const who = suggestion.decidedBy ? `<@${suggestion.decidedBy}>` : "staff";
    embed.addFields({ name: suggestion.status === "accepted" ? "Acceptată de" : "Respinsă de", value: `${who}${suggestion.reason ? `\n> ${suggestion.reason.slice(0, 900)}` : ""}` });
  }
  return embed;
}

export function suggestionRows(id: number, votes: { up: number; down: number }, status: SuggestionStatus) {
  const closed = status !== "open";
  const vote = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`${SUGGESTION_PREFIX}up_${id}`).setEmoji("👍").setLabel(String(votes.up)).setStyle(ButtonStyle.Success).setDisabled(closed),
    new ButtonBuilder().setCustomId(`${SUGGESTION_PREFIX}down_${id}`).setEmoji("👎").setLabel(String(votes.down)).setStyle(ButtonStyle.Danger).setDisabled(closed),
  );
  if (closed) return [vote];
  const staff = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`${SUGGESTION_PREFIX}accept_${id}`).setLabel("Acceptă").setEmoji("✅").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`${SUGGESTION_PREFIX}reject_${id}`).setLabel("Respinge").setEmoji("⛔").setStyle(ButtonStyle.Secondary),
  );
  return [vote, staff];
}

/** Mesajul fixat din canal, cu butonul care deschide formularul. */
export function suggestionsIntro(config: ModerationConfig["suggestions"]) {
  return {
    embeds: [new EmbedBuilder()
      .setColor(COLORS.open)
      .setTitle("💡 Cutia cu sugestii")
      .setDescription([
        "Ai o idee pentru server? Apasă butonul de mai jos și scrie-o.",
        "",
        "• Toată lumea votează cu 👍 sau 👎.",
        `• Ideile care strâng **${config.threshold}** voturi peste ajung la staff.`,
        "• Staff-ul îți răspunde, iar tu afli în privat dacă a fost acceptată.",
        config.postChannelId ? `• Ideile apar în <#${config.postChannelId}>, fiecare cu discuția ei.` : config.threads ? "• Fiecare sugestie are firul ei de discuție." : "",
      ].filter(Boolean).join("\n"))],
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(`${SUGGESTION_PREFIX}new`).setLabel("Propune o idee").setEmoji("💡").setStyle(ButtonStyle.Primary),
    )],
  };
}

/** Mesajul cu „Propune o idee” din canal: întâi între cele fixate, apoi între ultimele. */
export async function findSuggestionsIntro(guild: Guild, config: ModerationConfig["suggestions"]) {
  if (!config.enabled || !config.channelId) return null;
  const channel = await guild.channels.fetch(config.channelId).catch(() => null);
  if (!channel?.isTextBased()) return null;
  const mine = (message: Message) => message.author.id === guild.client.user.id && JSON.stringify(message.components).includes(`"${SUGGESTION_PREFIX}new"`);
  const pinned = await channel.messages.fetchPins().catch(() => null);
  return pinned?.items.find(({ message }) => mine(message))?.message ?? (await channel.messages.fetch({ limit: 100 }).catch(() => null))?.find(mine) ?? null;
}

function suggestionModal() {
  return new ModalBuilder().setCustomId(`${SUGGESTION_PREFIX}submit`).setTitle("Propune o idee").addComponents(
    new ActionRowBuilder<TextInputBuilder>().addComponents(
      new TextInputBuilder().setCustomId("body").setLabel("Ideea ta").setStyle(TextInputStyle.Paragraph)
        .setPlaceholder("Ce ai vrea să apară sau să se schimbe pe server, și de ce?").setMinLength(10).setMaxLength(MAX_LENGTH).setRequired(true),
    ),
  );
}

function reasonModal(kind: "accept" | "reject", id: number) {
  return new ModalBuilder().setCustomId(`${SUGGESTION_PREFIX}reason_${kind}_${id}`)
    .setTitle(kind === "accept" ? `Acceptă sugestia #${id}` : `Respinge sugestia #${id}`).addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder().setCustomId("reason").setLabel("Motivul (îl vede și autorul)").setStyle(TextInputStyle.Paragraph)
          .setPlaceholder(kind === "accept" ? "De ex.: o facem săptămâna viitoare." : "De ex.: există deja canalul #...").setMaxLength(900).setRequired(false),
      ),
    );
}

// ---------- cine e staff ----------

export function isSuggestionStaff(member: GuildMember | null | undefined, config: ModerationConfig): boolean {
  if (!member) return false;
  if (member.permissions.has(PermissionFlagsBits.Administrator) || member.permissions.has(PermissionFlagsBits.ManageGuild)) return true;
  return config.permissions.staffRoleIds.some((roleId) => member.roles.cache.has(roleId));
}

// ---------- canalele, create de bot ----------

/**
 * Creează (sau refolosește) canalul de sugestii cu setările lui: toată lumea îl
 * vede, nimeni nu scrie direct în el, firele sunt deschise; botul poate scrie,
 * face fire și fixa mesajul cu butonul. Pune și mesajul cu butonul.
 */
export async function provisionSuggestionsChannel(guild: Guild, config: ModerationConfig): Promise<{ id: string; name: string; created: boolean }> {
  const botId = guild.members.me?.id ?? guild.client.user.id;
  const existing = config.suggestions.channelId ? guild.channels.cache.get(config.suggestions.channelId) : null;
  if (existing && existing.type === ChannelType.GuildText) return { id: existing.id, name: existing.name, created: false };
  const overwrites: OverwriteResolvable[] = [
    {
      id: guild.roles.everyone.id,
      allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.SendMessagesInThreads, PermissionFlagsBits.AddReactions],
      deny: [PermissionFlagsBits.SendMessages, PermissionFlagsBits.CreatePublicThreads, PermissionFlagsBits.CreatePrivateThreads],
    },
    {
      id: botId,
      allow: [
        PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.CreatePublicThreads, PermissionFlagsBits.ManageThreads, PermissionFlagsBits.SendMessagesInThreads, PermissionFlagsBits.ManageMessages,
      ],
    },
  ];
  const channel = await guild.channels.create({
    name: "💡・sugestii",
    type: ChannelType.GuildText,
    topic: "Propune o idee cu butonul din mesajul fixat sau cu /sugestie. Votează cu 👍 / 👎, discută în fir.",
    permissionOverwrites: overwrites,
    reason: "Cutia cu sugestii, creată din panou",
  });
  const intro = await channel.send(suggestionsIntro(config.suggestions)).catch(() => null);
  await intro?.pin().catch(() => undefined);
  return { id: channel.id, name: channel.name, created: true };
}

/**
 * Forumul unde apar sugestiile la vot: fiecare idee e o postare separată,
 * cu etichetele În vot / Acceptată / Respinsă. Membrii nu fac postări direct
 * (doar prin buton), dar pot discuta în fiecare postare.
 */
export async function provisionSuggestionsPostChannel(guild: Guild, config: ModerationConfig): Promise<{ id: string; name: string; created: boolean }> {
  const existing = config.suggestions.postChannelId ? guild.channels.cache.get(config.suggestions.postChannelId) : null;
  if (existing && (existing.type === ChannelType.GuildForum || existing.type === ChannelType.GuildText)) return { id: existing.id, name: existing.name, created: false };
  const botId = guild.members.me?.id ?? guild.client.user.id;
  const parent = config.suggestions.channelId ? guild.channels.cache.get(config.suggestions.channelId)?.parentId ?? null : null;
  const forum = await guild.channels.create({
    name: "💡・idei-la-vot",
    type: ChannelType.GuildForum,
    parent,
    topic: "Fiecare idee e o postare separată. Votează cu 👍 / 👎 și discută în postare. Propui din canalul de sugestii.",
    availableTags: (["open", "accepted", "rejected"] as SuggestionStatus[]).map((status) => ({ name: FORUM_TAGS[status].name, emoji: { id: null, name: FORUM_TAGS[status].emoji }, moderated: true })),
    permissionOverwrites: [
      {
        id: guild.roles.everyone.id,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.SendMessagesInThreads, PermissionFlagsBits.AddReactions],
        deny: [PermissionFlagsBits.SendMessages, PermissionFlagsBits.CreatePublicThreads],
      },
      {
        id: botId,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.SendMessagesInThreads, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.ManageThreads, PermissionFlagsBits.CreatePublicThreads, PermissionFlagsBits.ReadMessageHistory],
      },
    ],
    reason: "Forumul cu sugestiile la vot, creat din panou",
  });
  return { id: forum.id, name: forum.name, created: true };
}

/** Canalul privat unde ajung sugestiile populare: doar staffului și botul îl văd. */
export async function provisionSuggestionsStaffChannel(guild: Guild, config: ModerationConfig): Promise<{ id: string; name: string; created: boolean }> {
  const existing = config.suggestions.staffChannelId ? guild.channels.cache.get(config.suggestions.staffChannelId) : null;
  if (existing && existing.type === ChannelType.GuildText) return { id: existing.id, name: existing.name, created: false };
  const botId = guild.members.me?.id ?? guild.client.user.id;
  const channel = await guild.channels.create({
    name: "💡・sugestii-staff",
    type: ChannelType.GuildText,
    topic: "Sugestiile care au strâns destule voturi. Acceptă sau respinge-le din canalul de sugestii.",
    permissionOverwrites: [
      { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: botId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks] },
      ...config.permissions.staffRoleIds.map((roleId) => ({ id: roleId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory] })),
    ],
    reason: "Canalul staffului pentru sugestii, creat din panou",
  });
  return { id: channel.id, name: channel.name, created: true };
}

// ---------- interacțiuni ----------

async function refresh(interaction: ButtonInteraction | ModalSubmitInteraction, suggestion: Suggestion) {
  const votes = await voteCounts(suggestion.id);
  const author = await interaction.client.users.fetch(suggestion.authorId).catch(() => null);
  const payload = {
    embeds: [suggestionEmbed(suggestion, { name: author?.globalName ?? author?.username ?? "un membru", avatarUrl: author?.displayAvatarURL() }, votes)],
    components: suggestionRows(suggestion.id, votes, suggestion.status),
  };
  return { votes, payload, author };
}

async function openModal(interaction: ButtonInteraction | ChatInputCommandInteraction) {
  if (!interaction.guildId) {
    await interaction.reply({ content: "Sugestiile se fac de pe server.", flags: MessageFlags.Ephemeral });
    return;
  }
  const config = await getConfig(interaction.guildId);
  if (!config.suggestions.enabled || !config.suggestions.channelId) {
    await interaction.reply({ content: "Cutia cu sugestii nu e pornită pe acest server.", flags: MessageFlags.Ephemeral });
    return;
  }
  await interaction.showModal(suggestionModal());
}

export async function handleSuggestionCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  await openModal(interaction);
}

async function submit(interaction: ModalSubmitInteraction) {
  const guild = interaction.guild;
  if (!guild) return;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const config = await getConfig(guild.id);
  const settings = config.suggestions;
  if (!settings.enabled || !settings.channelId) {
    await interaction.editReply({ content: "Cutia cu sugestii nu e pornită pe acest server." });
    return;
  }
  const body = interaction.fields.getTextInputValue("body").trim().slice(0, MAX_LENGTH);
  if (body.length < 10) {
    await interaction.editReply({ content: "Scrie puțin mai mult, ca să se înțeleagă ideea." });
    return;
  }
  await ensureSuggestionsTables();
  const last = await lastSuggestionAt(guild.id, interaction.user.id);
  const waitMs = last ? last.getTime() + settings.cooldownMinutes * 60_000 - Date.now() : 0;
  if (waitMs > 0) {
    await interaction.editReply({ content: `Ai trimis de curând o sugestie. Mai așteaptă ${Math.ceil(waitMs / 60_000)} min.` });
    return;
  }
  // Sugestiile apar în canalul de vot, dacă e ales; altfel în canalul cu butonul.
  const target = guild.channels.cache.get(settings.postChannelId ?? settings.channelId);
  if (!target || (target.type !== ChannelType.GuildForum && !target.isTextBased())) {
    await interaction.editReply({ content: "Canalul de sugestii nu mai există. Spune-i unui admin să-l refacă din panou." });
    return;
  }
  const { rows } = await pool.query<Row>(
    "INSERT INTO suggestions (guild_id, channel_id, author_id, body) VALUES ($1, $2, $3, $4) RETURNING *",
    [guild.id, target.id, interaction.user.id, body],
  );
  const suggestion = fromRow(rows[0]!);
  const votes = { up: 0, down: 0 };
  const card = await suggestionCard(target, suggestion, interaction.user, votes);
  const payload = {
    ...(card ? { files: [card] } : {}),
    embeds: [suggestionEmbed(suggestion, { name: interaction.user.globalName ?? interaction.user.username, avatarUrl: interaction.user.displayAvatarURL() }, votes)],
    components: suggestionRows(suggestion.id, votes, "open"),
    allowedMentions: { parse: [] as never[] },
  };
  const title = `💡 #${suggestion.id} · ${body.replace(/\s+/g, " ").slice(0, 80)}`;
  try {
    let url: string;
    if (target.type === ChannelType.GuildForum) {
      // Pe forum, fiecare idee e o postare separată (o „ramură”), cu discuția ei și eticheta de stare.
      const forum = target as ForumChannel;
      const thread = await forum.threads.create({ name: title.slice(0, 100), message: payload, appliedTags: forumTag(forum, "open") });
      const starter = await thread.fetchStarterMessage();
      await pool.query("UPDATE suggestions SET channel_id = $2, message_id = $3 WHERE id = $1", [suggestion.id, thread.id, starter?.id ?? null]);
      url = thread.url;
    } else {
      const message = await (target as TextChannel).send(payload);
      await pool.query("UPDATE suggestions SET message_id = $2 WHERE id = $1", [suggestion.id, message.id]);
      if (settings.threads) {
        await message.startThread({ name: title.replace(/^💡 /, "💬 ").slice(0, 100), autoArchiveDuration: 10_080 }).catch(() => null);
      }
      url = message.url;
    }
    await interaction.editReply({ content: `💡 Sugestia ta a fost publicată: ${url}` });
  } catch (error) {
    await pool.query("DELETE FROM suggestions WHERE id = $1", [suggestion.id]);
    logger.warn({ err: error, guildId: guild.id }, "Could not post suggestion");
    await interaction.editReply({ content: "Botul nu poate scrie în canalul de sugestii. Spune-i unui admin." });
  }
}

const FORUM_TAGS: Record<SuggestionStatus, { name: string; emoji: string }> = {
  open: { name: "În vot", emoji: "🗳️" },
  accepted: { name: "Acceptată", emoji: "✅" },
  rejected: { name: "Respinsă", emoji: "⛔" },
};

/** Eticheta forumului pentru starea sugestiei (dacă forumul o are). */
function forumTag(forum: ForumChannel, status: SuggestionStatus): string[] {
  const tag = forum.availableTags.find((item) => item.name === FORUM_TAGS[status].name);
  return tag ? [tag.id] : [];
}

/** Când scorul atinge pragul, sugestia ajunge o singură dată la staff. */
async function maybeForward(interaction: ButtonInteraction, suggestion: Suggestion, votes: { up: number; down: number }, config: ModerationConfig) {
  const settings = config.suggestions;
  if (suggestion.forwardedAt || !settings.staffChannelId || votes.up - votes.down < settings.threshold) return;
  const { rowCount } = await pool.query("UPDATE suggestions SET forwarded_at = now() WHERE id = $1 AND forwarded_at IS NULL", [suggestion.id]);
  if (!rowCount) return;
  const staffChannel = interaction.guild?.channels.cache.get(settings.staffChannelId);
  if (!staffChannel?.isTextBased()) return;
  const link = `https://discord.com/channels/${suggestion.guildId}/${suggestion.channelId}/${suggestion.messageId}`;
  await staffChannel.send({
    embeds: [new EmbedBuilder().setColor(COLORS.open).setTitle(`🔥 Sugestie populară · #${suggestion.id}`)
      .setDescription(`${suggestion.body.slice(0, 1_500)}\n\n👍 ${votes.up} · 👎 ${votes.down}`)
      .addFields({ name: "Autor", value: `<@${suggestion.authorId}>`, inline: true })],
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(link).setLabel("Vezi și decide"),
    )],
    allowedMentions: { parse: [] },
  }).catch((error) => logger.warn({ err: error, guildId: suggestion.guildId }, "Could not forward suggestion"));
}

export async function handleSuggestionButton(interaction: ButtonInteraction): Promise<boolean> {
  if (!interaction.customId.startsWith(SUGGESTION_PREFIX)) return false;
  if (interaction.customId === `${SUGGESTION_PREFIX}new`) {
    await openModal(interaction);
    return true;
  }
  const match = interaction.customId.match(/^sugg_(up|down|accept|reject)_(\d+)$/);
  if (!match || !interaction.guildId) return false;
  const id = Number(match[2]);
  const suggestion = await getSuggestion(id);
  if (!suggestion || suggestion.guildId !== interaction.guildId) {
    await interaction.reply({ content: "Sugestia nu mai există.", flags: MessageFlags.Ephemeral });
    return true;
  }
  const config = await getConfig(interaction.guildId);
  if (match[1] === "accept" || match[1] === "reject") {
    if (!isSuggestionStaff(interaction.member as GuildMember, config)) {
      await interaction.reply({ content: "🛡️ Doar staff-ul poate accepta sau respinge sugestii.", flags: MessageFlags.Ephemeral });
      return true;
    }
    if (suggestion.status !== "open") {
      await interaction.reply({ content: "Sugestia a fost deja hotărâtă.", flags: MessageFlags.Ephemeral });
      return true;
    }
    await interaction.showModal(reasonModal(match[1], id));
    return true;
  }
  if (suggestion.status !== "open") {
    await interaction.reply({ content: "Votul s-a închis: sugestia a fost deja hotărâtă.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (suggestion.authorId === interaction.user.id) {
    await interaction.reply({ content: "Nu poți vota propria sugestie.", flags: MessageFlags.Ephemeral });
    return true;
  }
  const now = await castVote(id, interaction.user.id, match[1] === "up" ? 1 : -1);
  const { votes, payload } = await refresh(interaction, suggestion);
  await interaction.update(payload);
  await interaction.followUp({
    content: now === 0 ? "Ți-ai retras votul." : now === 1 ? "👍 Ai votat pentru." : "👎 Ai votat împotrivă.",
    flags: MessageFlags.Ephemeral,
  }).catch(() => undefined);
  await maybeForward(interaction, suggestion, votes, config);
  return true;
}

export async function handleSuggestionModal(interaction: ModalSubmitInteraction): Promise<boolean> {
  if (interaction.customId === `${SUGGESTION_PREFIX}submit`) {
    await submit(interaction);
    return true;
  }
  const match = interaction.customId.match(/^sugg_reason_(accept|reject)_(\d+)$/);
  if (!match || !interaction.guildId) return false;
  const config = await getConfig(interaction.guildId);
  if (!isSuggestionStaff(interaction.member as GuildMember, config)) {
    await interaction.reply({ content: "🛡️ Doar staff-ul poate hotărî sugestii.", flags: MessageFlags.Ephemeral });
    return true;
  }
  const status: SuggestionStatus = match[1] === "accept" ? "accepted" : "rejected";
  const reason = interaction.fields.getTextInputValue("reason").trim() || null;
  const { rows } = await pool.query<Row>(
    `UPDATE suggestions SET status = $2, decided_by = $3, reason = $4, decided_at = now()
     WHERE id = $1 AND guild_id = $5 AND status = 'open' RETURNING *`,
    [Number(match[2]), status, interaction.user.id, reason, interaction.guildId],
  );
  if (!rows[0]) {
    await interaction.reply({ content: "Sugestia a fost deja hotărâtă.", flags: MessageFlags.Ephemeral });
    return true;
  }
  // Cardul cu ștampila durează; Discord așteaptă răspunsul cel mult 3 secunde.
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const suggestion = fromRow(rows[0]);
  const { votes, payload, author } = await refresh(interaction, suggestion);
  const channel = interaction.guild?.channels.cache.get(suggestion.channelId)
    ?? await interaction.guild?.channels.fetch(suggestion.channelId).catch(() => null);
  if (channel?.isTextBased() && suggestion.messageId) {
    const message = await channel.messages.fetch(suggestion.messageId).catch(() => null);
    const card = message ? await suggestionCard(channel, suggestion, author, votes) : null;
    // Cardul nou îl înlocuiește pe cel vechi.
    await message?.edit({ ...payload, ...(card ? { files: [card], attachments: [] } : {}) }).catch(() => undefined);
    if (message?.thread) await message.thread.setLocked(true).catch(() => undefined);
  }
  // O postare de pe forum: eticheta nouă, apoi închisă.
  if (channel?.isThread() && channel.parent?.type === ChannelType.GuildForum) {
    const tags = forumTag(channel.parent as ForumChannel, status);
    if (tags.length) await channel.setAppliedTags(tags).catch(() => undefined);
    await channel.setLocked(true).catch(() => undefined);
  }
  await author?.send({
    embeds: [new EmbedBuilder().setColor(COLORS[status])
      .setTitle(status === "accepted" ? "✅ Sugestia ta a fost acceptată" : "⛔ Sugestia ta a fost respinsă")
      .setDescription(`Pe **${interaction.guild?.name ?? "server"}**:\n> ${suggestion.body.slice(0, 600)}${reason ? `\n\n**Motiv:** ${reason}` : ""}`)],
  }).catch(() => undefined);
  await interaction.editReply({ content: status === "accepted" ? "✅ Sugestia a fost acceptată; autorul a aflat în privat." : "⛔ Sugestia a fost respinsă; autorul a aflat în privat." });
  return true;
}
