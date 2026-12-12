/**
 * Blocarea botului cu coduri de activare.
 *
 * Botul funcționează doar pe serverul principal și pe serverele activate cu un cod.
 * Pe un server blocat botul rămâne, dar nu face nimic: evenimentele de acolo nu mai
 * ajung la module, iar orice comandă primește doar mesajul că botul e blocat.
 * Excepție: /activare, cu care un administrator pune codul primit.
 *
 * Codurile le face doar proprietarul botului (SUPER_ADMIN_ID): pe site sau cu /cod-nou,
 * comandă care există doar pe serverul principal. Un cod merge pe un singur server;
 * dacă proprietarul șterge codul, serverul se blochează din nou.
 */
import { pool } from "@workspace/db";
import {
  ChannelType, EmbedBuilder, Guild, MessageFlags, PermissionFlagsBits, SlashCommandBuilder,
  type ChatInputCommandInteraction, type Client, type Interaction, type TextChannel,
} from "discord.js";
import { SUPER_ADMIN_ID } from "./constants";
import { logger } from "../lib/logger";
import {
  ALWAYS_PASS_EVENTS, AttemptLimiter, MAIN_GUILD_ID, generateLicenseCode, guildIdFromEventArgs, normalizeLicenseCode,
} from "./license-core";
import { isGuildLicensed, licenseCodeOf, markGuildLicensed, setLicensedGuilds, unmarkGuildLicensed } from "./license-state";

export { MAIN_GUILD_ID } from "./license-core";
export { isGuildLicensed, licenseCodeOf } from "./license-state";

export type LicenseCode = {
  code: string;
  note: string;
  createdBy: string;
  createdAt: string;
  guildId: string | null;
  guildName: string | null;
  usedBy: string | null;
  usedAt: string | null;
};

const LOCK_COLOR = 0xe2b467;

/* ------------------------------------------------------------------ */
/* Baza de date și lista serverelor active                             */
/* ------------------------------------------------------------------ */

let tableReady: Promise<void> | null = null;
export function ensureLicenseTable(): Promise<void> {
  if (!tableReady) {
    tableReady = pool.query(`
      CREATE TABLE IF NOT EXISTS bot_license_codes (
        code text PRIMARY KEY,
        note text NOT NULL DEFAULT '',
        created_by text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        guild_id text UNIQUE,
        guild_name text,
        used_by text,
        used_at timestamptz
      )
    `).then(() => undefined).catch((error: unknown) => { tableReady = null; throw error; });
  }
  return tableReady;
}

export async function loadLicenses(): Promise<void> {
  await ensureLicenseTable();
  const result = await pool.query<{ code: string; guild_id: string }>("SELECT code, guild_id FROM bot_license_codes WHERE guild_id IS NOT NULL");
  setLicensedGuilds(result.rows.map((row) => ({ guildId: row.guild_id, code: row.code })));
}

const toCode = (row: Record<string, unknown>): LicenseCode => ({
  code: String(row.code),
  note: String(row.note ?? ""),
  createdBy: String(row.created_by),
  createdAt: new Date(row.created_at as string).toISOString(),
  guildId: (row.guild_id as string | null) ?? null,
  guildName: (row.guild_name as string | null) ?? null,
  usedBy: (row.used_by as string | null) ?? null,
  usedAt: row.used_at ? new Date(row.used_at as string).toISOString() : null,
});

export async function listLicenseCodes(): Promise<LicenseCode[]> {
  await ensureLicenseTable();
  const result = await pool.query("SELECT * FROM bot_license_codes ORDER BY created_at DESC LIMIT 500");
  return result.rows.map(toCode);
}

export async function createLicenseCode(createdBy: string, note: string): Promise<LicenseCode> {
  await ensureLicenseTable();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = generateLicenseCode();
    const result = await pool.query(
      "INSERT INTO bot_license_codes (code, note, created_by) VALUES ($1, $2, $3) ON CONFLICT (code) DO NOTHING RETURNING *",
      [code, note.trim().slice(0, 120), createdBy],
    );
    if (result.rows[0]) return toCode(result.rows[0]);
  }
  throw new Error("Nu am putut genera un cod unic.");
}

/* Ce se întâmplă cu botul când un server se activează sau se blochează (le leagă index.ts). */
type Hooks = { onActivate?: (guild: Guild) => void; onLock?: (guildId: string) => void };
let hooks: Hooks = {};
let gateClient: Client | null = null;

