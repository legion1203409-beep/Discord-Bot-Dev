import { MAX_SANCTION_MINUTES, MIN_SANCTION_MINUTES } from "../bot/moderation/timed-sanctions";
import { PUBLIC_DISCORD_INVITE } from "../lib/discord-invite";
import { RECRUITMENT_PANEL_LIMITS, loadRecruitmentPanel, publishRecruitmentPanel, saveRecruitmentPanel } from "../bot/recruitment-panel";
import { missingReasonText } from "../bot/moderation/commands";
import { SUPER_ADMIN_ID } from "../bot/constants";
import { MAX_TICKET_STYLE, TicketAiError, suggestTicket } from "../bot/ticket-ai";
import { cleanChannelName } from "../bot/channel-provisioning";
import { MAX_ACCEPT_ROLES, acceptRoleProblem } from "../bot/accept-roles";
import { ensureTicketCategory, ensureTicketLobby, isTicketLobbyTopic } from "../bot/ticket-lobby";
import { MAIN_GUILD_ID } from "../bot/license-core";
import { GUILD_ID, getOracleReplyMode } from "../bot/index";
import { registerPromoAdminRoutes } from "../promo/admin-routes";
import { registerDirectoryAdminRoutes } from "../directory/admin-routes";
import { registerLicenseRoutes } from "./license-routes";
import { registerBotHealthRoutes } from "./bot-health-routes";
import { LOOK_IDS, LookError, bannerFor, changeLook, faceFor, lookSettingsSchema, lookView, type LookId } from "../bot/bot-look";
import { stopWatch, watchList } from "../bot/member-watch";
import { changeMemory, findIssues, loadMemory, readable, repair } from "../bot/self-check";
import { pool } from "@workspace/db";
import { registerStaffBoardRoutes } from "./staff-board-routes";
import { registerVoiceAiRoutes } from "./voice-ai-routes";
import { allowedReturnUrl, createCronicaToken } from "../directory/auth";
import { setupDraftSchema, setupDraftSaveSchema, setupTemplate } from "./server-setup-schema";
import { setupSuggestionSchema, suggestSetup } from "./server-setup-ai";
import {
  inspectSetup, inspectSetupResources, applySetup, deleteSelectedSetupResources,
  inspectUncertainSetup, listUncertainSetup, reconcileUncertainSetup,
  inspectServerSetupAudit, fixServerSetupAuditFinding,
} from "./server-setup";
import { withSetupJournal } from "./server-setup-storage";
import { getSavedSetupDraft, saveSetupDraft, SetupDraftRevisionConflictError } from "./server-setup-drafts";
import { getActivityRankConfig, saveActivityRankConfig, isSafeActivityRewardRole } from "../bot/activity-ranks";
import { normalizeActivityRankConfig } from "../bot/activity-ranks-core";
import { isSupportedActivityBannerSource } from "../bot/activity-rank-banner-source";
import { DAILY_XP_LIMITS } from "../bot/daily-xp-core";
import { countRecentDailyXpClaims, loadDailyXpConfig, saveDailyXpConfig } from "../bot/daily-xp";
import { checkDailyXpChannel, publishDailyXpPanel } from "../bot/daily-xp-panel";
import { RulebookError, loadRulebook, penaltiesFromConfig, publishRulebook, readRulesFromChannel, rulebookSchema, acceptedCount, saveRulebook, writeRulebook } from "../bot/rulebook";
import { DEFAULT_THEME, THEME_SAMPLES, ThemeError, drawPreview, loadCardTheme, saveCardTheme, themeFromWish, themeSchema, type ThemeSample } from "../bot/card-theme";
import { completedStatsDay, getDailyStats, hasRecordedStats } from "../bot/daily-stats";
import { BoostersPostError, postBoosters } from "../bot/boosters";
import { MapPostError, placesFor, postMap } from "../bot/kingdom-map";
import { askAboutServer, forgetMissed, loadMissed, serverFacts } from "../bot/server-answers";
import { RANK_THEMES, renderRankImage } from "../bot/rank-themes";
import { ANNOUNCEMENT_LIMITS, decodeAnnouncementImage, editAnnouncement, listRecentAnnouncements, sendAnnouncement } from "../bot/announcements";
import {
  ModerationGetActivityRankChannelBotAccessResponse,
  ModerationSetActivityRankChannelBotAccessBody,
  ModerationSetActivityRankChannelBotAccessResponse,
} from "@workspace/api-zod";

import 
{

 Router, type ErrorRequestHandler, type Request, type RequestHandler, type Response 
}

 from "express"
;


import 
{

 z, ZodError 
}

 from "zod"
;


import 
{

  TextChannel,
 GatewayIntentBits,
  ChannelType,
  PermissionFlagsBits,
 Routes,
}

 from "discord.js"
;


import 
{


  assertCsrf,
  assertLoginRateLimit,
  assertMutationRateLimit,
  assertGuildAccess,
  clearSessionCookie,
  createModerationSession,
  getModerationClient,
  listAccessibleGuilds,
  ModerationAuthError,
  requireSession,
  revokeRequestSessionIfPresent,
  setSessionCookie,
  type AuthenticatedRequest,
}

 from "./auth"
;


import 
{

 ActivityLogCategorySchema, EvidenceSchema, ModerationConfigSchema, type ModerationConfig
}

 from "./config"
;


import 
{

 ModerationRevisionConflictError 
}

 from "./errors"
;


import 
{


  beginAppealOAuth,
  beginCronicaOAuth,
  beginProfileOAuth,
  beginDiscordOAuth,
  beginVerificationOAuth,
  consumeDiscordOAuthRequest,
  consumeDiscordOAuthState,
  exchangeDiscordOAuth,
  fetchBotGuildSnapshot,
  fetchDiscordOAuthIdentity,
  fetchDiscordOAuthUser,
  getAppealWebsiteUrl,
  getDiscordBotInviteUrl,
  getVerificationWebsiteUrl,
  isDiscordOAuthConfigured,
}

 from "./oauth"
;


import type 
{

 DiscordOAuthFailureStage,
 PendingOAuthState,
}

 from "./oauth"
;


import 
{

 moderationStore 
}

 from "./store"
;


import 
{

 syncNativeAutoMod 
}

 from "../bot/native-automod"
;


import 
{

 logger 
}

 from "../lib/logger"
;


import 
{

 initChannelConfig, getChannel
}

 from "../bot/channel-config"
;
import {
  MAX_ORACLE_CHANNELS, ORACLE_LENGTHS, ORACLE_TONES, isValidTimeZone, normalizeOracleSettings, setOracleSettings,
} from "../bot/oracle-settings";
import { loadSupportTicketsSetting, saveSupportTicketsSetting } from "../bot/db";
import {
  MAX_TICKET_CATEGORIES, REPUTATION_PERIODS, createTicketPlace, getStaffReputation, normalizeSupportTicketsConfig, publishSupportTicketPanels,
} from "../bot/support-tickets";
import { loadOracleSettings, loadChannelNamesSetting, saveChannelNamesSetting } from "../bot/db";
import { CHANNEL_NAME_CATALOG, setChannelNamesLoader } from "../bot/channel-provisioning";
import { ChannelNamesAiError, MAX_THEME_LENGTH, channelNamesAiAvailable, normalizeChannelNames, suggestChannelNames } from "../bot/channel-names";
import { normalizeActiveTopConfig } from "../bot/active-top";
import { loadActiveTopSettings, saveActiveTopSettings } from "../bot/db";
import { MAX_PEOPLE_PER_REQUEST, resolvePeople } from "./people";
import { buildHome, decorateHome, siteHome, visitHome } from "../bot/homes";
import { HomeError } from "../bot/home-style";
import { finishQuest } from "../bot/map-quests";
import { stepWalker, watchWalkers } from "../bot/map-walkers";
import { PostedError, listPosted, updatePosted } from "../bot/posted-messages";
import { claimTreasure, treasureFor } from "../bot/treasure";
import { clearProfileCookie, profileIdentityFromRequest, setProfileCookie } from "./profile-auth";
import { buildMemberProfile, buildOtherMemberProfile, isGuildMember, searchProfiles, topProfiles } from "./member-profile";
import { appealIdentityFromRequest, clearAppealCookie, setAppealCookie } from "./appeal-auth";
import { answerClarification, appealStatus, submitAppeal } from "./appeals";
import { resumeOracle, stopOracle } from "../bot/oracle";
import { startOracleCouncilScheduler, stopOracleCouncilScheduler } from "../bot/oracle-council";
import {
  getTranslationChannel,
  getTranslationUsage,
  MAX_DAILY_TRANSLATION_LIMIT,
  MAX_TRANSLATION_INPUT_LENGTH,
  reserveTranslationUsage,
  saveTranslationChannel,
  saveTranslationDailyLimit,
  translateText,
} from "../bot/translator";


import 
{

  DEFAULT_INVITE_RECRUITMENT_CONFIG, DEFAULT_INVITE_TRACKING_CONFIG, INVITE_REPORT_TIME_ZONES, loadInviteTrackingConfig, saveInviteTrackingConfig, loadDailyStatsEmbedConfig, loadAllianceRecruitmentText, loadChannelConfig, loadTicketConfig, loadProvisioningPermissions, saveProvisioningPermissions, saveAllianceRecruitmentText, saveChannelConfig, saveDailyStatsEmbedConfig, saveTicketConfig, type ChannelConfig
}

 from "../bot/db"
;


import 
{

 normalizeTicketConfig, setTicketConfig, type TicketConfig 
}

 from "../bot/ticket-config"
;


import 
{

 saveGuildGameplayConfig, getGameplayConfig, initGameplayConfig
}

 from "../bot/gameplay-store"
;


import 
{
 MODERATION_DESTINATION_KEYS, provisionActivityLogChannels, provisionGuildChannels, provisionModerationDestination,
 type ModerationDestinationKey
}
 from "../bot/channel-provisioning"
;

import 
{
 applyInviteTrackingConfig, getInviteStats, syncGuildInviteSnapshot 
}
 from "../bot/invite-stats"
;

import {
  completeRecruitmentReferral,
  getRecruitmentDashboardData,
} from "../bot/invite-recruitment";

import 
{

  DEFAULT_VERIFICATION_CONFIG,
  VerificationPanelPersistenceError,
  VerificationRoleConfirmationError,
  normalizeVerificationConfig,
  publishVerificationPanel,
  verifyMember,
  extraRoleProblem,
  grantVerificationRoles,
  MAX_MANUAL_VERIFICATION_MEMBERS,
  MAX_VERIFICATION_EXTRA_ROLES,
  DEFAULT_VERIFICATION_PAGE,
  VERIFICATION_PAGE_LIMITS,
  VERIFICATION_ELEVATED_PERMISSIONS,
  consumeVerificationLinkToken,
  restoreVerificationLinkToken,
  createVerificationLinkToken,
  createVerificationIdentityToken,
  parseVerificationIdentityToken,
  verificationCookieName,
}
 from "../bot/verification"
;

import {
  CompleteWebsiteVerificationBody,
  CompleteWebsiteVerificationResponse,
  GetRecruitmentDashboardQueryParams,
  GetRecruitmentDashboardResponse,
  GetVerificationStatusQueryParams,
  GetVerificationStatusResponse,
  GetVerificationMembersParams,
  GetVerificationMembersResponse,
  ManuallyVerifyGuildMemberParams,
  ManuallyVerifyGuildMemberResponse,
} from "@workspace/api-zod";


import 
{
 loadVerificationConfig, saveVerificationConfig 
}
 from "../bot/db"
;


const router = Router()
;


const snowflake = z.string().regex(/^\d{5,25}$/);


const createEmojiSchema = z.object(
{

  name: z.string().trim().min(2).max(32).regex(/^[a-zA-Z0-9_]+$/, "Numele poate conține doar litere, cifre și underscore."),
  image: z.string().max(350_000),
}
).strict()
;


function decodeEmojiImage(dataUrl: string): 
{
 data: Buffer
;
 mime: string 
}
 
{

  const match = /^data:(image\/(?:png|jpeg|gif));base64,([a-zA-Z0-9+/=]+)$/.exec(dataUrl);

  if (!match) throw new ModerationAuthError(400, "Alege o imagine PNG, JPEG sau GIF validă.")
;

  const data = Buffer.from(match[2], "base64")
;

  if (!data.length || data.length > 256 * 1024) 
{

    throw new ModerationAuthError(400, "Imaginea emoji trebuie să aibă cel mult 256 KiB.")
;

  
}

  const png = data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
;

  const jpeg = data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff
;

  const gif = data.subarray(0, 6).toString("ascii") === "GIF87a" || data.subarray(0, 6).toString("ascii") === "GIF89a"
;

  if (!(png || jpeg || gif) || (match[1] === "image/png" && !png) || (match[1] === "image/jpeg" && !jpeg) || (match[1] === "image/gif" && !gif)) 
{

    throw new ModerationAuthError(400, "Conținutul fișierului nu corespunde tipului imaginii.")
;

  
}

  return { data, mime: match[1] };

}


function emojiPayload(emoji: 
{
 id: string
;
 name: string | null
;
 animated?: boolean | null 
}
) 
{

  const name = emoji.name || "emoji"
;

  const animated = Boolean(emoji.animated)
;

  return {
    id: emoji.id,
    name,
    animated,
    markup: `<${animated ? "a" : ""}:${name}:${emoji.id}>`,
    url: `https://cdn.discordapp.com/emojis/${emoji.id}.${animated ? "gif" : "png"}?size=64&quality=lossless`,
  };

}


const uuid = z.string().uuid()
;


const botChannelConfigSchema = z.object(
{


  main: snowflake.or(z.literal("")).nullable().optional(),
  event: snowflake.or(z.literal("")).nullable().optional(),
  boss: snowflake.or(z.literal("")).nullable().optional(),
  trader: snowflake.or(z.literal("")).nullable().optional(),
  eventTop: snowflake.or(z.literal("")).nullable().optional(),
  bossTop: snowflake.or(z.literal("")).nullable().optional(),
  council: snowflake.or(z.literal("")).nullable().optional(),
  fratia: snowflake.or(z.literal("")).nullable().optional(),
}

).strict()
;


export const provisioningPermissionSchema = z.object(
{

  roleIds: z.array(snowflake).max(50).default([]),
  readMessageHistory: z.boolean().default(true),
  sendMessages: z.boolean().default(true),
  rolePermissions: z.record(snowflake, z.object(
{

    viewChannel: z.boolean().default(true),
    readMessageHistory: z.boolean().default(true),
    sendMessages: z.boolean().default(true),
  
}
).strict()).optional(),
}
).strict()
;

const provisioningPermissionsSchema = z.record(
  z.string().min(1).max(40),
  provisioningPermissionSchema,
);


const provisionChannelsSchema = z.object(
{

  categories: z.array(z.enum([
    "admin",
    "filtered",
    "links",
    "security",
    "verification",
    "reports",
  ])).min(1).optional(),
  permissions: z.record(z.string(), provisioningPermissionSchema).optional(),
}
).strict()
;


function isMessageImageUrl(value: string): boolean 
{

  return value === "" ||
    /^https:\/\/\S+$/i.test(value) ||
    /^\/api\/storage\/objects\/[a-zA-Z0-9/_-]+$/.test(value)
;

}


const verificationConfigSchema = z.object(
{

  enabled: z.boolean(),
  channelId: z.union([snowflake, z.literal("")]),
  roleId: z.union([snowflake, z.literal("")]),
  title: z.string().trim().min(1).max(256),
  message: z.string().trim().min(1).max(4_000),
  buttonLabel: z.string().trim().min(1).max(80),
  buttonEmoji: z.string().trim().max(100),
  successMessage: z.string().trim().min(1).max(2_000),
  alreadyVerifiedMessage: z.string().trim().min(1).max(2_000),
  imageUrl: z.string().trim().max(2_000).refine(isMessageImageUrl, "Imaginea trebuie să fie HTTPS sau încărcată în storage."),
  thumbnailUrl: z.string().trim().max(2_000).refine(isMessageImageUrl, "Thumbnail-ul trebuie să fie HTTPS sau încărcat în storage.").default(""),
  panelMessageId: z.union([snowflake, z.literal("")]),
  // Given together with roleId, at the button and at manual verification.
  extraRoleIds: z.array(snowflake).max(MAX_VERIFICATION_EXTRA_ROLES).default([]),
  // What the verification page on the website says (bot/verification.ts, DEFAULT_VERIFICATION_PAGE).
  page: z.object({
    title: z.string().trim().min(1, "Titlul paginii nu poate fi gol.").max(VERIFICATION_PAGE_LIMITS.title),
    lead: z.string().trim().min(1, "Textul paginii nu poate fi gol.").max(VERIFICATION_PAGE_LIMITS.lead),
    sliderLabel: z.string().trim().min(1).max(VERIFICATION_PAGE_LIMITS.sliderLabel),
    ctaLabel: z.string().trim().min(1).max(VERIFICATION_PAGE_LIMITS.ctaLabel),
    successTitle: z.string().trim().min(1).max(VERIFICATION_PAGE_LIMITS.successTitle),
    successText: z.string().trim().min(1).max(VERIFICATION_PAGE_LIMITS.successText),
    welcomeLabel: z.string().trim().min(1).max(VERIFICATION_PAGE_LIMITS.welcomeLabel),
    runesEnabled: z.boolean(),
    runesTitle: z.string().trim().min(1).max(VERIFICATION_PAGE_LIMITS.runesTitle),
    runesText: z.string().trim().min(1).max(VERIFICATION_PAGE_LIMITS.runesText),
  }).strict().default(DEFAULT_VERIFICATION_PAGE),
}
).strict()
;


const DEFAULT_DAILY_STATS_EMBED_CONFIG = 
{

  channelId: "",
  title: "📊 Statistici Zilnice · {guild}",
  description: "O privire asupra comunității pentru **{date}**.\n\nDatele sunt colectate de Oracolul Cenușii și sunt aceleași cu raportul de pe site.",
  color: "#7c3aed",
  footer: "Oracolul Cenușii · Community Insights",
  activityTitle: "📈 Activitate · ultimele 7 zile",
  channelsTitle: "🔥 Top 5 canale active",
  emptyChannelsText: "Încă nu există mesaje înregistrate pentru această zi.",
  imageUrl: "",
  thumbnailUrl: "",
  chart: true,
  intervalDays: 1,
  inviteTop: true,
  metricLabels: 
{

    messages: "💬 Mesaje",
    uniqueUsers: "👥 Utilizatori unici",
    boosts: "🚀 Boost-uri",
    joins: "🟢 Intrări",
    leaves: "🔴 Ieșiri",
    peakVoice: "🔊 Vârf vocal",
  
}
,
}
;


/** The bot's own tickets (bot/support-tickets.ts), read and saved like the other bot settings. */
async function loadSupportTickets(guildId: string) {
  const load = optionalExport(() => loadSupportTicketsSetting);
  return normalizeSupportTicketsConfig(load ? await load(guildId) : null);
}

async function saveSupportTickets(guildId: string, value: unknown) {
  const config = normalizeSupportTicketsConfig(value);
  const save = optionalExport(() => saveSupportTicketsSetting);
  if (save) await save(guildId, config);
  return config;
}

/** Left out of the answer when it cannot be read, so the page does not send defaults back over the saved settings. */
async function supportTicketsForResponse(guildId: string) {
  try {
    return await loadSupportTickets(guildId);
  } catch (error) {
    logger.warn({ error, guildId }, "Could not read the support ticket settings");
    return undefined;
  }
}

/** The top of the most active members (bot/active-top.ts), read and saved like the other bot settings. */
async function loadActiveTopConfig(guildId: string) {
  const load = optionalExport(() => loadActiveTopSettings);
  return normalizeActiveTopConfig(load ? await load(guildId) : null);
}

/**
 * For the bot-control answer: when the settings cannot be read, they are left out, so the page does not
 * send defaults back over the saved ones (a page sends this section only when it got it or changed it).
 */
async function activeTopForResponse(guildId: string) {
  try {
    return await loadActiveTopConfig(guildId);
  } catch (error) {
    logger.warn({ error, guildId }, "Could not read the active members top settings");
    return undefined;
  }
}

const supportTicketCategorySchema = z.object({
  id: z.string().trim().max(40),
  label: z.string().trim().min(1, "Fiecare categorie are nevoie de un nume.").max(80),
  emoji: z.string().trim().max(32),
  description: z.string().trim().max(100),
  parentId: snowflake.or(z.literal("")),
  panelChannelId: snowflake.or(z.literal("")).optional(),
  staffRoleIds: z.array(snowflake).max(10),
  welcome: z.string().trim().max(1_500),
  askReason: z.boolean(),
}).strict();

const supportTicketsSchema = z.object({
  enabled: z.boolean(),
  panelChannelId: snowflake.or(z.literal("")),
  panelMessageId: snowflake.or(z.literal("")),
  panelTitle: z.string().trim().max(256),
  panelDescription: z.string().trim().max(2_000),
  color: z.string().trim().regex(/^#[0-9a-f]{6}$/i),
  staffRoleIds: z.array(snowflake).max(10),
  logChannelId: snowflake.or(z.literal("")),
  maxOpenPerUser: z.number().int().min(1).max(5),
  deleteAfterClose: z.boolean(),
  staffWriteAfterClaim: z.boolean().optional(),
  extraPanels: z.array(z.object({ channelId: snowflake, messageId: snowflake }).strict()).max(MAX_TICKET_CATEGORIES).optional(),
  rating: z.object({
    enabled: z.boolean(),
    question: z.string().trim().max(200),
    // Older pages do not send these: the stored or default values stay.
    where: z.enum(["auto", "dm", "ticket"]).optional(),
    external: z.object({ staff: z.boolean(), partnership: z.boolean(), help_report: z.boolean(), appeal: z.boolean() }).strict().optional(),
  }).strict(),
  categories: z.array(supportTicketCategorySchema).max(MAX_TICKET_CATEGORIES),
}).strict().superRefine((value, ctx) => {
  if (value.enabled && !value.categories.length) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["categories"], message: "Adaugă cel puțin o categorie de tichete." });
  if (value.enabled && !value.staffRoleIds.length && value.categories.some((category) => !category.staffRoleIds.length)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["staffRoleIds"], message: "Alege rolul staff-ului care vede tichetele." });
  }
});

async function saveActiveTopConfig(guildId: string, value: unknown) {
  const config = normalizeActiveTopConfig(value);
  const save = optionalExport(() => saveActiveTopSettings);
  if (save) await save(guildId, config);
  return config;
}

const dailyStatsEmbedConfigSchema = z.object(
{

  channelId: snowflake.or(z.literal("")),
  title: z.string().trim().min(1).max(256),
  description: z.string().trim().min(1).max(4_000),
  color: z.string().trim().regex(/^#[0-9a-f]{6}$/i),
  footer: z.string().trim().min(1).max(2_048),
  activityTitle: z.string().trim().min(1).max(256),
  channelsTitle: z.string().trim().min(1).max(256),
  emptyChannelsText: z.string().trim().min(1).max(1_024),
  imageUrl: z.string().trim().max(2_000).refine(isMessageImageUrl, "Imaginea trebuie să fie HTTPS sau încărcată în storage."),
  thumbnailUrl: z.string().trim().max(2_000).refine(isMessageImageUrl, "Thumbnail-ul trebuie să fie HTTPS sau încărcat în storage.").default(""),
  chart: z.boolean().default(true),
  intervalDays: z.number().int().min(1).max(7).default(1),
  inviteTop: z.boolean().default(true),
  metricLabels: z.object(
{

    messages: z.string().trim().min(1).max(256),
    uniqueUsers: z.string().trim().min(1).max(256),
    boosts: z.string().trim().min(1).max(256),
    joins: z.string().trim().min(1).max(256),
    leaves: z.string().trim().min(1).max(256),
    peakVoice: z.string().trim().min(1).max(256),
  
}
).strict(),
}
).strict().optional()
;


export const ticketQuestionConfigSchema = z.object(
{


  key: z.string().trim().min(1).max(32).regex(/^[a-z0-9_]+$/),
  label: z.string().trim().min(1).max(45),
  description: z.string().trim().min(1).max(900),
  placeholder: z.string().trim().min(1).max(100),
  multiline: z.boolean(),
  required: z.boolean(),
  imageUrl: z.string().trim().max(2_000).refine(isMessageImageUrl, "Imaginea trebuie să fie HTTPS sau încărcată în storage.").optional().default(""),
  thumbnailUrl: z.string().trim().max(2_000).refine(isMessageImageUrl, "Thumbnail-ul trebuie să fie HTTPS sau încărcat în storage.").optional().default(""),
}

).strict()
;


export const ticketFlowConfigSchema = z.object(
{


  mode: z.enum(["legacy", "custom"]),
  title: z.string().trim().min(1).max(256),
  startButtonLabel: z.string().trim().min(1).max(80),
  panelDescription: z.string().trim().min(1).max(2_000),
  requirementsText: z.string().trim().min(1).max(2_000),
  completionMessage: z.string().trim().min(1).max(2_000),
  staffNotificationMessage: z.string().trim().min(1).max(2_000),
  panelImageUrl: z.string().trim().max(2_000).refine(isMessageImageUrl, "Imaginea trebuie să fie HTTPS sau încărcată în storage.").optional().default(""),
  panelThumbnailUrl: z.string().trim().max(2_000).refine(isMessageImageUrl, "Thumbnail-ul trebuie să fie HTTPS sau încărcat în storage.").optional().default(""),
  completionImageUrl: z.string().trim().max(2_000).refine(isMessageImageUrl, "Imaginea trebuie să fie HTTPS sau încărcată în storage.").optional().default(""),
  completionThumbnailUrl: z.string().trim().max(2_000).refine(isMessageImageUrl, "Thumbnail-ul trebuie să fie HTTPS sau încărcat în storage.").optional().default(""),
  staffNotificationImageUrl: z.string().trim().max(2_000).refine(isMessageImageUrl, "Imaginea trebuie să fie HTTPS sau încărcată în storage.").optional().default(""),
  staffNotificationThumbnailUrl: z.string().trim().max(2_000).refine(isMessageImageUrl, "Thumbnail-ul trebuie să fie HTTPS sau încărcat în storage.").optional().default(""),
  completionAction: z.enum(["lock", "notify_staff", "keep_open"]),
  questions: z.array(ticketQuestionConfigSchema).min(1).max(20),
  postedQuestionKeys: z.array(z.string().trim().min(1).max(32).regex(/^[a-z0-9_]+$/)).max(20).optional(),
}

).strict().superRefine((flow, ctx) => 
{


  const seenKeys = new Set<string>()
;


  flow.questions.forEach((question, index) => 
{


    if (seenKeys.has(question.key)) 
{


      ctx.addIssue(
{


        code: z.ZodIssueCode.custom,
        path: ["questions", index, "key"],
        message: `Cheia "${question.key}" este duplicată în acest flux.`,
      
}

)
;


      return
;


}


    seenKeys.add(question.key)
;


}

)
;


}

)
;


/** The Oracle's chat and prophecy settings (bot/oracle-settings.ts). */
export const oracleSettingsSchema = z.object({
  enabled: z.boolean(),
  chat: z.object({
    channelIds: z.array(snowflake).max(MAX_ORACLE_CHANNELS),
    replyToReplies: z.boolean(),
    tasks: z.boolean().default(true),
    tone: z.enum(ORACLE_TONES),
    length: z.enum(ORACLE_LENGTHS),
    cooldownSeconds: z.number().int().min(0).max(3_600),
  }).strict(),
  prophecy: z.object({
    commandEnabled: z.boolean(),
    dailyLimit: z.number().int().min(1).max(50),
    daily: z.object({
      enabled: z.boolean(),
      channelId: snowflake.or(z.literal("")),
      hour: z.number().int().min(0).max(23),
      timeZone: z.string().refine(isValidTimeZone, "Fus orar necunoscut."),
    }).strict(),
  }).strict(),
  community: z.object({
    dailyQuestion: z.object({
      enabled: z.boolean(),
      channelId: snowflake.or(z.literal("")),
      hour: z.number().int().min(0).max(23),
      timeZone: z.string().refine(isValidTimeZone, "Fus orar necunoscut."),
      useOwnQuestions: z.boolean(),
      ownQuestions: z.array(z.string().trim().min(1).max(300)).max(30),
    }).strict(),
  }).strict().optional(),
}).strict().superRefine((settings, ctx) => {
  const question = settings.community?.dailyQuestion;
  if (question?.enabled && !question.channelId) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["community", "dailyQuestion", "channelId"], message: "Alege canalul întrebării zilei." });
  }
  if (question?.enabled && question.useOwnQuestions && !question.ownQuestions.length) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["community", "dailyQuestion", "ownQuestions"], message: "Scrie cel puțin o întrebare proprie sau folosește lista Oracolului." });
  }
  if (settings.prophecy.daily.enabled && !settings.prophecy.daily.channelId) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["prophecy", "daily", "channelId"], message: "Alege canalul profeției zilei." });
  }
});

