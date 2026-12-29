import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  Client,
  MessageFlags,
  PermissionFlagsBits,
  type ButtonInteraction,
  type Guild,
  type GuildMember,
  type Message,
  type Role,
} from "discord.js";
import { pool } from "@workspace/db";
import { getVerificationOAuthUrl } from "../moderation/oauth";
import { hallColor } from "./card-theme";
import { ensureAttach, renderCard, steadyCard } from "./cards";
import { loadVerificationConfig, saveVerificationConfig, type VerificationConfig, type VerificationPageTexts } from "./db";
import { normalizeMessageImageUrl, publicMessageImageUrl } from "./message-media";
import { HALL_FILE, editPanel, panelNodes, panelPrint, panelView } from "./panel-view";

/** What the verification page on the website says, until the server changes it in the panel. */
export const DEFAULT_VERIFICATION_PAGE: VerificationPageTexts = {
  title: "Verifică-ți accesul",
  lead: "Pentru a confirma verificarea, glisează marcajul până la capătul traseului. Biletul a fost emis de Discord și va fi folosit o singură dată pentru acest pas.",
  sliderLabel: "Aprinde flacăra",
  ctaLabel: "Finalizează verificarea",
  successTitle: "Verificarea a fost finalizată.",
  successText: "Poți reveni acum în Discord.",
  welcomeLabel: "Bun venit în Regatul Cenușii",
  runesEnabled: true,
  runesTitle: "Trage-ți runa",
  runesText: "Alege o carte. Oracolul îți spune cine ești în regat.",
};

/** The page texts' limits, as the panel and the server check them. */
export const VERIFICATION_PAGE_LIMITS: Record<Exclude<keyof VerificationPageTexts, "runesEnabled">, number> = {
  title: 80, lead: 500, sliderLabel: 40, ctaLabel: 40, successTitle: 120, successText: 300, welcomeLabel: 60, runesTitle: 60, runesText: 200,
};

export function normalizeVerificationPage(value: unknown): VerificationPageTexts {
  const source = value && typeof value === "object" ? value as Partial<Record<keyof VerificationPageTexts, unknown>> : {};
  const page = { ...DEFAULT_VERIFICATION_PAGE };
  for (const key of Object.keys(VERIFICATION_PAGE_LIMITS) as Array<keyof typeof VERIFICATION_PAGE_LIMITS>) {
    const text = source[key];
    if (typeof text === "string" && text.trim()) page[key] = text.trim().slice(0, VERIFICATION_PAGE_LIMITS[key]);
  }
  page.runesEnabled = source.runesEnabled !== false;
  return page;
}

export const DEFAULT_VERIFICATION_CONFIG: VerificationConfig = {
  enabled: false,
  channelId: "",
  roleId: "",
  title: "🏰 Ia-ți permisul de intrare",
  message: "Mai ai **un singur pas** până la canale. Confirmi că ești tu, primești rolul și gata, **ești de-al nostru**.\nDurează mai puțin de un minut.",
  buttonLabel: "Verifică-mă",
  buttonEmoji: "✅",
  successMessage: "Contul tău a fost verificat. Rolul a fost acordat.",
  alreadyVerifiedMessage: "✅ Ai deja permisul! Canalele sunt deschise pentru tine.",
  imageUrl: "",
  thumbnailUrl: "",
  panelMessageId: "",
  extraRoleIds: [],
  page: DEFAULT_VERIFICATION_PAGE,
};

/** Textele din start de dinainte: cine le-a păstrat le primește singur pe cele noi; ce a scris serverul rămâne. */
const OLD_TEXTS = new Set([
  "Verifică-ți contul", "Apasă butonul de mai jos pentru a confirma că deții contul Discord și pentru a primi rolul comunității.", "Contul tău este deja verificat.",
]);
const written = (value: unknown, fallback: string) => {
  const text = typeof value === "string" ? value.trim() : "";
  return text && !OLD_TEXTS.has(text) ? text : fallback;
};

/** At most this many roles are given in addition to the verification role. */
export const MAX_VERIFICATION_EXTRA_ROLES = 10;