/** Șterge codul. Dacă era folosit, serverul lui se blochează din nou. */
export async function deleteLicenseCode(code: string): Promise<{ deleted: boolean; guildId: string | null }> {
  await ensureLicenseTable();
  const result = await pool.query<{ guild_id: string | null }>("DELETE FROM bot_license_codes WHERE code = $1 RETURNING guild_id", [code]);
  const row = result.rows[0];
  if (!row) return { deleted: false, guildId: null };
  if (row.guild_id) {
    unmarkGuildLicensed(row.guild_id);
    if (row.guild_id !== MAIN_GUILD_ID) {
      hooks.onLock?.(row.guild_id);
      const guild = gateClient?.guilds.cache.get(row.guild_id);
      if (guild) void sendLockedNotice(guild, "Codul de activare al acestui server a fost retras.");
    }
  }
  return { deleted: true, guildId: row.guild_id };
}

export type ActivationResult =
  | { ok: true; code: string }
  | { ok: false; reason: "invalid" | "unknown" | "used" | "already" | "limited" | "main" };

const limiter = new AttemptLimiter();

/** Pune codul pe server. Codul trebuie să existe și să nu fie folosit. */
export async function activateGuild(guild: { id: string; name: string }, input: string, userId: string): Promise<ActivationResult> {
  if (guild.id === MAIN_GUILD_ID) return { ok: false, reason: "main" };
  if (licenseCodeOf(guild.id)) return { ok: false, reason: "already" };
  if (limiter.blocked(guild.id)) return { ok: false, reason: "limited" };
  const code = normalizeLicenseCode(input);
  if (!code) { limiter.fail(guild.id); return { ok: false, reason: "invalid" }; }
  await ensureLicenseTable();
  let result;
  try {
    result = await pool.query(
      "UPDATE bot_license_codes SET guild_id = $2, guild_name = $3, used_by = $4, used_at = now() WHERE code = $1 AND guild_id IS NULL RETURNING code",
      [code, guild.id, guild.name.slice(0, 100), userId],
    );
  } catch (error) {
    if ((error as { code?: string }).code === "23505") return { ok: false, reason: "already" };
    throw error;
  }
  if (!result.rows[0]) {
    limiter.fail(guild.id);
    const exists = await pool.query("SELECT 1 FROM bot_license_codes WHERE code = $1", [code]);
    return { ok: false, reason: exists.rows.length ? "used" : "unknown" };
  }
  markGuildLicensed(guild.id, code);
  return { ok: true, code };
}

/* ------------------------------------------------------------------ */
/* Comenzile                                                           */
/* ------------------------------------------------------------------ */

export const activateCommand = new SlashCommandBuilder()
  .setName("activare")
  .setDescription("Activează botul pe acest server cu codul primit de la proprietarul botului.")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .setDMPermission(false)
  .addStringOption((option) => option.setName("cod").setDescription("Codul de activare, de forma RC-XXXX-XXXX-XXXX").setRequired(true).setMaxLength(40));

/** Există doar pe serverul principal și o vede doar cine are Administrator acolo; o folosește doar proprietarul. */
export const newCodeCommand = new SlashCommandBuilder()
  .setName("cod-nou")
  .setDescription("Generează un cod de activare pentru bot (doar proprietarul botului).")
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
  .setDMPermission(false)
  .addStringOption((option) => option.setName("nota").setDescription("Pentru cine e codul (apare doar pe site)").setMaxLength(120));

const ACTIVATION_ERRORS: Record<Exclude<ActivationResult, { ok: true }>["reason"], string> = {
  invalid: "Codul nu arată bine. Are forma **RC-XXXX-XXXX-XXXX**.",
  unknown: "Codul nu există. Verifică dacă l-ai copiat întreg.",
  used: "Codul a fost deja folosit pe alt server. Fiecare cod merge pe un singur server.",
  already: "Botul e deja activ pe acest server.",
  limited: "Prea multe încercări greșite. Mai încearcă peste 10 minute.",
  main: "Acesta e serverul principal: botul e activ aici mereu.",
};

async function handleActivate(interaction: ChatInputCommandInteraction): Promise<void> {
  const guild = interaction.guild;
  if (!guild) { await interaction.reply({ content: "Comanda merge doar pe un server.", flags: MessageFlags.Ephemeral }); return; }
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({ content: "Doar cine are permisiunea **Manage Server** poate activa botul.", flags: MessageFlags.Ephemeral });
    return;
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const result = await activateGuild(guild, interaction.options.getString("cod", true), interaction.user.id);
  if (!result.ok) { await interaction.editReply({ content: `🔒 ${ACTIVATION_ERRORS[result.reason]}` }); return; }
  logger.info({ guildId: guild.id, userId: interaction.user.id }, "Bot activated with a license code");
  hooks.onActivate?.(guild);
  await interaction.editReply({ content: "✅ Gata, botul e activ pe acest server. Toate comenzile și modulele merg de acum." });
  const channel = interaction.channel;
  if (channel && "send" in channel) {
    await channel.send({ embeds: [new EmbedBuilder().setColor(LOCK_COLOR).setTitle("🔓 Botul a fost activat").setDescription(`Activat de <@${interaction.user.id}>. Toate comenzile și modulele merg de acum.`)] }).catch(() => undefined);
  }
}

