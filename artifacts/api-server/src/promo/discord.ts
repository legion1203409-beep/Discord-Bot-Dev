/**
 * Integrarea Discord pentru fluxul de promovare: citește mesajele din canalele
 * alese, verifică invitațiile și ține actualizate intrările publice.
 */
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  Events,
  GatewayIntentBits,
  type Client,
  type Message,
} from "discord.js";
import { logger } from "../lib/logger";
import { getAppealWebsiteUrl } from "../moderation/oauth";
import {
  PromoChannelError,
  activeGuildIds,
  catchUpGuild,
  clearActiveConfigs,
  forgetMessages,
  getActiveConfig,
  ingestMessage,
  isPromoChannel,
  isShownOnSite,
  refreshImages,
  refreshMessage,
  revalidateInvites,
  setActiveConfig,
  type InviteResolver,
  type PromoChannelPort,
  type PromoDeps,
  type PromoGateway,
  type ResolvedInvite,
} from "./service";
import { promoStore, type PromoConfig, type PromoListing } from "./store";
import { isGuildLicensed } from "../bot/license-state";

let promoClient: Client | null = null;

const UNKNOWN_CHANNEL = 10003;
const UNKNOWN_MESSAGE = 10008;
const UNKNOWN_INVITE = 10006;
const MISSING_ACCESS = 50001;
const MISSING_PERMISSIONS = 50013;

const errorCode = (error: unknown): number | null =>
  error && typeof error === "object" && "code" in error && typeof (error as { code: unknown }).code === "number"
    ? (error as { code: number }).code
    : null;
const errorStatus = (error: unknown): number | null =>
  error && typeof error === "object" && "status" in error && typeof (error as { status: unknown }).status === "number"
    ? (error as { status: number }).status
    : null;

const INVITE_CACHE_MS = 10 * 60_000;
const INVITE_CACHE_MAX = 500;
const inviteCache = new Map<string, { at: number; result: ResolvedInvite }>();

const isAdultGuild = (level: number | null | undefined) => level === 1 || level === 3;

export function createInviteResolver(client: Client): InviteResolver {
  return {
    async resolve(code, options) {
      const key = code.toLowerCase();
      const cached = inviteCache.get(key);
      if (!options?.fresh && cached && Date.now() - cached.at < INVITE_CACHE_MS) return cached.result;

      let result: ResolvedInvite;
      try {
        const invite = await client.fetchInvite(code);
        const guild = invite.guild;
        if (!guild) {
          result = { status: "invalid" };
        } else {
          result = {
            status: isAdultGuild(guild.nsfwLevel) ? "blocked" : "valid",
            guildId: guild.id,
            guildName: guild.name,
            guildIcon: guild.iconURL({ size: 128 }) ?? null,
            memberCount: invite.memberCount ?? null,
            onlineCount: invite.presenceCount ?? null,
            expiresAt: invite.expiresAt ?? null,
          };
        }
      } catch (error) {
        if (errorCode(error) === UNKNOWN_INVITE || errorStatus(error) === 404) result = { status: "invalid" };
        else {
          logger.debug({ error, code }, "Promo invite lookup failed");
          return { status: "unknown" };
        }
      }
      if (inviteCache.size >= INVITE_CACHE_MAX) inviteCache.delete(inviteCache.keys().next().value!);
      inviteCache.set(key, { at: Date.now(), result });
      return result;
    },
  };
}

const byNewest = (a: Message, b: Message) => (BigInt(b.id) > BigInt(a.id) ? 1 : BigInt(b.id) < BigInt(a.id) ? -1 : 0);