function normalizeExtraRoleIds(value: unknown, roleId: string): string[] {
  if (!Array.isArray(value)) return [];
  const ids: string[] = [];
  for (const candidate of value) {
    if (typeof candidate !== "string") continue;
    const id = candidate.trim();
    if (!/^\d{5,25}$/.test(id) || id === roleId || ids.includes(id)) continue;
    ids.push(id);
    if (ids.length === MAX_VERIFICATION_EXTRA_ROLES) break;
  }
  return ids;
}

export function normalizeVerificationConfig(value: Partial<VerificationConfig> | null | undefined): VerificationConfig {
  const roleId = typeof value?.roleId === "string" ? value.roleId.trim() : "";
  return {
    ...DEFAULT_VERIFICATION_CONFIG,
    ...(value ?? {}),
    enabled: value?.enabled === true,
    channelId: typeof value?.channelId === "string" ? value.channelId.trim() : "",
    roleId,
    title: written(value?.title, DEFAULT_VERIFICATION_CONFIG.title),
    message: written(value?.message, DEFAULT_VERIFICATION_CONFIG.message),
    buttonLabel: typeof value?.buttonLabel === "string" && value.buttonLabel.trim() ? value.buttonLabel.trim() : DEFAULT_VERIFICATION_CONFIG.buttonLabel,
    buttonEmoji: typeof value?.buttonEmoji === "string" ? value.buttonEmoji.trim() : "",
    successMessage: typeof value?.successMessage === "string" && value.successMessage.trim() ? value.successMessage.trim() : DEFAULT_VERIFICATION_CONFIG.successMessage,
    alreadyVerifiedMessage: written(value?.alreadyVerifiedMessage, DEFAULT_VERIFICATION_CONFIG.alreadyVerifiedMessage),
    imageUrl: normalizeMessageImageUrl(value?.imageUrl),
    thumbnailUrl: normalizeMessageImageUrl(value?.thumbnailUrl),
    panelMessageId: typeof value?.panelMessageId === "string" ? value.panelMessageId.trim() : "",
    extraRoleIds: normalizeExtraRoleIds(value?.extraRoleIds, roleId),
    page: normalizeVerificationPage(value?.page),
  };
}

/** Bara mesajului, cât serverul are tema obișnuită. */
const VERIFY_COLOR = 0xf0552e;
/** Pașii și rândul mic de la final; aceiași în previzualizarea din panou (verification-model.ts). */
export const VERIFICATION_STEPS = "### 📜 Cum merge\n> 🔑 Apeși butonul și intri cu contul tău de Discord\n> 🔥 Duci flacăra până la capăt și se deschide poarta\n> 🏰 Primești rolul și apar canalele";
export const VERIFICATION_FOOT = "🔒 Intri direct prin Discord. Nu-ți cerem niciodată parola.";

/** Panoul cu butonul de verificare; `hall` = sala 3D, când serverul nu a pus o poză a lui. */
export function verificationPanel(config: VerificationConfig, verificationUrl: string, { hall = null, color = null }: { hall?: string | null; color?: string | null } = {}) {
  const labelCustomEmoji = /<(a?):([a-zA-Z0-9_]+):(\d+)>/.exec(config.buttonLabel);
  const cleanLabel = config.buttonLabel.replace(/<(?:a?):[a-zA-Z0-9_]+:\d+>/g, "").trim() || "Verifică-mă";
  const button = new ButtonBuilder()
    .setLabel(cleanLabel.slice(0, 80))
    .setStyle(ButtonStyle.Link)
    .setURL(verificationUrl);
  if (config.buttonEmoji || labelCustomEmoji) {
    const custom = /^<(a?):([a-zA-Z0-9_]+):(\d+)>$/.exec(config.buttonEmoji) || labelCustomEmoji;
    button.setEmoji(custom
      ? { id: custom[3], name: custom[2], animated: custom[1] === "a" }
      : config.buttonEmoji);
  }
  return panelView({
    color: color ? Number.parseInt(color.slice(1), 16) : VERIFY_COLOR, image: publicMessageImageUrl(config.imageUrl) ?? hall, thumbnail: publicMessageImageUrl(config.thumbnailUrl), alt: "Verificare",
    title: config.title, body: config.message.slice(0, 3_000), blocks: [VERIFICATION_STEPS], actions: new ActionRowBuilder<ButtonBuilder>().addComponents(button), foot: VERIFICATION_FOOT,
  });
}