async function handleNewCode(interaction: ChatInputCommandInteraction): Promise<void> {
  if (interaction.user.id !== SUPER_ADMIN_ID) {
    await interaction.reply({ content: "🔒 Doar proprietarul botului poate genera coduri.", flags: MessageFlags.Ephemeral });
    return;
  }
  const license = await createLicenseCode(interaction.user.id, interaction.options.getString("nota") ?? "");
  await interaction.reply({
    content: `🔑 Cod nou: \`${license.code}\`\nÎl dai cui vrei; pe serverul lui, un administrator scrie \`/activare cod:${license.code}\`. Merge pe un singur server. Îl vezi și îl poți șterge pe site, la **Coduri de activare**.`,
    flags: MessageFlags.Ephemeral,
  });
}

/* ------------------------------------------------------------------ */
/* Poarta: ce ajunge la module de pe un server blocat                  */
/* ------------------------------------------------------------------ */

function noticeChannel(guild: Guild): TextChannel | null {
  const me = guild.members.me;
  const canSend = (channel: TextChannel) => {
    const perms = me ? channel.permissionsFor(me) : null;
    return Boolean(perms?.has(PermissionFlagsBits.ViewChannel) && perms.has(PermissionFlagsBits.SendMessages) && perms.has(PermissionFlagsBits.EmbedLinks));
  };
  const system = guild.systemChannel;
  if (system && system.type === ChannelType.GuildText && canSend(system)) return system;
  const texts = [...guild.channels.cache.values()]
    .filter((channel): channel is TextChannel => channel.type === ChannelType.GuildText)
    .sort((a, b) => a.rawPosition - b.rawPosition);
  return texts.find(canSend) ?? null;
}

async function sendLockedNotice(guild: Guild, lead = "Botul a intrat pe server, dar e blocat."): Promise<void> {
  const channel = noticeChannel(guild);
  if (!channel) return;
  await channel.send({
    embeds: [new EmbedBuilder()
      .setColor(LOCK_COLOR)
      .setTitle("🔒 Botul e blocat pe acest server")
      .setDescription(`${lead}\n\nCa să-l activezi, cere un **cod de activare** de la proprietarul botului, apoi un administrator scrie:\n\`/activare cod:RC-XXXX-XXXX-XXXX\`\n\nPână atunci botul nu face nimic aici.`)],
  }).catch((error) => logger.warn({ error, guildId: guild.id }, "Could not send the locked notice"));
}

async function handleLockedInteraction(interaction: Interaction): Promise<void> {
  if (interaction.isAutocomplete()) { await interaction.respond([]).catch(() => undefined); return; }
  if (!interaction.isRepliable()) return;
  await interaction.reply({
    content: "🔒 Botul e blocat pe acest server. Un administrator trebuie să-l activeze cu `/activare` și codul primit de la proprietarul botului.",
    flags: MessageFlags.Ephemeral,
  }).catch(() => undefined);
}

/**
 * Pune poarta pe client: evenimentele de pe serverele blocate nu mai ajung la
 * niciun modul. /activare și /cod-nou sunt tratate aici, pe orice server.
 */
export function installLicenseGate(client: Client, nextHooks: Hooks): void {
  hooks = nextHooks;
  gateClient = client;
  const original = client.emit.bind(client) as (event: string | symbol, ...args: unknown[]) => boolean;
  const isGuild = (value: unknown) => value instanceof Guild;
  (client as unknown as { emit: typeof original }).emit = (event, ...args) => {
    if (typeof event !== "string" || ALWAYS_PASS_EVENTS.has(event)) return original(event, ...args);
    if (event === "interactionCreate") {
      const interaction = args[0] as Interaction;
      if (interaction.isChatInputCommand() && (interaction.commandName === "activare" || interaction.commandName === "cod-nou")) {
        const run = interaction.commandName === "activare" ? handleActivate : handleNewCode;
        void run(interaction).catch(async (error) => {
          logger.error({ error }, "License command failed");
          const content = "Nu am putut termina comanda. Încearcă din nou.";
          await (interaction.deferred || interaction.replied ? interaction.editReply({ content }) : interaction.reply({ content, flags: MessageFlags.Ephemeral })).catch(() => undefined);
        });
        return true;
      }
    }
    const guildId = guildIdFromEventArgs(args, isGuild);
    if (!guildId || isGuildLicensed(guildId)) return original(event, ...args);
    if (event === "interactionCreate") { void handleLockedInteraction(args[0] as Interaction); return true; }
    if (event === "guildCreate") { void sendLockedNotice(args[0] as Guild); return true; }
    return false;
  };
  hooks = {
    ...nextHooks,
    // Un server activat acum primește pornirea pe care n-a avut-o la intrare sau la pornirea botului.
    onActivate: (guild) => { original("guildCreate", guild); nextHooks.onActivate?.(guild); },
  };
}