export const botControlSchema = z.object(
{


  channels: botChannelConfigSchema,
  provisioningPermissions: provisioningPermissionsSchema.default(
{
}
),
  // An empty value means "use the bot's built-in recruitment text". The GET
  // endpoint already returns an empty string when no override is stored, so
  // PUT must accept that same round-trip value.
  allianceRecruitmentText: z.string().trim().max(2_000),
  // Optional: pages that do not know the Oracle's settings keep them unchanged.
  oracle: oracleSettingsSchema.optional(),
  dailyStats: dailyStatsEmbedConfigSchema,
  // Optional: pages that do not know the bot's own tickets keep them unchanged.
  supportTickets: supportTicketsSchema.optional(),
  // Optional: pages that do not know the top of the most active members keep it unchanged.
  activeTop: z.object({
    enabled: z.boolean(),
    channelId: snowflake.or(z.literal("")),
    intervalDays: z.number().int().min(1).max(7),
    limit: z.number().int().min(3).max(15),
    includeVoice: z.boolean(),
    mention: z.boolean(),
    color: z.string().trim().regex(/^#[0-9a-f]{6}$/i),
  }).strict().superRefine((value, ctx) => {
    if (value.enabled && !value.channelId) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["channelId"], message: "Alege canalul topului membrilor activi." });
  }).optional(),
  inviteTracking: z.object(
{

    enabled: z.boolean(),
    joinLogChannelId: snowflake.or(z.literal("")),
    reportEnabled: z.boolean(),
    reportChannelId: snowflake.or(z.literal("")),
    reportFrequency: z.enum(["daily", "weekly"]),
    reportTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
    reportWeekday: z.number().int().min(1).max(7),
    reportTimeZone: z.enum(INVITE_REPORT_TIME_ZONES),
    reportTopLimit: z.number().int().min(3).max(10),
    partnerReportChannelId: snowflake.or(z.literal("")).optional(),
    recruitment: z.object({
      enabled: z.boolean(),
      inviteChannelId: snowflake.or(z.literal("")),
      maxUses: z.number().int().min(1).max(100),
      maxAgeDays: z.number().int().min(1).max(30),
      dailyInviteLimit: z.number().int().min(1).max(20),
      verificationHours: z.number().int().min(1).max(72),
      rewardPoints: z.number().int().min(1).max(100_000),
      milestones: z.tuple([
        z.object({
          requiredInvites: z.number().int().min(1).max(100_000),
          roleId: snowflake.or(z.literal("")),
        }).strict(),
        z.object({
          requiredInvites: z.number().int().min(1).max(100_000),
          roleId: snowflake.or(z.literal("")),
        }).strict(),
        z.object({
          requiredInvites: z.number().int().min(1).max(100_000),
          roleId: snowflake.or(z.literal("")),
        }).strict(),
      ]),
    }).strict().default(DEFAULT_INVITE_RECRUITMENT_CONFIG),
  
}
).strict().default(DEFAULT_INVITE_TRACKING_CONFIG).superRefine((config, ctx) => 
{

    if (config.reportEnabled && !config.enabled) 
{

      ctx.addIssue(
{

        code: z.ZodIssueCode.custom,
        path: ["reportEnabled"],
        message: "Activează mai întâi colectarea statisticilor.",
      
}
)
;

    
}

    if (config.reportEnabled && !config.reportChannelId) 
{

      ctx.addIssue(
{

        code: z.ZodIssueCode.custom,
        path: ["reportChannelId"],
        message: "Alege canalul pentru raportul automat.",
      
}
)
;

    
}

    if (config.recruitment.enabled && !config.recruitment.inviteChannelId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["recruitment", "inviteChannelId"],
        message: "Alege un canal pentru invitațiile personale.",
      });
    }

    if (config.recruitment.milestones.some(
      (milestone, index, milestones) => index > 0 && milestone.requiredInvites <= milestones[index - 1]!.requiredInvites,
    )) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["recruitment", "milestones"],
        message: "Pragurile de recrutare trebuie să fie în ordine crescătoare.",
      });
    }
}),
  tickets: z.object(
{


    categories: z.object(
{


      staff: snowflake.or(z.literal("")),
      partnership: snowflake.or(z.literal("")),
      help_report: snowflake.or(z.literal("")),
      appeal: snowflake.or(z.literal("")).optional(),
    
}

).strict(),
    staffReviewRoleId: snowflake,
    alliancePublicChannelId: snowflake.or(z.literal("")),
    // The server on which approved alliances are published; empty switches publishing off.
    allianceOwnerGuildId: snowflake.or(z.literal("")),
    allianceAnnouncementTemplate: z.string().trim().max(2_000).optional(),
    allianceAnnouncementMode: z.enum(["text", "embed", "card"]).optional(),
    allianceAnnouncementImageUrl: z.string().trim().max(2_000).refine((value) => isMessageImageUrl(value), "Imaginea trebuie să fie HTTPS sau încărcată în storage.").optional(),
    allianceAnnouncementThumbnailUrl: z.string().trim().max(2_000).refine((value) => isMessageImageUrl(value), "Thumbnail-ul trebuie să fie HTTPS sau încărcat în storage.").optional(),
    allianceAnnouncementImageMode: z.enum(["none", "large", "thumbnail"]).optional(),
    allianceMention: z.union([z.literal(""), z.literal("everyone"), z.literal("here"), snowflake]).optional(),
    allianceRules: z.object({
      minMembers: z.number().int().min(0).max(10_000_000),
      minOnline: z.number().int().min(0).max(10_000_000),
      permanentInvite: z.boolean(),
      noNsfw: z.boolean(),
      community: z.boolean(),
      notDuplicate: z.boolean(),
    }).strict().optional(),
    staffTest: z.object({
      enabled: z.boolean(),
      count: z.number().int().min(3).max(8),
      scenarios: z.array(z.string().trim().min(1).max(400)).max(30),
    }).strict().optional(),
    staffAcceptRoleIds: z.array(snowflake).max(MAX_ACCEPT_ROLES).optional(),
    incompleteTimeoutMinutes: z.number().int().min(10).max(240),
    firstWarningMinutes: z.number().int().min(1).max(180),
    secondWarningMinutes: z.number().int().min(2).max(239),
    flows: z.object(
{


      staff: ticketFlowConfigSchema,
      partnership: ticketFlowConfigSchema,
      help_report: ticketFlowConfigSchema,
      appeal: ticketFlowConfigSchema.optional(),
    
}

).strict(),
  
}

).strict().optional(),
  gameplayConfig: z.object(
{

    paused: z.boolean(),
    messages: z.object(
{

      gamePaused: z.string().trim().min(1).max(2_000),
      oraclePaused: z.string().trim().min(1).max(2_000),
      gamePausedImageUrl: z.string().trim().max(2_000).refine(isMessageImageUrl, "Imaginea trebuie să fie HTTPS sau încărcată în storage."),
      gamePausedThumbnailUrl: z.string().trim().max(2_000).refine(isMessageImageUrl, "Thumbnail-ul trebuie să fie HTTPS sau încărcat în storage.").default(""),
      oraclePausedImageUrl: z.string().trim().max(2_000).refine(isMessageImageUrl, "Imaginea trebuie să fie HTTPS sau încărcată în storage."),
      oraclePausedThumbnailUrl: z.string().trim().max(2_000).refine(isMessageImageUrl, "Thumbnail-ul trebuie să fie HTTPS sau încărcat în storage.").default(""),
    
}
).strict().default(
{

      gamePaused: "Funcționalitatea RPG nu mai este disponibilă.",
      oraclePaused: "🛑 Oracle AI este oprit momentan. Un administrator îl poate reporni cu `/startai`.",
      gamePausedImageUrl: "",
      gamePausedThumbnailUrl: "",
      oraclePausedImageUrl: "",
      oraclePausedThumbnailUrl: "",
    
}
),

    memberMessages: z.object(
{

      welcomeEnabled: z.boolean(),
      leaveEnabled: z.boolean(),
      channelId: snowflake.or(z.literal("")).default(""),
      style: z.enum(["medieval", "normal", "fantasy", "sci_fi", "humorous", "custom"]).default("normal"),
      customStyle: z.string().trim().max(180).default(""),
      cards: z.boolean().default(true),
      boostEnabled: z.boolean().default(false),
      boostChannelId: snowflake.or(z.literal("")).default(""),
    
}
).strict().default(
{

      welcomeEnabled: false,
      leaveEnabled: false,
      channelId: "",
      style: "normal",
      customStyle: "",
      cards: true,
      boostEnabled: false,
      boostChannelId: "",
    
}
),

    events: z.object(
{


      eventDurationMinutes: z.number().int().min(1).max(1_440),
      eventCooldownMinMinutes: z.number().int().min(1).max(1_440),
      eventCooldownMaxMinutes: z.number().int().min(1).max(1_440),
      finalBossDurationMinutes: z.number().int().min(1).max(1_440),
      standaloneBossIntervalMinMinutes: z.number().int().min(1).max(1_440),
      standaloneBossIntervalMaxMinutes: z.number().int().min(1).max(1_440),
      standaloneBossDurationMinutes: z.number().int().min(1).max(1_440),
      battleEventIntervalMinutes: z.number().int().min(1).max(1_440),
      chestIntervalMinutes: z.number().int().min(1).max(1_440),
      chestExpireMinutes: z.number().int().min(1).max(120),
    
}

).strict().superRefine((value, ctx) => 
{


      if (value.eventCooldownMaxMinutes < value.eventCooldownMinMinutes) 
{


        ctx.addIssue(
{

 code: z.ZodIssueCode.custom, path: ["eventCooldownMaxMinutes"], message: "Intervalul maxim trebuie să fie cel puțin egal cu minimul." 
}

)
;


}


      if (value.standaloneBossIntervalMaxMinutes < value.standaloneBossIntervalMinMinutes) 
{


        ctx.addIssue(
{

 code: z.ZodIssueCode.custom, path: ["standaloneBossIntervalMaxMinutes"], message: "Intervalul maxim trebuie să fie cel puțin egal cu minimul." 
}

)
;


}


}

),
    missions: z.object(
{


      kill_10: z.object(
{

 target: z.number().int().min(1).max(10_000), rewardQty: z.number().int().min(1).max(100) 
}

).strict(),
      rare_3: z.object(
{

 target: z.number().int().min(1).max(10_000), rewardQty: z.number().int().min(1).max(100) 
}

).strict(),
      boss_1: z.object(
{

 target: z.number().int().min(1).max(10_000), rewardQty: z.number().int().min(1).max(100) 
}

).strict(),
    
}

).strict(),
    economy: z.object(
{


      monsterGoldMultiplier: z.number().finite().min(0.1).max(10),
      monsterXpMultiplier: z.number().finite().min(0.1).max(10),
      bossGoldMultiplier: z.number().finite().min(0.1).max(10),
      bossXpMultiplier: z.number().finite().min(0.1).max(10),
    
}

).strict(),
  
}

).strict(),
  verification: verificationConfigSchema.prefault(DEFAULT_VERIFICATION_CONFIG),
}

).strict()
;


const actionType = z.enum(["warn", "mute", "kick", "ban", "unmute", "purge", "slowmode", "lock", "unlock", "nick", "role"])
;


const idempotencyKeySchema = z.string().trim().min(16).max(128).regex(/^[A-Za-z0-9._:-]+$/)
;


const paginationSchema = z.object(
{


  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
}

)
;

const auditQuerySchema = paginationSchema.extend({
  search: z.string().trim().max(200).default(""),
  category: z.enum(["all", "messages", "members", "channels", "roles", "voice", "moderation", "security", "invites", "other"]).default("all"),
  start: z.string().datetime({ offset: true }).optional(),
  end: z.string().datetime({ offset: true }).optional(),
}).superRefine((query, context) => {
  if (query.start && query.end && Date.parse(query.start) > Date.parse(query.end)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["end"],
      message: "The audit end date must be on or after the start date.",
    });
  }
});


const actionSchema = z.object(
{


  type: actionType,
  targetId: snowflake.optional(),
  allMembers: z.boolean().optional(),
  previewToken: z.string().trim().min(16).max(128).optional(),
  reason: z.string().trim().min(1).max(500).optional(),
  durationMinutes: z.number().min(MIN_SANCTION_MINUTES).max(MAX_SANCTION_MINUTES).optional(),
  channelId: snowflake.optional(),
  roleId: snowflake.optional(),
  nickname: z.string().trim().min(1).max(32).optional(),
  amount: z.number().int().min(0).max(21_600).optional(),
}

).superRefine((value, ctx) => 
{
  const reasonProblem = missingReasonText(value.type, value.reason);
  if (reasonProblem) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["reason"], message: reasonProblem.replace(/^Scrie motivul pentru \/(\w+)/, "Scrie motivul pentru $1") });



  if (value.allMembers && value.type !== "role")
{
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["allMembers"], message: "allMembers is only valid for role actions" });
}

  if (value.allMembers && value.targetId)
{
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["targetId"], message: "targetId cannot be combined with allMembers" });
}

  if (value.allMembers && !value.previewToken)
{
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["previewToken"], message: "A fresh member preview is required for bulk role grants" });
}

  if (value.previewToken && !value.allMembers)
{
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["previewToken"], message: "previewToken is only valid for bulk role grants" });
}

  if (["warn", "mute", "kick", "ban", "unmute", "nick", "role"].includes(value.type) && !(value.type === "role" && value.allMembers) && !value.targetId)
{


    ctx.addIssue(
{

 code: z.ZodIssueCode.custom, message: "targetId is required for this action" 
}

)
;


}


  if (value.type === "mute" && !value.durationMinutes) 
{


    ctx.addIssue(
{

 code: z.ZodIssueCode.custom, message: "durationMinutes is required for mute" 
}

)
;


}


  if (["purge", "slowmode", "lock", "unlock"].includes(value.type) && !value.channelId) 
{


    ctx.addIssue(
{

 code: z.ZodIssueCode.custom, path: ["channelId"], message: "Alege un canal pentru această comandă." 
}

)
;


}


  if (value.type === "purge" && (value.amount === undefined || value.amount < 1 || value.amount > 100)) 
{


    ctx.addIssue(
{

 code: z.ZodIssueCode.custom, path: ["amount"], message: "Purge necesită între 1 și 100 de mesaje." 
}

)
;


}


  if (value.type === "slowmode" && value.amount === undefined) 
{


    ctx.addIssue(
{

 code: z.ZodIssueCode.custom, path: ["amount"], message: "Slowmode necesită 0–21600 secunde; 0 îl dezactivează." 
}

)
;


}


  if (value.type === "nick" && !value.nickname) 
{


    ctx.addIssue(
{

 code: z.ZodIssueCode.custom, path: ["nickname"], message: "Introdu noul nickname." 
}

)
;


}


  if (value.type === "role" && !value.roleId) 
{


    ctx.addIssue(
{

 code: z.ZodIssueCode.custom, path: ["roleId"], message: "Alege rolul de adăugat." 
}

)
;


}


}

)
;


function asyncRoute(handler: (req: AuthenticatedRequest, res: Response) => Promise<void>): RequestHandler 
{


  return (req, res, next) => 
{

 void handler(req as AuthenticatedRequest, res).catch(next)
;

 
}

;


}


function parse<T extends z.ZodTypeAny>(schema: T, value: unknown): z.infer<T> 
{


  return schema.parse(value)
;


}


function optionalExport<T>(getter: () => T): T | null 
{

  try 
{

    return getter()
;

  
}
 catch 
{

    return null
;

  
}

}


function discordOAuthDetails(error: unknown): 
{

 stage: DiscordOAuthFailureStage
;

 status?: number 
}

 | null 
{


  if (!error || typeof error !== "object") return null
;


  const value = error as 
{

 stage?: unknown
;

 status?: unknown 
}

;


  if (
    value.stage !== "token_exchange" &&
    value.stage !== "token_response" &&
    value.stage !== "oauth_api" &&
    value.stage !== "oauth_response"
  ) 
{


    return null
;


}


  return {
    stage: value.stage,
    ...(typeof value.status === "number" ? { status: value.status } : {}),
  };


}


function expectedRevision(req: AuthenticatedRequest): number 
{


  const value = req.header("if-match")
;


  const match = value?.match(/^"?(\d+)"?$/)
;


  if (!match) throw new ModerationAuthError(428, "If-Match configuration revision is required")
;


  const revision = Number(match[1])
;


  if (!Number.isSafeInteger(revision) || revision < 0) throw new ModerationAuthError(400, "Invalid configuration revision")
;


  return revision
;


}


async function validateConfigTargets(guildId: string, config: ModerationConfig, previous: ModerationConfig): Promise<void>
{


  const client = getModerationClient()
;


  if (!client) throw new ModerationAuthError(503, "Discord moderation client is not available")
;


  const hasMessageContent = client.options.intents.has(GatewayIntentBits.MessageContent)
;


  const hasGuildMembers = client.options.intents.has(GatewayIntentBits.GuildMembers)
;


  const messageModuleActivated = (["autoMod", "antiSpam", "antiFlood", "ai"] as const)
    .some((key) => config[key].enabled && (!previous[key].enabled || !previous.protection.enabled));
  if (!hasMessageContent && config.protection.enabled && messageModuleActivated)
{


    throw new ModerationAuthError(400, "Enable the Discord Message Content intent before enabling message moderation modules")
;


}


  const memberModuleActivated = (["antiRaid", "suspiciousBehavior"] as const)
    .some((key) => config[key].enabled && (!previous[key].enabled || !previous.protection.enabled));
  if (!hasGuildMembers && config.protection.enabled && memberModuleActivated)
{


    throw new ModerationAuthError(400, "Enable the Discord Server Members intent before enabling raid or member-behaviour detection")
;


}


  const roleIds = [
    ...config.activityLog.roleIds, ...config.ai.excludedRoleIds,
    ...config.permissions.staffRoleIds, ...config.roles.sanctionableRoleIds,
    ...config.roles.protectedRoleIds, ...config.roles.ignoredAutoModRoleIds,
    ...config.roles.specialPermissionRoleIds, ...Object.values(config.manualTools.commandGrants).flat(),
  ];
  const previousRoleIds = [
    ...previous.activityLog.roleIds, ...previous.ai.excludedRoleIds,
    ...previous.permissions.staffRoleIds, ...previous.roles.sanctionableRoleIds,
    ...previous.roles.protectedRoleIds, ...previous.roles.ignoredAutoModRoleIds,
    ...previous.roles.specialPermissionRoleIds, ...Object.values(previous.manualTools.commandGrants).flat(),
  ];
  const channelIds = [
    ...config.channels.ignoredChannelIds, ...config.channels.protectedChannelIds,
    ...config.channels.autoSlowmodeChannelIds, ...config.channels.strictChannelIds,
    ...config.channels.softChannelIds, ...config.autoMod.linkBlock.channelIds,
    ...config.ai.excludedChannelIds,
    ...Object.values(config.activityLog.channelIds),
    config.autoMod.logChannelId, config.antiFlood.logChannelId,
    config.antiRaid.alertChannelId, config.antiSpam.logChannelId, config.audit.channelId,
    config.suspiciousBehavior.alertChannelId, config.ai.logChannelId, config.appeals?.channelId, config.banEvasion?.alertChannelId,
  ].filter((id): id is string => Boolean(id));
  const previousChannelIds = [
    ...previous.channels.ignoredChannelIds, ...previous.channels.protectedChannelIds,
    ...previous.channels.autoSlowmodeChannelIds, ...previous.channels.strictChannelIds,
    ...previous.channels.softChannelIds, ...previous.autoMod.linkBlock.channelIds,
    ...previous.ai.excludedChannelIds,
    ...Object.values(previous.activityLog.channelIds),
    previous.autoMod.logChannelId, previous.antiFlood.logChannelId,
    previous.antiRaid.alertChannelId, previous.antiSpam.logChannelId, previous.audit.channelId,
    previous.suspiciousBehavior.alertChannelId, previous.ai.logChannelId, previous.appeals?.channelId, previous.banEvasion?.alertChannelId,
  ].filter((id): id is string => Boolean(id));
  const categoryIds = [config.activityLog.categoryId].filter((id): id is string => Boolean(id));
  const previousCategoryIds = [previous.activityLog.categoryId].filter((id): id is string => Boolean(id));
  const newRoleIds = roleIds.filter((id) => !previousRoleIds.includes(id));
  const newChannelIds = channelIds.filter((id) => !previousChannelIds.includes(id));
  const newCategoryIds = categoryIds.filter((id) => !previousCategoryIds.includes(id));
  if (!newRoleIds.length && !newChannelIds.length && !newCategoryIds.length) return;
  const guild = await client.guilds.fetch(
{

 guild: guildId, force: true 
}

)
;


  const [roles, channels] = await Promise.all([guild.roles.fetch(), guild.channels.fetch()])
;


  const missingRole = newRoleIds.find((id) => !roles.has(id))
;


  if (missingRole) throw new ModerationAuthError(400, `Role ${missingRole} is not in this guild`)
;


  const missingChannel = newChannelIds.find((id) => !channels.has(id))
;


  if (missingChannel) throw new ModerationAuthError(400, `Channel ${missingChannel} is not in this guild`)
;


  const missingCategory = newCategoryIds.find((id) => !channels.has(id))
;


  if (missingCategory) throw new ModerationAuthError(400, `Channel ${missingCategory} is not in this guild`)
;


  const nonTextChannel = newChannelIds.find((id) => !channels.get(id)?.isTextBased())
;


  if (nonTextChannel) throw new ModerationAuthError(400, `Channel ${nonTextChannel} is not a text-based guild channel`)
;


}