export class VerificationPanelPersistenceError extends Error {
  constructor(public readonly publishedConfig: VerificationConfig, options?: ErrorOptions) {
    super("Verification panel was published but its configuration could not be persisted.", options);
    this.name = "VerificationPanelPersistenceError";
  }
}

const VERIFICATION_PANEL_RECONCILE_PAGE_SIZE = 100;
const VERIFICATION_PANEL_RECONCILE_MAX_MESSAGES = 500;
const verificationPanelLocks = new Map<string, Promise<void>>();

async function withVerificationPanelLock<T>(key: string, operation: () => Promise<T>): Promise<T> {
  const previous = verificationPanelLocks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => { release = resolve; });
  verificationPanelLocks.set(key, current);
  await previous;
  try {
    return await operation();
  } finally {
    release();
    if (verificationPanelLocks.get(key) === current) verificationPanelLocks.delete(key);
  }
}

function isVerificationPanelMessage(message: Message, botUserId: string): boolean {
  return message.author.id === botUserId
    && panelNodes(message.components).some((node) => node.customId === "verification_start" || (typeof node.url === "string" && isVerificationOAuthUrl(node.url)));
}

function isVerificationOAuthUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.pathname === "/api/moderation/oauth/discord"
      && url.searchParams.get("verification") === "1";
  } catch {
    return false;
  }
}

function verificationPanelReconciliationError(reason: string): Error {
  return new Error(
    `Nu pot verifica în siguranță dacă panoul de verificare există deja (${reason}). Verifică permisiunea Read Message History și panourile existente, apoi reîncearcă; nu a fost trimis un panou nou.`,
  );
}

function discordErrorCode(error: unknown): number | null {
  if (typeof error !== "object" || error === null || !("code" in error)) return null;
  const code = Number((error as { code: unknown }).code);
  return Number.isFinite(code) ? code : null;
}

function isOlderDiscordMessage(candidate: Message, current: Message): boolean {
  if (candidate.createdTimestamp !== current.createdTimestamp) {
    return candidate.createdTimestamp < current.createdTimestamp;
  }
  try {
    return BigInt(candidate.id) < BigInt(current.id);
  } catch {
    return false;
  }
}

type VerificationPanelHistoryChannel = {
  messages: {
    fetch(options: { limit: number; before?: string }): Promise<{
      size: number;
      values(): IterableIterator<Message>;
    }>;
  };
};

async function findExistingVerificationPanel(
  channel: VerificationPanelHistoryChannel,
  botUserId: string,
): Promise<Message | null> {
  const found: Message[] = [];
  let scanned = 0;
  let before: string | undefined;
  while (true) {
    const limit = Math.min(VERIFICATION_PANEL_RECONCILE_PAGE_SIZE, VERIFICATION_PANEL_RECONCILE_MAX_MESSAGES - scanned);
    let page;
    try {
      page = await channel.messages.fetch({ limit, ...(before ? { before } : {}) });
    } catch {
      throw verificationPanelReconciliationError("fetching channel history failed");
    }
    const messages = [...page.values()];
    for (const message of messages) {
      if (isVerificationPanelMessage(message, botUserId)) {
        found.push(message);
        if (found.length > 1) {
          throw verificationPanelReconciliationError("multiple bot-authored verification panels were found");
        }
      }
    }

    scanned += messages.length;
    if (messages.length < limit) return found[0] ?? null;
    if (scanned >= VERIFICATION_PANEL_RECONCILE_MAX_MESSAGES) {
      throw verificationPanelReconciliationError("channel history exceeds the safe scan limit");
    }

    const oldest = messages.reduce((oldestMessage, message) =>
      isOlderDiscordMessage(message, oldestMessage) ? message : oldestMessage,
    );
    if (oldest.id === before) {
      throw verificationPanelReconciliationError("channel history pagination did not advance");
    }
    before = oldest.id;
  }
}