export function createGateway(client: Client): PromoGateway {
  return {
    async channel(channelId: string): Promise<PromoChannelPort> {
      let channel;
      try {
        channel = await client.channels.fetch(channelId);
      } catch (error) {
        const code = errorCode(error);
        if (code === UNKNOWN_CHANNEL) throw new PromoChannelError("missing", "Canalul nu există.");
        if (code === MISSING_ACCESS || code === MISSING_PERMISSIONS) throw new PromoChannelError("forbidden", "Botul nu vede canalul.");
        throw error;
      }
      if (!channel) throw new PromoChannelError("missing", "Canalul nu există.");
      if (!channel.isTextBased() || !("messages" in channel)) throw new PromoChannelError("not-text", "Nu e canal de text.");
      const messages = channel.messages;
      return {
        id: channelId,
        async fetchPage(before, limit) {
          try {
            const page = await messages.fetch({ limit, ...(before ? { before } : {}) });
            return [...page.values()].sort(byNewest);
          } catch (error) {
            const code = errorCode(error);
            if (code === MISSING_ACCESS || code === MISSING_PERMISSIONS) throw new PromoChannelError("forbidden", "Botul nu poate citi mesajele.");
            if (code === UNKNOWN_CHANNEL) throw new PromoChannelError("missing", "Canalul nu există.");
            throw error;
          }
        },
        async deleteMessage(id) {
          try {
            await messages.delete(id);
            return true;
          } catch (error) {
            const code = errorCode(error);
            if (code === UNKNOWN_MESSAGE) return true;
            if (code === MISSING_ACCESS || code === MISSING_PERMISSIONS) return false;
            throw error;
          }
        },
        async fetchMessage(id) {
          try {
            return await messages.fetch({ message: id, force: true });
          } catch (error) {
            if (errorCode(error) === UNKNOWN_MESSAGE) return null;
            if (errorCode(error) === MISSING_ACCESS || errorCode(error) === MISSING_PERMISSIONS) throw new PromoChannelError("forbidden", "Botul nu poate citi mesajele.");
            throw error;
          }
        },
      };
    },
  };
}

export function createPromoDeps(client: Client): PromoDeps {
  return { store: promoStore, invites: createInviteResolver(client), gateway: createGateway(client), log: logger };
}

/** Rădăcina adresei publice folosite de site-ul de contestații. */
export function siteOrigin(): string | null {
  const configuredUrl = getAppealWebsiteUrl("0");
  if (!/^https?:\/\//i.test(configuredUrl)) return null;
  try {
    return new URL(configuredUrl).origin;
  } catch {
    return null;
  }
}

export const listingSiteUrl = (origin: string, listing: Pick<PromoListing, "id">) =>
  `${origin.replace(/\/+$/, "")}/cronica-cenusii/#/${listing.id}`;

async function replyWithSiteLink(message: Message, listing: PromoListing): Promise<void> {
  const origin = siteOrigin();
  if (!origin) throw new Error("MODERATION_WEB_ORIGIN is required to link a promo listing.");
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setStyle(ButtonStyle.Link)
      .setLabel("Vezi pe site")
      .setURL(listingSiteUrl(origin, listing)),
  );
  await message.reply({
    content: "Postarea ta este acum și pe site.",
    components: [row],
    allowedMentions: { parse: [], repliedUser: false },
  });
}

const repliedPromoMessageIds = new Set<string>();
const promoReplyInFlight = new Map<string, Promise<void>>();
const MAX_REMEMBERED_PROMO_REPLIES = 5_000;

function replyWithSiteLinkOnce(message: Message, listing: PromoListing): Promise<void> {
  if (repliedPromoMessageIds.has(message.id)) return Promise.resolve();
  const existing = promoReplyInFlight.get(message.id);
  if (existing) return existing;

  const attempt = replyWithSiteLink(message, listing)
    .then(() => {
      repliedPromoMessageIds.add(message.id);
      if (repliedPromoMessageIds.size > MAX_REMEMBERED_PROMO_REPLIES) {
        repliedPromoMessageIds.delete(repliedPromoMessageIds.values().next().value!);
      }
    })
    .finally(() => promoReplyInFlight.delete(message.id));
  promoReplyInFlight.set(message.id, attempt);
  return attempt;
}

interface RawPacket {
  t?: string | null;
  d?: { id?: string; ids?: string[]; channel_id?: string; guild_id?: string; edited_timestamp?: string | null } | null;
}