async function validateInviteTrackingTargets(guildId: string, config: z.infer<typeof botControlSchema>["inviteTracking"]) 
{

  const client = getModerationClient()
;

  if (!client?.isReady()) return null
;


  const cachedGuild = client.guilds.cache?.get(guildId)
;

  if (!config.enabled && !config.recruitment.enabled) return cachedGuild ?? null
;

  const guild = cachedGuild ?? await client.guilds.fetch(
{
 guild: guildId, force: true 
}
)
    .catch(() => 
{
 throw new ModerationAuthError(503, "Serverul Discord nu este disponibil.")
;
 
}
)
;


  const botMember = guild.members.me ?? await guild.members.fetchMe().catch(() => null)
;

  if (!botMember) {
    throw new ModerationAuthError(503, "Botul nu a putut încărca rolurile și permisiunile serverului.");
  }

  if ((config.enabled || config.recruitment.enabled) && !botMember.permissions.has(PermissionFlagsBits.ManageGuild))
{

    throw new ModerationAuthError(403, "Botul are nevoie de permisiunea Manage Server pentru a urmări invitațiile.")
;

  
}


  if (config.reportEnabled) 
{

    const channel = await guild.channels.fetch(config.reportChannelId).catch(() => null)
;

    if (!(channel instanceof TextChannel) || channel.guildId !== guildId) 
{

      throw new ModerationAuthError(400, "Alege un canal text valid din acest server pentru raportul invitațiilor.")
;

    
}

    if (!channel.permissionsFor(botMember)?.has(PermissionFlagsBits.SendMessages)) 
{

      throw new ModerationAuthError(403, "Botul nu are permisiunea de a trimite mesaje în canalul raportului.")
;

    
}

  
}

  if (config.enabled && config.partnerReportChannelId) {
    const channel = await guild.channels.fetch(config.partnerReportChannelId).catch(() => null);
    if (!channel?.isTextBased()) throw new ModerationAuthError(400, "Alege un canal text din acest server pentru topul partenerilor.");
    if (!channel.permissionsFor(botMember)?.has([PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
      throw new ModerationAuthError(403, "Botul nu poate trimite mesaje cu embed în canalul topului partenerilor.");
    }
  }

  if (config.joinLogChannelId) {
    const channel = await guild.channels.fetch(config.joinLogChannelId).catch(() => null);
    if (!(channel instanceof TextChannel) || channel.guildId !== guildId) {
      throw new ModerationAuthError(400, "Alege un canal text valid din acest server pentru jurnalul invitațiilor.");
    }
    if (!channel.permissionsFor(botMember)?.has(PermissionFlagsBits.SendMessages)) {
      throw new ModerationAuthError(403, "Botul nu are permisiunea de a trimite mesaje în canalul jurnalului invitațiilor.");
    }
  }

  if (config.recruitment.enabled) {
    const inviteChannel = await guild.channels.fetch(config.recruitment.inviteChannelId).catch(() => null);
    if (!(inviteChannel instanceof TextChannel) || inviteChannel.guildId !== guildId) {
      throw new ModerationAuthError(400, "Alege un canal text valid din acest server pentru invitațiile personale.");
    }
    if (!inviteChannel.permissionsFor(botMember)?.has(PermissionFlagsBits.CreateInstantInvite)) {
      throw new ModerationAuthError(403, "Botul nu poate crea invitații în canalul de recrutare.");
    }

    const roleIds = [...new Set(config.recruitment.milestones.map((milestone) => milestone.roleId).filter(Boolean))];
    if (roleIds.length > 0 && !botMember.permissions.has(PermissionFlagsBits.ManageRoles)) {
      throw new ModerationAuthError(403, "Botul are nevoie de Manage Roles pentru a acorda rolurile de recrutare.");
    }
    for (const roleId of roleIds) {
      const role = await guild.roles.fetch(roleId).catch(() => null);
      if (!role || role.id === guild.id || role.managed || role.position >= botMember.roles.highest.position) {
        throw new ModerationAuthError(400, "Alege roluri de prag existente și aflate sub rolul botului.");
      }
    }
  }

  return guild
;

}

async function validateDailyStatsChannelTarget(guildId: string, channelId: string, what = "statisticile zilnice"): Promise<void> {
  if (!channelId) return;
  const client = getModerationClient();
  if (!client?.isReady()) return;

  const guild = client.guilds.cache.get(guildId) ?? await client.guilds.fetch({ guild: guildId, force: true })
    .catch(() => {
      throw new ModerationAuthError(503, "Serverul Discord nu este disponibil.");
    });
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (!(channel instanceof TextChannel) || channel.guildId !== guildId) {
    throw new ModerationAuthError(400, `Alege un canal text valid din acest server pentru ${what}.`);
  }

  const botMember = guild.members.me ?? await guild.members.fetchMe().catch(() => null);
  const permissions = botMember ? channel.permissionsFor(botMember) : null;
  if (
    !permissions?.has(PermissionFlagsBits.ViewChannel)
    || !permissions.has(PermissionFlagsBits.SendMessages)
    || !permissions.has(PermissionFlagsBits.EmbedLinks)
  ) {
    throw new ModerationAuthError(
      403,
      "Botul are nevoie de permisiunile View Channel, Send Messages și Embed Links în canalul statisticilor.",
    );
  }
}

async function validateBotControlChannelTargets(guildId: string, channels: ChannelConfig): Promise<void> {
  const configuredTargets = Object.entries(channels).filter((entry): entry is [string, string] => Boolean(entry[1]));
  if (!configuredTargets.length) return;

  const client = getModerationClient();
  if (!client?.isReady()) return;

  const guild = client.guilds.cache?.get(guildId) ?? await client.guilds.fetch({ guild: guildId, force: true })
    .catch(() => {
      throw new ModerationAuthError(503, "Serverul Discord nu este disponibil.");
    });
  const botMember = guild.members.me ?? await guild.members.fetchMe().catch(() => null);
  if (!botMember) throw new ModerationAuthError(503, "Membrii serverului Discord nu sunt disponibili.");

  for (const [key, channelId] of configuredTargets) {
    const channel = await guild.channels.fetch(channelId).catch(() => null);
    if (!(channel instanceof TextChannel) || channel.guildId !== guildId) {
      throw new ModerationAuthError(400, `Canalul configurat pentru ${key} nu este un canal text valid din acest server.`);
    }

    const permissions = channel.permissionsFor(botMember);
    if (
      !permissions?.has(PermissionFlagsBits.ViewChannel)
      || !permissions.has(PermissionFlagsBits.SendMessages)
      || !permissions.has(PermissionFlagsBits.EmbedLinks)
    ) {
      throw new ModerationAuthError(
        403,
        `Botul are nevoie de permisiunile View Channel, Send Messages și Embed Links în canalul ${key}.`,
      );
    }
  }
}

/**
 * Roles newly added to the verification must exist and be roles the bot can
 * give without handing out staff powers. Roles saved earlier are not checked
 * again, so a role moved later does not block unrelated saves; the bot skips it.
 */
async function validateVerificationExtraRoles(guildId: string, extraRoleIds: readonly string[], previousIds: readonly string[]): Promise<void> {
  const added = extraRoleIds.filter((id) => !previousIds.includes(id));
  if (!added.length) return;
  const client = getModerationClient();
  if (!client?.isReady()) return;
  const guild = client.guilds.cache?.get(guildId) ?? await client.guilds.fetch({ guild: guildId, force: true })
    .catch(() => {
      throw new ModerationAuthError(503, "Serverul Discord nu este disponibil.");
    });
  const botMember = guild.members.me ?? await guild.members.fetchMe().catch(() => null);
  if (!botMember) return;
  for (const roleId of added) {
    const role = await guild.roles.fetch(roleId).catch(() => null);
    const problem = extraRoleProblem(role, guild, botMember);
    if (problem) {
      throw new ModerationAuthError(400, `Rolurile verificării: ${role ? `@${role.name}` : roleId} nu poate fi dat. ${problem}`);
    }
  }
}

async function validateAcceptRoles(guildId: string, added: readonly string[]): Promise<void> {
  const guild = added.length ? getModerationClient()?.guilds.cache?.get(guildId) : null;
  if (!guild) return;
  const me = guild.members.me ?? await guild.members.fetchMe();
  for (const id of added) {
    const role = await guild.roles.fetch(id).catch(() => null), problem = acceptRoleProblem(role, guild, me);
    if (problem) throw new ModerationAuthError(400, `Rolurile la acceptare: ${role ? `@${role.name}` : id} nu poate fi dat. ${problem}`);
  }
}

async function validateMemberMessagesChannelTarget(
  guildId: string,
  gameplayConfig: z.infer<typeof botControlSchema>["gameplayConfig"],
): Promise<void> {
  const memberMessages = gameplayConfig.memberMessages;
  const inOrOut = memberMessages.welcomeEnabled || memberMessages.leaveEnabled;
  if (inOrOut && !memberMessages.channelId) {
    throw new ModerationAuthError(400, "Configurează un canal text pentru mesajele de bun venit și plecare.");
  }
  const boostChannelId = memberMessages.boostChannelId || memberMessages.channelId;
  if (memberMessages.boostEnabled && !boostChannelId) {
    throw new ModerationAuthError(400, "Configurează un canal text pentru mulțumirea la boost.");
  }
  if (inOrOut) await assertMemberMessagesChannel(guildId, memberMessages.channelId, "mesajelor de bun venit și plecare");
  if (memberMessages.boostEnabled && !(inOrOut && boostChannelId === memberMessages.channelId)) {
    await assertMemberMessagesChannel(guildId, boostChannelId, "mulțumirii pentru boost");
  }
}

async function assertMemberMessagesChannel(guildId: string, channelId: string, purpose: string): Promise<void> {

  const client = getModerationClient();
  if (!client?.isReady()) return;

  const guild = client.guilds.cache?.get(guildId) ?? await client.guilds.fetch({ guild: guildId, force: true })
    .catch(() => {
      throw new ModerationAuthError(503, "Serverul Discord nu este disponibil.");
    });
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (!(channel instanceof TextChannel) || channel.guildId !== guildId) {
    throw new ModerationAuthError(400, `Canalul ${purpose} nu este un canal text valid din acest server.`);
  }

  const botMember = guild.members.me ?? await guild.members.fetchMe().catch(() => null);
  const permissions = botMember ? channel.permissionsFor(botMember) : null;
  if (
    !permissions?.has(PermissionFlagsBits.ViewChannel)
    || !permissions.has(PermissionFlagsBits.SendMessages)
    || !permissions.has(PermissionFlagsBits.EmbedLinks)
  ) {
    throw new ModerationAuthError(
      403,
      `Botul are nevoie de permisiunile View Channel, Send Messages și Embed Links în canalul ${purpose}.`,
    );
  }
}


async function validateEvidenceTargets(guildId: string, evidence: z.infer<typeof EvidenceSchema>): Promise<void> 
{


  const channelIds = evidence.flatMap((item) => item.channelId ? [item.channelId] : [])
;


  if (!channelIds.length) return
;


  const client = getModerationClient()
;


  if (!client) throw new ModerationAuthError(503, "Discord moderation client is not available")
;


  const guild = await client.guilds.fetch(
{

 guild: guildId, force: true 
}

)
;


  const channels = await guild.channels.fetch()
;


  const missing = channelIds.find((id) => !channels.has(id))
;


  if (missing) throw new ModerationAuthError(400, `Evidence channel ${missing} is not in this guild`)
;


}


async function enforceCaseRetention(guildId: string): Promise<ModerationConfig> 
{


  const config = (await moderationStore.getConfig(guildId)).config
;


  await moderationStore.pruneCases(guildId, config.cases.retentionDays)
;


  return config
;


}


async function sessionAndGuild(req: AuthenticatedRequest, guildId: string, purpose: "operations" | "config" | "audit", csrf = false) 
{


  const session = await requireSession(req)
;


  if (csrf) assertCsrf(req, session)
;


  if (csrf) assertMutationRateLimit(session)
;


  await assertGuildAccess(guildId, session.userId, purpose)
;


  return session
;


}


router.get("/session", asyncRoute(async (req, res) => 
{


  try 
{


    const session = await requireSession(req)
;


    const guilds = await listAccessibleGuilds(session.userId)
;


  res.json(
{

 authenticated: true, userId: session.userId, isBotOwner: session.userId === SUPER_ADMIN_ID, guilds, csrfToken: session.csrfToken, expiresAt: session.expiresAt.toISOString()
}

)
;


}

 catch (error) 
{


    if (error instanceof ModerationAuthError) 
{


      res.status(200).json(
{

 authenticated: false 
}

)
;


      return
;


}


    throw error
;


}


}

))
;


router.get("/auth-config", (_req, res) => 
{

  const bot = getModerationClient()?.user
;


  res.json(
{


    discordOAuthConfigured: isDiscordOAuthConfigured(),
    authorizationUrl: "/api/moderation/oauth/discord",
    botInviteUrl: getDiscordBotInviteUrl(),
    bot: bot ? 
{

      name: bot.globalName || bot.username,
      avatarUrl: bot.displayAvatarURL(
{
 size: 128 
}
),
    
}
 : null,
  
}

)
;


}

)
;


 function oauthFailure(res: Response, code: "oauth_not_configured" | "state_mismatch" | "cancelled" | "oauth_failed" | "no_eligible_guild"): void
{


  res.redirect(`/moderare?auth_error=${code}`)
;


}


function appealRedirect(res: Response, guildId: string, error?: string): void {
  const url = getAppealWebsiteUrl(guildId);
  res.redirect(error ? `${url}${url.includes("?") ? "&" : "?"}appeal_error=${encodeURIComponent(error)}` : url);
}

/** Cine s-a conectat pe pagina publică: după ID, prin bot; altfel întrebând Discord cu tokenul lui. */
async function signedInUser(code: string): Promise<Awaited<ReturnType<typeof fetchDiscordOAuthUser>>> {
  const { accessToken, userId } = await exchangeDiscordOAuth(code);
  const user = userId ? await getModerationClient()?.users?.fetch(userId).catch(() => null) : null;
  return user ? { id: user.id, username: user.username, name: user.globalName ?? user.username, avatar: user.avatar } : fetchDiscordOAuthUser(accessToken);
}

async function finishAppealOAuth(req: Request, res: Response, guildId: string | undefined): Promise<void> {
  if (!guildId) {
    res.redirect("/contestatie?appeal_error=invalid_server");
    return;
  }
  const oauthError = typeof req.query.error === "string" ? req.query.error : undefined;
  if (oauthError === "access_denied") {
    appealRedirect(res, guildId, "cancelled");
    return;
  }
  const code = typeof req.query.code === "string" ? req.query.code : undefined;
  if (!code || oauthError) {
    appealRedirect(res, guildId, "oauth_failed");
    return;
  }
  try {
    const user = await signedInUser(code);
    setAppealCookie(res, { userId: user.id, name: user.name, username: user.username, avatar: user.avatar });
    appealRedirect(res, guildId);
  } catch (error) {
    // Like the panel's sign-in: never log or reflect the code or the token.
    logger.warn({ errorType: error instanceof Error ? error.name : typeof error }, "Discord ban appeal sign-in failed");
    appealRedirect(res, guildId, "oauth_failed");
  }
}

async function finishCronicaOAuth(req: Request, res: Response, returnTo: string | undefined): Promise<void> {
  const target = allowedReturnUrl(returnTo);
  if (!target) {
    res.status(400).send("Adresa de întoarcere nu e permisă.");
    return;
  }
  const back = (fragment: string) => res.redirect(`${target}#${fragment}`);
  const oauthError = typeof req.query.error === "string" ? req.query.error : undefined;
  if (oauthError === "access_denied") {
    back("autherr=cancelled");
    return;
  }
  const code = typeof req.query.code === "string" ? req.query.code : undefined;
  if (!code || oauthError) {
    back("autherr=failed");
    return;
  }
  try {
    const user = await signedInUser(code);
    back(`auth=${createCronicaToken({ userId: user.id, name: user.name, username: user.username, avatar: user.avatar })}`);
  } catch (error) {
    logger.warn({ errorType: error instanceof Error ? error.name : typeof error }, "Cronica Discord sign-in failed");
    back("autherr=failed");
  }
}

/** Întoarcere pe „Profilul meu”: cookie-ul de profil, apoi înapoi pe /profil. */
async function finishProfileOAuth(req: Request, res: Response, toMap: string | undefined): Promise<void> {
  const back = (error?: string) => res.redirect(toMap ? (error ? "/harta?casa=eroare" : toMap) : error ? `/profil?profile_error=${error}` : "/profil");
  const oauthError = typeof req.query.error === "string" ? req.query.error : undefined;
  if (oauthError === "access_denied") { back("cancelled"); return; }
  const code = typeof req.query.code === "string" ? req.query.code : undefined;
  if (!code || oauthError) { back("oauth_failed"); return; }
  try {
    const user = await signedInUser(code);
    setProfileCookie(res, { userId: user.id, name: user.name, username: user.username, avatar: user.avatar });
    back();
  } catch (error) {
    logger.warn({ errorType: error instanceof Error ? error.name : typeof error }, "Member profile sign-in failed");
    back("oauth_failed");
  }
}

/** Profilul membrului logat, pe serverul principal. Fără cookie: doar „nu ești logat”. */
router.get("/profile/me", asyncRoute(async (req, res) => {
  const identity = profileIdentityFromRequest(req);
  if (!identity) {
    res.json({ authenticated: false });
    return;
  }
  res.setHeader("Cache-Control", "no-store");
  res.json({ authenticated: true, profile: await buildMemberProfile(getModerationClient(), GUILD_ID, identity) });
}));

// Profilurile altora: doar pentru cine e logat și e membru pe server.
const profileLookups = new Map<string, number[]>();
function profileLookupAllowed(userId: string, now = Date.now()): boolean {
  const recent = (profileLookups.get(userId) ?? []).filter((at) => now - at < 60_000);
  if (recent.length >= 40) { profileLookups.set(userId, recent); return false; }
  recent.push(now);
  profileLookups.set(userId, recent);
  if (profileLookups.size > 5_000) profileLookups.clear();
  return true;
}

async function profileViewer(req: Request, res: Response): Promise<boolean> {
  const identity = profileIdentityFromRequest(req);
  if (!identity) { res.status(401).json({ error: "Conectează-te cu Discord ca să vezi profilurile membrilor." }); return false; }
  if (!profileLookupAllowed(identity.userId)) { res.status(429).json({ error: "Prea multe căutări. Mai încearcă peste un minut." }); return false; }
  if (!(await isGuildMember(getModerationClient(), GUILD_ID, identity.userId))) {
    res.status(403).json({ error: "Doar membrii regatului pot vedea profilurile altora." });
    return false;
  }
  return true;
}

/** Casa de pe hartă a celui logat: decorul ei și darurile la vecini. */
type HomeGuild = Parameters<typeof siteHome>[0];
async function homeVisitor(req: Request, res: Response): Promise<{ guild: HomeGuild; userId: string } | null> {
  res.setHeader("Cache-Control", "no-store");
  const identity = profileIdentityFromRequest(req);
  if (!identity) { res.status(401).json({ error: "Conectează-te cu Discord." }); return null; }
  if (!profileLookupAllowed(identity.userId)) { res.status(429).json({ error: "Prea repede. Mai încearcă peste un minut." }); return null; }
  const guild = getModerationClient()?.guilds.cache.get(GUILD_ID);
  if (!guild) { res.status(503).json({ error: "Botul nu e conectat acum. Mai încearcă puțin." }); return null; }
  if (!(await isGuildMember(getModerationClient(), GUILD_ID, identity.userId))) { res.status(403).json({ error: "Doar membrii regatului au case. Intră întâi pe server." }); return null; }
  return { guild, userId: identity.userId };
}
const homeRoute = (work: (who: { guild: HomeGuild; userId: string }, req: Request) => Promise<unknown>, answer: (who: { guild: HomeGuild; userId: string }, done: unknown) => unknown = (who) => siteHome(who.guild, who.userId)) => asyncRoute(async (req, res) => {
  const who = await homeVisitor(req, res);
  if (!who) return;
  try {
    res.json(await answer(who, await work(who, req)));
  } catch (error) {
    if (!(error instanceof HomeError)) throw error;
    res.status(error.status).json({ error: error.message });
  }
});
router.get("/profile/home", homeRoute(async () => undefined));
router.put("/profile/home", homeRoute(({ guild, userId }, req) => decorateHome(guild, userId, req.body)));
router.get("/profile/treasure", homeRoute(({ guild }) => treasureFor(guild), (_who, found) => found));
router.post("/profile/treasure", homeRoute(({ guild, userId }, req) => claimTreasure(guild, userId, req.body?.spot), (_who, prize) => prize));
router.post("/profile/quests", homeRoute(({ guild, userId }, req) => finishQuest(guild, userId, req.body), (_who, prize) => prize));
/** Oamenii care se plimbă acum pe hartă. Merge și fără cont: atunci te cheamă „Vizitator”. */
router.get("/map/walkers", asyncRoute(async (_req, res) => {
  const guild = getModerationClient()?.guilds.cache.get(GUILD_ID);
  res.set("Cache-Control", "no-store").json({ people: guild ? await watchWalkers(guild) : [] });
}));
router.post("/map/walkers", asyncRoute(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const guild = getModerationClient()?.guilds.cache.get(GUILD_ID);
  if (!guild) { res.status(503).json({ error: "Botul nu e conectat acum." }); return; }
  try { res.json(await stepWalker(guild, profileIdentityFromRequest(req)?.userId ?? null, req.body)); }
  catch (error) { if (!(error instanceof HomeError)) throw error; res.status(error.status).json({ error: error.message }); }
}));
router.post("/profile/home/build", homeRoute(({ guild, userId }, req) => buildHome(guild, userId, req.body?.id)));
router.post("/profile/home/visit", homeRoute(({ guild, userId }, req) => visitHome(guild, userId, req.body?.id, req.body?.gift)));

router.get("/profile/u/:userId", asyncRoute(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const userId = String(req.params.userId ?? "");
  if (!/^\d{5,25}$/.test(userId)) { res.status(404).json({ error: "Profilul nu există." }); return; }
  if (!(await profileViewer(req, res))) return;
  const profile = await buildOtherMemberProfile(getModerationClient(), GUILD_ID, userId);
  if (!profile) { res.status(404).json({ error: "Membrul nu mai e pe server." }); return; }
  const viewer = profileIdentityFromRequest(req);
  res.json({ profile: { ...profile, self: viewer?.userId === userId } });
}));

router.get("/profile/search", asyncRoute(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (!(await profileViewer(req, res))) return;
  const query = typeof req.query.q === "string" ? req.query.q : "";
  const client = getModerationClient();
  res.json(query.trim().length >= 2
    ? { mode: "search", members: await searchProfiles(client, GUILD_ID, query) }
    : { mode: "top", members: await topProfiles(client, GUILD_ID) });
}));

router.post("/profile/logout", (_req, res) => {
  clearProfileCookie(res);
  res.json({ ok: true });
});

function appealGuildId(req: Request): string {
  return typeof req.query.guildId === "string" && /^\d{5,25}$/.test(req.query.guildId) ? req.query.guildId : GUILD_ID;
}

function requireAppealIdentity(req: Request) {
  const identity = appealIdentityFromRequest(req);
  if (!identity) throw new ModerationAuthError(401, "Conectează-te cu Discord ca să continui.");
  return identity;
}

/** Who is signed in on the appeal page and what their ban looks like; no panel access. */
router.get("/appeals/session", asyncRoute(async (req, res) => {
  const guildId = appealGuildId(req);
  const identity = appealIdentityFromRequest(req);
  if (!identity) {
    const { config } = await moderationStore.getConfig(guildId);
    let guildName: string | null = null;
    try {
      guildName = getModerationClient()?.guilds?.cache?.get(guildId)?.name ?? null;
    } catch {
      // The page shows a generic heading without it.
    }
    res.json({ authenticated: false, enabled: Boolean(config.appeals?.enabled), guildName });
    return;
  }
  res.json({
    authenticated: true,
    user: { id: identity.userId, name: identity.name, username: identity.username, avatar: identity.avatar },
    status: await appealStatus(getModerationClient(), guildId, identity.userId),
  });
}));

router.post("/appeals/logout", (_req, res) => {
  clearAppealCookie(res);
  res.json({ ok: true });
});

router.post("/appeals", asyncRoute(async (req, res) => {
  const identity = requireAppealIdentity(req);
  assertLoginRateLimit(req);
  const body = parse(z.object({ guildId: z.string().regex(/^\d{5,25}$/).optional(), text: z.string().max(10_000) }), req.body ?? {});
  res.json({ status: await submitAppeal(getModerationClient(), body.guildId ?? GUILD_ID, identity, body.text) });
}));

router.post("/appeals/answer", asyncRoute(async (req, res) => {
  const identity = requireAppealIdentity(req);
  assertLoginRateLimit(req);
  const body = parse(z.object({
    guildId: z.string().regex(/^\d{5,25}$/).optional(), clarificationId: z.string().min(1).max(64), text: z.string().max(10_000),
  }), req.body ?? {});
  res.json({ status: await answerClarification(getModerationClient(), body.guildId ?? GUILD_ID, identity, body.clarificationId, body.text) });
}));

function verificationFailure(res: Response, guildId: string | undefined, code: string): void 
{

  if (guildId) {
    const target = new URL(getVerificationWebsiteUrl(guildId));
    target.searchParams.set("verification_error", code);
    res.redirect(target.toString());
    return;
  }
  res.redirect(`/verificare?verification_error=${encodeURIComponent(code)}`);

}


router.get("/oauth/discord", (req, res) => 
{


  try 
{


    assertLoginRateLimit(req)
;
    if (req.query.cronica === "1") {
      const returnTo = allowedReturnUrl(req.query.returnTo);
      if (!returnTo) {
        res.status(400).send("Adresa de întoarcere nu e permisă.");
        return;
      }
      res.redirect(beginCronicaOAuth(res, returnTo));
      return;
    }
    if (req.query.profile === "1") {
      res.redirect(beginProfileOAuth(res, req.query.to === "harta" ? "/harta?casa=mea" : req.query.to === "comoara" ? "/harta" : undefined));
      return;
    }
    if (req.query.appeal === "1") {
      const requested = typeof req.query.guildId === "string" && /^\d{5,25}$/.test(req.query.guildId) ? req.query.guildId : GUILD_ID;
      res.redirect(beginAppealOAuth(res, requested));
      return;
    }



    const verificationGuildId = typeof req.query.guildId === "string" ? parse(snowflake, req.query.guildId) : null
;

    if (req.query.verification === "1") 
{

      if (!verificationGuildId) 
{

        res.redirect("/verificare?verification_error=invalid_server")
;

        return
;

      
}

      res.redirect(beginVerificationOAuth(res, verificationGuildId))
;

      return
;

    
}


    res.redirect(beginDiscordOAuth(res))
;


}

 catch 
{


    oauthFailure(res, "oauth_not_configured")
;


}


}

)
;


router.get("/oauth/discord/callback", asyncRoute(async (req, res) => 
{


  const state = typeof req.query.state === "string" ? req.query.state : undefined
;


  const consumeRequest = optionalExport(() => consumeDiscordOAuthRequest)
;

  const consumeState = optionalExport(() => consumeDiscordOAuthState)
;

  const pendingState: PendingOAuthState | null = consumeRequest
    ? consumeRequest(req, res, state)
    : consumeState?.(req, res, state)
      ? 
{
 purpose: "moderation" as const, expiresAt: 0 
}

      : null
  
;


  if (!pendingState)
{


    logger.warn({
      stage: "state_validation",
      reason: "missing_or_mismatched_state",
    }, "Discord moderation OAuth callback rejected");
    oauthFailure(res, "state_mismatch");


    return
;


}


  // A ban appeal signs in with identify only and goes back to the appeal page.
  if (pendingState.purpose === "appeal") {
    await finishAppealOAuth(req, res, pendingState.guildId);
    return;
  }
  if (pendingState.purpose === "cronica") {
    await finishCronicaOAuth(req, res, pendingState.returnTo);
    return;
  }
  if (pendingState.purpose === "profile") {
    await finishProfileOAuth(req, res, pendingState.returnTo);
    return;
  }
  const oauthError = typeof req.query.error === "string" ? req.query.error : undefined
;


  if (oauthError === "access_denied") 
{


    if (pendingState.purpose === "verification") 
{

      verificationFailure(res, pendingState.guildId, "cancelled")
;

    
}
 else 
{

      oauthFailure(res, "cancelled")
;

    
}

;


    return
;


}


  const code = typeof req.query.code === "string" ? req.query.code : undefined
;


  if (!code || oauthError) {
    logger.warn({
      stage: "provider_response",
      reason: oauthError === "access_denied" ? "access_denied" : oauthError ? "provider_error" : "missing_code",
    }, "Discord moderation OAuth callback did not include an authorization code");


    if (pendingState.purpose === "verification") 
{

      verificationFailure(res, pendingState.guildId, "oauth_failed")
;

    
}
 else 
{

      oauthFailure(res, "oauth_failed")
;

    
}

;


    return
;


}


  let failureStage: "token_exchange" | "identity" | "guild_access" | "session_create" | "session_revoke" | "session_cookie" = "token_exchange"
;


  try 
{


    const { accessToken, userId } = await exchangeDiscordOAuth(code)
;


    failureStage = "identity"
;


    const identity = await fetchDiscordOAuthIdentity(accessToken, userId)
;


    if (pendingState.purpose === "verification") 
{

      const guildId = pendingState.guildId
;

      if (!guildId) 
{

        res.redirect("/verificare?verification_error=invalid_server")
;

        return
;

      
}

      const snapshot = await fetchBotGuildSnapshot(guildId, identity.id)
;

      if (!snapshot) 
{

        verificationFailure(res, guildId, "not_member");

        return
;

      
}

      const client = getModerationClient()
;

      if (!client) 
{

        verificationFailure(res, guildId, "bot_offline");

        return
;

      
}

      const ticket = await createVerificationLinkToken(guildId, identity.id);
      const destination = new URL(getVerificationWebsiteUrl(guildId));
      destination.hash = new URLSearchParams({ ticket }).toString();
      res.redirect(destination.toString());

      return
;

    
}


    // The OAuth guild list is only a candidate set.  listAccessibleGuilds
    // intersects it with bot membership and then force-fetches current member
    // permissions, so a forged OAuth permission field cannot grant access.
    failureStage = "guild_access"
;


    const guilds = await listAccessibleGuilds(identity.id, identity.guilds)
;


    if (!guilds.length) 
{


      oauthFailure(res, "no_eligible_guild")
;


      return
;


}


    failureStage = "session_create"
;


    const 
{

 token, session 
}

 = await createModerationSession(identity.id)
;


    failureStage = "session_revoke"
;


    await revokeRequestSessionIfPresent(req)
;


    failureStage = "session_cookie"
;


    setSessionCookie(res, token, session.expiresAt)
;


    res.redirect("/moderare")
;


}

 catch (error) 
{


    // Never reflect Discord's response or the authorization code in a browser
    // redirect.  OAuth tokens are held only in this stack frame and are never
    // logged or sent to the client.
    const discordError = discordOAuthDetails(error);
    const candidateErrorCode = error && typeof error === "object" && "code" in error
      ? (error as { code?: unknown }).code
      : undefined;
    const errorCode = typeof candidateErrorCode === "string" && /^[A-Z0-9_]{2,16}$/.test(candidateErrorCode)
      ? candidateErrorCode
      : undefined;
    logger.warn({
      stage: failureStage,
      discordStage: discordError?.stage,
      discordStatus: discordError?.status,
      errorType: error instanceof Error ? error.name : typeof error,
      ...(errorCode ? { errorCode } : {}),
    }, "Discord moderation OAuth callback failed");
    if (pendingState.purpose === "verification") {
      verificationFailure(res, pendingState.guildId, "oauth_failed");
    } else {
      oauthFailure(res, "oauth_failed");
    }
  }
}));

/** The old Discord-issued code flow is intentionally not accepted anymore. */
router.post("/login", (_req, res) => {
  res.status(410).json({ error: "Moderation login now uses Discord OAuth2" });
});

const bulkRolePreviewSchema = z.object({
  roleId: snowflake,
}).strict();

router.post("/logout", asyncRoute(async (req, res) => {
  const session = await requireSession(req);
  assertCsrf(req, session);
  await moderationStore.revokeSession(session.tokenHash);
  clearSessionCookie(res);
  res.status(204).end();
}));

router.get("/guilds/:guildId/config", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config");
  const result = await moderationStore.getConfig(guildId);
  const client = getModerationClient();
  let missingPermissions: string[] = [];
  if (result.config.activityLog.enabled) {
    if (!client?.isReady()) {
      missingPermissions = ["Botul Discord este offline."];
    } else {
      const guild = client.guilds.cache.get(guildId) ?? await client.guilds.fetch(guildId).catch(() => null);
      if (!guild) {
        missingPermissions = ["Botul nu este membru al serverului sau nu îl poate accesa."];
      } else {
        const permissions = guild.members.me?.permissions;
        if (!permissions?.has(PermissionFlagsBits.ManageChannels)) missingPermissions.push("Manage Channels");
        if (!permissions?.has(PermissionFlagsBits.ManageRoles)) missingPermissions.push("Manage Roles");
      }
    }
  }
  res.set("Cache-Control", "no-store").set("ETag", `"${result.version}"`).json({
    ...result,
    activityLogStatus: {
      enabled: result.config.activityLog.enabled,
      categoryId: result.config.activityLog.categoryId,
      configuredCategories: Object.entries(result.config.activityLog.categories)
        .filter(([key, enabled]) => enabled && result.config.activityLog.channelIds[key as keyof typeof result.config.activityLog.channelIds])
        .map(([key]) => key),
      missingPermissions,
    },
  });
}));

const CONFIG_CHANNEL_DESTINATIONS = [
  "activityLog.messages",
  "activityLog.members",
  "activityLog.channels",
  "activityLog.roles",
  "activityLog.voice",
  "activityLog.moderation",
  "activityLog.security",
  "activityLog.invites",
  ...MODERATION_DESTINATION_KEYS,
  "suggestions.channel",
  "suggestions.staff",
  "suggestions.post",
  "fazan.channel",
  "lumanare.channel",
  "voiceRooms.hub",
  "voiceRooms.lfg",
  "voiceRooms.panel",
  "staffGuide.channel",
] as const;