/** `redraw` = cerut cu butonul de actualizare: se desenează și se pune din nou, chiar dacă scrie la fel. */
export async function publishVerificationPanel(client: Client, guildId: string, input: VerificationConfig, redraw = false): Promise<VerificationConfig> {
  const config = normalizeVerificationConfig(input);
  if (!config.enabled) return config;
  if (!config.channelId || !config.roleId) throw new Error("Configurează canalul și rolul pentru verificare.");

  return withVerificationPanelLock(`${guildId}:${config.channelId}`, async () => {
    const botUserId = client.user?.id;
    if (!botUserId) {
      throw verificationPanelReconciliationError("the bot identity is unavailable");
    }
    const guild = await client.guilds.fetch({ guild: guildId, force: true });
    const channel = await guild.channels.fetch(config.channelId);
    if (!channel?.isTextBased() || !("send" in channel) || !("messages" in channel)) {
      throw new Error("Canalul de verificare nu este un canal text cu istoric de mesaje accesibil.");
    }

    const url = getVerificationOAuthUrl(guildId), color = await hallColor(guildId, "verify");
    let existingPanel: Message | null = null;
    if (config.panelMessageId) {
      try {
        const savedMessage = await channel.messages.fetch(config.panelMessageId);
        if (isVerificationPanelMessage(savedMessage, botUserId)) existingPanel = savedMessage;
      } catch (error) {
        if (discordErrorCode(error) !== 10008) {
          throw verificationPanelReconciliationError("the saved panel message could not be checked");
        }
      }
    }
    if (!existingPanel) {
      existingPanel = await findExistingVerificationPanel(channel, botUserId);
    }

    let messageId: string;
    // Se ajunge aici și la fiecare salvare din panou: un mesaj care arată deja bine nu se mai desenează.
    const fresh = existingPanel && !redraw && panelPrint(existingPanel.components) === panelPrint(verificationPanel(config, url, { hall: `attachment://${HALL_FILE}`, color }).components);
    if (existingPanel && fresh) messageId = existingPanel.id;
    else {
      const card = !publicMessageImageUrl(config.imageUrl) && await ensureAttach(channel) ? await steadyCard(() => renderCard({ kind: "hall", scene: "verify", title: "Verificare" }, guildId), [1_000]) : null;
      const payload = { ...verificationPanel(config, url, { hall: card ? `attachment://${card.name}` : null, color }), files: card ? [card] : [] };
      if (!existingPanel) messageId = (await channel.send(payload)).id;
      else messageId = await editPanel(existingPanel, payload).catch(() => { throw verificationPanelReconciliationError("the existing bot-authored panel could not be edited"); });
    }

    const saved = { ...config, panelMessageId: messageId };
    try {
      await saveVerificationConfig(guildId, saved);
    } catch (error) {
      throw new VerificationPanelPersistenceError(saved, { cause: error });
    }
    return saved;
  });
}

/** Permissions a verification role must never carry: verifying would hand out staff powers. */
export const VERIFICATION_ELEVATED_PERMISSIONS = [
  PermissionFlagsBits.Administrator, PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.ManageRoles, PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.KickMembers, PermissionFlagsBits.BanMembers,
  PermissionFlagsBits.ModerateMembers, PermissionFlagsBits.ManageMessages,
  PermissionFlagsBits.ManageWebhooks,
];

/** Why the bot cannot give a role in addition to the verification role, or null when it can. */
export function extraRoleProblem(
  role: Pick<Role, "id" | "managed" | "position" | "permissions"> | null | undefined,
  guild: Pick<Guild, "id">,
  botMember: { roles: { highest: { position: number } } },
): string | null {
  if (!role) return "Rolul nu mai există.";
  if (role.id === guild.id) return "@everyone îl au deja toți membrii.";
  if (role.managed) return "Rolul aparține unei integrări și nu poate fi dat.";
  if (role.position >= botMember.roles.highest.position) return "Rolul este deasupra rolului botului.";
  if (role.permissions?.any(VERIFICATION_ELEVATED_PERMISSIONS, false)) return "Rolul are drepturi de staff și nu se dă la verificare.";
  return null;
}

type RoleCheck = { roles: Role[]; unavailable: Array<{ roleId: string; reason: string }> };

/** The roles among `roleIds` that the bot may give, and why the others are left out. */
async function assignableExtraRoles(guild: Guild, botMember: GuildMember, roleIds: readonly string[]): Promise<RoleCheck> {
  const roles: Role[] = [];
  const unavailable: RoleCheck["unavailable"] = [];
  for (const roleId of roleIds) {
    const role = await guild.roles.fetch(roleId).catch(() => null);
    const problem = extraRoleProblem(role, guild, botMember);
    if (problem || !role) unavailable.push({ roleId, reason: problem ?? "Rolul nu mai există." });
    else roles.push(role);
  }
  return { roles, unavailable };
}

