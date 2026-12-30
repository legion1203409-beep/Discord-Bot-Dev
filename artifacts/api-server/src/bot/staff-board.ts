/**
 * Staff Status Board — legătura cu Discord.
 *
 * Fluxul: Discord trimite un eveniment (Presence, roluri, intrare/plecare, mesaj)
 * → statusul membrului se aplică peste ce știam (staff-board-core) și se scrie în
 * baza de date doar dacă s-a schimbat ceva → panoul serverului se programează
 * pentru actualizare (debounce) → o singură operație pe server odată editează
 * mesajul permanent, doar dacă arată altfel decât data trecută.
 *
 * Un ceas verifică panourile la cel mult `refreshSeconds` secunde, ca „Offline de
 * 12 minute” să crească singur. Mesajul se editează doar când textul chiar se schimbă.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  AttachmentBuilder, ChannelType, Events, GatewayIntentBits, PermissionFlagsBits,
  type Client, type Guild, type GuildMember, type GuildTextBasedChannel, type Message, type PartialGuildMember, type Presence,
} from "discord.js";
import { logger } from "../lib/logger";
import { serializeBotOperation } from "./operation-lock";
import { isGuildLicensed } from "./license-state";
import {
  applyPresence, buildBoardView, classifyMember, presenceChanged, staffRoleIds, suggestRoles,
  type BoardMemberInput, type BoardView, type PresenceStatus, type StaffBoardConfig, type StaffPresenceRow,
} from "./staff-board-core";
import {
  STAFF_BOARD_BANNER, STAFF_BOARD_FLAGS, buildBoardComponents, buildDisabledComponents, isBoardMessage, type BoardLink,
} from "./staff-board-message";
import { loadRulebook } from "./rulebook";
import { loadSupportTicketsConfig } from "./support-tickets";
import { sceneFor } from "./ticket-panel-view";
import { staffBoardStore, type StaffBoardStore } from "./staff-board-store";

export const STAFF_BOARD_PERMISSIONS = [
  [PermissionFlagsBits.ViewChannel, "View Channel"],
  [PermissionFlagsBits.SendMessages, "Send Messages"],
  [PermissionFlagsBits.EmbedLinks, "Embed Links"],
  [PermissionFlagsBits.AttachFiles, "Attach Files"],
  [PermissionFlagsBits.ReadMessageHistory, "Read Message History"],
] as const;

export type StaffBoardResult =
  | { ok: true; action: "created" | "edited" | "unchanged" | "skipped" | "recreated" | "disabled"; messageId?: string }
  | { ok: false; error: string; code: "bot_offline" | "guild" | "channel" | "permissions" | "deleted" | "failed" };

export type StaffBoardDeps = {
  store: StaffBoardStore;
  renderBanner: () => Promise<Buffer | null>;
  links: (guild: Guild) => Promise<BoardLink[]>;
  sleep: (ms: number) => Promise<void>;
  now: () => Date;
  debounceMs: number;
  maxWaitMs: number;
  minEditGapMs: number;
};

/** Bannerul 3D cu STAFF, desenat dinainte (scripts/sali/9-staff.js). */
const readBanner = () => readFile(path.join(import.meta.dirname, STAFF_BOARD_BANNER)).catch(() => readFile(path.join(import.meta.dirname, "..", "..", "assets", STAFF_BOARD_BANNER)));

/** Butoanele de sub titlu: canalul în care se cere ajutor și cel cu regulamentul, dacă există. */
async function boardLinks(guild: Guild): Promise<BoardLink[]> {
  const [tickets, book] = await Promise.all([loadSupportTicketsConfig(guild.id).catch(() => null), loadRulebook(guild.id).catch(() => null)]);
  const help = tickets?.enabled ? tickets.categories.find((category) => category.panelChannelId && sceneFor(category.label) === "help_report")?.panelChannelId || tickets.panelChannelId : "";
  const rules = book?.posted?.channelId || book?.channelId || "";
  return [{ label: "Cere ajutor", emoji: "🎫", id: help }, { label: "Regulament", emoji: "📜", id: rules }]
    .filter((link) => link.id && guild.channels.cache.has(link.id))
    .map(({ label, emoji, id }) => ({ label, emoji, url: `https://discord.com/channels/${guild.id}/${id}` }));
}