router.post("/guilds/:guildId/config/channels", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const session = await sessionAndGuild(req, guildId, "config", true);
  const { destination } = z.object({
    destination: z.enum(CONFIG_CHANNEL_DESTINATIONS),
  }).strict().parse(req.body);
  const revision = expectedRevision(req);
  const previous = await moderationStore.getConfig(guildId);
  if (previous.version !== revision) throw new ModerationRevisionConflictError();

  const client = getModerationClient();
  if (!client?.isReady()) throw new ModerationAuthError(503, "Botul Discord nu este conectat.");
  const guild = client.guilds.cache.get(guildId) ?? await client.guilds.fetch(guildId).catch(() => null);
  if (!guild) throw new ModerationAuthError(503, "Botul Discord nu poate accesa serverul.");
  const botPermissions = guild.members.me?.permissions;
  const missingPermissions = [
    !botPermissions?.has(PermissionFlagsBits.ManageChannels) ? "Manage Channels" : null,
    !botPermissions?.has(PermissionFlagsBits.ManageRoles) ? "Manage Roles" : null,
  ].filter((permission): permission is string => Boolean(permission));
  if (missingPermissions.length) {
    throw new ModerationAuthError(403, `Botului îi lipsesc permisiunile necesare pentru canale private: ${missingPermissions.join(", ")}.`);
  }

  let config = structuredClone(previous.config);
  let channel: { key: string; id: string; name: string; type: "text" };
  let created = false;
  try {
    if (destination === "voiceRooms.hub" || destination === "voiceRooms.lfg") {
      const { provisionVoiceRooms } = await import("../bot/voice-rooms");
      const hub = destination === "voiceRooms.hub";
      const made = await provisionVoiceRooms(guild, config, hub ? "hub" : "lfg");
      config = { ...config, voiceRooms: { ...config.voiceRooms, [hub ? "hubChannelId" : "lfgChannelId"]: made.id } };
      channel = { key: destination, id: made.id, name: made.name, type: "text" };
      created = made.created;
    } else if (destination === "voiceRooms.panel" || destination === "staffGuide.channel") {
      const { provisionKeptChannel } = await import("../bot/kept-panels");
      const voice = destination === "voiceRooms.panel";
      const made = await provisionKeptChannel(guild, voice ? "voice-panel" : "staff-guide", config);
      config = voice ? { ...config, voiceRooms: { ...config.voiceRooms, panelChannelId: made.id } } : { ...config, staffGuide: { ...config.staffGuide, channelId: made.id } };
      channel = { key: destination, id: made.id, name: made.name, type: "text" };
      created = made.created;
    } else if (destination === "fazan.channel" || destination === "lumanare.channel") {
      const { provisionGameChannel } = await import("../bot/chat-games");
      const game = destination === "fazan.channel" ? "fazan" : "lumanare";
      const made = await provisionGameChannel(guild, game, config);
      config = { ...config, [game]: { ...config[game], channelId: made.id } };
      channel = { key: destination, id: made.id, name: made.name, type: "text" };
      created = made.created;
    } else if (destination === "suggestions.post") {
      const { provisionSuggestionsPostChannel } = await import("../bot/suggestions");
      const made = await provisionSuggestionsPostChannel(guild, config);
      config = { ...config, suggestions: { ...config.suggestions, postChannelId: made.id } };
      channel = { key: destination, id: made.id, name: made.name, type: "text" };
      created = made.created;
    } else if (destination === "suggestions.channel" || destination === "suggestions.staff") {
      const { provisionSuggestionsChannel, provisionSuggestionsStaffChannel } = await import("../bot/suggestions");
      const made = destination === "suggestions.channel"
        ? await provisionSuggestionsChannel(guild, config)
        : await provisionSuggestionsStaffChannel(guild, config);
      config = {
        ...config,
        suggestions: destination === "suggestions.channel"
          ? { ...config.suggestions, channelId: made.id }
          : { ...config.suggestions, staffChannelId: made.id },
      };
      channel = { key: destination, id: made.id, name: made.name, type: "text" };
      created = made.created;
    } else if (destination.startsWith("activityLog.")) {
      const category = ActivityLogCategorySchema.parse(destination.slice("activityLog.".length));
      const provisioned = await provisionActivityLogChannels(guild, {
        activityLog: {
          ...previous.config.activityLog,
          roleIds: [],
          categories: { ...previous.config.activityLog.categories, [category]: true },
        },
        onlyCategories: [category],
      });
      config = {
        ...previous.config,
        activityLog: provisioned.activityLog,
      };
      const key = `activityLog.${category}`;
      const provisionedChannel = [...provisioned.created, ...provisioned.reused].find((item) => item.key === key);
      if (!provisionedChannel) throw new Error("Canalul jurnalului nu a fost returnat după provisionare.");
      channel = { ...provisionedChannel, type: "text" };
      created = provisioned.created.some((item) => item.key === key);
    } else {
      const moderationDestination = destination as ModerationDestinationKey;
      const provisioned = await provisionModerationDestination(guild, {
        moderationConfig: config,
        destination: moderationDestination,
      });
      config = provisioned.moderationConfig;
      channel = { ...provisioned.channel, type: "text" };
      created = provisioned.created;
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : "eroare necunoscută";
    logger.warn({ error, guildId, destination }, "Moderation channel provisioning failed");
    throw new ModerationAuthError(400, `Canalul nu a putut fi creat sau configurat. Verifică permisiunile Discord. Detalii: ${reason}`);
  }

  const result = await moderationStore.putConfig(guildId, config, session.userId, revision);
  res.set("Cache-Control", "no-store").set("ETag", `"${result.version}"`)
    .status(created ? 201 : 200)
    .json({ config: result.config, version: result.version, destination, channel, created });
}));

/**
 * Tichete deschise de Oracol: face categoria fluxului și canalul public cu panoul,
 * apoi salvează categoria în setări. Fiecare membru primește apoi canalul lui privat.
 */
/** Gradele staffului: activitatea pe ultimele 7 zile încheiate și propunerile. */
async function staffGuild(guildId: string) {
  const client = getModerationClient();
  if (!client?.isReady()) throw new ModerationAuthError(503, "Botul Discord nu este conectat.");
  const guild = client.guilds.cache.get(guildId) ?? await client.guilds.fetch(guildId).catch(() => null);
  if (!guild) throw new ModerationAuthError(503, "Botul Discord nu poate accesa serverul.");
  return guild;
}

router.get("/guilds/:guildId/staff-activity", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config");
  const { config } = await moderationStore.getConfig(guildId);
  const { staffActivity, listStaffProposals } = await import("../bot/staff-ranks");
  const settings = config.staffRanks;
  const proposals = await listStaffProposals(guildId);
  if (!settings.ranks.length) {
    res.set("Cache-Control", "no-store").json({ period: null, rows: [], proposals });
    return;
  }
  const guild = await staffGuild(guildId);
  const activity = await staffActivity(guild, settings);
  const names = new Map(activity.rows.map((row) => [row.userId, row.name]));
  res.set("Cache-Control", "no-store").json({
    period: activity.period,
    rows: activity.rows,
    proposals: proposals.map((item) => ({
      ...item,
      name: names.get(item.userId) ?? guild.members.cache.get(item.userId)?.displayName ?? item.userId,
      createdAt: item.createdAt.toISOString(),
      decidedAt: item.decidedAt?.toISOString() ?? null,
    })),
  });
}));

router.post("/guilds/:guildId/staff-activity/check", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const session = await sessionAndGuild(req, guildId, "config", true);
  const { config } = await moderationStore.getConfig(guildId);
  if (!config.staffRanks.enabled) throw new ModerationAuthError(409, "Pornește întâi gradele staffului și salvează.");
  if (!config.staffRanks.ranks.length) throw new ModerationAuthError(409, "Adaugă măcar un grad în scară și salvează.");
  const guild = await staffGuild(guildId);
  const { runWeeklyStaffCheck } = await import("../bot/staff-ranks");
  const proposals = await runWeeklyStaffCheck(guild, { settings: config.staffRanks });
  await moderationStore.writeAudit({
    guildId, actorId: session.userId, eventType: "staff_ranks.checked_manually", targetType: "guild", targetId: guildId,
    detail: { proposals: proposals.length },
  }).catch(() => undefined);
  res.set("Cache-Control", "no-store").json({ proposals: proposals.length });
}));

/** Teme de sezon: canalele și rolurile serverului, plus tema aplicată acum. */
async function seasonGuild(guildId: string) {
  const client = getModerationClient();
  if (!client?.isReady()) throw new ModerationAuthError(503, "Botul Discord nu este conectat.");
  const guild = client.guilds.cache.get(guildId) ?? await client.guilds.fetch(guildId).catch(() => null);
  if (!guild) throw new ModerationAuthError(503, "Botul Discord nu poate accesa serverul.");
  return guild;
}

router.get("/guilds/:guildId/season-theme", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config");
  const themes = await import("../bot/season-themes");
  const guild = await seasonGuild(guildId);
  res.set("Cache-Control", "no-store").json({
    seasons: themes.SEASON_IDS.map((id) => ({ id, ...themes.SEASONS[id], defaultEnd: themes.defaultSeasonEnd(id) })),
    active: await themes.loadActiveTheme(guildId),
    job: themes.themeJob(guildId),
    guildName: guild.name,
    gradients: themes.supportsRoleGradients(guild),
    channels: themes.themableChannels(guild),
    roles: themes.themableRoles(guild),
  });
}));

router.post("/guilds/:guildId/season-theme/generate", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config", true);
  const themes = await import("../bot/season-themes");
  const body = parse(z.object({ season: z.enum(themes.SEASON_IDS as [string, ...string[]]), wish: z.string().max(300).default("") }).strict(), req.body);
  const guild = await seasonGuild(guildId);
  try {
    res.set("Cache-Control", "no-store").json(await themes.generateThemePlan(guild, body.season as never, body.wish));
  } catch (error) {
    logger.warn({ err: error, guildId }, "Season theme generation failed");
    throw new ModerationAuthError(502, `AI-ul nu a putut face propunerea. ${(error as Error)?.message ?? ""}`.trim());
  }
}));

router.post("/guilds/:guildId/season-theme/apply", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const session = await sessionAndGuild(req, guildId, "config", true);
  const themes = await import("../bot/season-themes");
  const input = parse(themes.ThemeApplySchema, req.body);
  const guild = await seasonGuild(guildId);
  let job;
  try {
    job = await themes.startApplyTheme(guild, input, session.userId);
  } catch (error) {
    throw new ModerationAuthError(409, (error as Error)?.message ?? "Tema nu a putut fi aplicată.");
  }
  await moderationStore.writeAudit({
    guildId, actorId: session.userId, eventType: "season_theme.applied", targetType: "guild", targetId: guildId,
    detail: { season: input.season, channels: input.channels.length, roles: input.roles.length, endsAt: input.endsAt },
  }).catch(() => undefined);
  res.set("Cache-Control", "no-store").status(202).json({ job });
}));

router.post("/guilds/:guildId/season-theme/retry", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const session = await sessionAndGuild(req, guildId, "config", true);
  const themes = await import("../bot/season-themes");
  let job;
  try {
    job = await themes.startRetryTheme(await seasonGuild(guildId), session.userId);
  } catch (error) {
    throw new ModerationAuthError(409, (error as Error)?.message ?? "Nu s-a putut relua tema.");
  }
  res.set("Cache-Control", "no-store").status(202).json({ job });
}));

router.post("/guilds/:guildId/season-theme/revert", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const session = await sessionAndGuild(req, guildId, "config", true);
  const themes = await import("../bot/season-themes");
  let job;
  try {
    job = await themes.startRevertTheme(await seasonGuild(guildId));
  } catch (error) {
    throw new ModerationAuthError(409, (error as Error)?.message ?? "Tema nu a putut fi pusă la loc.");
  }
  await moderationStore.writeAudit({
    guildId, actorId: session.userId, eventType: "season_theme.reverted", targetType: "guild", targetId: guildId, detail: {},
  }).catch(() => undefined);
  res.set("Cache-Control", "no-store").status(202).json({ job });
}));

router.post("/guilds/:guildId/staff-activity/proposals/:proposalId/:decision", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const proposalId = parse(z.string().regex(/^\d{1,18}$/), req.params.proposalId);
  const decision = parse(z.enum(["approve", "reject"]), req.params.decision);
  const session = await sessionAndGuild(req, guildId, "config", true);
  const guild = await staffGuild(guildId);
  const { decideStaffProposal, StaffRankError } = await import("../bot/staff-ranks");
  try {
    const decided = await decideStaffProposal(guild, proposalId, decision === "approve", session.userId);
    res.set("Cache-Control", "no-store").json({ status: decided.status });
  } catch (error) {
    if (error instanceof StaffRankError) throw new ModerationAuthError(409, error.message);
    throw error;
  }
}));

router.post("/guilds/:guildId/staff-activity/members/:userId/promote", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const userId = parse(snowflake, req.params.userId);
  const { fromRank } = parse(z.object({ fromRank: z.string().min(1).max(64) }).strict(), req.body);
  const session = await sessionAndGuild(req, guildId, "config", true);
  const guild = await staffGuild(guildId);
  const { promoteStaffMember, StaffRankError } = await import("../bot/staff-ranks");
  try {
    const decided = await promoteStaffMember(guild, userId, fromRank, session.userId);
    res.set("Cache-Control", "no-store").json({ status: decided.status });
  } catch (error) {
    if (error instanceof StaffRankError) throw new ModerationAuthError(409, error.message);
    throw error;
  }
}));

async function guardAccess(req: AuthenticatedRequest, guildId: string, owner: boolean) {
  const session = await sessionAndGuild(req, guildId, "config", owner);
  const guild = await staffGuild(guildId);
  const { isGuardOwner } = await import("../bot/guard");
  const isOwner = isGuardOwner(guild, session.userId);
  if (owner && !isOwner) throw new ModerationAuthError(403, "Doar owner-ul serverului poate face asta.");
  return { session, guild, isOwner };
}
const guardId = z.string().regex(/^\d{1,18}$/);

router.get("/guilds/:guildId/guard", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const { guild, isOwner } = await guardAccess(req, guildId, false);
  const [{ guardHealth, quarantineSetup, quarantineSetupJob }, { listBackups, listIncidents, listQuarantined }, { restoreJob }] = await Promise.all([
    import("../bot/guard"), import("../bot/guard-store"), import("../bot/guard-backup"),
  ]);
  const [incidents, quarantined, backups, setup] = await Promise.all([listIncidents(guildId), listQuarantined(guildId), listBackups(guildId), quarantineSetup(guild)]);
  res.set("Cache-Control", "no-store").json({
    isOwner, ready: Boolean(setup), setupJob: quarantineSetupJob(guildId), health: guardHealth(guild), incidents, backups, restore: restoreJob(guildId),
    quarantined: quarantined.map((item) => ({ ...item, roles: item.roleIds.map((id) => guild.roles.cache.get(id)?.name ?? "rol șters") })),
  });
}));

router.get("/guilds/:guildId/guard/audit", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const { guild } = await guardAccess(req, guildId, false);
  const { guardAudit } = await import("../bot/guard-audit");
  const { config } = await moderationStore.getConfig(guildId);
  const audit = await guardAudit(guild, config).catch((error: unknown) => {
    logger.warn({ error, guildId }, "Guard audit failed");
    throw new ModerationAuthError(502, "Discord n-a trimis lista membrilor. Încearcă din nou peste un minut.");
  });
  res.set("Cache-Control", "no-store").json(audit);
}));

router.post("/guilds/:guildId/guard/roles/:roleId/powers", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const roleId = parse(snowflake, req.params.roleId);
  const { POWER_KEYS, removePowers } = await import("../bot/guard-audit");
  const { remove } = parse(z.object({ remove: z.array(z.enum(POWER_KEYS)).min(1).max(POWER_KEYS.length) }).strict(), req.body);
  const { guild, session } = await guardAccess(req, guildId, true);
  const by = guild.members.cache.get(session.userId)?.user.username ?? session.userId;
  const result = await removePowers(guild, roleId, remove, by).catch((error: unknown) => {
    logger.warn({ error, guildId, roleId }, "Role powers could not be removed");
    throw new ModerationAuthError(409, error instanceof Error && !("code" in error) ? error.message : "Discord a refuzat schimbarea rolului.");
  });
  res.set("Cache-Control", "no-store").json(result);
}));

router.post("/guilds/:guildId/guard/prepare", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const { guild } = await guardAccess(req, guildId, true);
  const { prepareQuarantine } = await import("../bot/guard");
  void prepareQuarantine(guild).catch((error: unknown) => logger.warn({ error, guildId }, "Quarantine could not be prepared"));
  res.status(202).json({ started: true });
}));

router.post("/guilds/:guildId/guard/quarantine/:userId/release", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const userId = parse(snowflake, req.params.userId);
  const { guild, session } = await guardAccess(req, guildId, true);
  const { releaseMember } = await import("../bot/guard");
  const by = guild.members.cache.get(session.userId)?.user.username ?? session.userId;
  const result = await releaseMember(guild, userId, by).catch((error: unknown) => {
    logger.warn({ error, guildId, userId }, "Quarantine release failed");
    throw new ModerationAuthError(502, "Discord a refuzat să dea rolurile înapoi. Verifică dacă rolul botului e deasupra lor.");
  });
  if (!result.ok) throw new ModerationAuthError(409, result.text);
  res.set("Cache-Control", "no-store").json({ text: result.text });
}));

router.post("/guilds/:guildId/guard/backups", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const { guild } = await guardAccess(req, guildId, true);
  const { takeBackup } = await import("../bot/guard-backup");
  res.status(201).json({ id: await takeBackup(guild, "manual") });
}));

router.get("/guilds/:guildId/guard/backups/:backupId", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const { guild } = await guardAccess(req, guildId, false);
  const { compareBackup } = await import("../bot/guard-backup");
  const diff = await compareBackup(guild, parse(guardId, req.params.backupId));
  if (!diff) throw new ModerationAuthError(404, "Copia de siguranță nu mai există.");
  res.set("Cache-Control", "no-store").json(diff);
}));

router.post("/guilds/:guildId/guard/backups/:backupId/restore", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const backupId = parse(guardId, req.params.backupId);
  const wanted = parse(z.object({ roleIds: z.array(snowflake).max(250), channelIds: z.array(snowflake).max(500) }).strict(), req.body);
  if (!wanted.roleIds.length && !wanted.channelIds.length) throw new ModerationAuthError(400, "Alege cel puțin un rol sau un canal.");
  const { guild } = await guardAccess(req, guildId, true);
  const { startRestore, restoreJob } = await import("../bot/guard-backup");
  if (restoreJob(guildId)?.running) throw new ModerationAuthError(409, "O refacere e deja în lucru. Așteaptă să termine.");
  // Merge în fundal; pagina citește mersul din GET /guard. Nu se așteaptă aici, ca să nu expire cererea.
  void startRestore(guild, backupId, wanted).catch((error: unknown) => logger.warn({ error, guildId }, "Guard restore did not start"));
  res.status(202).json({ started: true });
}));

const assistantChatRequest = z.object({
  messages: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().trim().min(1).max(4000) }).strict()).min(1).max(30),
  context: z.object({
    path: z.string().max(200),
    title: z.string().max(200),
    recent: z.array(z.string().max(200)).max(8),
  }).strict().optional(),
}).strict();

function assistantHeaders(req: AuthenticatedRequest) {
  return { cookie: req.header("cookie") ?? "", csrf: req.header("x-csrf-token") ?? "" };
}

/** Asistentul AI: vorbește cu omul și schimbă setările singur, prin aceleași rute ca panoul. */
router.post("/guilds/:guildId/assistant/chat", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const session = await sessionAndGuild(req, guildId, "config", true);
  const { messages, context } = parse(assistantChatRequest, req.body);
  if (messages[messages.length - 1]!.role !== "user") throw new ModerationAuthError(400, "Ultimul mesaj trebuie să fie al tău.");
  const guild = await staffGuild(guildId);
  const { runAssistant, loopbackAccess, saveRun } = await import("./config-assistant");
  const turn = await runAssistant(messages, guild, loopbackAccess(guildId, assistantHeaders(req)), undefined, context);
  const run = await saveRun(guild, session.userId, messages[messages.length - 1]!.content, turn);
  if (run) {
    await moderationStore.writeAudit({
      guildId, actorId: session.userId, eventType: "config.assistant_changed", targetType: "guild", targetId: guildId,
      detail: { runId: run.id, lines: run.lines.slice(0, 30) },
    }).catch(() => undefined);
  }
  res.set("Cache-Control", "no-store").json({ reply: turn.reply, run });
}));

router.get("/guilds/:guildId/assistant/runs", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config");
  const guild = await staffGuild(guildId);
  const { listRuns } = await import("./config-assistant");
  res.set("Cache-Control", "no-store").json({ runs: await listRuns(guild) });
}));

router.post("/guilds/:guildId/assistant/runs/:runId/undo", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const session = await sessionAndGuild(req, guildId, "config", true);
  const runId = parse(z.string().regex(/^\d{1,18}$/), req.params.runId);
  const guild = await staffGuild(guildId);
  const { undoRun, loopbackAccess } = await import("./config-assistant");
  const run = await undoRun(guild, runId, session.userId, loopbackAccess(guildId, assistantHeaders(req)));
  await moderationStore.writeAudit({
    guildId, actorId: session.userId, eventType: "config.assistant_undone", targetType: "guild", targetId: guildId, detail: { runId },
  }).catch(() => undefined);
  res.set("Cache-Control", "no-store").json({ run });
}));

/* AI-ul propune numele canalului și întrebările formularului; nimic nu se salvează de aici. */
router.post("/guilds/:guildId/tickets/:kind/suggest", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const kind = parse(z.enum(["staff", "partnership", "help_report", "appeal"]), req.params.kind);
  await sessionAndGuild(req, guildId, "config", true);
  const { style } = z.object({ style: z.string().trim().max(MAX_TICKET_STYLE).default("") }).strict().parse(req.body ?? {});
  const current = normalizeTicketConfig(await loadTicketConfig(guildId));
  const serverName = getModerationClient()?.guilds.cache.get(guildId)?.name ?? "";
  try {
    res.set("Cache-Control", "no-store").json(await suggestTicket(kind, style, current.flows[kind], serverName));
  } catch (error) {
    if (error instanceof TicketAiError) throw new ModerationAuthError(503, error.message);
    throw error;
  }
}));

router.post("/guilds/:guildId/tickets/:kind/setup", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const kind = parse(z.enum(["staff", "partnership", "help_report", "appeal"]), req.params.kind);
  const session = await sessionAndGuild(req, guildId, "config", true);
  const names = z.object({ category: z.string().max(100).optional(), lobby: z.string().max(100).optional() }).strict().parse(req.body ?? {});
  const client = getModerationClient();
  if (!client?.isReady() || !client.user) throw new ModerationAuthError(503, "Botul Discord nu este conectat.");
  const guild = client.guilds.cache.get(guildId) ?? await client.guilds.fetch(guildId).catch(() => null);
  if (!guild) throw new ModerationAuthError(503, "Botul Discord nu poate accesa serverul.");
  const perms = guild.members.me?.permissions;
  const missing = [
    !perms?.has(PermissionFlagsBits.ManageChannels) ? "Manage Channels" : null,
    !perms?.has(PermissionFlagsBits.ManageRoles) ? "Manage Roles" : null,
  ].filter((item): item is string => Boolean(item));
  if (missing.length) throw new ModerationAuthError(403, `Botului îi lipsesc permisiunile: ${missing.join(", ")}.`);

  const reason = `Tichete create din panou de ${session.userId}`;
  try {
    const current = normalizeTicketConfig(await loadTicketConfig(guildId));
    const category = await ensureTicketCategory(guild, kind, reason, current.categories[kind], names.category ? cleanChannelName(names.category, "category") : undefined);
    const next = { ...current, categories: { ...current.categories, [kind]: category.id } };
    await saveTicketConfig(guildId, next);
    setTicketConfig(guildId, next);
    const lobby = await ensureTicketLobby(guild, kind, category.id, client.user.id, reason, names.lobby ? cleanChannelName(names.lobby, "text") : undefined);
    await moderationStore.writeAudit({
      guildId, actorId: session.userId, eventType: "tickets.setup", targetType: "channel", targetId: category.id,
      detail: { kind, categoryId: category.id, lobbyId: lobby.id, created: category.created || lobby.created },
    }).catch(() => undefined);
    res.set("Cache-Control", "no-store").status(category.created || lobby.created ? 201 : 200)
      .json({ kind, category, lobby });
  } catch (error) {
    if (error instanceof ModerationAuthError) throw error;
    logger.warn({ error, guildId, kind }, "Ticket setup failed");
    const detail = error instanceof Error ? error.message : "eroare necunoscută";
    throw new ModerationAuthError(400, `Canalele nu au putut fi create. Verifică permisiunile botului. Detalii: ${detail}`);
  }
}));

type ProtectionToggleKey = Parameters<typeof moderationStore.putProtectionToggle>[1];

const protectionToggleLabels: Record<ProtectionToggleKey, string> = {
  protection: "Protecția globală",
  autoMod: "AutoMod",
  wordFilter: "Filtrul de cuvinte",
  linkBlock: "Blocarea linkurilor",
  antiRaid: "Anti-Raid",
  antiSpam: "Anti-Spam",
  antiFlood: "Anti-Flood",
  suspiciousBehavior: "Comportament suspect",
  ai: "Moderarea AI",
  manualTools: "Uneltele staff",
  cases: "Cazurile de moderare",
  audit: "Auditul",
  escalation: "Escaladarea",
  embeds: "Embed-urile",
};
const protectionToggleKeys = Object.keys(protectionToggleLabels) as ProtectionToggleKey[];

function protectionToggleEnabled(config: ModerationConfig, key: ProtectionToggleKey): boolean {
  switch (key) {
    case "protection": return config.protection.enabled;
    case "autoMod": return config.autoMod.enabled;
    case "wordFilter": return config.autoMod.wordFilter.enabled;
    case "linkBlock": return config.autoMod.linkBlock.enabled;
    case "antiRaid": return config.antiRaid.enabled;
    case "antiSpam": return config.antiSpam.enabled;
    case "antiFlood": return config.antiFlood.enabled;
    case "suspiciousBehavior": return config.suspiciousBehavior.enabled;
    case "ai": return config.ai.enabled;
    case "manualTools": return config.manualTools.enabled;
    case "cases": return config.cases.enabled;
    case "audit": return config.audit.enabled;
    case "escalation": return config.escalation.enabled;
    case "embeds": return config.embeds.enabled;
  }
}

type ActivationNoticeStatus =
  | "sent"
  | "no_channel"
  | "bot_offline"
  | "guild_unavailable"
  | "channel_unavailable"
  | "send_failed";

async function sendProtectionActivationNotice(
  guildId: string,
  actorId: string,
  keys: ProtectionToggleKey[],
  config: ModerationConfig,
): Promise<ActivationNoticeStatus> {
  const channelId = config.audit.channelId;
  if (!channelId) return "no_channel";

  const client = getModerationClient();
  if (!client?.isReady()) return "bot_offline";

  const guild = client.guilds.cache.get(guildId) ?? await client.guilds.fetch(guildId).catch(() => null);
  if (!guild) return "guild_unavailable";
  const channel = guild.channels.cache.get(channelId) ?? await guild.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased() || !("send" in channel)) return "channel_unavailable";

  const hasPausedModule = keys.some((key) =>
    key === "autoMod" || key === "wordFilter" || key === "linkBlock" ||
    key === "antiRaid" || key === "antiSpam" || key === "antiFlood" ||
    key === "suspiciousBehavior" || key === "ai",
  );
  const pausedNote = hasPausedModule && !config.protection.enabled
    ? " Protecția globală este oprită, deci modulul nu va procesa evenimente până când aceasta este pornită."
    : "";
  const moduleLines = keys.map((key) => `• **${protectionToggleLabels[key]} activat**`).join("\n");
  const content = `🛡️ **${keys.length === 1 ? "Modul de moderare activat" : "Module de moderare activate"}**\n${moduleLines}\nActivat de <@${actorId}> din panoul web.${pausedNote}`;

  try {
    await channel.send({ content, allowedMentions: { parse: [] } });
    return "sent";
  } catch (error) {
    logger.warn({ error, guildId, channelId, keys }, "Moderation module activation notice could not be sent");
    return "send_failed";
  }
}

async function notifyNewlyEnabledModules(
  guildId: string,
  actorId: string,
  previousConfig: ModerationConfig,
  config: ModerationConfig,
): Promise<{ status: ActivationNoticeStatus | "not_applicable"; modules: string[] }> {
  const newlyEnabled = protectionToggleKeys.filter((key) =>
    !protectionToggleEnabled(previousConfig, key) && protectionToggleEnabled(config, key),
  );
  if (!newlyEnabled.length) return { status: "not_applicable", modules: [] };
  const status = await sendProtectionActivationNotice(guildId, actorId, newlyEnabled, config);
  return { status, modules: newlyEnabled.map((key) => protectionToggleLabels[key]) };
}

async function syncNativeAutoModForResponse(
  guildId: string,
  config: ModerationConfig,
): Promise<{ status: "synced" | "bot_offline" | "missing_permission" | "conflict" | "failed" }> {
  const client = getModerationClient();
  if (!client?.isReady()) return { status: "bot_offline" };
  try {
    return { status: await syncNativeAutoMod(client, guildId, config) };
  } catch (error) {
    logger.warn({ error, guildId }, "Native Discord AutoMod synchronization failed after config save");
    return { status: "failed" };
  }
}

router.put("/guilds/:guildId/protection-toggle", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const session = await sessionAndGuild(req, guildId, "config", true);
  const { key, enabled } = z.object({
    key: z.enum([
      "protection", "autoMod", "wordFilter", "linkBlock", "antiRaid", "antiSpam",
      "antiFlood", "suspiciousBehavior", "ai", "manualTools", "cases", "audit",
      "escalation", "embeds",
    ]),
    enabled: z.boolean(),
  }).parse(req.body);

  const result = await moderationStore.putProtectionToggle(guildId, key, enabled, session.userId);
  const notification = await notifyNewlyEnabledModules(
    guildId,
    session.userId,
    result.previousConfig,
    result.config,
  );
  const nativeAutoMod = await syncNativeAutoModForResponse(guildId, result.config);
  res.set("Cache-Control", "no-store").set("ETag", `"${result.version}"`).json({
    config: result.config,
    version: result.version,
    notification,
    nativeAutoMod,
  });
}));

router.post("/guilds/:guildId/support-tickets/publish", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config", true);
  const client = getModerationClient();
  if (!client?.isReady()) throw new ModerationAuthError(503, "Botul nu este conectat la Discord.");
  const config = await loadSupportTickets(guildId);
  if (!config.enabled) throw new ModerationAuthError(400, "Pornește tichetele și salvează înainte să publici panoul.");
  const { error, ...panels } = await publishSupportTicketPanels(client, guildId, config);
  const saved = await saveSupportTickets(guildId, { ...config, ...panels });
  if (error) throw new ModerationAuthError(400, error);
  res.set("Cache-Control", "no-store").json({ supportTickets: saved, messageId: panels.panelMessageId });
}));