/** The verification role, checked: the bot can give it. */
async function verificationRoleFor(guild: Guild, botMember: GuildMember, roleId: string): Promise<Role> {
  const role = await guild.roles.fetch(roleId);
  if (!role) throw new Error("Rolul de verificare nu mai există.");
  if (!botMember.permissions.has(PermissionFlagsBits.ManageRoles)) throw new Error("Botul nu are permisiunea Manage Roles.");
  if (role.managed || role.position >= botMember.roles.highest.position) {
    throw new Error("Rolul de verificare trebuie să fie sub rolul botului și să nu fie managed.");
  }
  return role;
}

/** Gives a member the configured roles in addition to the verification role, skipping those the bot cannot give. */
async function addMissingExtraRoles(guild: Guild, botMember: GuildMember, member: GuildMember, roleIds: readonly string[], reason: string): Promise<void> {
  if (!roleIds.length) return;
  const { roles } = await assignableExtraRoles(guild, botMember, roleIds);
  const missing = roles.filter((role) => !member.roles.cache.has(role.id));
  if (missing.length) await member.roles.add(missing, reason);
}

export class VerificationRoleConfirmationError extends Error {
  constructor(public readonly missingRoleIds: string[]) {
    super("Discord nu a confirmat toate rolurile de verificare.");
    this.name = "VerificationRoleConfirmationError";
  }
}

async function fetchConfirmedVerificationMember(
  guild: Guild,
  userId: string,
  requiredRoleIds: readonly string[],
): Promise<GuildMember> {
  const member = await guild.members.fetch({ user: userId, force: true });
  const missingRoleIds = requiredRoleIds.filter((roleId) => !member.roles.cache.has(roleId));
  if (missingRoleIds.length) throw new VerificationRoleConfirmationError(missingRoleIds);
  return member;
}

export async function verifyMember(client: Client, guildId: string, userId: string): Promise<"verified" | "already_verified"> {
  const config = normalizeVerificationConfig(await loadVerificationConfig(guildId));
  if (!config.enabled || !config.roleId) throw new Error("Verificarea nu este configurată pentru acest server.");

  const guild = await client.guilds.fetch({ guild: guildId, force: true });
  const member = await guild.members.fetch(userId);
  const botMember = guild.members.me ?? await guild.members.fetchMe();
  const role = await verificationRoleFor(guild, botMember, config.roleId);
  const reason = "Verificare confirmată prin site";
  const alreadyVerified = member.roles.cache.has(role.id);
  const { roles: extraRoles } = await assignableExtraRoles(guild, botMember, config.extraRoleIds ?? []);
  const missingRoles = [
    ...(alreadyVerified ? [] : [role]),
    ...extraRoles.filter((extraRole) => !member.roles.cache.has(extraRole.id)),
  ];
  if (missingRoles.length === 1) {
    await member.roles.add(missingRoles[0]!, reason);
  } else if (missingRoles.length > 1) {
    // Adding the primary role first uses Discord's idempotent PUT endpoint but
    // leaves this member's role cache unchanged. A later multi-role PATCH built
    // from that stale cache can remove the primary role again, so submit all
    // missing roles in one update.
    await member.roles.add(missingRoles, reason);
  }
  await fetchConfirmedVerificationMember(guild, userId, [role.id, ...extraRoles.map((extraRole) => extraRole.id)]);
  return alreadyVerified ? "already_verified" : "verified";
}

export type VerificationGrantResult = {
  userId: string;
  displayName: string | null;
  /** verified: received the verification role now; updated: was verified and received other roles; unchanged: had them all. */
  result: "verified" | "updated" | "unchanged" | "failed";
  added: string[];
  error?: string;
};

/** At most this many members are verified by one request from the panel. */
export const MAX_MANUAL_VERIFICATION_MEMBERS = 25;

/**
 * Manual verification from the panel: gives each member the verification role
 * and the chosen extra roles they do not have yet. Roles the bot cannot give
 * are reported in `unavailable` and left out; one member failing does not stop
 * the others.
 */