export function registerPromoListeners(client: Client): void {
  promoClient = client;
  const deps = createPromoDeps(client);

  client.on(Events.MessageCreate, (message) => {
    if (message.author.bot || !isPromoChannel(message.guildId, message.channelId)) return;
    const config = getActiveConfig(message.guildId!)!;
    void (async () => {
      const result = await ingestMessage(deps, message, config);
      if (result.kind === "saved" && config.replyWithSiteLink && isShownOnSite(result.listing)) {
        await replyWithSiteLinkOnce(message, result.listing);
      }
    })().catch((error) =>
      logger.warn({ error, guildId: message.guildId, channelId: message.channelId, messageId: message.id }, "Promo message ingest or site-link reply failed"));
  });

  client.on(Events.Raw, (packet: RawPacket) => {
    const type = packet?.t;
    if (type !== "MESSAGE_UPDATE" && type !== "MESSAGE_DELETE" && type !== "MESSAGE_DELETE_BULK") return;
    const data = packet.d;
    if (!data?.guild_id || !data.channel_id || !isPromoChannel(data.guild_id, data.channel_id)) return;
    const { guild_id: guildId, channel_id: channelId } = data;

    if (type === "MESSAGE_DELETE" && data.id) {
      void forgetMessages(guildId, channelId, [data.id], promoStore).catch((error) =>
        logger.warn({ error }, "Promo message delete failed"));
    } else if (type === "MESSAGE_DELETE_BULK" && data.ids) {
      void forgetMessages(guildId, channelId, data.ids, promoStore).catch((error) =>
        logger.warn({ error }, "Promo bulk delete failed"));
    } else if (type === "MESSAGE_UPDATE" && data.id && data.edited_timestamp) {
      void refreshMessage(deps, guildId, channelId, data.id).catch((error) =>
        logger.warn({ error, messageId: data.id }, "Promo message update failed"));
    }
  });
}

export function applyPromoConfig(guildId: string, config: PromoConfig): void {
  const contentAvailable = promoClient?.options.intents.has(GatewayIntentBits.MessageContent) ?? true;
  setActiveConfig(guildId, contentAvailable ? config : { ...config, enabled: false });
}

export async function initializePromoGuild(guildId: string): Promise<void> {
  applyPromoConfig(guildId, await promoStore.loadConfig(guildId));
}

const MAINTENANCE_FIRST_MS = 60_000;
const MAINTENANCE_EVERY_MS = 5 * 60_000;
let maintenanceTimers: { first: ReturnType<typeof setTimeout>; every: ReturnType<typeof setInterval> } | null = null;
let maintenanceRunning = false;

async function maintenanceTick(deps: PromoDeps): Promise<void> {
  if (maintenanceRunning || activeGuildIds().length === 0) return;
  maintenanceRunning = true;
  try {
    await revalidateInvites(deps, { limit: 20, pauseMs: 400 });
    await refreshImages(deps, { limit: 25, pauseMs: 300 });
  } catch (error) {
    logger.warn({ error }, "Promo maintenance failed");
  } finally {
    maintenanceRunning = false;
  }
}

export function stopPromoService(): void {
  if (maintenanceTimers) {
    clearTimeout(maintenanceTimers.first);
    clearInterval(maintenanceTimers.every);
    maintenanceTimers = null;
  }
  clearActiveConfigs();
  promoClient = null;
  repliedPromoMessageIds.clear();
  promoReplyInFlight.clear();
}

export async function startPromoService(client: Client): Promise<void> {
  stopPromoService();
  promoClient = client;
  if (!client.options.intents.has(GatewayIntentBits.MessageContent)) {
    logger.warn("Promo feed is disabled because Discord Message Content intent is not available");
    return;
  }
  try {
    const deps = createPromoDeps(client);
    for (const guild of client.guilds.cache.values()) {
      if (!isGuildLicensed(guild.id)) continue;
      setActiveConfig(guild.id, await promoStore.loadConfig(guild.id));
    }
    const tick = () => void maintenanceTick(deps);
    maintenanceTimers = {
      first: setTimeout(tick, MAINTENANCE_FIRST_MS),
      every: setInterval(tick, MAINTENANCE_EVERY_MS),
    };
    maintenanceTimers.first.unref?.();
    maintenanceTimers.every.unref?.();
    void (async () => {
      for (const guildId of activeGuildIds()) {
        const config = getActiveConfig(guildId);
        if (config) await catchUpGuild(deps, guildId, config);
      }
    })().catch((error) => logger.warn({ error }, "Promo catch-up failed"));
    logger.info({ guilds: activeGuildIds().length }, "Promo feed ready");
  } catch (error) {
    clearActiveConfigs();
    logger.warn({ error }, "Promo feed could not start");
  }
}