/* Un loc nou pentru un fel de tichet: categorie Discord privată sau canal pentru buton. */
router.post("/guilds/:guildId/support-tickets/place", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config", true);
  const { kind, ...want } = z.object({
    kind: z.enum(["category", "channel", "panel", "log"]), id: z.string().trim().max(40),
    label: z.string().trim().min(1, "Dă întâi un nume categoriei.").max(80), emoji: z.string().trim().max(32),
  }).strict().parse(req.body);
  const client = getModerationClient();
  if (!client?.isReady()) throw new ModerationAuthError(503, "Botul nu este conectat la Discord.");
  const guild = client.guilds.cache.get(guildId);
  if (!guild) throw new ModerationAuthError(503, "Botul nu poate accesa serverul.");
  const mine = guild.members.me?.permissions;
  const missing = [!mine?.has(PermissionFlagsBits.ManageChannels) ? "Manage Channels" : null, !mine?.has(PermissionFlagsBits.ManageRoles) ? "Manage Roles" : null].filter(Boolean);
  if (missing.length) throw new ModerationAuthError(403, `Botului îi lipsesc permisiunile: ${missing.join(", ")}.`);
  // Un emoji propriu al serverului nu merge în numele unui canal.
  if (/^<a?:/.test(want.emoji)) want.emoji = "🎫";
  try {
    res.set("Cache-Control", "no-store").json(await createTicketPlace(guild, await loadSupportTickets(guildId), kind, want));
  } catch (error) {
    logger.warn({ error, guildId, kind }, "Ticket place could not be created");
    throw new ModerationAuthError(502, "Discord nu a lăsat botul să facă locul. Verifică dacă rolul botului e destul de sus și dacă serverul mai are loc de canale.");
  }
}));

router.get("/guilds/:guildId/support-tickets/reputation", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config");
  const { range } = z.object({ range: z.enum(["7", "30", "90", "all"]).default("30") }).parse(req.query);
  const period = REPUTATION_PERIODS.find((item) => item.value === range)!;
  const rows = await getStaffReputation(guildId, period.days, 50);
  const client = getModerationClient();
  const guild = client?.guilds.cache.get(guildId);
  res.set("Cache-Control", "no-store").json({
    range, periodLabel: period.label,
    rows: rows.map((row) => {
      const member = guild?.members.cache.get(row.staffId);
      return { ...row, name: member?.displayName ?? client?.users.cache.get(row.staffId)?.username ?? null, avatarUrl: member?.displayAvatarURL() ?? null };
    }),
  });
}));

/* The themed names of the channels the panel creates (bot/channel-names.ts). */
async function loadChannelNames(guildId: string) {
  const load = optionalExport(() => loadChannelNamesSetting);
  return normalizeChannelNames(load ? await load(guildId) : null);
}
// Channel creation reads the chosen names through this; without it, the built-in names stay.
setChannelNamesLoader(async (guildId) => (await loadChannelNames(guildId)).names);

router.get("/guilds/:guildId/channel-names", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config");
  const settings = await loadChannelNames(guildId);
  res.set("Cache-Control", "no-store").json({ ...settings, catalog: CHANNEL_NAME_CATALOG, aiAvailable: channelNamesAiAvailable() });
}));

const channelNamesSchema = z.object({
  theme: z.string().trim().max(MAX_THEME_LENGTH),
  names: z.record(z.string(), z.string().max(100)).refine(
    (names) => Object.keys(names).every((key) => CHANNEL_NAME_CATALOG.some((entry) => entry.key === key)),
    "Un canal din listă nu e cunoscut.",
  ),
}).strict();

router.put("/guilds/:guildId/channel-names", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config", true);
  const settings = normalizeChannelNames(channelNamesSchema.parse(req.body));
  const save = optionalExport(() => saveChannelNamesSetting);
  if (save) await save(guildId, settings);
  res.set("Cache-Control", "no-store").json({ ...settings, catalog: CHANNEL_NAME_CATALOG, aiAvailable: channelNamesAiAvailable() });
}));

router.post("/guilds/:guildId/channel-names/suggest", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config", true);
  const { theme } = z.object({ theme: z.string().trim().min(1).max(MAX_THEME_LENGTH) }).strict().parse(req.body);
  try {
    res.set("Cache-Control", "no-store").json({ names: await suggestChannelNames(theme) });
  } catch (error) {
    if (error instanceof ChannelNamesAiError) throw new ModerationAuthError(503, error.message);
    throw error;
  }
}));

// The persisted config parser fills defaults and intentionally tolerates older
// stored shapes. For a new write, however, silently stripping a misspelled
// section/field would acknowledge a change that was never saved.
function rejectUnknownConfigFields(input: unknown, parsed: unknown, path = "config"): void {
  if (Array.isArray(input) && Array.isArray(parsed)) {
    input.forEach((item, index) => rejectUnknownConfigFields(item, parsed[index], `${path}[${index}]`));
  } else if (input && typeof input === "object" && !Array.isArray(input) &&
             parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    for (const [key, value] of Object.entries(input)) {
      if (!Object.prototype.hasOwnProperty.call(parsed, key)) {
        throw new ModerationAuthError(400, `Unknown configuration field: ${path}.${key}`);
      }
      rejectUnknownConfigFields(value, (parsed as Record<string, unknown>)[key], `${path}.${key}`);
    }
  }
}

/** Un cont de admin furat nu trebuie să poată opri garda sau să se treacă singur „de încredere”. */
async function assertGuardOwner(guildId: string, userId: string, before: { guard: unknown }, after: { guard: unknown }) {
  if (JSON.stringify(before.guard) === JSON.stringify(after.guard)) return;
  const { isGuardOwner } = await import("../bot/guard");
  if (!isGuardOwner(await staffGuild(guildId), userId)) throw new ModerationAuthError(403, "Garda Regatului o schimbă doar owner-ul serverului.");
}

router.put("/guilds/:guildId/config", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const session = await sessionAndGuild(req, guildId, "config", true);
  let config = parse(ModerationConfigSchema, req.body);
  rejectUnknownConfigFields(req.body, config);
  const revision = expectedRevision(req);
  const previous = await moderationStore.getConfig(guildId);
  if (previous.version !== revision) throw new ModerationRevisionConflictError();
  await assertGuardOwner(guildId, session.userId, previous.config, config);
  // Harta e doar a Regatului Cenușii și o schimbă doar proprietarul; la ceilalți rămâne cum era.
  if (session.userId !== SUPER_ADMIN_ID || guildId !== MAIN_GUILD_ID) config = { ...config, kingdomMap: previous.config.kingdomMap };
  await validateConfigTargets(guildId, config, previous.config);
  let activityLogProvisioning: { created: unknown[]; reused: unknown[] } | null = null;
  if (config.activityLog.enabled && JSON.stringify(config.activityLog) !== JSON.stringify(previous.config.activityLog)) {
    const client = getModerationClient();
    if (!client?.isReady()) {
      throw new ModerationAuthError(503, "Jurnalul Discord nu a fost activat: botul Discord este offline.");
    }
    const guild = client.guilds.cache.get(guildId) ?? await client.guilds.fetch(guildId).catch(() => null);
    if (!guild) {
      throw new ModerationAuthError(503, "Jurnalul Discord nu a fost activat: botul nu poate accesa serverul.");
    }
    const botPermissions = guild.members.me?.permissions;
    const missing = [
      !botPermissions?.has(PermissionFlagsBits.ManageChannels) ? "Manage Channels" : null,
      !botPermissions?.has(PermissionFlagsBits.ManageRoles) ? "Manage Roles" : null,
    ].filter((permission): permission is string => Boolean(permission));
    if (missing.length) {
      throw new ModerationAuthError(403, `Jurnalul Discord nu a fost activat. Botului îi lipsesc permisiunile: ${missing.join(", ")}.`);
    }
    try {
      const provisioned = await provisionActivityLogChannels(guild, {
        activityLog: { ...config.activityLog, roleIds: [] },
      });
      config = { ...config, activityLog: provisioned.activityLog };
      activityLogProvisioning = { created: provisioned.created, reused: provisioned.reused };
    } catch (error) {
      const reason = error instanceof Error ? error.message : "eroare necunoscută";
      logger.warn({ error, guildId }, "Discord activity log provisioning failed");
      throw new ModerationAuthError(400, `Jurnalul Discord nu a fost activat. Verifică permisiunile botului și spațiul disponibil pe server. Detalii: ${reason}`);
    }
  }
  const result = await moderationStore.putConfig(guildId, config, session.userId, revision);
  const changed = (key: "voiceRooms" | "staffGuide" | "manualTools" | "roles" | "staffRanks") => JSON.stringify(previous.config[key]) !== JSON.stringify(result.config[key]);
  if (changed("voiceRooms") || changed("staffGuide")) {
    const { forgetCachedConfig } = await import("../bot/config-cache");
    forgetCachedConfig(guildId);
  }
  // Ghidul staff-ului arată mereu comenzile și cerințele de acum.
  if (changed("manualTools") || changed("roles") || changed("staffRanks")) refreshGuide(guildId);
  if (JSON.stringify(previous.config.guard) !== JSON.stringify(result.config.guard)) {
    const { forgetCachedConfig } = await import("../bot/config-cache");
    forgetCachedConfig(guildId);
    const guild = getModerationClient()?.guilds.cache?.get(guildId);
    if (guild && result.config.guard.enabled) {
      const { prepareQuarantine } = await import("../bot/guard");
      void prepareQuarantine(guild).catch((error: unknown) => logger.warn({ error, guildId }, "Quarantine could not be prepared"));
    }
  }
  const notification = await notifyNewlyEnabledModules(guildId, session.userId, previous.config, result.config);
  const nativeAutoMod = await syncNativeAutoModForResponse(guildId, result.config);
  res.set("Cache-Control", "no-store").set("ETag", `"${result.version}"`).json({
    ...result,
    notification,
    nativeAutoMod,
    ...(activityLogProvisioning ? { activityLogProvisioning } : {}),
  });
}));

router.get("/guilds/:guildId/bot-control", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config");
  await initGameplayConfig(guildId);
  const loadDailyStats = optionalExport(() => loadDailyStatsEmbedConfig);
  const loadInviteTracking = optionalExport(() => loadInviteTrackingConfig);
  const [channels, allianceRecruitmentText, tickets, verification, dailyStats, inviteTracking, provisioningPermissions] = await Promise.all([
    loadChannelConfig(guildId),
    loadAllianceRecruitmentText(guildId),
    loadTicketConfig(guildId),
    optionalExport(() => loadVerificationConfig)?.(guildId) ?? Promise.resolve(null),
    loadDailyStats?.(guildId) ?? Promise.resolve(DEFAULT_DAILY_STATS_EMBED_CONFIG),
    loadInviteTracking?.(guildId) ?? Promise.resolve(DEFAULT_INVITE_TRACKING_CONFIG),
    loadProvisioningPermissions(guildId),
  ]);
  res.set("Cache-Control", "no-store").json({
    channels: channels ?? {},
    allianceRecruitmentText: allianceRecruitmentText ?? "",
    oracle: normalizeOracleSettings(await loadOracleSettings(guildId)),
    tickets: normalizeTicketConfig(tickets),
    gameplayConfig: getGameplayConfig(guildId),
    verification: normalizeVerificationConfig(verification),
    dailyStats,
    supportTickets: await supportTicketsForResponse(guildId),
    activeTop: await activeTopForResponse(guildId),
    inviteTracking,
    provisioningPermissions: provisioningPermissionsSchema.parse(provisioningPermissions),
    discordLive: Boolean(getModerationClient()?.isReady()),
  });
}));

/* Valorile de început ale paginilor din panou; panoul le pune în formular, nu se salvează nimic aici. */
router.get("/guilds/:guildId/defaults", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config");
  const [{ defaultModerationConfig }, { DEFAULT_GAMEPLAY_CONFIG }, { normalizeSupportTicketsConfig }, { DEFAULT_VOICE_SETTINGS }, { normalizeStaffBoardConfig }, { normalizeDailyXpConfig }] = await Promise.all([
    import("./config"), import("../bot/gameplay-config"), import("../bot/support-tickets"), import("../bot/voice-ai-core"), import("../bot/staff-board-core"), import("../bot/daily-xp-core"),
  ]);
  res.set("Cache-Control", "no-store").json({
    config: defaultModerationConfig,
    bot: {
      channels: {}, allianceRecruitmentText: "", provisioningPermissions: {},
      oracle: normalizeOracleSettings(null), tickets: normalizeTicketConfig(null), gameplayConfig: DEFAULT_GAMEPLAY_CONFIG,
      verification: DEFAULT_VERIFICATION_CONFIG, dailyStats: DEFAULT_DAILY_STATS_EMBED_CONFIG, supportTickets: normalizeSupportTicketsConfig(null),
      activeTop: normalizeActiveTopConfig(null), inviteTracking: DEFAULT_INVITE_TRACKING_CONFIG,
    },
    dailyXp: normalizeDailyXpConfig(null, guildId), voiceAi: DEFAULT_VOICE_SETTINGS, staffBoard: normalizeStaffBoardConfig(null),
  });
}));

router.get("/guilds/:guildId/translation", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config");
  const [channelId, usage] = await Promise.all([
    getTranslationChannel(guildId),
    getTranslationUsage(guildId),
  ]);
  res.set("Cache-Control", "no-store").json({ channelId, ...usage });
}));

router.put("/guilds/:guildId/translation", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config", true);
  const body = z.object({
    channelId: snowflake.nullable(),
    dailyLimit: z.number().int().min(1).max(MAX_DAILY_TRANSLATION_LIMIT),
  }).strict().parse(req.body);
  await Promise.all([
    saveTranslationChannel(guildId, body.channelId),
    saveTranslationDailyLimit(guildId, body.dailyLimit),
  ]);
  res.set("Cache-Control", "no-store").json({ channelId: body.channelId, ...await getTranslationUsage(guildId) });
}));

router.post("/guilds/:guildId/translate", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config", true);
  const body = z.object({
    text: z.string().trim().min(1).max(MAX_TRANSLATION_INPUT_LENGTH),
    targetLanguage: z.enum(["Romanian", "English", "French", "German", "Spanish"]),
  }).strict().parse(req.body);
  if (!(await reserveTranslationUsage(guildId))) {
    throw new ModerationAuthError(429, "Limita zilnică de traduceri a serverului a fost atinsă. Încearcă din nou după resetarea de la miezul nopții UTC.");
  }
  try {
    res.set("Cache-Control", "no-store").json({
      translatedText: await translateText(body.text, body.targetLanguage),
    });
  } catch (err) {
    throw new ModerationAuthError(503, err instanceof Error ? err.message : "Traducerea nu este disponibilă acum.");
  }
}));

router.post("/guilds/:guildId/bot-control/leave", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const session = await sessionAndGuild(req, guildId, "config", true);
  if (session.userId !== SUPER_ADMIN_ID) {
    throw new ModerationAuthError(403, "Doar proprietarul global al botului poate scoate botul de pe un server.");
  }

  const client = getModerationClient();
  if (!client?.isReady()) throw new ModerationAuthError(503, "Botul Discord nu este conectat.");

  let guild;
  try {
    guild = await client.guilds.fetch({ guild: guildId, force: true });
  } catch {
    throw new ModerationAuthError(404, "Botul nu mai este prezent pe serverul selectat.");
  }
  if (guild.id !== guildId) throw new ModerationAuthError(404, "Serverul returnat nu corespunde selecției.");

  const guildName = guild.name;
  try {
    await guild.leave();
  } catch (error) {
    logger.error({ error, guildId }, "Owner requested bot departure but Discord rejected it");
    throw new ModerationAuthError(502, "Discord nu a confirmat ieșirea botului de pe server.");
  }
  res.status(200).json({ left: true, guildId, guildName });
}));

/* The recruitment panel: a bot message with a "make my invite" button (bot/recruitment-panel.ts). */
const recruitmentPanelSchema = z.object({
  channelId: snowflake.or(z.literal("")),
  title: z.string().trim().min(1, "Titlul panoului nu poate fi gol.").max(RECRUITMENT_PANEL_LIMITS.title),
  description: z.string().trim().min(1, "Textul panoului nu poate fi gol.").max(RECRUITMENT_PANEL_LIMITS.description),
  buttonLabel: z.string().trim().min(1, "Textul butonului nu poate fi gol.").max(RECRUITMENT_PANEL_LIMITS.buttonLabel),
  color: z.string().regex(/^#[0-9a-f]{6}$/i, "Alege o culoare validă."),
  imageUrl: z.string().trim().max(2_000).refine((value) => value === "" || /^https:\/\/\S+$/i.test(value), "Imaginea trebuie să fie un link HTTPS."),
}).strict();

router.get("/guilds/:guildId/recruitment-panel", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config");
  res.set("Cache-Control", "no-store").json({ config: await loadRecruitmentPanel(guildId) });
}));

router.put("/guilds/:guildId/recruitment-panel", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const session = await sessionAndGuild(req, guildId, "config", true);
  const input = parse(recruitmentPanelSchema, req.body);
  const current = await loadRecruitmentPanel(guildId);
  // A new channel means a new message; the same channel keeps editing the one already posted.
  const messageId = input.channelId === current.channelId ? current.messageId : "";
  const config = await saveRecruitmentPanel(guildId, { ...input, messageId });
  await moderationStore.writeAudit({
    guildId, actorId: session.userId, eventType: "recruitment.panel_saved", targetType: "guild", targetId: guildId, detail: { channelId: config.channelId },
  }).catch(() => undefined);
  res.set("Cache-Control", "no-store").json({ config });
}));

router.post("/guilds/:guildId/recruitment-panel/publish", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const session = await sessionAndGuild(req, guildId, "config", true);
  const client = getModerationClient();
  if (!client?.isReady()) throw new ModerationAuthError(503, "Botul nu e online acum. Încearcă din nou în câteva momente.");
  const tracking = await loadInviteTrackingConfig(guildId);
  const result = await publishRecruitmentPanel(client, guildId, tracking.recruitment);
  if (!result.ok) throw new ModerationAuthError(400, result.error);
  await moderationStore.writeAudit({
    guildId, actorId: session.userId, eventType: "recruitment.panel_published", targetType: "channel", targetId: result.config.channelId, detail: { edited: result.edited },
  }).catch(() => undefined);
  res.set("Cache-Control", "no-store").json({ config: result.config, edited: result.edited });
}));

const announcementSchema = z.object({
  channelId: snowflake,
  title: z.string().max(ANNOUNCEMENT_LIMITS.title),
  body: z.string().trim().min(1).max(ANNOUNCEMENT_LIMITS.body),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  imageUrl: z.string().max(2_000).refine((value) => !value || /^https:\/\/\S+$/i.test(value), "Imaginea trebuie să fie un link HTTPS."),
  mention: z.union([z.literal(""), z.literal("everyone"), snowflake]),
  design: z.boolean().optional(),
  imageData: z.string().max(12_000_000).optional(),
}).strict();

function checkUpload(input: { imageData?: string }) {
  if (input.imageData && !decodeAnnouncementImage(input.imageData)) {
    throw new ModerationAuthError(400, "Imaginea încărcată trebuie să fie PNG, JPG, GIF sau WEBP, de cel mult 8 MB.");
  }
}

/** Ce se păstrează în jurnal ca anunțul să poată fi editat (fără imaginea încărcată). */
const storedAnnouncement = ({ imageData, ...rest }: z.infer<typeof announcementSchema>) => ({ ...rest, hadUpload: Boolean(imageData) });

const rulebookCall = async <T>(run: () => Promise<T>): Promise<T> => {
  try { return await run(); } catch (error) {
    if (error instanceof RulebookError) throw new ModerationAuthError(error.status, error.message);
    throw error;
  }
};

router.get("/guilds/:guildId/rulebook", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config");
  const book = await loadRulebook(guildId);
  res.set("Cache-Control", "no-store").json({ ...book, theme: await loadCardTheme(guildId), accepted: acceptedCount(getModerationClient(), guildId, book) });
}));

router.put("/guilds/:guildId/rulebook", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config", true);
  res.set("Cache-Control", "no-store").json({ ...await saveRulebook(guildId, parse(rulebookSchema, req.body)), theme: await loadCardTheme(guildId) });
}));

/** Regulile de acum din canal, propuse pe capitole; nu salvează nimic. */
router.post("/guilds/:guildId/rulebook/read", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config", true);
  const { channelId } = parse(z.object({ channelId: snowflake }).strict(), req.body);
  res.set("Cache-Control", "no-store").json(await rulebookCall(() => readRulesFromChannel(getModerationClient(), guildId, channelId)));
}));

/** Ce canal are acum fiecare loc de pe hartă, cu alegerile de pe ecran (și nesalvate). */
router.post("/guilds/:guildId/kingdom-map/places", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await ownerMainSessionAndGuild(req, guildId, "config", true);
  const kingdomMap = parse(ModerationConfigSchema.shape.kingdomMap, req.body);
  const guild = getModerationClient()?.guilds.cache.get(guildId);
  if (!guild) throw new ModerationAuthError(503, "Botul nu e conectat acum la server.");
  const { config } = await moderationStore.getConfig(guildId);
  res.set("Cache-Control", "no-store").json({ places: placesFor(guild, kingdomMap, config.permissions.staffRoleIds).map(({ id, channel, why }) => ({ id, why, channel: channel?.name ?? null })) });
}));

router.post("/guilds/:guildId/kingdom-map/post", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const session = await ownerMainSessionAndGuild(req, guildId, "config", true);
  const { channelId } = parse(z.object({ channelId: snowflake }).strict(), req.body);
  try {
    const sent = await postMap(getModerationClient(), guildId, channelId);
    await moderationStore.writeAudit({ guildId, actorId: session.userId, eventType: "kingdom_map.posted", targetType: "channel", targetId: channelId, detail: {} }).catch(() => undefined);
    res.set("Cache-Control", "no-store").json(sent);
  } catch (error) {
    if (error instanceof MapPostError) throw new ModerationAuthError(error.status, error.message);
    throw error;
  }
}));

/** Membrii sub observație: aceleași drepturi ca la Raportări. */
router.get("/guilds/:guildId/member-watch", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config");
  res.set("Cache-Control", "no-store").json({ items: await watchList(postedGuild(guildId).guild) });
}));
router.delete("/guilds/:guildId/member-watch/:userId", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId), userId = parse(snowflake, req.params.userId);
  const session = await sessionAndGuild(req, guildId, "config", true);
  await stopWatch(guildId, userId, session.userId);
  res.set("Cache-Control", "no-store").json({ items: await watchList(postedGuild(guildId).guild) });
}));

/** Hainele de sezon ale botului: doar proprietarul, doar pe Regatul Cenușii. */
router.get("/guilds/:guildId/bot-look", asyncRoute(async (req, res) => {
  await ownerMainSessionAndGuild(req, parse(snowflake, req.params.guildId), "config");
  res.set("Cache-Control", "no-store").json(await lookView());
}));
router.get("/guilds/:guildId/bot-look/:season/:part", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId), season = parse(z.enum(LOOK_IDS as [LookId, ...LookId[]]), req.params.season), part = parse(z.enum(["avatar", "banner"]), req.params.part);
  await ownerMainSessionAndGuild(req, guildId, "config");
  const image = part === "banner" ? await bannerFor(season) : await faceFor(postedGuild(guildId).client, season);
  if (!image) throw new ModerationAuthError(502, "Poza nu a putut fi făcută acum.");
  res.set("Cache-Control", "private, max-age=600").type(part === "banner" ? "image/jpeg" : "image/png").send(image);
}));
router.put("/guilds/:guildId/bot-look", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const session = await ownerMainSessionAndGuild(req, guildId, "config", true);
  const change = parse(z.union([z.object({ settings: lookSettingsSchema }).strict(), z.object({ pinned: z.enum(LOOK_IDS as [LookId, ...LookId[]]).nullable() }).strict()]), req.body);
  const { client, guild } = postedGuild(guildId);
  try { await changeLook(client, guild, change); } catch (error) {
    if (error instanceof LookError) throw new ModerationAuthError(error.status, error.message);
    throw error;
  }
  await moderationStore.writeAudit({ guildId, actorId: session.userId, eventType: "bot_look.changed", targetType: "guild", targetId: guildId, detail: change }).catch(() => undefined);
  res.set("Cache-Control", "no-store").json(await lookView());
}));

/** „Ce s-a stricat” din „Starea botului”: doar proprietarul, pe serverul lui. */
router.get("/guilds/:guildId/self-check", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await ownerMainSessionAndGuild(req, guildId, "config");
  const [issues, memory] = await Promise.all([findIssues(postedGuild(guildId).guild), loadMemory(guildId)]);
  res.set("Cache-Control", "no-store").json({ enabled: memory.enabled, issues: issues.map(({ id, title, href, text, fix }) => ({ id, title, href, text: readable(postedGuild(guildId).guild, text), canFix: Boolean(fix), ignored: memory.ignored.includes(id) })) });
}));
router.post("/guilds/:guildId/self-check", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const session = await ownerMainSessionAndGuild(req, guildId, "config", true);
  const body = parse(z.union([z.object({ enabled: z.boolean() }).strict(), z.object({ repair: z.array(z.string().regex(/^[0-9a-f]{8}$/)).min(1).max(100) }).strict()]), req.body);
  if ("enabled" in body) { await changeMemory(guildId, (old) => ({ ...old, enabled: body.enabled })); res.json({ enabled: body.enabled }); return; }
  const { client, guild } = postedGuild(guildId);
  const done = await repair(client, guild, body.repair).catch((error: unknown) => {
    if (error instanceof PostedError) throw new ModerationAuthError(error.status, error.message);
    throw error;
  });
  await moderationStore.writeAudit({ guildId, actorId: session.userId, eventType: "bot.self_repair", targetType: "guild", targetId: guildId, detail: { done } }).catch(() => undefined);
  res.set("Cache-Control", "no-store").json({ done });
}));

/** „Actualizează tot”: mesajele postate de bot. Site-ul le cere pe rând, ca să arate cum merge și să nu aștepte un singur răspuns lung. */
function postedGuild(guildId: string) {
  const client = getModerationClient(), guild = client?.isReady() ? client.guilds.cache.get(guildId) : null;
  if (!client || !guild) throw new ModerationAuthError(503, "Botul nu e online acum. Încearcă din nou în câteva momente.");
  return { client, guild };
}
router.get("/guilds/:guildId/posted", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const session = await sessionAndGuild(req, guildId, "config");
  const { guild } = postedGuild(guildId);
  res.set("Cache-Control", "no-store").json({ items: await listPosted(guild, session.userId === SUPER_ADMIN_ID) });
}));
router.post("/guilds/:guildId/posted/:item", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId), item = parse(z.string().max(40), req.params.item);
  const session = await sessionAndGuild(req, guildId, "config", true);
  const { client, guild } = postedGuild(guildId);
  const { after } = parse(z.object({ after: z.string().max(120).default("") }), req.body ?? {});
  let done: { next: string | null };
  try { done = await updatePosted(client, guild, item, session.userId === SUPER_ADMIN_ID, after); } catch (error) {
    if (error instanceof PostedError) throw new ModerationAuthError(error.status, error.message);
    throw error;
  }
  await moderationStore.writeAudit({ guildId, actorId: session.userId, eventType: "posted.updated", targetType: "guild", targetId: guildId, detail: { item } }).catch(() => undefined);
  res.set("Cache-Control", "no-store").json(done);
}));

/** Animația cu toți boosterii, pe canalul ales. */
router.post("/guilds/:guildId/boosters/post", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const session = await sessionAndGuild(req, guildId, "config", true);
  const { channelId } = parse(z.object({ channelId: snowflake }).strict(), req.body);
  try {
    const sent = await postBoosters(getModerationClient(), guildId, channelId);
    await moderationStore.writeAudit({ guildId, actorId: session.userId, eventType: "boosters.posted", targetType: "channel", targetId: channelId, detail: { count: sent.count } }).catch(() => undefined);
    res.set("Cache-Control", "no-store").json(sent);
  } catch (error) {
    if (error instanceof BoostersPostError) throw new ModerationAuthError(error.status, error.message);
    throw error;
  }
}));

/** Întrebările la care botul n-a știut să răspundă. */
router.get("/guilds/:guildId/server-answers/missed", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config");
  res.set("Cache-Control", "no-store").json({ missed: await loadMissed(guildId) });
}));

router.delete("/guilds/:guildId/server-answers/missed/:id", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config", true);
  res.set("Cache-Control", "no-store").json({ missed: await forgetMissed(guildId, parse(z.string().uuid(), req.params.id)) });
}));