/** Se schimbă când se schimbă imaginea. */
const BANNER_KEY = "staff-3d-1";

const DISCORD_STATUS: Record<string, PresenceStatus> = { online: "online", idle: "idle", dnd: "dnd", offline: "offline", invisible: "offline" };
const ACTIVITY_VERB: Record<number, string> = { 0: "Joacă", 1: "Transmite", 2: "Ascultă", 3: "Urmărește", 5: "Concurează în" };

/** Activitatea de pe Discord, scurt: „Joacă Minecraft”. Statusul scris de om nu apare: panoul e al serverului. */
export function activityText(presence: Pick<Presence, "activities"> | null | undefined): string {
  const activities = presence?.activities ?? [];
  const other = activities.find((a) => a.type in ACTIVITY_VERB && a.name);
  return other ? `${ACTIVITY_VERB[other.type]} ${other.name}`.slice(0, 80) : "";
}

const errorCode = (error: unknown) => (error as { code?: unknown })?.code;
const errorStatus = (error: unknown) => Number((error as { status?: unknown })?.status ?? 0);

/** Erorile după care merită o nouă încercare: Discord ocupat, rețeaua, rate limit. */
export function isTransient(error: unknown): boolean {
  const code = errorCode(error);
  const status = errorStatus(error);
  return status === 429 || status >= 500 || (error as { name?: string })?.name === "RateLimitError"
    || ["ECONNRESET", "ETIMEDOUT", "EAI_AGAIN", "ECONNREFUSED", "UND_ERR_SOCKET"].includes(String(code));
}