export async function grantVerificationRoles(
  client: Client,
  guildId: string,
  userIds: readonly string[],
  extraRoleIds: readonly string[],
): Promise<{ roleId: string; results: VerificationGrantResult[]; unavailable: RoleCheck["unavailable"] }> {
  const config = normalizeVerificationConfig(await loadVerificationConfig(guildId));
  if (!config.roleId) throw new Error("Verificarea nu este configurată pentru acest server.");
  const guild = await client.guilds.fetch({ guild: guildId, force: true });
  const botMember = guild.members.me ?? await guild.members.fetchMe();
  const role = await verificationRoleFor(guild, botMember, config.roleId);
  const { roles: extras, unavailable } = await assignableExtraRoles(
    guild, botMember, [...new Set(extraRoleIds)].filter((id) => id !== role.id),
  );
  const reason = "Verificare manuală din panou";
  const results: VerificationGrantResult[] = [];
  for (const userId of [...new Set(userIds)]) {
    let member: GuildMember;
    try {
      member = await guild.members.fetch(userId);
    } catch (error) {
      results.push({
        userId, displayName: null, result: "failed", added: [],
        error: discordErrorCode(error) === 10007 ? "Membrul nu mai este pe server." : "Membrul nu a putut fi citit din Discord.",
      });
      continue;
    }
    if (member.user.bot) {
      results.push({ userId, displayName: member.displayName, result: "failed", added: [], error: "Boții nu se verifică." });
      continue;
    }
    const missing = [role, ...extras].filter((candidate) => !member.roles.cache.has(candidate.id));
    if (!missing.length) {
      results.push({ userId, displayName: member.displayName, result: "unchanged", added: [] });
      continue;
    }
    try {
      await member.roles.add(missing, reason);
    } catch (error) {
      const code = discordErrorCode(error);
      results.push({
        userId, displayName: member.displayName, result: "failed", added: [],
        error: code === 50013 || code === 50001 ? "Botul nu are voie să dea rolurile acestui membru." : "Discord a refuzat schimbarea rolurilor.",
      });
      continue;
    }
    try {
      await fetchConfirmedVerificationMember(guild, userId, [role.id, ...extras.map((extra) => extra.id)]);
    } catch (error) {
      results.push({
        userId, displayName: member.displayName, result: "failed", added: [],
        error: error instanceof VerificationRoleConfirmationError
          ? "Discord nu a confirmat toate rolurile. Reîncearcă verificarea."
          : "Rolurile au fost trimise, dar Discord nu a putut confirma rezultatul. Reîncearcă verificarea.",
      });
      continue;
    }
    results.push({
      userId, displayName: member.displayName,
      result: missing.some((candidate) => candidate.id === role.id) ? "verified" : "updated",
      added: missing.map((candidate) => candidate.id),
    });
  }
  return { roleId: role.id, results, unavailable };
}

const COOKIE_NAME = "verification_identity";
const COOKIE_TTL_SECONDS = 60 * 60 * 24 * 30;
const VERIFICATION_LINK_TTL_MS = 10 * 60 * 1_000;
const VERIFICATION_LINKS_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS discord_verification_links (
    token_hash text PRIMARY KEY,
    guild_id text NOT NULL,
    user_id text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    used_at timestamptz
  );
  CREATE INDEX IF NOT EXISTS discord_verification_links_user_idx
    ON discord_verification_links (guild_id, user_id, expires_at);