/** O probă din panou, cu notițele de pe ecran (și nesalvate); nu trimite nimic pe Discord. */
router.post("/guilds/:guildId/server-answers/try", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config", true);
  const input = parse(z.object({ question: z.string().trim().min(3).max(700), notes: z.string().max(6_000), channelId: snowflake.nullable() }).strict(), req.body);
  const guild = getModerationClient()?.guilds.cache.get(guildId);
  if (!guild) throw new ModerationAuthError(503, "Botul nu e conectat acum la server.");
  const config = (await moderationStore.getConfig(guildId)).config;
  const facts = await serverFacts(guild, input.channelId, { ...config.serverAnswers, notes: input.notes }, config.permissions.staffRoleIds);
  const verdict = await askAboutServer(facts, input.question);
  if (verdict === "unavailable") throw new ModerationAuthError(503, "AI-ul nu a răspuns acum. Încearcă din nou peste puțin.");
  const channels = Object.fromEntries([...facts.channelIds].map((id) => [id, guild.channels.cache.get(id)?.name ?? "canal"]));
  res.set("Cache-Control", "no-store").json({ ...verdict, answer: verdict.answer?.replace(/<#(\d+)>/g, (_all, id: string) => `#${channels[id]}`) ?? null });
}));

/** Cum arată imaginile de nivel în fiecare temă, cu membri de probă. */
const rankSamples = new Map<string, Promise<Buffer | null>>();
const RANK_SAMPLE = {
  rank: (scene: string, booster: boolean) => ({ scene, booster, name: "Ana", level: 12, next: 13, progress: 0.68, xp_text: "820 / 1.200 XP", total: "7.420", place: "#4", left: "380 XP", avatar: null }),
  level: (scene: string) => ({ kind: "level" as const, scene, name: "Ana", from: 11, level: 12, progress: 0.1, xp_text: "120 / 1.200 XP", total: "6.720", avatar: null }),
  top: (scene: string) => ({
    kind: "top" as const, scene, title: "Topul lunii", note: "O ia de la zero pe 1 ale lunii",
    rows: ["Ana", "Vlad", "Ioana", "Radu", "Elena", "Mihai"].map((name, i) => ({ name, level: 40 - i * 5, xp: (6_000 - i * 900).toLocaleString("ro-RO"), share: (6_000 - i * 900) / 6_000, scene: i ? RANK_THEMES[i % RANK_THEMES.length]!.id : scene, avatar: null, me: i === 4 })),
  }),
};
router.get("/guilds/:guildId/rank-themes/:scene", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config");
  const theme = RANK_THEMES.find((item) => item.id === req.params.scene);
  if (!theme) throw new ModerationAuthError(404, "Tema nu există.");
  const kind = parse(z.enum(["rank", "level", "top"]).default("rank"), req.query.kind);
  const key = `${kind}:${theme.id}`;
  let drawn = rankSamples.get(key);
  if (!drawn) {
    drawn = renderRankImage(RANK_SAMPLE[kind](theme.id, theme.booster));
    rankSamples.set(key, drawn);
  }
  const image = await drawn;
  if (!image) { rankSamples.delete(key); throw new ModerationAuthError(503, "Poza nu s-a putut desena acum."); }
  res.set("Cache-Control", "private, max-age=3600").type("image/gif").send(image);
}));

/** Tema tuturor pozelor botului pe serverul ăsta. */
router.get("/guilds/:guildId/card-theme", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config");
  res.set("Cache-Control", "no-store").json({ theme: await loadCardTheme(guildId), standard: DEFAULT_THEME });
}));

router.put("/guilds/:guildId/card-theme", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const session = await sessionAndGuild(req, guildId, "config", true);
  const { theme } = parse(z.object({ theme: themeSchema }).strict(), req.body);
  const saved = await saveCardTheme(guildId, theme);
  await moderationStore.writeAudit({ guildId, actorId: session.userId, eventType: "card_theme.updated", targetType: "guild", targetId: guildId, detail: { name: saved.name } }).catch(() => undefined);
  res.set("Cache-Control", "no-store").json({ theme: saved });
}));

/** „Albastru, cu gheață” → o temă propusă; nu salvează nimic. */
router.post("/guilds/:guildId/card-theme/wish", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config", true);
  const { wish, current } = parse(z.object({ wish: z.string().trim().min(2, "Scrie cum vrei să arate.").max(300), current: themeSchema }).strict(), req.body);
  try {
    res.set("Cache-Control", "no-store").json({ theme: await themeFromWish(wish, current) });
  } catch (error) {
    if (error instanceof ThemeError) throw new ModerationAuthError(503, error.message);
    throw error;
  }
}));

/** O poză de probă în tema cerută: ?sample=welcome&theme=<JSON>. */
router.get("/guilds/:guildId/card-theme/sample", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config");
  const sample = parse(z.enum(Object.keys(THEME_SAMPLES) as [ThemeSample, ...ThemeSample[]]), req.query.sample);
  // Fără temă în link: cea salvată a serverului.
  let raw: unknown = null;
  if (req.query.theme !== undefined) try { raw = JSON.parse(String(req.query.theme).slice(0, 1_000)); } catch { throw new ModerationAuthError(400, "Tema nu e validă."); }
  const image = await drawPreview({ ...THEME_SAMPLES[sample], theme: req.query.theme === undefined ? await loadCardTheme(guildId) : parse(themeSchema, raw) });
  if (!image) throw new ModerationAuthError(503, "Poza nu s-a putut desena acum.");
  res.set("Cache-Control", "private, max-age=3600").type("image/gif").send(image);
}));

/** Mesajul de intrare sau de ieșire, de probă: ce ar scrie botul și cât durează. Nu trimite nimic pe Discord. */
router.post("/guilds/:guildId/member-messages/try", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const session = await sessionAndGuild(req, guildId, "config", true);
  const { event } = parse(z.object({ event: z.enum(["welcome", "leave"]) }).strict(), req.body);
  const { guild } = postedGuild(guildId);
  const member = await guild.members.fetch(session.userId).catch(() => null);
  if (!member) throw new ModerationAuthError(404, "Nu te-am găsit pe server.");
  const { tryMemberMessage } = await import("../bot/member-messages");
  res.set("Cache-Control", "no-store").json(await tryMemberMessage(member, event));
}));

/** AI-ul scrie regulamentul (sau doar treptele, din setările botului); omul verifică și salvează. */
router.post("/guilds/:guildId/rulebook/write", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config", true);
  const input = parse(z.object({ only: z.literal("penalties").optional(), chapters: rulebookSchema.shape.chapters.default([]) }).strict(), req.body);
  const { config } = await moderationStore.getConfig(guildId);
  const appealUrl = getAppealWebsiteUrl(guildId);
  const guildName = getModerationClient()?.guilds.cache.get(guildId)?.name ?? "serverul nostru";
  res.set("Cache-Control", "no-store").json(input.only
    ? penaltiesFromConfig(config, appealUrl)
    : await writeRulebook({ guildName, config, appealUrl, current: input.chapters.filter((chapter) => chapter.rules.length) }));
}));

router.post("/guilds/:guildId/rulebook/publish", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const session = await sessionAndGuild(req, guildId, "config", true);
  const { book, url } = await rulebookCall(() => publishRulebook(getModerationClient(), guildId));
  await moderationStore.writeAudit({
    guildId, actorId: session.userId, eventType: "rulebook.published", targetType: "channel", targetId: book.channelId, detail: { chapters: book.chapters.length },
  }).catch(() => undefined);
  res.set("Cache-Control", "no-store").json({ ...book, url, theme: await loadCardTheme(guildId), accepted: acceptedCount(getModerationClient(), guildId, book) });
}));

router.get("/guilds/:guildId/announcements", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config");
  res.set("Cache-Control", "no-store").json({ items: await listRecentAnnouncements(guildId, getModerationClient()) });
}));

router.post("/guilds/:guildId/announcements", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const session = await sessionAndGuild(req, guildId, "config", true);
  const input = parse(announcementSchema, req.body);
  checkUpload(input);
  const result = await sendAnnouncement(getModerationClient(), guildId, input);
  if (!result.ok) throw new ModerationAuthError(result.status, result.error);
  await moderationStore.writeAudit({
    guildId,
    actorId: session.userId,
    eventType: "announcement.published",
    targetType: "channel",
    targetId: input.channelId,
    detail: { messageId: result.messageId, input: storedAnnouncement(input) },
  }).catch(() => undefined);
  res.set("Cache-Control", "no-store").json(result);
}));

router.put("/guilds/:guildId/announcements/:messageId", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const messageId = parse(snowflake, req.params.messageId);
  const session = await sessionAndGuild(req, guildId, "config", true);
  const input = parse(announcementSchema, req.body);
  checkUpload(input);
  const result = await editAnnouncement(getModerationClient(), guildId, messageId, input);
  if (!result.ok) throw new ModerationAuthError(result.status, result.error);
  await moderationStore.writeAudit({
    guildId,
    actorId: session.userId,
    eventType: "announcement.published",
    targetType: "channel",
    targetId: input.channelId,
    detail: { messageId, edited: true, input: storedAnnouncement(input) },
  }).catch(() => undefined);
  res.set("Cache-Control", "no-store").json(result);
}));

async function dailyXpView(guildId: string, providedConfig?: Awaited<ReturnType<typeof loadDailyXpConfig>>) {
  const config = providedConfig ?? await loadDailyXpConfig(guildId);
  const client = getModerationClient();
  const check = config.channelId ? await checkDailyXpChannel(client, guildId, config.channelId) : null;
  const channel = !check
    ? null
    : check.ok
      ? { ok: true as const, name: check.channel.name }
      : { ok: false as const, error: check.error };
  const panelExists = check?.ok
    ? Boolean(config.messageId && await check.channel.messages.fetch(config.messageId).catch(() => null))
    : check ? false : null;
  return {
    config,
    channel,
    panelExists,
    claimsInPeriod: await countRecentDailyXpClaims(guildId, config),
  };
}

router.get("/guilds/:guildId/daily-xp", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config");
  res.set("Cache-Control", "no-store").json(await dailyXpView(guildId));
}));

router.put("/guilds/:guildId/daily-xp", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const session = await sessionAndGuild(req, guildId, "config", true);
  const input = parse(z.object({
    enabled: z.boolean(),
    channelId: snowflake.or(z.literal("")),
    baseXp: z.number().int().min(DAILY_XP_LIMITS.baseXp.min).max(DAILY_XP_LIMITS.baseXp.max),
    cooldownHours: z.number().int().min(DAILY_XP_LIMITS.cooldownHours.min).max(DAILY_XP_LIMITS.cooldownHours.max),
    streakEnabled: z.boolean(),
    streakBonusXp: z.number().int().min(DAILY_XP_LIMITS.streakBonusXp.min).max(DAILY_XP_LIMITS.streakBonusXp.max),
    streakMaxDays: z.number().int().min(DAILY_XP_LIMITS.streakMaxDays.min).max(DAILY_XP_LIMITS.streakMaxDays.max),
    title: z.string().trim().min(1).max(DAILY_XP_LIMITS.title),
    description: z.string().trim().min(1).max(DAILY_XP_LIMITS.description),
    color: z.string().regex(/^#[0-9a-f]{6}$/i),
    messagesRequired: z.number().int().min(DAILY_XP_LIMITS.messagesRequired.min).max(DAILY_XP_LIMITS.messagesRequired.max),
    announceStreaks: z.boolean(),
    announceChannelId: snowflake.or(z.literal("")),
  }).strict(), req.body);
  const current = await loadDailyXpConfig(guildId);
  const config = await saveDailyXpConfig(guildId, {
    ...input,
    messageId: input.channelId === current.channelId ? current.messageId : "",
  });
  let panelUpdate: string | null = null;
  if (config.channelId) {
    const published = await publishDailyXpPanel(getModerationClient(), guildId);
    if (!published.ok) panelUpdate = published.error;
  }
  await moderationStore.writeAudit({
    guildId, actorId: session.userId, eventType: "daily_xp.config_saved", targetType: "guild", targetId: guildId,
    detail: { enabled: config.enabled, channelId: config.channelId },
  }).catch(() => undefined);
  res.set("Cache-Control", "no-store").json({ ...await dailyXpView(guildId, config), panelUpdate });
}));

router.post("/guilds/:guildId/daily-xp/publish", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const session = await sessionAndGuild(req, guildId, "config", true);
  const result = await publishDailyXpPanel(getModerationClient(), guildId);
  if (!result.ok) throw new ModerationAuthError(400, result.error);
  await moderationStore.writeAudit({
    guildId, actorId: session.userId, eventType: "daily_xp.panel_published", targetType: "channel",
    targetId: result.config.channelId, detail: { action: result.action },
  }).catch(() => undefined);
  res.set("Cache-Control", "no-store").json({ ...await dailyXpView(guildId, result.config), action: result.action });
}));

router.get("/guilds/:guildId/activity-ranks", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config");
  const config = await getActivityRankConfig(guildId);
  res.set("Cache-Control", "no-store").json({ config });
}));

async function loadActivityRankChannelAccessTarget(guildId: string, channelId: string) {
  const client = getModerationClient();
  if (!client?.isReady()) throw new ModerationAuthError(503, "Botul Discord nu este conectat.");
  const guild = await client.guilds.fetch(guildId).catch(() => null);
  if (!guild) throw new ModerationAuthError(404, "Serverul selectat nu este disponibil.");
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (
    !channel ||
    ![0, 5].includes(channel.type) ||
    !("guildId" in channel) ||
    channel.guildId !== guildId ||
    !("permissionsFor" in channel) ||
    typeof channel.permissionsFor !== "function" ||
    !("permissionOverwrites" in channel)
  ) {
    throw new ModerationAuthError(404, "Canalul selectat nu este disponibil ca text în serverul ales.");
  }
  const botMember = guild.members.me ?? await guild.members.fetchMe().catch(() => null);
  if (!botMember) throw new ModerationAuthError(503, "Nu am putut verifica accesul botului în server.");
  return { channel, botMember };
}

function activityRankChannelAccessResponse(
  channel: Awaited<ReturnType<typeof loadActivityRankChannelAccessTarget>>["channel"],
  botMember: Awaited<ReturnType<typeof loadActivityRankChannelAccessTarget>>["botMember"],
) {
  const permissions = channel.permissionsFor(botMember);
  return {
    channelId: channel.id,
    channelName: channel.name,
    canManageChannels: botMember.permissions.has(PermissionFlagsBits.ManageChannels),
    viewChannel: permissions?.has(PermissionFlagsBits.ViewChannel) ?? false,
    sendMessages: permissions?.has(PermissionFlagsBits.SendMessages) ?? false,
  };
}

router.get("/guilds/:guildId/channels/:channelId/bot-access", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const channelId = parse(snowflake, req.params.channelId);
  await sessionAndGuild(req, guildId, "config");
  const { channel, botMember } = await loadActivityRankChannelAccessTarget(guildId, channelId);
  res.set("Cache-Control", "no-store").json(
    ModerationGetActivityRankChannelBotAccessResponse.parse(activityRankChannelAccessResponse(channel, botMember)),
  );
}));

router.put("/guilds/:guildId/channels/:channelId/bot-access", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const channelId = parse(snowflake, req.params.channelId);
  await sessionAndGuild(req, guildId, "config", true);
  const { viewChannel, sendMessages } = parse(ModerationSetActivityRankChannelBotAccessBody, req.body);
  const { channel, botMember } = await loadActivityRankChannelAccessTarget(guildId, channelId);
  if (!botMember.permissions.has(PermissionFlagsBits.ManageChannels)) {
    throw new ModerationAuthError(403, "Botul are nevoie de permisiunea Manage Channels pentru a modifica accesul la canal.");
  }
  await channel.permissionOverwrites.edit(botMember.user.id, {
    ViewChannel: viewChannel,
    SendMessages: sendMessages,
  }, { reason: "Accesul botului configurat din setările rangurilor de activitate" });
  res.set("Cache-Control", "no-store").json(
    ModerationSetActivityRankChannelBotAccessResponse.parse(activityRankChannelAccessResponse(channel, botMember)),
  );
}));

router.put("/guilds/:guildId/activity-ranks", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config", true);
  const input = parse(z.object({
    enabled: z.boolean(),
    notificationChannelId: snowflake.or(z.literal("")),
    rankUpMessage: z.string().max(1_800),
    bannerImageUrl: z.string().max(2_000).refine(
      (value) => !value.trim() || isSupportedActivityBannerSource(value.trim()),
      "Încarcă bannerul sau folosește un URL de la Discord CDN, Imgur ori Unsplash.",
    ),
    barStyle: z.enum(["discord", "dungi", "gradient", "oblic", "pixel", "pro", "sword"]).optional(),
    color: z.string().regex(/^#[0-9a-f]{6}$/i),
    roleRewards: z.array(z.object({
      level: z.number().int().min(1).max(100),
      roleId: snowflake,
    }).strict()).max(100).refine(
      (rewards) => new Set(rewards.map((reward) => reward.level)).size === rewards.length &&
        new Set(rewards.map((reward) => reward.roleId)).size === rewards.length,
      "Nivelurile și rolurile trebuie să fie unice.",
    ).nullable().optional(),
    layout: z.object({
      bar: z.object({
        x: z.number().finite().min(0).max(100),
        y: z.number().finite().min(0).max(100),
        width: z.number().finite().min(30).max(100),
      }).strict(),
      member: z.object({
        x: z.number().finite().min(0).max(100),
        y: z.number().finite().min(0).max(100),
        width: z.number().finite().min(40).max(100),
      }).strict(),
    }).strict().nullable().optional(),
  }).strict().superRefine((settings, context) => {
    if (!settings.layout) return;
    const { bar, member } = settings.layout;
    const barHeight = bar.width * (800 * 64 / (560 * 534));
    const defaultMemberWidth = settings.bannerImageUrl.trim() ? 73 : 67.5;
    const memberHeight = 15.36 * (member.width / defaultMemberWidth);
    if (bar.x + bar.width > 100 || bar.y + barHeight > 100) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ["layout", "bar"], message: "Bara XP trebuie să rămână în interiorul bannerului." });
    }
    if (member.x + member.width > 100 || member.y + memberHeight > 100) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ["layout", "member"], message: "Cardul membrului trebuie să rămână în interiorul bannerului." });
    }
  }), req.body);
  // Older clients editing other settings must not reset saved rewards or layout.
  const previousConfig = input.roleRewards === undefined || input.layout === undefined
    ? await getActivityRankConfig(guildId)
    : null;
  const config = normalizeActivityRankConfig({
    ...input,
    roleRewards: input.roleRewards === undefined
      ? previousConfig!.roleRewards
      : input.roleRewards,
    layout: input.layout === undefined
      ? previousConfig!.layout
      : input.layout,
  });

  if (config.roleRewards?.length) {
    const client = getModerationClient();
    if (!client?.isReady()) throw new ModerationAuthError(503, "Botul trebuie să fie conectat pentru a verifica rolurile alese.");
    const guild = await client.guilds.fetch(guildId).catch(() => null);
    if (!guild) throw new ModerationAuthError(400, "Serverul selectat nu este disponibil.");
    const [roles, botMember] = await Promise.all([
      guild.roles.fetch(),
      guild.members.me ? Promise.resolve(guild.members.me) : guild.members.fetchMe(),
    ]);
    if (!botMember.permissions.has(PermissionFlagsBits.ManageRoles)) {
      throw new ModerationAuthError(400, "Botul are nevoie de permisiunea Manage Roles.");
    }
    for (const reward of config.roleRewards) {
      const role = roles.get(reward.roleId);
      if (!role || role.id === guildId || !isSafeActivityRewardRole(role)) {
        throw new ModerationAuthError(400, `Rolul de la nivelul ${reward.level} trebuie să existe în acest server și să nu fie gestionat sau administrativ.`);
      }
      if (role.position >= botMember.roles.highest.position) {
        throw new ModerationAuthError(400, `Mută rolul botului deasupra rolului „${role.name}”, ales pentru nivelul ${reward.level}.`);
      }
    }
  }

  if (config.notificationChannelId) {
    const client = getModerationClient();
    if (client?.isReady()) {
      const guild = await client.guilds.fetch(guildId).catch(() => null);
      const channel = guild
        ? await guild.channels.fetch(config.notificationChannelId).catch(() => null)
        : null;
      if (
        !channel ||
        !channel.isTextBased() ||
        !("guildId" in channel) ||
        channel.guildId !== guildId ||
        !("send" in channel)
      ) {
        throw new ModerationAuthError(400, "Alege un canal text valid din serverul selectat.");
      }
      const botMember = guild?.members.me ?? (guild ? await guild.members.fetchMe().catch(() => null) : null);
      if (botMember && "permissionsFor" in channel && typeof channel.permissionsFor === "function") {
        const permissions = channel.permissionsFor(botMember);
        if (
          !permissions?.has(PermissionFlagsBits.ViewChannel) ||
          !permissions.has(PermissionFlagsBits.SendMessages)
        ) {
          throw new ModerationAuthError(400, "Botul are nevoie de permisiunile View Channel și Send Messages în canalul de notificări.");
        }
      }
    }
  }

  const saved = await saveActivityRankConfig(guildId, config);
  res.set("Cache-Control", "no-store").json({ config: saved });
}));

router.get("/guilds/:guildId/server-setup", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config");
  try {
    const uncertain = await withSetupJournal(guildId, async journal => listUncertainSetup(journal));
    res.set("Cache-Control", "no-store").json({
      draft: setupTemplate,
      aiAvailable: Boolean(process.env.OPENAI_API_KEY),
      uncertain,
    });
  } catch (error) {
    throw new ModerationAuthError(409, error instanceof Error ? error.message : "Starea configurării nu a putut fi încărcată.");
  }
}));

router.get("/guilds/:guildId/server-setup/draft", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const session = await sessionAndGuild(req, guildId, "config");
  const savedDraft = await getSavedSetupDraft(guildId, session.userId);
  res.set("Cache-Control", "no-store").json({ savedDraft });
}));

router.put("/guilds/:guildId/server-setup/draft", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const session = await sessionAndGuild(req, guildId, "config", true);
  const input = setupDraftSaveSchema.parse(req.body);
  try {
    const savedDraft = await saveSetupDraft(guildId, session.userId, input);
    res.set("Cache-Control", "no-store").json({ savedDraft });
  } catch (error) {
    if (error instanceof SetupDraftRevisionConflictError) {
      throw new ModerationAuthError(409, error.message);
    }
    throw error;
  }
}));

router.post("/guilds/:guildId/server-setup/suggest", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config", true);
  res.json({ draft: await suggestSetup(setupSuggestionSchema.parse(req.body)) });
}));

router.get("/guilds/:guildId/server-setup/resources", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config");
  const client = getModerationClient();
  if (!client?.isReady()) throw new ModerationAuthError(503, "Botul Discord nu este conectat.");
  const guild = await client.guilds.fetch({ guild: guildId, force: true });
  try {
    const resources = await inspectSetupResources(guild);
    res.set("Cache-Control", "no-store").json(resources);
  } catch (error) {
    throw new ModerationAuthError(409, error instanceof Error ? error.message : "Inventarul Discord nu a putut fi încărcat.");
  }
}));

router.get("/guilds/:guildId/server-setup/audit", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config");
  const client = getModerationClient();
  if (!client?.isReady()) throw new ModerationAuthError(503, "Botul Discord nu este conectat.");
  const guild = await client.guilds.fetch({ guild: guildId, force: true });
  try {
    res.set("Cache-Control", "no-store").json(await inspectServerSetupAudit(guild));
  } catch (error) {
    throw new ModerationAuthError(409, error instanceof Error ? error.message : "Auditul serverului nu a putut fi rulat.");
  }
}));

router.post("/guilds/:guildId/server-setup/audit/fix", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config", true);
  const input = parse(z.object({
    findingId: z.string().min(1).max(200),
    fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
    confirmed: z.literal(true),
  }).strict(), req.body);
  const client = getModerationClient();
  if (!client?.isReady()) throw new ModerationAuthError(503, "Botul Discord nu este conectat.");
  const guild = await client.guilds.fetch({ guild: guildId, force: true });
  try {
    res.set("Cache-Control", "no-store").json(await fixServerSetupAuditFinding(guild, input));
  } catch (error) {
    throw new ModerationAuthError(409, error instanceof Error ? error.message : "Remedierea nu a putut fi aplicată.");
  }
}));

for (const action of ["preview", "apply", "delete"] as const) {
  router.post(`/guilds/:guildId/server-setup/${action}`, asyncRoute(async (req, res) => {
    const guildId = parse(snowflake, req.params.guildId);
    await sessionAndGuild(req, guildId, "config", true);
    const body = (action === "apply" || action === "delete"
      ? z.object({ draft: setupDraftSchema, confirmed: z.literal(true), fingerprint: z.string().regex(/^[a-f0-9]{64}$/) }).strict()
      : z.object({ draft: setupDraftSchema }).strict()).parse(req.body);
    const client = getModerationClient();
    if (!client?.isReady()) throw new ModerationAuthError(503, "Botul Discord nu este conectat.");
    const guild = await client.guilds.fetch({ guild: guildId, force: true });
    try {
      const result = await withSetupJournal(guildId, async (journal, save) => {
        if (action === "preview") return await inspectSetup(guild, body.draft, journal);
        const fingerprint = z.string().parse("fingerprint" in body ? body.fingerprint : undefined);
        if (action === "delete") return await deleteSelectedSetupResources(guild, body.draft, fingerprint, journal, save);
        return await applySetup(guild, body.draft, fingerprint, journal, save);
      });
      res.json(result);
    } catch (error) {
      throw new ModerationAuthError(409, error instanceof Error ? error.message : "Configurarea nu a putut fi verificată.");
    }
  }));
}

const setupResourceKey = z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/);
router.get("/guilds/:guildId/server-setup/reconciliation/:key/inventory", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const key = setupResourceKey.parse(req.params.key);
  await sessionAndGuild(req, guildId, "config");
  const client = getModerationClient();
  if (!client?.isReady()) throw new ModerationAuthError(503, "Botul Discord nu este conectat.");
  const guild = await client.guilds.fetch({ guild: guildId, force: true });
  try {
    const inventory = await withSetupJournal(guildId, async journal => inspectUncertainSetup(guild, key, journal));
    res.set("Cache-Control", "no-store").json(inventory);
  } catch (error) {
    throw new ModerationAuthError(409, error instanceof Error ? error.message : "Inventarul Discord nu a putut fi verificat.");
  }
}));

router.post("/guilds/:guildId/server-setup/reconciliation/:key", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const key = setupResourceKey.parse(req.params.key);
  const session = await sessionAndGuild(req, guildId, "config", true);
  const body = z.discriminatedUnion("action", [
    z.object({
      action: z.literal("bind"),
      inventoryFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
      resourceId: snowflake,
    }).strict(),
    z.object({
      action: z.literal("confirm-absent"),
      inventoryFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
      confirmed: z.literal(true),
    }).strict(),
  ]).parse(req.body);
  const client = getModerationClient();
  if (!client?.isReady()) throw new ModerationAuthError(503, "Botul Discord nu este conectat.");
  const guild = await client.guilds.fetch({ guild: guildId, force: true });
  try {
    const result = await withSetupJournal(guildId, async (journal, save) => {
      const previous = structuredClone(journal);
      const reconciliation = await reconcileUncertainSetup(guild, { ...body, key } as
        | { key: string; action: "bind"; inventoryFingerprint: string; resourceId: string }
        | { key: string; action: "confirm-absent"; inventoryFingerprint: string }, journal, save);
      const auditDetail = reconciliation.action === "bound"
        ? {
          action: body.action,
          name: reconciliation.resource.name,
          kind: reconciliation.resource.kind,
          resourceId: reconciliation.resource.id,
        }
        : {
          action: body.action,
          name: reconciliation.pending.name,
          kind: reconciliation.pending.kind,
        };
      try {
        await moderationStore.writeAudit({
          guildId,
          actorId: session.userId,
          eventType: reconciliation.action === "bound" ? "server_setup.reconciliation_bound" : "server_setup.reconciliation_absent",
          targetType: "setup_resource",
          targetId: key,
          detail: auditDetail,
        });
      } catch (error) {
        await save(previous);
        throw error;
      }
      return reconciliation;
    });
    res.set("Cache-Control", "no-store").json(result);
  } catch (error) {
    throw new ModerationAuthError(409, error instanceof Error ? error.message : "Reconcilierea nu a putut fi finalizată.");
  }
}));