export function createStaffBoard(partial: Partial<StaffBoardDeps> = {}) {
  const deps: StaffBoardDeps = {
    store: staffBoardStore,
    renderBanner: readBanner,
    links: boardLinks,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: () => new Date(),
    debounceMs: 4_000,
    maxWaitMs: 15_000,
    minEditGapMs: 5_000,
    ...partial,
  };
  const configs = new Map<string, StaffBoardConfig>();
  const rows = new Map<string, Map<string, StaffPresenceRow>>();
  const loadedRows = new Set<string>();
  const lastKey = new Map<string, string>();
  const lastRun = new Map<string, number>();
  const lastEdit = new Map<string, number>();
  const recreatedAt = new Map<string, number>();
  const messages = new Map<string, Message>();
  const pending = new Map<string, { timer: ReturnType<typeof setTimeout>; firstAt: number }>();
  let client: Client | null = null;
  let ticker: ReturnType<typeof setInterval> | null = null;
  let listening = false;

  const presenceIntent = () => Boolean(client?.options.intents?.has?.(GatewayIntentBits.GuildPresences));
  const membersIntent = () => Boolean(client?.options.intents?.has?.(GatewayIntentBits.GuildMembers));

  async function getConfig(guildId: string): Promise<StaffBoardConfig> {
    const cached = configs.get(guildId);
    if (cached) return cached;
    const config = await deps.store.loadConfig(guildId);
    configs.set(guildId, config);
    return config;
  }

  async function saveConfig(guildId: string, next: StaffBoardConfig): Promise<StaffBoardConfig> {
    const saved = await deps.store.saveConfig(guildId, next);
    configs.set(guildId, saved);
    return saved;
  }

  async function guildRows(guildId: string): Promise<Map<string, StaffPresenceRow>> {
    let map = rows.get(guildId);
    if (!map) { map = new Map(); rows.set(guildId, map); }
    if (!loadedRows.has(guildId)) {
      loadedRows.add(guildId);
      // După o repornire nu știm ce s-a întâmplat cât botul a fost oprit: pornim de la „necunoscut”,
      // dar păstrăm lastSeenAt și lastOfflineAt, ca timpul offline să fie recalculat corect.
      for (const row of await deps.store.loadRows(guildId).catch(() => [])) map.set(row.userId, { ...row, status: "unknown" });
    }
    return map;
  }

  function statusOf(member: GuildMember): PresenceStatus {
    const raw = member.presence?.status;
    if (raw) return DISCORD_STATUS[raw] ?? "unknown";
    // Discord nu trimite prezența celor offline; fără Presence Intent nu știm nimic.
    return presenceIntent() ? "offline" : "unknown";
  }

  /** Statusul unui membru aplicat și salvat, dacă s-a schimbat. Întoarce true dacă panoul trebuie refăcut. */
  async function track(guild: Guild, member: GuildMember, config: StaffBoardConfig, seenOnly = false): Promise<boolean> {
    const map = await guildRows(guild.id);
    const previous = map.get(member.id) ?? null;
    const placed = member.user.bot ? null : classifyMember(member.roles.cache.keys(), config);
    if (!placed) {
      if (!previous) return false;
      map.delete(member.id);
      await deps.store.deleteRow(guild.id, member.id).catch((error) => logger.warn({ error, guildId: guild.id }, "Staff board row delete failed"));
      return true;
    }
    const now = deps.now();
    let next: StaffPresenceRow;
    if (seenOnly) {
      next = previous
        ? { ...previous, lastSeenAt: now, updatedAt: now, displayName: member.displayName }
        : applyPresence(null, { guildId: guild.id, userId: member.id, displayName: member.displayName, roleId: placed.roleId, roleCategory: placed.categoryId, status: statusOf(member), activity: "" }, now);
      next.lastSeenAt = now;
    } else {
      next = applyPresence(previous, {
        guildId: guild.id, userId: member.id, displayName: member.displayName, roleId: placed.roleId, roleCategory: placed.categoryId,
        status: statusOf(member), activity: config.showActivity ? activityText(member.presence) : "",
      }, now);
    }
    if (!presenceChanged(previous, next)) return previous?.status !== next.status;
    map.set(member.id, next);
    await deps.store.saveRow(next).catch((error) => logger.warn({ error, guildId: guild.id }, "Staff board row save failed"));
    return true;
  }

  /** Toți membrii staff, cum se văd acum, pentru panou. */
  async function boardInputs(guild: Guild, config: StaffBoardConfig): Promise<BoardMemberInput[]> {
    const map = await guildRows(guild.id);
    const wanted = staffRoleIds(config);
    const roleNames: Record<string, string> = {};
    for (const role of guild.roles.cache.values()) if (wanted.has(role.id)) roleNames[role.id] = role.name;
    const inputs: BoardMemberInput[] = [];
    for (const member of guild.members.cache.values()) {
      if (member.user.bot || !member.roles.cache.some((role) => wanted.has(role.id))) continue;
      inputs.push({
        userId: member.id,
        displayName: member.displayName,
        avatarUrl: member.displayAvatarURL({ size: 64, extension: "png" }),
        roleIds: [...member.roles.cache.keys()],
        roleNames,
        status: statusOf(member),
        row: map.get(member.id) ?? null,
      });
    }
    return inputs;
  }

  async function view(guild: Guild, config: StaffBoardConfig): Promise<BoardView> {
    return buildBoardView(config, await boardInputs(guild, config), deps.now());
  }

  /** Aduce toți membrii staff în memorie și aplică statusul curent; o dată la pornire și la publicare. */
  async function sync(guild: Guild, config: StaffBoardConfig): Promise<void> {
    if (membersIntent()) await guild.members.fetch().catch((error) => logger.warn({ error, guildId: guild.id }, "Staff board member fetch failed"));
    const map = await guildRows(guild.id);
    const wanted = staffRoleIds(config);
    for (const member of guild.members.cache.values()) {
      if (!member.user.bot && member.roles.cache.some((role) => wanted.has(role.id))) await track(guild, member, config);
    }
    // Cine nu mai e pe server sau nu mai are rol de staff nu rămâne salvat.
    for (const userId of [...map.keys()]) {
      const member = guild.members.cache.get(userId);
      if (!member || !member.roles.cache.some((role) => wanted.has(role.id))) {
        map.delete(userId);
        await deps.store.deleteRow(guild.id, userId).catch(() => undefined);
      }
    }
  }

  async function checkChannel(guild: Guild, channelId: string): Promise<{ ok: true; channel: GuildTextBasedChannel } | Extract<StaffBoardResult, { ok: false }>> {
    if (!channelId) return { ok: false, code: "channel", error: "Alege canalul în care apare panoul staff-ului." };
    const channel = await guild.channels.fetch(channelId).catch(() => null);
    if (!channel || channel.guildId !== guild.id) return { ok: false, code: "channel", error: `Canalul ${channelId} nu mai există în acest server (sau botul nu îl vede). Alege alt canal din site.` };
    if (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement) {
      return { ok: false, code: "channel", error: `#${channel.name} nu e un canal de text. Alege un canal de text sau de anunțuri.` };
    }
    const me = guild.members.me ?? await guild.members.fetchMe().catch(() => null);
    const perms = me ? channel.permissionsFor(me) : null;
    const missing = STAFF_BOARD_PERMISSIONS.filter(([flag]) => !perms?.has(flag)).map(([, name]) => name);
    if (missing.length) return { ok: false, code: "permissions", error: `Botului îi lipsesc în #${channel.name}: ${missing.join(", ")}. Dă-i aceste permisiuni și publică din nou.` };
    return { ok: true, channel };
  }

  async function withRetry<T>(operation: () => Promise<T>, attempts = 3): Promise<T> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await operation();
      } catch (error) {
        if (attempt >= attempts || !isTransient(error)) throw error;
        const retryAfter = Number((error as { retryAfter?: unknown }).retryAfter ?? 0);
        await deps.sleep(Math.max(retryAfter, 1_000 * 2 ** (attempt - 1)));
      }
    }
  }

  /** Nu edităm mai des decât o dată la câteva secunde pe același server. */
  async function respectGap(guildId: string): Promise<void> {
    const wait = (lastEdit.get(guildId) ?? 0) + deps.minEditGapMs - +deps.now();
    if (wait > 0) await deps.sleep(wait);
  }

  async function bannerFile(): Promise<AttachmentBuilder | null> {
    const buffer = await deps.renderBanner().catch(() => null);
    return buffer ? new AttachmentBuilder(buffer, { name: STAFF_BOARD_BANNER }) : null;
  }

  async function payload(guild: Guild, boardView: BoardView, banner: boolean) {
    const options = { guildName: guild.name, banner, links: await deps.links(guild).catch(() => []) };
    const built = buildBoardComponents(boardView, { ...options, updatedAt: deps.now() });
    const key = JSON.stringify(buildBoardComponents(boardView, { ...options, updatedAt: new Date(0) }).components);
    return { components: built.components, key };
  }

  async function fail(guildId: string, error: string, code: Extract<StaffBoardResult, { ok: false }>["code"]): Promise<StaffBoardResult> {
    const config = await getConfig(guildId);
    if (config.lastError !== error) await saveConfig(guildId, { ...config, lastError: error });
    logger.warn({ guildId, error }, "Staff board stopped");
    return { ok: false, code, error };
  }

  async function sendNew(guild: Guild, channel: GuildTextBasedChannel, config: StaffBoardConfig, boardView: BoardView): Promise<Message> {
    const file = await bannerFile();
    const { components, key } = await payload(guild, boardView, Boolean(file));
    const sent = await withRetry(() => channel.send({ components, flags: STAFF_BOARD_FLAGS, files: file ? [file] : [], allowedMentions: { parse: [] } } as never));
    lastKey.set(guild.id, key);
    lastEdit.set(guild.id, +deps.now());
    messages.set(guild.id, sent);
    return sent;
  }

  /** Mesajul panoului: din memorie, apoi după id, apoi căutat în canal (după un restart sau un id pierdut). */
  async function findMessage(channel: GuildTextBasedChannel, config: StaffBoardConfig): Promise<Message | null> {
    const guildId = channel.guildId;
    const cached = messages.get(guildId);
    if (cached && cached.id === config.messageId && cached.channelId === channel.id) return cached;
    if (config.messageId) {
      const found = await channel.messages.fetch(config.messageId).catch((error) => {
        if (errorCode(error) === 10008) return null;
        throw error;
      });
      if (found && found.author.id === client?.user?.id) { messages.set(guildId, found); return found; }
    }
    const recent = await channel.messages.fetch({ limit: 50 }).catch(() => null);
    const ours = recent ? [...recent.values()].find((message) => message.author.id === client?.user?.id && isBoardMessage(message.components)) : null;
    if (ours) messages.set(guildId, ours);
    return ours ?? null;
  }

  /** Actualizarea obișnuită: editează panoul doar dacă s-a schimbat ceva. Nu creează niciodată unul nou, în afară de cazul în care a fost șters. */
  function update(guildId: string, options: { force?: boolean } = {}): Promise<StaffBoardResult> {
    return serializeBotOperation(`staff-board:${guildId}`, async (): Promise<StaffBoardResult> => {
      lastRun.set(guildId, +deps.now());
      const config = await getConfig(guildId);
      if (!config.enabled || !config.channelId || !config.messageId) return { ok: true, action: "skipped" };
      if (config.lastError && !options.force) return { ok: true, action: "skipped" };
      if (!isGuildLicensed(guildId)) return { ok: true, action: "skipped" };
      const guild = client?.guilds.cache.get(guildId);
      if (!guild) return { ok: false, code: "guild", error: "Botul nu este în acest server." };
      const boardView = await view(guild, config);
      const cached = messages.get(guildId);
      const banner = cached ? cached.attachments.some((a) => a.name === STAFF_BOARD_BANNER) : Boolean(config.bannerKey);
      const preview = await payload(guild, boardView, banner);
      if (!options.force && cached && lastKey.get(guildId) === preview.key) return { ok: true, action: "unchanged" };

      const check = await checkChannel(guild, config.channelId);
      if (!check.ok) return fail(guildId, check.error, check.code);
      let message: Message | null;
      try {
        message = await findMessage(check.channel, config);
      } catch (error) {
        if (isTransient(error)) return { ok: false, code: "failed", error: "Discord nu răspunde acum; reîncerc la următoarea actualizare." };
        return fail(guildId, "Nu am putut citi panoul din canal.", "failed");
      }
      // Panoul a fost șters: îl refacem o singură dată; dacă e șters iar imediat, ne oprim și spunem în site.
      const recreate = async (): Promise<StaffBoardResult> => {
        messages.delete(guildId);
        const last = recreatedAt.get(guildId) ?? 0;
        if (+deps.now() - last < 10 * 60_000) return fail(guildId, "Panoul a fost șters din nou imediat după ce l-am refăcut. Recreează-l din site când vrei să apară iar.", "deleted");
        recreatedAt.set(guildId, +deps.now());
        const sent = await sendNew(guild, check.channel, config, boardView);
        await saveConfig(guildId, { ...config, messageId: sent.id, lastError: "", lastPublishedAt: deps.now().toISOString() });
        return { ok: true, action: "recreated", messageId: sent.id };
      };
      if (!message) return recreate();
      const hasBanner = message.attachments.some((a) => a.name === STAFF_BOARD_BANNER);
      const { components, key } = await payload(guild, boardView, hasBanner);
      if (!options.force && lastKey.get(guildId) === key) { messages.set(guildId, message); return { ok: true, action: "unchanged" }; }
      await respectGap(guildId);
      try {
        const edited = await withRetry(() => message.edit({ components, flags: STAFF_BOARD_FLAGS, attachments: [...message.attachments.values()], allowedMentions: { parse: [] } } as never));
        messages.set(guildId, edited);
      } catch (error) {
        const code = errorCode(error);
        if (code === 10008) return recreate();
        if (code === 10003 || code === 50001 || code === 50013) return fail(guildId, "Botul nu mai are acces la canalul panoului. Verifică permisiunile și publică din nou.", "permissions");
        logger.warn({ error, guildId }, "Staff board edit failed");
        return { ok: false, code: "failed", error: "Discord nu a acceptat actualizarea; reîncerc mai târziu." };
      }
      lastKey.set(guildId, key);
      lastEdit.set(guildId, +deps.now());
      return { ok: true, action: "edited", messageId: message.id };
    });
  }

  /** Programează o actualizare: mai multe schimbări rapide devin una singură. */
  function schedule(guildId: string, immediate = false): void {
    const current = pending.get(guildId);
    const now = +deps.now();
    if (current) {
      clearTimeout(current.timer);
      if (now - current.firstAt >= deps.maxWaitMs) immediate = true;
    }
    const firstAt = current?.firstAt ?? now;
    const timer = setTimeout(() => {
      pending.delete(guildId);
      void update(guildId).catch((error) => logger.warn({ error, guildId }, "Staff board update failed"));
    }, immediate ? 0 : deps.debounceMs);
    timer.unref?.();
    pending.set(guildId, { timer, firstAt });
  }

  /** Publicarea din site sau din /staffboard: creează panoul o singură dată, apoi îl editează. */
  function publish(guildId: string, mode: "publish" | "recreate" = "publish"): Promise<StaffBoardResult> {
    return serializeBotOperation(`staff-board:${guildId}`, async (): Promise<StaffBoardResult> => {
      if (!client?.isReady()) return { ok: false, code: "bot_offline", error: "Botul nu e online acum. Încearcă din nou în câteva momente." };
      const guild = client.guilds.cache.get(guildId);
      if (!guild) return { ok: false, code: "guild", error: "Botul nu este în acest server." };
      let config = await getConfig(guildId);
      if (!config.categories.some((c) => !c.hidden && c.roleIds.length)) return { ok: false, code: "failed", error: "Alege cel puțin un rol de staff într-o categorie." };
      const check = await checkChannel(guild, config.channelId);
      if (!check.ok) return check;
      await sync(guild, config);
      const boardView = await view(guild, config);
      const existing = await findMessage(check.channel, config).catch(() => null);
      const bannerKey = BANNER_KEY;
      if (existing && mode === "recreate") {
        await existing.delete().catch(() => undefined);
        messages.delete(guildId);
      }
      let action: "created" | "edited" | "recreated";
      let messageId: string;
      if (existing && mode === "publish") {
        const sameBanner = config.bannerKey === bannerKey && existing.attachments.some((a) => a.name === STAFF_BOARD_BANNER);
        const file = sameBanner ? null : await bannerFile();
        const { components, key } = await payload(guild, boardView, sameBanner || Boolean(file));
        await respectGap(guildId);
        const edited = await withRetry(() => existing.edit({
          components, flags: STAFF_BOARD_FLAGS, allowedMentions: { parse: [] },
          ...(sameBanner ? { attachments: [...existing.attachments.values()] } : { attachments: [], files: file ? [file] : [] }),
        } as never));
        messages.set(guildId, edited);
        lastKey.set(guildId, key);
        lastEdit.set(guildId, +deps.now());
        action = "edited";
        messageId = edited.id;
      } else {
        const sent = await sendNew(guild, check.channel, config, boardView);
        action = existing ? "recreated" : "created";
        messageId = sent.id;
      }
      config = await saveConfig(guildId, { ...config, enabled: true, messageId, bannerKey, lastError: "", lastPublishedAt: deps.now().toISOString() });
      recreatedAt.delete(guildId);
      return { ok: true, action, messageId };
    });
  }

  /** Oprește panoul: mesajul rămâne (editat ca „oprit”), ca la repornire să nu apară altul. */
  function disable(guildId: string): Promise<StaffBoardResult> {
    return serializeBotOperation(`staff-board:${guildId}`, async (): Promise<StaffBoardResult> => {
      const config = await getConfig(guildId);
      await saveConfig(guildId, { ...config, enabled: false });
      lastKey.delete(guildId);
      const guild = client?.guilds.cache.get(guildId);
      if (!guild || !config.channelId || !config.messageId) return { ok: true, action: "disabled" };
      const channel = await guild.channels.fetch(config.channelId).catch(() => null);
      if (!channel || !("messages" in channel)) return { ok: true, action: "disabled" };
      const message = await findMessage(channel as GuildTextBasedChannel, config).catch(() => null);
      if (message) {
        await message.edit({ components: buildDisabledComponents(config.title, deps.now()), flags: STAFF_BOARD_FLAGS, attachments: [] } as never).catch(() => undefined);
        messages.delete(guildId);
      }
      return { ok: true, action: "disabled" };
    });
  }

  /** Cum ar arăta panoul acum; cu `draft`, după setările nesalvate din site. */
  async function preview(guildId: string, draft?: StaffBoardConfig) {
    const config = draft ?? await getConfig(guildId);
    const guild = client?.guilds.cache.get(guildId);
    if (!guild) return null;
    const boardView = await view(guild, config);
    const links = await deps.links(guild).catch(() => []);
    const built = buildBoardComponents(boardView, { guildName: guild.name, banner: false, links, updatedAt: deps.now() });
    return { view: boardView, mode: built.mode, guildName: guild.name, links };
  }

  const publicSynced = new Map<string, number>();
  /** Ce apare pe pagina publică: aceeași afișare ca în Discord, fără id-uri. Null dacă e oprită sau nu sunt roluri. */
  async function publicView(guildId: string): Promise<BoardView | null> {
    const config = await getConfig(guildId);
    if (!config.showOnSite || !config.categories.some((c) => !c.hidden && c.roleIds.length)) return null;
    const guild = client?.guilds.cache.get(guildId);
    if (!guild) return null;
    // Un panou pornit e deja ținut la zi; altfel aducem membrii staff cel mult o dată la 10 minute.
    if (!config.enabled && +deps.now() - (publicSynced.get(guildId) ?? 0) > 10 * 60_000) {
      publicSynced.set(guildId, +deps.now());
      await sync(guild, config).catch(() => undefined);
    }
    return view(guild, config);
  }

  async function info(guildId: string) {
    const config = await getConfig(guildId);
    const guild = client?.guilds.cache.get(guildId) ?? null;
    const boardView = guild ? await view(guild, config) : null;
    return {
      config,
      presenceIntent: presenceIntent(),
      membersIntent: membersIntent(),
      botOnline: Boolean(client?.isReady()),
      totals: boardView?.totals ?? null,
      lastUpdateAt: lastEdit.get(guildId) ? new Date(lastEdit.get(guildId)!).toISOString() : null,
      messageUrl: config.channelId && config.messageId ? `https://discord.com/channels/${guildId}/${config.channelId}/${config.messageId}` : null,
      // La prima configurare: rolurile care par de staff, după nume (doar propunere, nu se salvează singure).
      suggestion: guild && !config.categories.some((c) => c.roleIds.length) ? suggest(guild, config).categories : null,
    };
  }

  /** Setările noi din site; panoul publicat se reface pe loc. */
  async function configure(guildId: string, next: StaffBoardConfig): Promise<StaffBoardConfig> {
    const current = await getConfig(guildId);
    const channelChanged = next.channelId !== current.channelId;
    const saved = await saveConfig(guildId, {
      ...next,
      // Alt canal = alt mesaj; cel vechi rămâne în canalul vechi.
      messageId: channelChanged ? "" : current.messageId,
      bannerKey: current.bannerKey,
      lastError: channelChanged ? "" : current.lastError,
      lastPublishedAt: current.lastPublishedAt,
    });
    lastKey.delete(guildId);
    const guild = client?.guilds.cache.get(guildId);
    if (guild && saved.enabled) await sync(guild, saved).catch(() => undefined);
    return saved;
  }

  /** Rolurile propuse la prima configurare, după numele rolurilor din server. */
  function suggest(guild: Guild, config: StaffBoardConfig): StaffBoardConfig {
    return suggestRoles(config, [...guild.roles.cache.values()].sort((a, b) => b.position - a.position).map((role) => ({ id: role.id, name: role.name, managed: role.managed })));
  }

  async function handleMember(member: GuildMember | PartialGuildMember, seenOnly = false): Promise<void> {
    if (member.partial) return;
    const guildId = member.guild.id;
    if (!isGuildLicensed(guildId)) return;
    const config = await getConfig(guildId);
    if (!config.enabled) return;
    if (await track(member.guild, member as GuildMember, config, seenOnly)) schedule(guildId);
  }

  async function handleRemoved(member: GuildMember | PartialGuildMember): Promise<void> {
    const guildId = member.guild.id;
    const config = await getConfig(guildId);
    if (!config.enabled) return;
    const map = await guildRows(guildId);
    if (map.delete(member.id)) await deps.store.deleteRow(guildId, member.id).catch(() => undefined);
    schedule(guildId);
  }

  async function startGuild(guildId: string): Promise<void> {
    const guild = client?.guilds.cache.get(guildId);
    if (!guild || !isGuildLicensed(guildId)) return;
    const config = await getConfig(guildId);
    if (!config.enabled) return;
    await sync(guild, config);
    // Un banner nou în bot ajunge singur pe panoul publicat, fără să-l publice cineva din nou.
    if (config.messageId && !config.lastError && config.bannerKey !== BANNER_KEY) await publish(guildId);
    else await update(guildId, { force: true });
  }

  /** La pornire: setările active, mesajul existent, membrii, timpii offline, apoi ceasul. Fără duplicate. */
  async function start(nextClient: Client): Promise<void> {
    client = nextClient;
    if (!listening) {
      listening = true;
      nextClient.on(Events.PresenceUpdate, (_old, presence) => {
        if (presence.member && presence.guild) void handleMember(presence.member).catch(() => undefined);
      });
      nextClient.on(Events.GuildMemberUpdate, (_old, member) => void handleMember(member).catch(() => undefined));
      nextClient.on(Events.GuildMemberAdd, (member) => void handleMember(member).catch(() => undefined));
      nextClient.on(Events.GuildMemberRemove, (member) => void handleRemoved(member).catch(() => undefined));
      nextClient.on(Events.MessageCreate, (message) => {
        if (message.inGuild() && message.member && !message.author.bot) void handleMember(message.member, true).catch(() => undefined);
      });
      nextClient.on(Events.MessageDelete, (message) => {
        const config = message.guildId ? configs.get(message.guildId) : null;
        if (config?.enabled && config.messageId === message.id) { messages.delete(message.guildId!); schedule(message.guildId!, true); }
      });
      nextClient.on(Events.ChannelDelete, (channel) => {
        const guildId = "guildId" in channel ? channel.guildId : null;
        const config = guildId ? configs.get(guildId) : null;
        if (guildId && config?.enabled && config.channelId === channel.id) void fail(guildId, "Canalul panoului a fost șters. Alege alt canal din site și publică din nou.", "channel");
      });
    }
    for (const guildId of await deps.store.enabledGuilds().catch(() => [])) {
      await startGuild(guildId).catch((error) => logger.warn({ error, guildId }, "Staff board start failed"));
    }
    if (ticker) clearInterval(ticker);
    ticker = setInterval(() => void tick(), 15_000);
    ticker.unref?.();
  }

  /** Ceasul: fiecare panou activ se verifică la cel mult `refreshSeconds` secunde. */
  async function tick(): Promise<void> {
    const now = +deps.now();
    for (const [guildId, config] of configs) {
      if (!config.enabled || !config.messageId || config.lastError) continue;
      if (now - (lastRun.get(guildId) ?? 0) < config.refreshSeconds * 1000) continue;
      await update(guildId).catch((error) => logger.warn({ error, guildId }, "Staff board tick failed"));
    }
  }

  function stop(): void {
    if (ticker) clearInterval(ticker);
    ticker = null;
    for (const item of pending.values()) clearTimeout(item.timer);
    pending.clear();
  }

  return {
    start, stop, tick, update, publish, disable, preview, publicView, info, configure, suggest, schedule, sync,
    getConfig, saveConfig, handleMember, handleRemoved,
    /** Pentru teste. */
    attach(nextClient: Client) { client = nextClient; },
  };
}

export type StaffBoard = ReturnType<typeof createStaffBoard>;

/** Instanța folosită de bot și de site. */
export const staffBoard = createStaffBoard();