`;

let verificationLinksSchemaReady: Promise<void> | null = null;

async function ensureVerificationLinksTable(): Promise<void> {
  verificationLinksSchemaReady ??= pool.query(VERIFICATION_LINKS_TABLE_SQL).then(() => undefined).catch((error) => {
    verificationLinksSchemaReady = null;
    throw error;
  });
  await verificationLinksSchemaReady;
}

export async function createVerificationLinkToken(guildId: string, userId: string): Promise<string> {
  await ensureVerificationLinksTable();
  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const expiresAt = new Date(Date.now() + VERIFICATION_LINK_TTL_MS);
  await pool.query(
    `UPDATE discord_verification_links
        SET used_at = now()
      WHERE guild_id = $1 AND user_id = $2 AND used_at IS NULL`,
    [guildId, userId],
  );
  await pool.query(
    `INSERT INTO discord_verification_links (token_hash, guild_id, user_id, expires_at)
     VALUES ($1, $2, $3, $4)`,
    [tokenHash, guildId, userId, expiresAt],
  );
  await pool.query(
    `DELETE FROM discord_verification_links
      WHERE expires_at < now() - interval '30 days'`,
  );
  return token;
}

export async function consumeVerificationLinkToken(
  token: string,
): Promise<{ guildId: string; userId: string } | null> {
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(token)) return null;
  await ensureVerificationLinksTable();
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const result = await pool.query<{ guild_id: string; user_id: string }>(
    `UPDATE discord_verification_links
        SET used_at = now()
      WHERE token_hash = $1
        AND used_at IS NULL
        AND expires_at > now()
      RETURNING guild_id, user_id`,
    [tokenHash],
  );
  const row = result.rows[0];
  return row ? { guildId: row.guild_id, userId: row.user_id } : null;
}

/** Reopens a consumed link after a failed role update so Discord can be retried safely. */
export async function restoreVerificationLinkToken(token: string): Promise<void> {
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(token)) return;
  await ensureVerificationLinksTable();
  const tokenHash = createHash("sha256").update(token).digest("hex");
  await pool.query(
    `UPDATE discord_verification_links
        SET used_at = NULL
      WHERE token_hash = $1
        AND used_at IS NOT NULL
        AND expires_at > now()`,
    [tokenHash],
  );
}

function signingSecret(): string {
  return process.env.SESSION_SECRET?.trim() || "development-verification-secret";
}

export function createVerificationIdentityToken(guildId: string, userId: string): string {
  const payload = Buffer.from(JSON.stringify({ guildId, userId, exp: Date.now() + COOKIE_TTL_SECONDS * 1_000 }), "utf8").toString("base64url");
  const signature = createHmac("sha256", signingSecret()).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

export function parseVerificationIdentityToken(token: string | undefined): { guildId: string; userId: string } | null {
  if (!token) return null;
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  const expected = createHmac("sha256", signingSecret()).update(payload).digest("base64url");
  const left = Buffer.from(signature);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;
  try {
    const value = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { guildId?: unknown; userId?: unknown; exp?: unknown };
    return typeof value.guildId === "string" && typeof value.userId === "string" && typeof value.exp === "number" && value.exp > Date.now()
      ? { guildId: value.guildId, userId: value.userId }
      : null;
  } catch {
    return null;
  }
}

export function verificationCookieName(): string {
  return COOKIE_NAME;
}

export function verificationTicketResponse(url: string) {
  const button = new ButtonBuilder()
    .setLabel("Deschide verificarea")
    .setStyle(ButtonStyle.Link)
    .setURL(url);
  return {
    content: "Continuă verificarea pe site folosind butonul de mai jos:",
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button)],
  };
}

export async function handleVerificationButton(interaction: ButtonInteraction, websiteUrl: string): Promise<void> {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const guildId = interaction.guildId;
  if (!guildId) {
    await interaction.editReply("Deschide această verificare dintr-un server Discord.");
    return;
  }

  try {
    const config = normalizeVerificationConfig(await loadVerificationConfig(guildId));
    if (!config.enabled || !config.roleId) {
      await interaction.editReply("Verificarea nu este configurată momentan pe acest server.");
      return;
    }
    const guild = interaction.guild ?? await interaction.client.guilds.fetch({ guild: guildId, force: true });
    const member = await guild.members.fetch(interaction.user.id);
    if (member.roles.cache.has(config.roleId)) {
      // A role added to the verification later (for example a category role)
      // reaches members verified before it when they press the button again.
      const botMember = guild.members.me ?? await guild.members.fetchMe().catch(() => null);
      if (botMember) {
        await addMissingExtraRoles(guild, botMember, member, config.extraRoleIds ?? [], "Rolurile verificării").catch(() => undefined);
      }
      await interaction.editReply(config.alreadyVerifiedMessage);
      return;
    }

    const ticket = await createVerificationLinkToken(guildId, interaction.user.id);
    const url = `${websiteUrl}#ticket=${encodeURIComponent(ticket)}`;
    await interaction.editReply(verificationTicketResponse(url));
  } catch (error) {
    await interaction.editReply("Linkul de verificare nu a putut fi pregătit. Încearcă din nou în câteva momente.");
    throw error;
  }
}