router.post("/guilds/:guildId/bot-control/provision-channels", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const { categories, permissions } = provisionChannelsSchema.parse(req.body ?? {});
  const session = await sessionAndGuild(req, guildId, "config", true);
  const client = getModerationClient();
  if (!client || !client.isReady()) {
    throw new ModerationAuthError(503, "Botul Discord nu este conectat.");
  }

  const guild = await client.guilds.fetch({ guild: guildId, force: true });
  if (!guild.members.me?.permissions.has("ManageChannels")) {
    throw new ModerationAuthError(403, "Botul are nevoie de permisiunea Manage Channels pentru provisioning.");
  }

  await initGameplayConfig(guildId);
  const loadDailyStats = optionalExport(() => loadDailyStatsEmbedConfig);
  const loadInviteTracking = optionalExport(() => loadInviteTrackingConfig);
  const [channelConfig, ticketConfig, moderationSnapshot, verification, allianceRecruitmentText, dailyStats, inviteTracking] = await Promise.all([
    loadChannelConfig(guildId),
    loadTicketConfig(guildId),
    moderationStore.getConfig(guildId),
    loadVerificationConfig(guildId),
    loadAllianceRecruitmentText(guildId),
    loadDailyStats?.(guildId) ?? Promise.resolve(DEFAULT_DAILY_STATS_EMBED_CONFIG),
    loadInviteTracking?.(guildId) ?? Promise.resolve(DEFAULT_INVITE_TRACKING_CONFIG),
  ]);
  const previousPermissions = await loadProvisioningPermissions(guildId);
  const provisioned = await provisionGuildChannels(guild, {
    channelConfig: channelConfig ?? {},
    ticketConfig: normalizeTicketConfig(ticketConfig),
    moderationConfig: moderationSnapshot.config,
    verification: normalizeVerificationConfig(verification),
    dailyStats: { channelId: dailyStats.channelId },
    categories,
    permissions: permissions as Parameters<typeof provisionGuildChannels>[1]["permissions"],
    previousPermissions,
  });
  let savedDailyStats = dailyStats;
  if (provisioned.dailyStatsChannelId && provisioned.dailyStatsChannelId !== dailyStats.channelId) {
    const saveDailyStats = optionalExport(() => saveDailyStatsEmbedConfig);
    if (!saveDailyStats) {
      throw new ModerationAuthError(503, "Setările raportului zilnic nu pot fi salvate momentan.");
    }
    savedDailyStats = { ...dailyStats, channelId: provisioned.dailyStatsChannelId };
    await saveDailyStats(guildId, savedDailyStats);
  }
  const savedPermissions = {
    ...previousPermissions,
    ...(permissions ?? {}),
  };
  if (permissions) await saveProvisioningPermissions(guildId, savedPermissions);

  await saveChannelConfig(guildId, provisioned.channelConfig);
  await saveTicketConfig(guildId, provisioned.ticketConfig);
  await saveVerificationConfig(guildId, provisioned.verification);
  if (JSON.stringify(provisioned.moderationConfig) !== JSON.stringify(moderationSnapshot.config)) {
    await moderationStore.putConfig(guildId, provisioned.moderationConfig, session.userId, moderationSnapshot.version);
  }
  await initChannelConfig(guildId);
  setTicketConfig(guildId, provisioned.ticketConfig);

  let savedVerification = provisioned.verification;
  let verificationPanel: "not_requested" | "disabled" | "needs_role" | "published" | "failed" | "published_not_saved" = "not_requested";
  if (!categories || categories.includes("verification")) {
    if (!savedVerification.enabled) verificationPanel = "disabled";
    else if (!savedVerification.roleId) verificationPanel = "needs_role";
    else {
      try {
        savedVerification = await publishVerificationPanel(client, guildId, savedVerification);
        verificationPanel = "published";
      } catch (error) {
        if (error instanceof VerificationPanelPersistenceError) {
          savedVerification = error.publishedConfig;
          verificationPanel = "published_not_saved";
        } else {
          logger.warn({ error, guildId }, "Verification panel could not be published after channel provisioning");
          verificationPanel = "failed";
        }
      }
    }
  }

  res.status(verificationPanel === "failed" || verificationPanel === "published_not_saved" ? 207 : 200).json({
    channels: provisioned.channelConfig,
    allianceRecruitmentText: allianceRecruitmentText ?? "",
    oracle: normalizeOracleSettings(await loadOracleSettings(guildId)),
    tickets: provisioned.ticketConfig,
    gameplayConfig: getGameplayConfig(guildId),
    verification: savedVerification,
    provisioningPermissions: savedPermissions,
    dailyStats: savedDailyStats,
    inviteTracking,
    discordLive: true,
    provisioning: {
      created: provisioned.created,
      reused: provisioned.reused,
      verificationPanel,
    },
  });
}));

router.post("/guilds/:guildId/bot-control/verification-panel", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config", true);
  const verification = normalizeVerificationConfig(parse(verificationConfigSchema, req.body));
  if (!verification.enabled) {
    throw new ModerationAuthError(400, "Activează verificarea înainte de a publica panoul.");
  }
  if (!verification.channelId || !verification.roleId) {
    throw new ModerationAuthError(400, "Configurează canalul și rolul pentru verificare.");
  }
  await validateVerificationExtraRoles(
    guildId,
    verification.extraRoleIds ?? [],
    normalizeVerificationConfig(await loadVerificationConfig(guildId)).extraRoleIds ?? [],
  );
  const client = getModerationClient();
  if (!client?.isReady()) {
    throw new ModerationAuthError(503, "Discord botul nu este conectat pentru publicarea panoului.");
  }

  try {
    const savedVerification = await publishVerificationPanel(client, guildId, verification, true);
    res.status(200).json({ verification: savedVerification });
  } catch (error) {
    if (error instanceof VerificationPanelPersistenceError) {
      res.status(207).json({
        partialApply: true,
        verificationPanelPublished: true,
        verification: error.publishedConfig,
        message: "Panoul Discord a fost publicat, dar setările de verificare nu au putut fi salvate.",
      });
      return;
    }
    throw error;
  }
}));

router.put("/guilds/:guildId/bot-control", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config", true);
  const value = parse(botControlSchema, req.body);
  const inviteTracking = value.inviteTracking ?? DEFAULT_INVITE_TRACKING_CONFIG;
  const dailyStats = value.dailyStats ?? DEFAULT_DAILY_STATS_EMBED_CONFIG;
  const loadDailyStats = optionalExport(() => loadDailyStatsEmbedConfig);
  const currentDailyStats = await loadDailyStats?.(guildId) ?? DEFAULT_DAILY_STATS_EMBED_CONFIG;
  const client = getModerationClient();
  const inviteGuild = await validateInviteTrackingTargets(guildId, inviteTracking);
  // An invalid legacy destination must not block unrelated full-form saves.
  // Continue validating whenever the user selects, changes, or clears it.
  if (dailyStats.channelId !== currentDailyStats.channelId) {
    await validateDailyStatsChannelTarget(guildId, dailyStats.channelId);
  }
  if (value.activeTop?.channelId && value.activeTop.channelId !== (await activeTopForResponse(guildId))?.channelId) {
    await validateDailyStatsChannelTarget(guildId, value.activeTop.channelId, "topul membrilor activi");
  }
  const tickets = normalizeTicketConfig(value.tickets);
  const knownAcceptRoles = normalizeTicketConfig(await loadTicketConfig(guildId)).staffAcceptRoleIds;
  // O pagină mai veche nu trimite rolurile: rămân cele salvate.
  if (!value.tickets?.staffAcceptRoleIds) tickets.staffAcceptRoleIds = knownAcceptRoles;
  await validateAcceptRoles(guildId, tickets.staffAcceptRoleIds.filter((id) => !knownAcceptRoles.includes(id)));
  const channels: ChannelConfig = Object.fromEntries(
    Object.entries(value.channels).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  ) as ChannelConfig;
  await validateBotControlChannelTargets(guildId, channels);
  await validateMemberMessagesChannelTarget(guildId, value.gameplayConfig);
  if (value.oracle?.prophecy.daily.channelId) {
    const previousDaily = normalizeOracleSettings(await loadOracleSettings(guildId)).prophecy.daily;
    if (previousDaily.channelId !== value.oracle.prophecy.daily.channelId && client?.isReady()) {
      const guild = client.guilds.cache?.get(guildId) ?? await client.guilds.fetch({ guild: guildId, force: true }).catch(() => null);
      const channel = guild ? await guild.channels.fetch(value.oracle.prophecy.daily.channelId).catch(() => null) : null;
      if (!channel?.isTextBased() || !("send" in channel)) {
        throw new ModerationAuthError(400, "Canalul profeției zilei nu este un canal text din acest server.");
      }
    }
  }
  const verification = normalizeVerificationConfig(value.verification);
  const verificationRequested = Object.prototype.hasOwnProperty.call(req.body ?? {}, "verification");
  if (verificationRequested) {
    await validateVerificationExtraRoles(
      guildId,
      verification.extraRoleIds ?? [],
      normalizeVerificationConfig(await loadVerificationConfig(guildId)).extraRoleIds ?? [],
    );
  }
  let savedVerification = verification;
  let savedSupportTickets: ReturnType<typeof normalizeSupportTicketsConfig> | null = null;
  let savedActiveTop: ReturnType<typeof normalizeActiveTopConfig> | null = null;
  let verificationPanelPublished = false;
  let anyWriteSucceeded = false;
  if (verification.enabled && verificationRequested) {
    if (!client?.isReady()) throw new ModerationAuthError(503, "Discord botul nu este conectat pentru publicarea panoului.");
    // Publish before mutating the rest of the settings. A Discord failure must
    // not leave the caller with a failed response after unrelated settings save.
    try {
      savedVerification = await publishVerificationPanel(client, guildId, verification);
      verificationPanelPublished = true;
      anyWriteSucceeded = true;
    } catch (error) {
      if (error instanceof VerificationPanelPersistenceError) {
        res.status(207).json({
          partialApply: true,
          verificationPanelPublished: true,
          verification: error.publishedConfig,
          message: "Panoul Discord a fost publicat, dar setările de verificare nu au putut fi salvate.",
        });
        return;
      }
      throw error;
    }
  }

  let gameplayConfig = value.gameplayConfig;
  let savedOracle: ReturnType<typeof normalizeOracleSettings> | null = null;
  try {
  await saveChannelConfig(guildId, channels);
  anyWriteSucceeded = true;
  await saveProvisioningPermissions(guildId, value.provisioningPermissions);
  anyWriteSucceeded = true;
  await saveAllianceRecruitmentText(guildId, value.allianceRecruitmentText);
  anyWriteSucceeded = true;
  const saveDailyStats = optionalExport(() => saveDailyStatsEmbedConfig);
  if (saveDailyStats) {
    await saveDailyStats(guildId, dailyStats);
    anyWriteSucceeded = true;
  }
  if (value.supportTickets) {
    // The panel's message id is the bot's to keep: a page never moves it.
    const current = await supportTicketsForResponse(guildId);
    savedSupportTickets = await saveSupportTickets(guildId, {
      ...value.supportTickets,
      rating: { ...(current?.rating ?? {}), ...value.supportTickets.rating },
      panelMessageId: current?.panelMessageId ?? value.supportTickets.panelMessageId,
      extraPanels: current?.extraPanels ?? [],
    });
    anyWriteSucceeded = true;
  }
  if (value.activeTop) {
    savedActiveTop = await saveActiveTopConfig(guildId, value.activeTop);
    anyWriteSucceeded = true;
  }
  const saveInviteTracking = optionalExport(() => saveInviteTrackingConfig);
  if (saveInviteTracking) {
    await saveInviteTracking(guildId, inviteTracking);
    anyWriteSucceeded = true;
  }
  await saveTicketConfig(guildId, tickets);
  anyWriteSucceeded = true;
  if (value.oracle) {
    const previousOracle = normalizeOracleSettings(await loadOracleSettings(guildId));
    savedOracle = await setOracleSettings(guildId, value.oracle);
    anyWriteSucceeded = true;
    if (previousOracle.enabled !== savedOracle.enabled) {
      // Same effect as /stopai and /startai: answers, proactive posts and the council.
      if (savedOracle.enabled) {
        resumeOracle(guildId);
        const councilChannelId = getChannel("council", guildId);
        if (client?.isReady() && councilChannelId) startOracleCouncilScheduler(client, guildId, councilChannelId);
      } else {
        stopOracle(guildId);
        stopOracleCouncilScheduler(guildId);
      }
    }
  }
  await initGameplayConfig(guildId);
  const previousGameplayConfig = getGameplayConfig(guildId);
  // Pause/resume is controlled by the Dashboard endpoint. The bot-control
  // page edits timers and gameplay values, but must not silently re-pause a
  // guild when it submits a stale draft.
  gameplayConfig = await saveGuildGameplayConfig(guildId, {
    ...value.gameplayConfig,
    paused: previousGameplayConfig.paused,
  });
  anyWriteSucceeded = true;
  const saveVerification = optionalExport(() => saveVerificationConfig);
  if (saveVerification && verificationRequested && !verification.enabled) {
    await saveVerification(guildId, verification);
    anyWriteSucceeded = true;
  }
  await initChannelConfig(guildId);
  setTicketConfig(guildId, tickets);
  const ticketGuild = client?.isReady() ? client.guilds.cache?.get(guildId) : null;
  if (ticketGuild) {
    void import("../bot/ticket-ui").then(({ refreshTicketLobbies }) => refreshTicketLobbies(ticketGuild))
      .catch((error) => logger.warn({ error, guildId }, "Ticket lobbies were not refreshed"));
  }
  if (client?.isReady() && inviteGuild) {
    await applyInviteTrackingConfig(client, inviteGuild, inviteTracking);
  }
  } catch (error) {
    if (!anyWriteSucceeded) throw error;
    res.status(207).json({
      partialApply: true,
      verificationPanelPublished,
      ...(verificationPanelPublished ? { verification: savedVerification } : {}),
      message: "Cererea a fost aplicată doar parțial. Unele setări sau efecte din Discord nu au putut fi finalizate; verifică starea după reîncărcare.",
    });
    return;
  }

  res.status(200).json({
    channels,
    allianceRecruitmentText: value.allianceRecruitmentText,
    oracle: savedOracle ?? normalizeOracleSettings(await loadOracleSettings(guildId)),
    tickets,
    gameplayConfig,
    verification: savedVerification,
    dailyStats,
    supportTickets: savedSupportTickets ?? await supportTicketsForResponse(guildId),
    activeTop: savedActiveTop ?? await activeTopForResponse(guildId),
    inviteTracking,
    provisioningPermissions: value.provisioningPermissions,
    discordLive: Boolean(client?.isReady()),
  });
}));

router.get("/guilds/:guildId/invite-stats", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config");
  const range = parse(z.enum(["7", "30", "90", "all"]), typeof req.query.range === "string" ? req.query.range : "7");
  const stats = await getInviteStats(guildId, range);
  res.set("Cache-Control", "no-store").json(stats);
}));

/** Ghidul postat pe Discord urmează drepturile; dacă nu iese, rămâne cel vechi și se poate actualiza din pagina lui. */
function refreshGuide(guildId: string): void {
  const guild = getModerationClient()?.guilds.cache?.get(guildId);
  if (!guild) return;
  void Promise.all([import("../bot/kept-panels"), moderationStore.getConfig(guildId)])
    .then(([{ refreshStaffGuide }, { config }]) => refreshStaffGuide(guild, config))
    .catch((error: unknown) => logger.warn({ error, guildId }, "Staff guide could not follow the new permissions"));
}

const keptKind = z.enum(["voice-panel", "staff-guide"]);
/** Panoul „Creează voice” și ghidul staff-ului: unde sunt postate și, la ghid, gradele cu comenzile lor. */
router.get("/guilds/:guildId/kept-panels/:kind", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId), kind = parse(keptKind, req.params.kind);
  await sessionAndGuild(req, guildId, "config");
  const [{ guideRanks, loadKept }, { staffBoard }, { config }] = await Promise.all([import("../bot/kept-panels"), import("../bot/staff-board"), moderationStore.getConfig(guildId)]);
  const place = await loadKept(guildId, kind);
  res.set("Cache-Control", "no-store").json({
    url: place ? `https://discord.com/channels/${guildId}/${place.channelId}/${place.messageId}` : null, channelId: place?.channelId ?? null,
    ...(kind === "staff-guide" ? { ranks: guideRanks(await staffBoard.getConfig(guildId), config), disabled: config.manualTools.enabled ? config.manualTools.disabledCommands : null } : {}),
  });
}));
router.post("/guilds/:guildId/kept-panels/:kind/publish", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId), kind = parse(keptKind, req.params.kind);
  const session = await sessionAndGuild(req, guildId, "config", true);
  const { guild } = postedGuild(guildId);
  const [{ KeptPanelError, publishKept }, { config }] = await Promise.all([import("../bot/kept-panels"), moderationStore.getConfig(guildId)]);
  const result = await publishKept(guild, kind, config).catch((error: unknown) => {
    if (error instanceof KeptPanelError) throw new ModerationAuthError(error.status, error.message);
    throw error;
  });
  await moderationStore.writeAudit({
    guildId, actorId: session.userId, eventType: `${kind.replace("-", "_")}.published`, targetType: "guild", targetId: guildId, detail: { edited: result.edited },
  }).catch(() => undefined);
  res.set("Cache-Control", "no-store").json(result);
}));

/** Canalele jocurilor rămân doar cu butonul (sau se deschid la loc), după setările salvate. */
router.post("/guilds/:guildId/game-channels/tidy", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const session = await sessionAndGuild(req, guildId, "config", true);
  const { guild } = postedGuild(guildId);
  const [{ tidyGameChannels }, { config }] = await Promise.all([import("../bot/chat-games"), moderationStore.getConfig(guildId)]);
  const result = await tidyGameChannels(guild, config);
  await moderationStore.writeAudit({ guildId, actorId: session.userId, eventType: "game_channels.tidied", targetType: "guild", targetId: guildId, detail: result }).catch(() => undefined);
  res.set("Cache-Control", "no-store").json(result);
}));

router.get("/guilds/:guildId/voice-rooms", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config");
  const { openRooms } = await import("../bot/voice-rooms");
  const guild = getModerationClient()?.guilds.cache?.get(guildId);
  res.set("Cache-Control", "no-store").json({ rooms: guild ? openRooms(guild) : [] });
}));

router.get("/guilds/:guildId/invite-sources", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config");
  const range = parse(z.enum(["7", "30", "90", "all"]), typeof req.query.range === "string" ? req.query.range : "30");
  const { getInviteSources, partnerServerNames, recentInvitePeople, reconcileLeavers } = await import("../bot/invite-sources");
  const { getTicketConfig } = await import("../bot/ticket-config");
  const guild = getModerationClient()?.guilds.cache?.get(guildId);
  if (guild) await reconcileLeavers(guild).catch(() => undefined);
  res.set("Cache-Control", "no-store").json({
    ...(await getInviteSources(guildId, range)),
    people: await recentInvitePeople(guildId),
    hiddenPartners: await import("../bot/partner-top").then(({ hiddenPartners }) => hiddenPartners(guildId)),
    // Tichetele de alianță țin doar de serverul care le publică.
    partners: getTicketConfig(guildId).allianceOwnerGuildId === guildId ? await partnerServerNames().catch(() => []) : [],
  });
}));

const inviteLabel = z.string().trim().max(60);
router.put("/guilds/:guildId/invite-sources/:code", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const code = parse(z.string().regex(/^[A-Za-z0-9-]{2,100}$/), req.params.code);
  const { label, partner } = parse(z.object({ label: inviteLabel, partner: z.boolean() }).strict(), req.body);
  await sessionAndGuild(req, guildId, "config", true);
  const { labelInvite } = await import("../bot/invite-sources");
  if (!(await labelInvite(guildId, code, label, partner))) throw new ModerationAuthError(404, "Linkul nu mai există în listă. Apasă „Sincronizează”.");
  res.set("Cache-Control", "no-store").json({ ok: true });
}));

router.post("/guilds/:guildId/invite-sources", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const body = parse(z.object({ label: inviteLabel.min(1), channelId: snowflake, partner: z.boolean() }).strict(), req.body);
  await sessionAndGuild(req, guildId, "config", true);
  const guild = await staffGuild(guildId);
  if (!guild.channels.cache.has(body.channelId)) throw new ModerationAuthError(404, "Canalul ales nu e pe acest server.");
  const { createNamedInvite } = await import("../bot/invite-sources");
  try {
    res.status(201).set("Cache-Control", "no-store").json(await createNamedInvite(guild, body.channelId, body.label, body.partner));
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? Number(error.code) : null;
    if (code === 50013 || code === 50001) throw new ModerationAuthError(403, "Botul are nevoie de permisiunea „Creează invitație” pe canalul ales.");
    if (code === 30016) throw new ModerationAuthError(409, "Serverul a ajuns la numărul maxim de linkuri. Șterge din cele vechi în Discord.");
    throw error;
  }
}));

/** Ascunde sau arată un partener pe pagina publică a serverului. */
router.put("/guilds/:guildId/partner-visibility", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const body = parse(z.object({ name: inviteLabel.min(1), hidden: z.boolean() }).strict(), req.body);
  await sessionAndGuild(req, guildId, "config", true);
  const { setPartnerHidden } = await import("../bot/partner-top");
  res.set("Cache-Control", "no-store").json({ hiddenPartners: await setPartnerHidden(guildId, body.name, body.hidden) });
}));

/** Trimite acum topul partenerilor pe canalul salvat. */
router.post("/guilds/:guildId/partner-top", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config", true);
  const guild = await staffGuild(guildId);
  const { partnerReportChannelId } = await loadInviteTrackingConfig(guildId);
  if (!partnerReportChannelId) throw new ModerationAuthError(409, "Alege canalul topului și salvează întâi.");
  const { sendPartnerTopNow } = await import("../bot/partner-top");
  let messageId: string | null;
  try {
    messageId = await sendPartnerTopNow(guild, partnerReportChannelId);
  } catch (error) {
    req.log?.warn({ error, guildId }, "Partner top could not be sent");
    throw new ModerationAuthError(502, "Discord n-a primit topul. Verifică dacă botul poate scrie pe canalul ales.");
  }
  if (!messageId) throw new ModerationAuthError(409, "Niciun partener n-a adus membri în ultimele 30 de zile, deci nu e ce posta.");
  res.set("Cache-Control", "no-store").json({ messageId });
}));

router.post("/guilds/:guildId/invite-stats/sync", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config", true);
  const client = getModerationClient();
  if (!client?.isReady()) throw new ModerationAuthError(503, "Botul Discord nu este conectat.");
  const guild = client.guilds.cache?.get(guildId) ?? await client.guilds.fetch({ guild: guildId, force: true })
    .catch(() => { throw new ModerationAuthError(503, "Serverul Discord nu este disponibil."); });
  const botMember = guild.members.me ?? await guild.members.fetchMe().catch(() => null);
  if (!botMember?.permissions.has(PermissionFlagsBits.ManageGuild)) {
    throw new ModerationAuthError(403, "Botul are nevoie de permisiunea Manage Server pentru a citi invitațiile.");
  }
  let sync: { activeInvites: number; syncedAt: string };
  try {
    sync = await syncGuildInviteSnapshot(guild);
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? Number(error.code) : null;
    if (code === 50013 || code === 50001) {
      throw new ModerationAuthError(403, "Botul nu are permisiunea Manage Server pentru a citi invitațiile.");
    }
    throw error;
  }
  res.set("Cache-Control", "no-store").json({ ...sync, stats: await getInviteStats(guildId, "7") });
}));

router.get("/guilds/:guildId/verification/invite", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config");
  const client = getModerationClient();
  const inviteUrl = getDiscordBotInviteUrl(guildId);
  res.json({
    inviteUrl,
    installed: client ? Boolean(await client.guilds.fetch({ guild: guildId, force: true }).catch(() => null)) : false,
  });
}));

router.get("/public/server-profile", asyncRoute(async (_req, res) => {
  const client = getModerationClient();
  const inviteUrl = PUBLIC_DISCORD_INVITE;
  const inviteCode = inviteUrl.split("/").filter(Boolean).pop()?.split("?")[0] ?? "";
  let name = "Regatul Cenușii";
  let iconUrl: string | null = null;
  let guildId: string | null = GUILD_ID;

  if (client && inviteCode) {
    const invite = await client.fetchInvite(inviteCode).catch(() => null);
    if (invite?.guild) {
      name = invite.guild.name;
      iconUrl = invite.guild.iconURL({ size: 128 });
      guildId = invite.guild.id;
    }
  }

  res.set("Cache-Control", "no-store").json({ name, iconUrl, inviteUrl, guildId });
}));

router.get("/verification/:guildId/config", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const config = normalizeVerificationConfig(await loadVerificationConfig(guildId));
  const client = getModerationClient();
  let guildName: string | null = null;
  if (client) {
    guildName = (await client.guilds.fetch({ guild: guildId, force: true }).catch(() => null))?.name ?? null;
  }
  res.set("Cache-Control", "no-store").json({
    guildId,
    guildName,
    enabled: config.enabled,
    title: config.title,
    message: config.message,
    buttonLabel: config.buttonLabel,
    buttonEmoji: config.buttonEmoji,
    successMessage: config.successMessage,
    alreadyVerifiedMessage: config.alreadyVerifiedMessage,
    page: config.page,
    websiteUrl: getVerificationWebsiteUrl(guildId),
  });
}));

router.get("/guilds/:guildId/verification/members", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config");
  const client = getModerationClient();
  if (!client || !client.isReady()) {
    throw new ModerationAuthError(503, "Discord botul nu este disponibil pentru încărcarea membrilor verificați.");
  }

  const config = normalizeVerificationConfig(await loadVerificationConfig(guildId));
  const guild = await client.guilds.fetch({ guild: guildId, force: true });
  let role = null;
  if (config.roleId) {
    try {
      role = await guild.roles.fetch(config.roleId);
    } catch (error) {
      logger.warn({ error, guildId, roleId: config.roleId }, "Verification role could not be fetched");
      throw new ModerationAuthError(400, "Rolul de verificare configurat nu mai există pe acest server. Alege un rol valid și salvează din nou.");
    }
  }
  if (!role) {
    res.set("Cache-Control", "no-store").json({
      guildId,
      roleId: config.roleId,
      roleName: null,
      total: 0,
      verifiedTotal: 0,
      unverifiedTotal: 0,
      members: [],
    });
    return;
  }

  type DiscordRestGuildMember = {
    nick?: string | null;
    roles?: unknown;
    joined_at?: string | null;
    user?: {
      id?: string;
      username?: string;
      global_name?: string | null;
      avatar?: string | null;
      bot?: boolean;
    };
  };

  const members: DiscordRestGuildMember[] = [];
  let memberListComplete = false;
  try {
    let after: string | undefined;
    for (let page = 0; page < 100; page += 1) {
      const query = new URLSearchParams({ limit: "1000" });
      if (after) query.set("after", after);
      const pageMembers = await client.rest.get(
        Routes.guildMembers(guildId),
        { query },
      ) as DiscordRestGuildMember[];
      if (!Array.isArray(pageMembers)) throw new Error("Discord returned an invalid member page");
      members.push(...pageMembers);
      if (pageMembers.length < 1000) {
        memberListComplete = true;
        break;
      }
      const nextAfter = pageMembers.at(-1)?.user?.id;
      if (!nextAfter || nextAfter === after) throw new Error("Discord member pagination did not advance");
      if (page === 99) throw new Error("Guild exceeds the safe member-list scan limit");
      after = nextAfter;
    }
    if (!memberListComplete) throw new Error("Discord member list was truncated");
  } catch (error) {
    logger.warn({ error, guildId }, "Verified members could not be fetched from Discord");
    throw new ModerationAuthError(503, "Discord nu a permis încărcarea membrilor verificați. Verifică permisiunile botului și încearcă din nou.");
  }
  const guildMembers = [...members.values()]
    .filter((member) => member.user?.id && !member.user.bot)
    .map((member) => ({
      id: member.user!.id!,
      username: member.user!.username ?? member.user!.id!,
      displayName: member.nick?.trim() || member.user!.global_name?.trim() || member.user!.username || member.user!.id!,
      avatarUrl: member.user!.avatar
        ? `https://cdn.discordapp.com/avatars/${member.user!.id}/${member.user!.avatar}.${member.user!.avatar.startsWith("a_") ? "gif" : "png"}?size=64`
        : "https://cdn.discordapp.com/embed/avatars/0.png",
      joinedAt: member.joined_at ?? null,
      verified: Array.isArray(member.roles) && member.roles.includes(role.id),
      roleIds: Array.isArray(member.roles) ? member.roles.filter((id): id is string => typeof id === "string") : [],
    }))
    .sort((left, right) => left.displayName.localeCompare(right.displayName, "ro", { sensitivity: "base" }));
  const verifiedTotal = guildMembers.filter((member) => member.verified).length;

  res.set("Cache-Control", "no-store").json(GetVerificationMembersResponse.parse({
    guildId,
    roleId: role.id,
    roleName: role.name,
    total: guildMembers.length,
    verifiedTotal,
    unverifiedTotal: guildMembers.length - verifiedTotal,
    members: guildMembers,
  }));
}));

const manualVerificationSchema = z.object({
  userIds: z.array(snowflake).min(1).max(MAX_MANUAL_VERIFICATION_MEMBERS),
  roleIds: z.array(snowflake).max(MAX_VERIFICATION_EXTRA_ROLES).default([]),
}).strict();

/**
 * Manual verification of several members at once: each receives the
 * verification role and the chosen extra roles that are missing. Members who
 * are already verified only receive the missing roles.
 */
router.post("/guilds/:guildId/verification/members/verify", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config", true);
  const { userIds, roleIds } = parse(manualVerificationSchema, req.body);
  const client = getModerationClient();
  if (!client?.isReady()) {
    throw new ModerationAuthError(503, "Botul Discord nu este disponibil pentru verificarea membrilor.");
  }

  let outcome: Awaited<ReturnType<typeof grantVerificationRoles>>;
  try {
    outcome = await grantVerificationRoles(client, guildId, userIds, roleIds);
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? Number(error.code) : null;
    if (code === 50013 || code === 50001) {
      throw new ModerationAuthError(503, "Botului îi lipsește permisiunea de a acorda rolurile de verificare.");
    }
    if (error instanceof Error && /nu mai există|nu este configurată|trebuie să fie sub|Manage Roles/i.test(error.message)) {
      throw new ModerationAuthError(400, error.message);
    }
    logger.warn({ error, guildId }, "Manual member verification failed");
    throw new ModerationAuthError(503, "Discord nu a putut finaliza verificarea membrilor.");
  }

  for (const result of outcome.results) {
    if (result.result !== "verified") continue;
    try {
      await completeRecruitmentReferral(client, guildId, result.userId);
    } catch (error) {
      logger.warn({ error, guildId }, "Manually verified referral reward could not be completed");
    }
  }
  const count = (kind: (typeof outcome.results)[number]["result"]) => outcome.results.filter((result) => result.result === kind).length;
  res.set("Cache-Control", "no-store").json({
    roleId: outcome.roleId,
    results: outcome.results,
    unavailableRoles: outcome.unavailable,
    verified: count("verified"),
    updated: count("updated"),
    unchanged: count("unchanged"),
    failed: count("failed"),
  });
}));

router.post("/guilds/:guildId/verification/members/:userId/verify", asyncRoute(async (req, res) => {
  const { guildId, userId } = ManuallyVerifyGuildMemberParams.parse({
    guildId: req.params.guildId,
    userId: req.params.userId,
  });
  await sessionAndGuild(req, guildId, "config", true);
  const client = getModerationClient();
  if (!client?.isReady()) {
    throw new ModerationAuthError(503, "Botul Discord nu este disponibil pentru verificarea membrului.");
  }

  let result: "verified" | "already_verified";
  try {
    result = await verifyMember(client, guildId, userId);
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? Number(error.code) : null;
    if (code === 50013 || code === 50001) {
      throw new ModerationAuthError(503, "Botului îi lipsește permisiunea de a acorda rolul de verificare.");
    }
    if (code === 10007 || (error instanceof Error && /nu mai există|nu este configurată|trebuie să fie sub/i.test(error.message))) {
      throw new ModerationAuthError(400, "Membrul sau rolul de verificare nu mai este disponibil.");
    }
    logger.warn({ error, guildId }, "Moderator member verification failed");
    throw new ModerationAuthError(503, "Discord nu a putut finaliza verificarea membrului.");
  }

  const guild = client.guilds.cache.get(guildId)
    ?? await client.guilds.fetch({ guild: guildId, force: true });
  const member = await guild.members.fetch(userId);
  try {
    await completeRecruitmentReferral(client, guildId, userId);
  } catch (error) {
    logger.warn({ error, guildId }, "Manually verified referral reward could not be completed");
  }

  res.set("Cache-Control", "no-store").json(ManuallyVerifyGuildMemberResponse.parse({
    userId,
    displayName: member.displayName,
    result,
  }));
}));

router.get("/verification/status", asyncRoute(async (req, res) => {
  const cookie = req.headers.cookie?.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${verificationCookieName()}=`));
  const rawToken = cookie?.slice(verificationCookieName().length + 1);
  const identity = parseVerificationIdentityToken(rawToken);
  const { guildId: requestedGuildId } = GetVerificationStatusQueryParams.parse({ guildId: req.query.guildId });
  if (!identity || (requestedGuildId && requestedGuildId !== identity.guildId)) {
    res.set("Cache-Control", "no-store").json(GetVerificationStatusResponse.parse({ verified: false }));
    return;
  }
  const client = getModerationClient();
  if (!client) {
    res.set("Cache-Control", "no-store").json(GetVerificationStatusResponse.parse({ verified: false, reason: "bot_offline" }));
    return;
  }
  const snapshot = await fetchBotGuildSnapshot(identity.guildId, identity.userId);
  const config = normalizeVerificationConfig(await loadVerificationConfig(identity.guildId));
  res.set("Cache-Control", "no-store").json(GetVerificationStatusResponse.parse({
    verified: Boolean(snapshot && config.enabled && config.roleId && snapshot.member.roleIds.includes(config.roleId)),
    guildId: identity.guildId,
  }));
}));

router.get("/verification/recruitment", asyncRoute(async (req, res) => {
  const { guildId } = GetRecruitmentDashboardQueryParams.parse({ guildId: req.query.guildId });
  const tracking = await loadInviteTrackingConfig(guildId);
  const recruitmentEnabled = tracking.recruitment.enabled;
  const client = getModerationClient();
  let guildName: string | null = null;
  let viewer: Awaited<ReturnType<typeof getRecruitmentDashboardData>>["viewer"] | null = null;
  let leaderboard: Awaited<ReturnType<typeof getRecruitmentDashboardData>>["leaderboard"] = [];

  if (client?.isReady()) {
    const guild = client.guilds.cache.get(guildId)
      ?? await client.guilds.fetch({ guild: guildId, force: true }).catch(() => null);
    guildName = guild?.name ?? null;
  }

  if (recruitmentEnabled) {
    const dashboard = await getRecruitmentDashboardData(guildId, "", "");
    leaderboard = dashboard.leaderboard;

    const cookie = req.headers.cookie?.split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${verificationCookieName()}=`));
    const identity = parseVerificationIdentityToken(cookie?.slice(verificationCookieName().length + 1));
    if (identity && identity.guildId === guildId && client?.isReady()) {
      const verification = normalizeVerificationConfig(await loadVerificationConfig(guildId));
      const guild = client.guilds.cache.get(guildId)
        ?? await client.guilds.fetch({ guild: guildId, force: true }).catch(() => null);
      const member = guild
        ? await guild.members.fetch(identity.userId).catch(() => null)
        : null;
      if (member && verification.enabled && verification.roleId && member.roles.cache.has(verification.roleId)) {
        const privateDashboard = await getRecruitmentDashboardData(guildId, identity.userId, member.displayName);
        viewer = privateDashboard.viewer;
        leaderboard = privateDashboard.leaderboard;
      }
    }
  }

  res.set("Cache-Control", "no-store").json(GetRecruitmentDashboardResponse.parse({
    guildId,
    guildName,
    enabled: recruitmentEnabled,
    viewer,
    leaderboard,
  }));
}));

router.post("/verification/complete", asyncRoute(async (req, res) => {
  const parsed = CompleteWebsiteVerificationBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Linkul de verificare nu este valid." });
    return;
  }
  if (!parsed.data.sliderCompleted) {
    res.status(400).json({ error: "Finalizează provocarea cu flacăra pentru a continua." });
    return;
  }

  const client = getModerationClient();
  if (!client?.isReady()) {
    res.status(503).json({ error: "Botul Discord nu este disponibil momentan." });
    return;
  }
  const ticket = await consumeVerificationLinkToken(parsed.data.ticket);
  if (!ticket) {
    res.status(400).json({ error: "Linkul este expirat sau a fost deja folosit. Solicită unul nou din Discord." });
    return;
  }

  const config = normalizeVerificationConfig(await loadVerificationConfig(ticket.guildId));
  if (!config.enabled || !config.roleId) {
    res.status(400).json({ error: "Verificarea nu este configurată pentru acest server." });
    return;
  }

  let result: "verified" | "already_verified";
  try {
    result = await verifyMember(client, ticket.guildId, ticket.userId);
  } catch (error) {
    try {
      await restoreVerificationLinkToken(parsed.data.ticket);
    } catch (restoreError) {
      logger.warn({ error: restoreError, guildId: ticket.guildId }, "Failed verification link could not be reopened for retry");
    }
    if (error instanceof VerificationRoleConfirmationError) {
      logger.warn({
        guildId: ticket.guildId,
        missingRoleIds: error.missingRoleIds,
      }, "Discord did not confirm all verification roles");
      res.status(503).json({
        error: "Discord nu a confirmat toate rolurile. Verificarea nu a fost finalizată; încearcă din nou. Dacă linkul a expirat, cere unul nou din Discord.",
      });
      return;
    }
    const code = error && typeof error === "object" && "code" in error ? Number(error.code) : null;
    if (code === 50013 || code === 50001) {
      res.status(503).json({ error: "Botului îi lipsește permisiunea necesară pentru a acorda rolul." });
      return;
    }
    if (code === 10007 || (error instanceof Error && /nu mai există|nu este configurată|trebuie să fie sub/i.test(error.message))) {
      res.status(400).json({ error: "Membrul sau rolul de verificare nu mai este disponibil." });
      return;
    }
    logger.warn({ error, guildId: ticket.guildId }, "Website member verification failed");
    res.status(503).json({ error: "Discord nu a putut finaliza verificarea. Solicită un link nou și încearcă din nou." });
    return;
  }

  res.cookie(verificationCookieName(), createVerificationIdentityToken(ticket.guildId, ticket.userId), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 30 * 24 * 60 * 60 * 1_000,
  });
  try {
    await completeRecruitmentReferral(client, ticket.guildId, ticket.userId);
  } catch (error) {
    logger.warn({ error, guildId: ticket.guildId }, "Verified referral reward will be retried when the member opens recruitment stats");
  }

  res.cookie(verificationCookieName(), createVerificationIdentityToken(ticket.guildId, ticket.userId), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 30 * 24 * 60 * 60 * 1_000,
  });

  res.set("Cache-Control", "no-store").json(CompleteWebsiteVerificationResponse.parse({
    verified: true,
    result,
    guildId: ticket.guildId,
  }));
}));

router.get("/guilds/:guildId/metadata", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "operations");
  const client = getModerationClient();
  if (!client) throw new ModerationAuthError(503, "Discord moderation client is not available");
  const guild = await client.guilds.fetch({ guild: guildId, force: true });
  const [roles, channels, emojis] = await Promise.all([guild.roles.fetch(), guild.channels.fetch(), guild.emojis.fetch()]);
  res.json({
    guild: { id: guild.id, name: guild.name, ownerId: guild.ownerId },
    roles: [...roles.values()].filter(Boolean).map((role) => ({
      id: role.id, name: role.name, position: role.position, managed: role.managed,
      color: role.color ? role.hexColor : null,
      // The bot can give the role: it has Manage Roles and the role is below its own.
      assignable: role.id !== guild.id && !role.managed &&
        Boolean(guild.members.me?.permissions.has(PermissionFlagsBits.ManageRoles)) &&
        role.position < (guild.members.me?.roles.highest.position ?? 0),
      // The role carries staff powers, so verification never hands it out.
      elevated: Boolean(role.permissions?.any(VERIFICATION_ELEVATED_PERMISSIONS, false)),
      activityRewardAssignable: role.id !== guild.id && isSafeActivityRewardRole(role) &&
        Boolean(guild.members.me?.permissions.has(PermissionFlagsBits.ManageRoles)) &&
        role.position < (guild.members.me?.roles.highest.position ?? 0),
    })),
    channels: [...channels.values()]
      .filter((channel): channel is NonNullable<typeof channel> => channel !== null)
      .map((channel) => ({ id: channel.id, name: channel.name, type: channel.type, parentId: channel.parentId, ...("topic" in channel && isTicketLobbyTopic(channel.topic) ? { ticketLobby: true } : {}) })),
    emojis: [...emojis.values()].map(emojiPayload),
    botCapabilities: {
      online: client.isReady(),
      messageContent: client.options.intents.has(GatewayIntentBits.MessageContent),
      guildMembers: client.options.intents.has(GatewayIntentBits.GuildMembers),
      canManageGuild: guild.members.me?.permissions.has("ManageGuild") ?? false,
      canModerateMembers: guild.members.me?.permissions.has("ModerateMembers") ?? false,
      canManageMessages: guild.members.me?.permissions.has("ManageMessages") ?? false,
      canManageChannels: guild.members.me?.permissions.has("ManageChannels") ?? false,
      canManageRoles: guild.members.me?.permissions.has("ManageRoles") ?? false,
      canKickMembers: guild.members.me?.permissions.has("KickMembers") ?? false,
      canBanMembers: guild.members.me?.permissions.has("BanMembers") ?? false,
    },
  });
}));

/** Cifrele de pe pagina principală: serverul acum și ultima zi încheiată, așa cum le-a numărat botul. */
router.get("/guilds/:guildId/summary", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "operations");
  const client = getModerationClient();
  const guild = client?.guilds.cache.get(guildId);
  const report = await getDailyStats(guildId, completedStatsDay());
  res.set("Cache-Control", "no-store").json({
    server: guild ? { members: guild.memberCount, boosts: guild.premiumSubscriptionCount ?? 0, boostTier: guild.premiumTier } : null,
    bot: { online: Boolean(client?.isReady()), since: client?.readyAt?.toISOString() ?? null, pingMs: client?.isReady() && client.ws.ping >= 0 ? Math.round(client.ws.ping) : null },
    day: report.day,
    // Fără nicio zi numărată, panoul spune asta în loc să arate zerouri.
    recorded: hasRecordedStats(report) || report.activity.some((item) => item.messages > 0),
    metrics: report.metrics,
    previous: report.previous ?? null,
    activity: report.activity,
  });
}));

router.post("/guilds/:guildId/emojis", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "config", true);
  const { name, image } = createEmojiSchema.parse(req.body);
  const { data } = decodeEmojiImage(image);
  const client = getModerationClient();
  if (!client?.isReady()) throw new ModerationAuthError(503, "Botul Discord nu este conectat.");
  const guild = await client.guilds.fetch({ guild: guildId, force: true });
  if (!guild.members.me?.permissions.has(PermissionFlagsBits.ManageGuildExpressions)) {
    throw new ModerationAuthError(403, "Botul are nevoie de permisiunea Create Guild Expressions.");
  }
  try {
    const emoji = await guild.emojis.create({ attachment: data, name, reason: "Creat din panoul de administrare" });
    res.status(201).json(emojiPayload(emoji));
  } catch (error) {
    const code = typeof error === "object" && error && "code" in error ? Number((error as { code: unknown }).code) : 0;
    if (code === 30008) throw new ModerationAuthError(409, "Serverul a atins numărul maxim de emoji personalizate.");
    logger.warn({ guildId, code, errorType: error instanceof Error ? error.name : typeof error }, "Guild emoji creation failed");
    throw new ModerationAuthError(502, "Discord nu a putut crea emoji-ul. Verifică limita și permisiunile botului.");
  }
}));

// Names and pictures for the members a case or audit list shows; IDs the bot cannot find are left out.
router.get("/guilds/:guildId/people", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "operations");
  const { ids } = parse(z.object({ ids: z.string().min(1).max(1_400) }), req.query);
  const list = parse(z.array(snowflake).min(1).max(MAX_PEOPLE_PER_REQUEST), [...new Set(ids.split(",").map((id) => id.trim()).filter(Boolean))]);
  const client = getModerationClient();
  res.set("Cache-Control", "no-store");
  if (!client?.isReady()) {
    res.json({ people: [] });
    return;
  }
  res.json({ people: await resolvePeople(client, guildId, list) });
}));

router.get("/guilds/:guildId/cases", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "operations");
  await enforceCaseRetention(guildId);
  const page = parse(paginationSchema, req.query);
  const filter = parse(z.object({
    status: z.enum(["open", "closed"]).optional(),
    userId: snowflake.optional(),
    actionType: z.string().regex(/^[a-z_]{2,32}$/).optional(),
  }), req.query);
  const [items, counts] = await Promise.all([
    moderationStore.listCases(guildId, { ...page, ...filter }),
    moderationStore.countCases?.(guildId, { userId: filter.userId, actionType: filter.actionType }) ?? Promise.resolve(undefined),
  ]);
  res.json(counts ? { items, counts } : { items });
}));

router.get("/guilds/:guildId/cases/export", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  await sessionAndGuild(req, guildId, "operations");
  if (!(await enforceCaseRetention(guildId)).cases.allowStaffExport) {
    await sessionAndGuild(req, guildId, "audit");
  }
  const exportLimit = 1_000;
  const items = await moderationStore.listCases(guildId, { limit: exportLimit, offset: 0 });
  res.type("text/csv").attachment(`moderation-cases-${guildId}.csv`);
  res.set("X-Export-Record-Limit", String(exportLimit));
  const quoted = (value: unknown) => {
    const text = String(value ?? "").replaceAll("\"", "\"\"");
    const formulaPrefix = text.startsWith("=") || text.startsWith("+") || text.startsWith("-") || text.startsWith("@");
    return `"${formulaPrefix ? `'$
{

text
}

` : text}"`
;


}

;


  res.send(["id,subjectId,actorId,actionType,reason,status,createdAt",
    ...items.map((item) => [item.id, item.subjectId, item.actorId, item.actionType, item.reason, item.status, item.createdAt.toISOString()].map(quoted).join(",")),
  ].join("\n"))
;


}

))
;


router.get("/guilds/:guildId/cases/:caseId", asyncRoute(async (req, res) => 
{


  const guildId = parse(snowflake, req.params.guildId)
;


  const caseId = parse(uuid, req.params.caseId)
;


  await sessionAndGuild(req, guildId, "operations")
;


  await enforceCaseRetention(guildId)
;


  const item = await moderationStore.getCase(guildId, caseId)
;


  if (!item) 
{

 res.status(404).json(
{

 error: "Case not found" 
}

)
;

 return
;

 
}


  const [notes, appeal] = await Promise.all([
    moderationStore.listCaseNotes(guildId, caseId),
    moderationStore.getLatestAppeal?.(guildId, caseId) ?? Promise.resolve(null),
  ]);
  res.json({ ...item, notes, appeal });


}

))
;


router.patch("/guilds/:guildId/cases/:caseId", asyncRoute(async (req, res) => 
{


  const guildId = parse(snowflake, req.params.guildId)
;


  const caseId = parse(uuid, req.params.caseId)
;


  const session = await sessionAndGuild(req, guildId, "operations", true)
;


  const body = parse(z.object(
{

 status: z.enum(["open", "closed"]).optional(), reason: z.string().trim().min(1).max(500).optional(), evidence: EvidenceSchema.optional() 
}

).refine((v) => v.status || v.reason || v.evidence, "Provide an update"), req.body)
;


  if (body.evidence) await validateEvidenceTargets(guildId, body.evidence)
;


  const currentConfig = await enforceCaseRetention(guildId)
;


  if (body.status === "closed" && !currentConfig.cases.allowStaffClose) 
{


    await sessionAndGuild(req, guildId, "audit")
;


}


  const item = await moderationStore.updateCase(
{

 guildId, caseId, actorId: session.userId, ...body 
}

)
;


  if (!item) 
{

 res.status(404).json(
{

 error: "Case not found" 
}

)
;

 return
;

 
}


  res.json(item)
;


}

))
;


router.post("/guilds/:guildId/cases/:caseId/notes", asyncRoute(async (req, res) => 
{


  const guildId = parse(snowflake, req.params.guildId)
;


  const caseId = parse(uuid, req.params.caseId)
;


  const session = await sessionAndGuild(req, guildId, "operations", true)
;


  const 
{

 body 
}

 = parse(z.object(
{

 body: z.string().trim().min(1).max(4_000) 
}

), req.body)
;


  if (!(await enforceCaseRetention(guildId)).cases.allowStaffNotes) 
{


    await sessionAndGuild(req, guildId, "audit")
;


}


  const note = await moderationStore.addCaseNote(
{

 guildId, caseId, authorId: session.userId, body 
}

)
;


  if (!note) 
{

 res.status(404).json(
{

 error: "Case not found" 
}

)
;

 return
;

 
}


  res.status(201).json(note)
;


}

))
;


router.get("/guilds/:guildId/logs/audit", asyncRoute(async (req, res) => 
{


  const guildId = parse(snowflake, req.params.guildId)
;


  await sessionAndGuild(req, guildId, "audit")
;


  const query = parse(auditQuerySchema, req.query);
  const result = await moderationStore.listAudit(guildId, {
    search: query.search,
    category: query.category,
    start: query.start ? new Date(query.start) : undefined,
    end: query.end ? new Date(query.end) : undefined,
    limit: query.limit,
    offset: query.offset,
  });

  res.json({
    items: result.items,
    total: result.total,
    limit: query.limit,
    offset: query.offset,
  });


}

))
;


router.get("/guilds/:guildId/logs", asyncRoute(async (req, res) => 
{


  const guildId = parse(snowflake, req.params.guildId)
;


  await sessionAndGuild(req, guildId, "operations")
;


  const 
{

 limit, offset 
}

 = parse(paginationSchema, req.query)
;


  res.json(
{

 items: await moderationStore.listModerationLogs(guildId, limit, offset) 
}

)
;


}

))
;


router.post("/guilds/:guildId/actions/role-preview", asyncRoute(async (req, res) => {
  const guildId = parse(snowflake, req.params.guildId);
  const session = await sessionAndGuild(req, guildId, "operations", true);
  const { roleId } = parse(bulkRolePreviewSchema, req.body);
  const { previewBulkRoleGrant } = await import("../bot/moderation/engine");
  const preview = await previewBulkRoleGrant({ guildId, actorId: session.userId, roleId });
  res.set("Cache-Control", "no-store").json(preview);
}));

router.post("/guilds/:guildId/actions", asyncRoute(async (req, res) => 
{


  const guildId = parse(snowflake, req.params.guildId)
;


  const session = await sessionAndGuild(req, guildId, "operations", true)
;


  const input = parse(actionSchema, req.body)
;


  const idempotencyKey = parse(idempotencyKeySchema, req.header("idempotency-key"))
;


  const existing = await moderationStore.getAction(guildId, idempotencyKey)
;


  if (existing) 
{


    if (existing.status === "applied") 
{


      res.status(200).json(existing.result ?? 
{

 actionId: existing.id, summary: "Action already applied" 
}

)
;


      return
;


}


    res.status(409).json(
{

 error: existing.status === "pending" || existing.status === "uncertain" ? "Action requires operator reconciliation" : "Action previously failed", actionId: existing.id, status: existing.status 
}

)
;


    return
;


}


  // The engine alone reserves the ledger so Discord commands, AutoMod, and
  // HTTP use exactly one idempotency reservation path.
  try 
{


    const 
{

 executeModerationAction 
}

 = await import("../bot/moderation/engine")
;


    const actionInput = { guildId, actorId: session.userId, ...input, idempotencyKey } as never;

    const result = await executeModerationAction(actionInput)
;


    res.status(201).json(result)
;


}

 catch (error) 
{


    const code = error && typeof error === "object" && "code" in error ? (error as 
{

 code?: unknown 
}

).code : undefined
;


    if (code === "MODERATION_ACTION_PENDING" || code === "MODERATION_ACTION_UNCERTAIN" || code === "MODERATION_ACTION_FAILED") 
{


      res.status(409).json(
{

 error: "Action requires operator reconciliation", code 
}

)
;


      return
;


}


    if (error instanceof Error) 
{

      logger.warn(
{
 error, guildId, actorId: session.userId, actionId: idempotencyKey 
}
, "Manual moderation action was rejected")
;

      res.status(400).json(
{
 error: error.message || "Acțiunea de moderare a fost respinsă." 
}
)
;

      return
;

    
}


    throw error
;


}


}

))
;


router.get("/guilds/:guildId/actions", asyncRoute(async (req, res) => 
{


  const guildId = parse(snowflake, req.params.guildId)
;


  await sessionAndGuild(req, guildId, "audit")
;


  const 
{

 limit, offset 
}

 = parse(paginationSchema, req.query)
;


  const 
{

 status 
}

 = parse(z.object(
{

 status: z.enum(["pending", "uncertain", "applied", "failed"]).optional() 
}

), req.query)
;


  res.json(
{

 items: await moderationStore.listActions(guildId, status, limit, offset) 
}

)
;


}

))
;


router.patch("/guilds/:guildId/actions/:actionId/reconcile", asyncRoute(async (req, res) => 
{


  const guildId = parse(snowflake, req.params.guildId)
;


  const actionId = parse(uuid, req.params.actionId)
;


  const session = await sessionAndGuild(req, guildId, "audit", true)
;


  const body = parse(z.object(
{


    status: z.enum(["applied", "failed", "uncertain"]), note: z.string().trim().min(1).max(500),
    confirmedOffense: z.object(
{

 userId: snowflake, resetAfterDays: z.number().int().min(1).max(3650) 
}

).optional(),
  
}

), req.body)
;


  const item = await moderationStore.reconcileAction(
{

 guildId, actionId, actorId: session.userId, ...body 
}

)
;


  if (!item) 
{

 res.status(404).json(
{

 error: "Pending or uncertain action not found" 
}

)
;

 return
;

 
}


  res.json(item)
;


}

))
;


const moderationErrorHandler: ErrorRequestHandler = (error: unknown, _req, res, _next) => 
{


  if (error instanceof ModerationAuthError) 
{


    res.status(error.status).json(
{

 error: error.message 
}

)
;


    return
;


}


  if (error instanceof ZodError) 
{


    res.status(400).json(
{

 error: "Invalid moderation request", issues: error.issues.map((issue) => (
{

 path: issue.path.join("."), message: issue.message 
}

)) 
}

)
;


    return
;


}


  if (error instanceof ModerationRevisionConflictError) 
{


    res.status(409).json(
{

 error: error.message 
}

)
;


    return
;


}


  res.status(500).json(
{

 error: "Moderation request failed" 
}

)
;


}

;


registerVoiceAiRoutes(router, {
  asyncRoute, parse, snowflake, sessionAndGuild,
  audit: (entry) => moderationStore.writeAudit(entry),
  fail: (status, message) => new ModerationAuthError(status, message),
  aiAvailable: () => {
    const integrationConfigured = Boolean(process.env.AI_INTEGRATIONS_OPENAI_API_KEY && process.env.AI_INTEGRATIONS_OPENAI_BASE_URL);
    return integrationConfigured || Boolean(process.env.OPENAI_API_KEY);
  },
  service: async () => (await import("../bot/voice-ai")).voiceAi,
  store: async () => (await import("../bot/voice-ai-store")).voiceAiStore,
});
registerStaffBoardRoutes(router, {
  onSaved: refreshGuide,
  asyncRoute, parse, snowflake, sessionAndGuild,
  audit: (entry) => moderationStore.writeAudit(entry),
  fail: (status, message) => new ModerationAuthError(status, message),
});
registerLicenseRoutes(router, {
  asyncRoute, parse, snowflake,
  ownerSession: async (req, mutation) => {
    const session = await requireSession(req);
    if (session.userId !== SUPER_ADMIN_ID) throw new ModerationAuthError(403, "Doar proprietarul botului vede codurile de activare.");
    if (mutation) { assertCsrf(req, session); assertMutationRateLimit(session); }
    return session;
  },
  getClient: getModerationClient,
  fail: (status, message) => new ModerationAuthError(status, message),
});
registerBotHealthRoutes(router, {
  asyncRoute,
  ownerSession: async (req, mutation) => {
    const session = await requireSession(req);
    if (session.userId !== SUPER_ADMIN_ID) throw new ModerationAuthError(403, "Doar proprietarul botului vede starea botului.");
    if (mutation) { assertCsrf(req, session); assertMutationRateLimit(session); }
    return session;
  },
  getClient: getModerationClient,
  databaseStatus: async () => (await import("../db-backup")).databaseStatus(),
  pingDatabase: async () => {
    const started = performance.now();
    await pool.query("SELECT 1");
    return performance.now() - started;
  },
  oracleMode: () => getOracleReplyMode(),
});
/** Promovarea și directorul: doar proprietarul botului, doar pe Regatul Cenușii. */
const ownerMainSessionAndGuild: typeof sessionAndGuild = async (req, guildId, purpose, csrf) => {
  const session = await requireSession(req);
  if (session.userId !== SUPER_ADMIN_ID || guildId !== MAIN_GUILD_ID) {
    throw new ModerationAuthError(404, "Pagina nu există.");
  }
  return sessionAndGuild(req, guildId, purpose, csrf);
};

registerPromoAdminRoutes(router, {
  asyncRoute,
  parse,
  snowflake,
  sessionAndGuild: ownerMainSessionAndGuild,
  getClient: getModerationClient,
  messageContent: () => {
    const client = getModerationClient();
    return client?.options.intents.has(GatewayIntentBits.MessageContent)
      ? { ok: true as const, reason: "active" as const }
      : { ok: false as const, reason: "disabled" as const };
  },
  audit: (entry) => moderationStore.writeAudit(entry),
});

registerDirectoryAdminRoutes(router, {
  asyncRoute,
  parse,
  snowflake,
  sessionAndGuild: ownerMainSessionAndGuild,
  audit: (entry) => moderationStore.writeAudit(entry),
});

router.use(moderationErrorHandler)
;


export default router
;
