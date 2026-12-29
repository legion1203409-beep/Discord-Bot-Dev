import express from "express";
import type { Server } from "node:http";
import { PermissionFlagsBits, TextChannel } from "discord.js";
import { SUPER_ADMIN_ID } from "../../bot/constants";
import { MAIN_GUILD_ID } from "../../bot/license-core";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  loadSupportTicketsSetting: vi.fn(async () => null as unknown), saveSupportTicketsSetting: vi.fn(async () => undefined),
  loadChannelNamesSetting: vi.fn(async () => null as unknown), saveChannelNamesSetting: vi.fn(async () => undefined),
  loadActiveTopSettings: vi.fn(async () => null as unknown), saveActiveTopSettings: vi.fn(async () => undefined),
  loadAutoTranslateSettings: vi.fn(async () => null as unknown), saveAutoTranslateSettings: vi.fn(async () => undefined),
  session: vi.fn(), access: vi.fn(), csrf: vi.fn(), client: vi.fn(),
  getConfig: vi.fn(), putConfig: vi.fn(), putProtectionToggle: vi.fn(), listCases: vi.fn(), countCases: vi.fn(),
  listAudit: vi.fn(), listLogs: vi.fn(), beginAction: vi.fn(), getAction: vi.fn(),
  completeAction: vi.fn(), writeAudit: vi.fn(), execute: vi.fn(), previewBulkRoleGrant: vi.fn(),
  syncNativeAutoMod: vi.fn(), listAccessibleGuilds: vi.fn(),
  loadChannelConfig: vi.fn(), saveChannelConfig: vi.fn(),
  loadProvisioningPermissions: vi.fn(), saveProvisioningPermissions: vi.fn(),
  loadAllianceRecruitmentText: vi.fn(), saveAllianceRecruitmentText: vi.fn(),
  loadTicketConfig: vi.fn(), saveTicketConfig: vi.fn(),
  getActivityRankConfig: vi.fn(), saveActivityRankConfig: vi.fn(),
  initGameplayConfig: vi.fn(), getGameplayConfig: vi.fn(), saveGuildGameplayConfig: vi.fn(),
  initChannelConfig: vi.fn(),
  loadVerificationConfig: vi.fn(), saveVerificationConfig: vi.fn(),
  loadOracleSettings: vi.fn(), saveOracleSettings: vi.fn(),
  loadDailyStatsEmbedConfig: vi.fn(), saveDailyStatsEmbedConfig: vi.fn(),
  defaultDailyStatsConfig: {
    channelId: "",
    title: "Statistici zilnice",
    description: "Rezumat zilnic",
    color: "#7c3aed",
    footer: "Oracol",
    activityTitle: "Activitate",
    channelsTitle: "Canale",
    emptyChannelsText: "Fără activitate",
    imageUrl: "",
    thumbnailUrl: "",
    metricLabels: {
      messages: "Mesaje",
      uniqueUsers: "Utilizatori",
      boosts: "Boost-uri",
      joins: "Intrări",
      leaves: "Ieșiri",
      peakVoice: "Vârf vocal",
    },
  },
  publishVerificationPanel: vi.fn(),
  loadInviteTrackingConfig: vi.fn(), saveInviteTrackingConfig: vi.fn(),
  defaultInviteTrackingConfig: {
    enabled: false,
    joinLogChannelId: "",
    reportEnabled: false,
    reportChannelId: "",
    reportFrequency: "daily",
    reportTime: "09:00",
    reportWeekday: 1,
    reportTimeZone: "Europe/Bucharest",
    reportTopLimit: 5,
    recruitment: {
      enabled: false,
      inviteChannelId: "",
      maxUses: 10,
      maxAgeDays: 7,
      dailyInviteLimit: 3,
      verificationHours: 24,
      rewardPoints: 100,
      milestones: [
        { requiredInvites: 5, roleId: "" },
        { requiredInvites: 10, roleId: "" },
        { requiredInvites: 25, roleId: "" },
      ],
    },
  },
  provisionGuildChannels: vi.fn(), provisionActivityLogChannels: vi.fn(),
  provisionModerationDestination: vi.fn(),
  moderationDestinationKeys: [
    "autoMod.logChannelId", "antiFlood.logChannelId", "antiRaid.alertChannelId",
    "antiSpam.logChannelId", "suspiciousBehavior.alertChannelId", "ai.logChannelId", "audit.channelId",
  ],
  emojiCreate: vi.fn(), emojiFetch: vi.fn(),
  withSetupJournal: vi.fn(),
  getSavedSetupDraft: vi.fn(), saveSetupDraft: vi.fn(),
  SetupDraftRevisionConflictError: class extends Error {
    constructor() { super("Draftul salvat a fost modificat în altă sesiune."); }
  },
}));

vi.mock("../auth", () => ({
  ModerationAuthError: class extends Error {
    constructor(public status: number, message: string) { super(message); }
  },
  requireSession: mocks.session,
  assertGuildAccess: mocks.access,
  assertCsrf: mocks.csrf,
  getModerationClient: mocks.client,
  assertTrustedOrigin: vi.fn(),
  assertLoginRateLimit: vi.fn(),
  assertMutationRateLimit: vi.fn(),
  clearSessionCookie: vi.fn(),
  listAccessibleGuilds: mocks.listAccessibleGuilds,
  revokeRequestSessionIfPresent: vi.fn(),
  setSessionCookie: vi.fn(),
}));

vi.mock("../server-setup-storage", () => ({ withSetupJournal: mocks.withSetupJournal }));
vi.mock("../server-setup-drafts", () => ({
  getSavedSetupDraft: mocks.getSavedSetupDraft,
  saveSetupDraft: mocks.saveSetupDraft,
  SetupDraftRevisionConflictError: mocks.SetupDraftRevisionConflictError,
}));

vi.mock("../store", () => ({
  moderationStore: {
    getConfig: mocks.getConfig, putConfig: mocks.putConfig, putProtectionToggle: mocks.putProtectionToggle,
    listCases: mocks.listCases, countCases: mocks.countCases, listAudit: mocks.listAudit,
    listModerationLogs: mocks.listLogs, pruneCases: vi.fn(),
    beginAction: mocks.beginAction, getAction: mocks.getAction, completeAction: mocks.completeAction,
    writeAudit: mocks.writeAudit,
  },
}));
vi.mock("../../bot/moderation/engine", () => ({
  executeModerationAction: mocks.execute,
  previewBulkRoleGrant: mocks.previewBulkRoleGrant,
}));
vi.mock("../../bot/native-automod", () => ({ syncNativeAutoMod: mocks.syncNativeAutoMod }));
vi.mock("../../bot/db", () => ({
  loadChannelConfig: mocks.loadChannelConfig,
  saveChannelConfig: mocks.saveChannelConfig,
  loadProvisioningPermissions: mocks.loadProvisioningPermissions,
  saveProvisioningPermissions: mocks.saveProvisioningPermissions,
  loadAllianceRecruitmentText: mocks.loadAllianceRecruitmentText,
  saveAllianceRecruitmentText: mocks.saveAllianceRecruitmentText,
  loadTicketConfig: mocks.loadTicketConfig,
  saveTicketConfig: mocks.saveTicketConfig,
  loadVerificationConfig: mocks.loadVerificationConfig,
  saveVerificationConfig: mocks.saveVerificationConfig,
  loadOracleSettings: mocks.loadOracleSettings,
  saveOracleSettings: mocks.saveOracleSettings,
  loadSupportTicketsSetting: mocks.loadSupportTicketsSetting,
  saveSupportTicketsSetting: mocks.saveSupportTicketsSetting,
  loadChannelNamesSetting: mocks.loadChannelNamesSetting,
  saveChannelNamesSetting: mocks.saveChannelNamesSetting,
  loadActiveTopSettings: mocks.loadActiveTopSettings,
  saveActiveTopSettings: mocks.saveActiveTopSettings,
  loadAutoTranslateSettings: mocks.loadAutoTranslateSettings,
  saveAutoTranslateSettings: mocks.saveAutoTranslateSettings,
  loadDailyStatsEmbedConfig: mocks.loadDailyStatsEmbedConfig,
  saveDailyStatsEmbedConfig: mocks.saveDailyStatsEmbedConfig,
  loadInviteTrackingConfig: mocks.loadInviteTrackingConfig,
  saveInviteTrackingConfig: mocks.saveInviteTrackingConfig,
  DEFAULT_INVITE_TRACKING_CONFIG: mocks.defaultInviteTrackingConfig,
  DEFAULT_INVITE_RECRUITMENT_CONFIG: mocks.defaultInviteTrackingConfig.recruitment,
  INVITE_REPORT_TIME_ZONES: ["Europe/Bucharest", "Europe/Paris", "UTC"],
}));
vi.mock("../../bot/gameplay-store", () => ({
  initGameplayConfig: mocks.initGameplayConfig,
  getGameplayConfig: mocks.getGameplayConfig,
  saveGuildGameplayConfig: mocks.saveGuildGameplayConfig,
}));
vi.mock("../../bot/channel-config", () => ({ initChannelConfig: mocks.initChannelConfig }));
vi.mock("../../bot/channel-provisioning", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../bot/channel-provisioning")>(),
  provisionGuildChannels: mocks.provisionGuildChannels,
  provisionActivityLogChannels: mocks.provisionActivityLogChannels,
  provisionModerationDestination: mocks.provisionModerationDestination,
  MODERATION_DESTINATION_KEYS: mocks.moderationDestinationKeys,
}));
vi.mock("../../bot/verification", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../bot/verification")>(),
  publishVerificationPanel: mocks.publishVerificationPanel,
}));

import router, { provisioningPermissionSchema } from "../router";
import { DEFAULT_ACTIVITY_RANK_CONFIG, type ActivityRankConfig } from "../../bot/activity-ranks-core";

vi.mock("../../bot/activity-ranks", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../bot/activity-ranks")>(),
  getActivityRankConfig: mocks.getActivityRankConfig,
  saveActivityRankConfig: mocks.saveActivityRankConfig,
}));

describe("bot-control provisioning permission defaults", () => {
  it("fills missing fields while preserving explicitly saved permission values", () => {
    const permissions = provisioningPermissionSchema.parse({
      roleIds: ["11111111111111111"],
      sendMessages: false,
      rolePermissions: {
        "22222222222222222": { viewChannel: false },
      },
    });

    expect(permissions).toEqual({
      roleIds: ["11111111111111111"],
      readMessageHistory: true,
      sendMessages: false,
      rolePermissions: {
        "22222222222222222": {
          viewChannel: false,
          readMessageHistory: true,
          sendMessages: true,
        },
      },
    });
  });
});
import { ModerationAuthError } from "../auth";
import { defaultModerationConfig } from "../config";
import { DEFAULT_GAMEPLAY_CONFIG } from "../../bot/gameplay-config";
import { DEFAULT_TICKET_CONFIG } from "../../bot/ticket-config";
import { VerificationPanelPersistenceError } from "../../bot/verification";

type BotControlResponse = {
  channels: Record<string, string>;
  provisioningPermissions: Record<string, {
    roleIds: string[];
    readMessageHistory: boolean;
    sendMessages: boolean;
    rolePermissions?: Record<string, { viewChannel: boolean; readMessageHistory: boolean; sendMessages: boolean }>;
  }>;
  tickets: {
    categories: { staff: string; partnership: string; help_report: string };
    staffReviewRoleId: string;
    alliancePublicChannelId: string;
    flows: {
      staff: { completionAction: string; title: string; questions: Array<{ key: string; label: string }> };
      partnership: { completionAction: string; staffNotificationMessage: string; questions: Array<{ key: string; label: string }> };
      help_report: { completionAction: string; questions: Array<{ key: string; label: string }> };
    };
  };
};

describe("moderation HTTP authorization and mutation boundaries", () => {
  let server: Server;
  let base: string;
  const guildId = "123456789";
  const actorId = "987654321";
  let persistedTicketConfig = structuredClone(DEFAULT_TICKET_CONFIG);
  describe("custom activity level rewards", () => {
    let config: ActivityRankConfig;
    beforeEach(() => {
      config = structuredClone(DEFAULT_ACTIVITY_RANK_CONFIG);
      mocks.getActivityRankConfig.mockImplementation(async () => structuredClone(config));
      mocks.saveActivityRankConfig.mockImplementation(async (_guildId, value) => {
        config = structuredClone(value);
        return structuredClone(config);
      });
      const role = { id: "111111111", name: "Veteran", position: 2, managed: false, permissions: { has: () => false } };
      mocks.client.mockReturnValue({
        isReady: () => true,
        guilds: { fetch: vi.fn().mockResolvedValue({
          id: guildId,
          roles: { fetch: vi.fn().mockResolvedValue(new Map([[role.id, role]])) },
          members: { me: { permissions: { has: () => true }, roles: { highest: { position: 10 } } } },
        }) },
      });
    });
    const request = (body: unknown, csrf = "csrf") => fetch(`${base}/activity-ranks`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
      body: JSON.stringify(body),
    });
    it("persists custom rewards and returns them on reload", async () => {
      const roleRewards = [{ level: 37, roleId: "111111111" }];
      const layout = {
        bar: { x: 12, y: 35, width: 65 },
        member: { x: 10, y: 68, width: 72 },
      };
      expect((await request({ ...config, roleRewards, layout })).status).toBe(200);
      expect(mocks.saveActivityRankConfig).toHaveBeenCalledWith(
        guildId,
        expect.objectContaining({ roleRewards, layout }),
      );
      expect(await (await fetch(`${base}/activity-ranks`)).json()).toMatchObject({
        config: { roleRewards, layout },
      });
    });
    it("preserves saved rewards and layout for older clients and supports explicit removal and legacy mode", async () => {
      config.roleRewards = [{ level: 37, roleId: "111111111" }];
      config.layout = {
        bar: { x: 12, y: 35, width: 65 },
        member: { x: 10, y: 68, width: 72 },
      };
      const { roleRewards: _omitRewards, layout: _omitLayout, ...oldClient } = config;
      expect((await request(oldClient)).status).toBe(200);
      expect(config.roleRewards).toEqual([{ level: 37, roleId: "111111111" }]);
      expect(config.layout).toEqual({
        bar: { x: 12, y: 35, width: 65 },
        member: { x: 10, y: 68, width: 72 },
      });
      expect((await request({ ...config, roleRewards: [] })).status).toBe(200);
      expect(config.roleRewards).toEqual([]);
      expect((await request({ ...config, roleRewards: null })).status).toBe(200);
      expect(config.roleRewards).toBeNull();
    });
    it("rejects layout positions or sizes that extend beyond the banner", async () => {
      expect((await request({
        ...config,
        layout: {
          bar: { x: 65, y: 20, width: 40 },
          member: { x: 5, y: 60, width: 60 },
        },
      })).status).toBe(400);
    });
    it.each([
      [{ level: 0, roleId: "111111111" }],
      [{ level: 101, roleId: "111111111" }],
      [{ level: 5, roleId: "111111111" }, { level: 5, roleId: "222222222" }],
      [{ level: 5, roleId: "111111111" }, { level: 10, roleId: "111111111" }],
      [{ level: 5, roleId: guildId }],
      [{ level: 5, roleId: "999999999" }],
    ])("rejects invalid/duplicate/foreign rewards without saving: %j", async (...rewards) => {
      expect((await request({ ...config, roleRewards: rewards })).status).toBe(400);
      expect(mocks.saveActivityRankConfig).not.toHaveBeenCalled();
    });
    it.each(["managed", "privileged", "higher", "permission"])("rejects a %s role or bot without permissions", async (kind) => {
      const role = { id: "111111111", name: "Unsafe", position: kind === "higher" ? 20 : 2,
        managed: kind === "managed", permissions: { has: () => kind === "privileged" } };
      mocks.client.mockReturnValue({
        isReady: () => true,
        guilds: { fetch: vi.fn().mockResolvedValue({
          id: guildId, roles: { fetch: vi.fn().mockResolvedValue(new Map([[role.id, role]])) },
          members: { me: { permissions: { has: () => kind !== "permission" }, roles: { highest: { position: 10 } } } },
        }) },
      });
      expect((await request({ ...config, roleRewards: [{ level: 5, roleId: role.id }] })).status).toBe(400);
      expect(mocks.saveActivityRankConfig).not.toHaveBeenCalled();
    });
    it("requires a live bot for role validation and a valid CSRF token for writes", async () => {
      mocks.client.mockReturnValue(null);
      expect((await request({ ...config, roleRewards: [{ level: 5, roleId: "111111111" }] })).status).toBe(503);
      mocks.csrf.mockImplementation(() => { throw new ModerationAuthError(403, "Invalid CSRF"); });
      expect((await request(config, "invalid")).status).toBe(403);
      expect(mocks.saveActivityRankConfig).not.toHaveBeenCalled();
    });
    it("rejects unauthorized guild configuration writes", async () => {
      mocks.access.mockRejectedValue(new ModerationAuthError(403, "Owner only"));
      expect((await request(config)).status).toBe(403);
      expect(mocks.saveActivityRankConfig).not.toHaveBeenCalled();
    });
  });

  describe("activity rank announcement channel access", () => {
    const channelId = "234567890";
    const makeTarget = (canManageChannels: boolean) => {
      const channel = Object.create(TextChannel.prototype) as TextChannel;
      const permissionOverwriteEdit = vi.fn().mockResolvedValue(undefined);
      const permissionSet = new Set([PermissionFlagsBits.ViewChannel]);
      Object.assign(channel, {
        id: channelId,
        name: "ranguri",
        type: 0,
        guildId,
        permissionsFor: () => ({ has: (permission: bigint) => permissionSet.has(permission) }),
        permissionOverwrites: { edit: permissionOverwriteEdit },
      });
      const botMember = {
        user: { id: "555555555" },
        permissions: {
          has: (permission: bigint) =>
            permission === PermissionFlagsBits.ManageChannels && canManageChannels,
        },
      };
      const guild = {
        members: { me: botMember, fetchMe: vi.fn() },
        channels: { fetch: vi.fn().mockResolvedValue(channel) },
      };
      mocks.client.mockReturnValue({
        isReady: () => true,
        guilds: { fetch: vi.fn().mockResolvedValue(guild) },
      });
      return { permissionOverwriteEdit };
    };

    it("returns the bot's effective permissions for the selected channel", async () => {
      makeTarget(true);
      const response = await fetch(`${base}/channels/${channelId}/bot-access`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        channelId,
        channelName: "ranguri",
        canManageChannels: true,
        viewChannel: true,
        sendMessages: false,
      });
    });

    it("edits only the bot member overwrite and requires Manage Channels", async () => {
      const target = makeTarget(true);
      const response = await fetch(`${base}/channels/${channelId}/bot-access`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": "csrf" },
        body: JSON.stringify({ viewChannel: true, sendMessages: false }),
      });
      expect(response.status).toBe(200);
      expect(target.permissionOverwriteEdit).toHaveBeenCalledWith(
        "555555555",
        { ViewChannel: true, SendMessages: false },
        { reason: expect.stringContaining("rangurilor de activitate") },
      );

      const deniedTarget = makeTarget(false);
      const denied = await fetch(`${base}/channels/${channelId}/bot-access`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": "csrf" },
        body: JSON.stringify({ viewChannel: true, sendMessages: true }),
      });
      expect(denied.status).toBe(403);
      expect(deniedTarget.permissionOverwriteEdit).not.toHaveBeenCalled();
    });
  });

  beforeAll(async () => {
    const app = express();
    app.use(express.json({ limit: "400kb" }));
    app.use("/moderation", router);
    await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", () => resolve()); });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Test server has no port");
    base = `http://127.0.0.1:${address.port}/moderation/guilds/${guildId}`;
  });
  afterAll(async () => { await new Promise<void>((resolve) => server.close(() => resolve())); });
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.withSetupJournal.mockImplementation(async (_guildId, run) => run({}, async () => {}));
    mocks.getSavedSetupDraft.mockResolvedValue(null);
    mocks.saveSetupDraft.mockImplementation(async (_guildId: string, _userId: string, input: any) => ({
      draft: input.draft, revision: input.expectedRevision + 1, updatedAt: "2026-10-09T12:00:00.000Z",
    }));
    mocks.session.mockResolvedValue({ userId: actorId, csrfToken: "csrf" });
    mocks.access.mockResolvedValue("owner");
    mocks.getConfig.mockResolvedValue({ config: structuredClone(defaultModerationConfig), version: 3 });
    mocks.putConfig.mockResolvedValue({ config: structuredClone(defaultModerationConfig), version: 4 });
    mocks.putProtectionToggle.mockResolvedValue({
      config: structuredClone(defaultModerationConfig),
      previousConfig: structuredClone(defaultModerationConfig),
      version: 4,
    });
    mocks.syncNativeAutoMod.mockResolvedValue("synced");
    mocks.client.mockReturnValue({
      isReady: () => true,
      options: { intents: { has: () => true } },
       guilds: { cache: new Map(), fetch: vi.fn().mockResolvedValue({
        id: guildId,
        name: "Regatul test",
        ownerId: actorId,
        members: { me: { permissions: { has: () => true } }, fetchMe: vi.fn().mockResolvedValue({ permissions: { has: () => true } }) },
        roles: { fetch: vi.fn().mockResolvedValue(new Map()) },
        channels: {
          fetch: vi.fn(async (id?: string) => {
            if (id) {
              const channel = Object.create(TextChannel.prototype) as TextChannel;
              Object.assign(channel, {
                guildId,
                permissionsFor: () => ({ has: () => true }),
              });
              return channel;
            }
            return new Map();
          }),
        },
        emojis: {
          fetch: mocks.emojiFetch,
          create: mocks.emojiCreate,
        },
      }) },
    });
    mocks.listCases.mockResolvedValue([]);
    mocks.listAudit.mockResolvedValue({ items: [], total: 0 });
    mocks.listLogs.mockResolvedValue([]);
    mocks.beginAction.mockResolvedValue({ created: true, action: { id: "ledger", status: "pending" } });
    mocks.getAction.mockResolvedValue(null);
    mocks.execute.mockResolvedValue({ actionId: "action", summary: "applied" });
    persistedTicketConfig = structuredClone(DEFAULT_TICKET_CONFIG);
    mocks.loadChannelConfig.mockResolvedValue({ main: "111111111" });
    mocks.saveChannelConfig.mockResolvedValue(undefined);
    mocks.loadProvisioningPermissions.mockResolvedValue({});
    mocks.saveProvisioningPermissions.mockResolvedValue(undefined);
    mocks.loadAllianceRecruitmentText.mockResolvedValue("Text salvat");
    mocks.saveAllianceRecruitmentText.mockResolvedValue(undefined);
    mocks.loadTicketConfig.mockImplementation(async () => structuredClone(persistedTicketConfig));
    mocks.saveTicketConfig.mockImplementation(async (_guildId, config) => {
      persistedTicketConfig = structuredClone(config);
    });
    mocks.initGameplayConfig.mockResolvedValue(undefined);
    mocks.getGameplayConfig.mockReturnValue(structuredClone(DEFAULT_GAMEPLAY_CONFIG));
    mocks.saveGuildGameplayConfig.mockResolvedValue(structuredClone(DEFAULT_GAMEPLAY_CONFIG));
    mocks.initChannelConfig.mockResolvedValue(undefined);
    mocks.loadVerificationConfig.mockResolvedValue(null);
    mocks.saveVerificationConfig.mockResolvedValue(undefined);
    mocks.loadOracleSettings.mockResolvedValue(null);
    mocks.saveOracleSettings.mockResolvedValue(undefined);
    mocks.loadDailyStatsEmbedConfig.mockResolvedValue(structuredClone(mocks.defaultDailyStatsConfig));
    mocks.saveDailyStatsEmbedConfig.mockResolvedValue(undefined);
    mocks.publishVerificationPanel.mockImplementation(async (_client, _guildId, config) => ({
      ...config,
      panelMessageId: "888888888",
    }));
    mocks.loadInviteTrackingConfig.mockResolvedValue(structuredClone(mocks.defaultInviteTrackingConfig));
    mocks.saveInviteTrackingConfig.mockResolvedValue(undefined);
    mocks.provisionGuildChannels.mockResolvedValue({
      channelConfig: { main: "111111111" },
      ticketConfig: structuredClone(DEFAULT_TICKET_CONFIG),
      moderationConfig: structuredClone(defaultModerationConfig),
      verification: {
        enabled: false, channelId: "777777777", roleId: "", title: "Verificare", message: "Mesaj",
        buttonLabel: "Verifică", buttonEmoji: "✅", successMessage: "Gata", alreadyVerifiedMessage: "Deja", panelMessageId: "",
      },
      created: [{ key: "main", id: "111111111", name: "cufere-si-oracol", type: "text" }],
      reused: [],
    });
    mocks.emojiCreate.mockResolvedValue({ id: "888888888", name: "cenusa", animated: false });
    mocks.emojiFetch.mockResolvedValue(new Map());
  });
  const post = (body: unknown, headers: Record<string, string> = {}) => ({
    method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body),
  });

  describe("owner-only bot departure", () => {
    it("leaves only the requested guild for the global bot owner", async () => {
      mocks.session.mockResolvedValue({ userId: SUPER_ADMIN_ID, csrfToken: "csrf" });
      const leave = vi.fn().mockResolvedValue(undefined);
      const fetchGuild = vi.fn().mockResolvedValue({ id: guildId, name: "Regatul test", leave });
      mocks.client.mockReturnValue({ isReady: () => true, guilds: { fetch: fetchGuild } });

      const response = await fetch(`${base}/bot-control/leave`, post({}));

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ left: true, guildId, guildName: "Regatul test" });
      expect(fetchGuild).toHaveBeenCalledWith({ guild: guildId, force: true });
      expect(leave).toHaveBeenCalledTimes(1);
      expect(mocks.csrf).toHaveBeenCalledTimes(1);
    });

    it("rejects another Discord account before contacting the bot client", async () => {
      const response = await fetch(`${base}/bot-control/leave`, post({}));

      expect(response.status).toBe(403);
      expect(mocks.client).not.toHaveBeenCalled();
    });

    it("also requires the owner to retain access to the selected server", async () => {
      mocks.session.mockResolvedValue({ userId: SUPER_ADMIN_ID, csrfToken: "csrf" });
      mocks.access.mockRejectedValue(new ModerationAuthError(403, "No server access"));

      const response = await fetch(`${base}/bot-control/leave`, post({}));

      expect(response.status).toBe(403);
      expect(mocks.client).not.toHaveBeenCalled();
    });

    it("requires CSRF validation and a connected bot", async () => {
      mocks.session.mockResolvedValue({ userId: SUPER_ADMIN_ID, csrfToken: "csrf" });
      mocks.csrf.mockImplementation(() => { throw new ModerationAuthError(403, "Invalid CSRF"); });
      const rejectedCsrf = await fetch(`${base}/bot-control/leave`, post({}));
      expect(rejectedCsrf.status).toBe(403);
      expect(mocks.client).not.toHaveBeenCalled();

      mocks.csrf.mockReset();
      mocks.client.mockReturnValue({ isReady: () => false, guilds: { fetch: vi.fn() } });
      const offline = await fetch(`${base}/bot-control/leave`, post({}));
      expect(offline.status).toBe(503);
      expect(mocks.client().guilds.fetch).not.toHaveBeenCalled();
    });

    it("refuses to leave when Discord returns a different guild", async () => {
      mocks.session.mockResolvedValue({ userId: SUPER_ADMIN_ID, csrfToken: "csrf" });
      const leave = vi.fn();
      const fetchGuild = vi.fn().mockResolvedValue({ id: "987654321", name: "Other guild", leave });
      mocks.client.mockReturnValue({ isReady: () => true, guilds: { fetch: fetchGuild } });

      const response = await fetch(`${base}/bot-control/leave`, post({}));

      expect(response.status).toBe(404);
      expect(leave).not.toHaveBeenCalled();
    });

    it("marks the global bot owner in the authenticated session response", async () => {
      mocks.session.mockResolvedValue({
        userId: SUPER_ADMIN_ID,
        csrfToken: "csrf",
        expiresAt: new Date("2030-01-01T00:00:00.000Z"),
      });
      mocks.listAccessibleGuilds.mockResolvedValue([]);

      const response = await fetch(`${base.slice(0, base.indexOf("/guilds/"))}/session`);

      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ authenticated: true, isBotOwner: true });
    });
  });

  const putNativeAutoModRoute = (route: "config" | "protection-toggle") => {
    if (route === "config") {
      return fetch(`${base}/config`, {
        ...post(structuredClone(defaultModerationConfig), { "if-match": '"3"' }),
        method: "PUT",
      });
    }
    return fetch(`${base}/protection-toggle`, {
      ...post({ key: "autoMod", enabled: false }),
      method: "PUT",
    });
  };

  it.each(["config", "protection-toggle"] as const)(
    "%s reports bot_offline when native AutoMod cannot be synchronized offline",
    async (route) => {
      mocks.client.mockReturnValue({
        isReady: () => false,
        options: { intents: { has: () => true } },
        guilds: { cache: new Map() },
      });

      const response = await putNativeAutoModRoute(route);

      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ nativeAutoMod: { status: "bot_offline" } });
      expect(mocks.syncNativeAutoMod).not.toHaveBeenCalled();
    },
  );

  it.each(["config", "protection-toggle"] as const)(
    "%s distinguishes native AutoMod sync outcomes after saving",
    async (route) => {
      mocks.syncNativeAutoMod
        .mockResolvedValueOnce("synced")
        .mockResolvedValueOnce("missing_permission")
        .mockResolvedValueOnce("conflict")
        .mockRejectedValueOnce(new Error("Discord API unavailable"));

      const observedStatuses: string[] = [];
      for (const expectedStatus of ["synced", "missing_permission", "conflict", "failed"]) {
        const response = await putNativeAutoModRoute(route);
        expect(response.status).toBe(200);
        const result = await response.json() as { nativeAutoMod: { status: string } };
        observedStatuses.push(result.nativeAutoMod.status);
        expect(result.nativeAutoMod.status).toBe(expectedStatus);
      }

      expect(observedStatuses).toEqual(["synced", "missing_permission", "conflict", "failed"]);
      expect(mocks.syncNativeAutoMod).toHaveBeenCalledTimes(4);
    },
  );

  const botControlPayload = () => {
    const flow = (name: string, action: "lock" | "notify_staff" | "keep_open") => ({
      mode: "custom" as const,
      title: `${name} title`,
      startButtonLabel: `${name} start`,
      panelDescription: `${name} panel`,
      requirementsText: `${name} requirements`,
      completionMessage: `${name} completed`,
      staffNotificationMessage: `${name} staff`,
      completionAction: action,
      questions: [
        {
          key: `${name.toLowerCase()}_first`,
          label: `${name} first`,
          description: `${name} first question`,
          placeholder: "First answer",
          multiline: false,
          required: true,
        },
        {
          key: `${name.toLowerCase()}_second`,
          label: `${name} second`,
          description: `${name} second question`,
          placeholder: "Second answer",
          multiline: true,
          required: false,
        },
      ],
    });
    return {
      channels: { main: "111111111" },
      provisioningPermissions: {},
      allianceRecruitmentText: "Mesajul alianței",
      tickets: {
        categories: {
          staff: "222222222",
          partnership: "333333333",
          help_report: "444444444",
        },
        staffReviewRoleId: "555555555",
        alliancePublicChannelId: "666666666",
        allianceOwnerGuildId: guildId,
        incompleteTimeoutMinutes: 60,
        firstWarningMinutes: 20,
        secondWarningMinutes: 50,
        flows: {
          staff: flow("Staff", "notify_staff"),
          partnership: flow("Partnership", "keep_open"),
          help_report: flow("Help", "lock"),
        },
      },
      gameplayConfig: structuredClone(DEFAULT_GAMEPLAY_CONFIG),
    };
  };

  it("rejects unauthenticated configuration reads before reading stored data", async () => {
    mocks.session.mockRejectedValue(new ModerationAuthError(401, "Authentication required"));
    expect((await fetch(`${base}/config`)).status).toBe(401);
    expect(mocks.getConfig).not.toHaveBeenCalled();
  });

  it("returns the configured primary guild ID when public invite metadata is unavailable", async () => {
    mocks.client.mockReturnValue(null);
    const profileUrl = base.replace(/\/guilds\/[^/]+$/, "/public/server-profile");
    const response = await fetch(profileUrl);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(expect.objectContaining({
      guildId: "1382035307607883816",
    }));
  });

  it("checks owner settings access with the URL guild and server session identity", async () => {
    mocks.access.mockRejectedValue(new ModerationAuthError(403, "Owner only"));
    expect((await fetch(`${base}/config`)).status).toBe(403);
    expect(mocks.access).toHaveBeenCalledWith(guildId, actorId, "config");
    expect(mocks.getConfig).not.toHaveBeenCalled();
  });

  it("checks CSRF before creating any action", async () => {
    mocks.csrf.mockImplementation(() => { throw new ModerationAuthError(403, "CSRF required"); });
    expect((await fetch(`${base}/actions`, post({ type: "warn", targetId: "555555555" }))).status).toBe(403);
    expect(mocks.beginAction).not.toHaveBeenCalled();
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  describe("server setup access boundaries", () => {
    it("requires authentication and owner access before returning even a template", async () => {
      mocks.session.mockRejectedValueOnce(new ModerationAuthError(401, "Authentication required"));
      expect((await fetch(`${base}/server-setup`)).status).toBe(401);
      mocks.access.mockRejectedValueOnce(new ModerationAuthError(403, "Owner only"));
      expect((await fetch(`${base}/server-setup`)).status).toBe(403);
      expect(mocks.access).toHaveBeenLastCalledWith(guildId, actorId, "config");
    });
    it.each(["suggest", "preview", "apply", "delete", "reconciliation/member"])("enforces CSRF before %s", async action => {
      mocks.csrf.mockImplementationOnce(() => { throw new ModerationAuthError(403, "CSRF required"); });
      expect((await fetch(`${base}/server-setup/${action}`, post({}))).status).toBe(403);
    });
    it.each(["apply", "delete"])("rejects missing %s confirmation before Discord access", async action => {
      const response = await fetch(`${base}/server-setup/${action}`, post({ draft: { roles: [], categories: [] } }));
      expect(response.status).toBe(400);
      expect(mocks.client).not.toHaveBeenCalled();
    });
    it("checks owner access before reading the live resource inventory", async () => {
      mocks.access.mockRejectedValueOnce(new ModerationAuthError(403, "Owner only"));
      expect((await fetch(`${base}/server-setup/resources`)).status).toBe(403);
      expect(mocks.client).not.toHaveBeenCalled();
    });
    it("returns a real template without creating Discord resources", async () => {
      const response = await fetch(`${base}/server-setup`);
      expect(response.status).toBe(200);
      expect((await response.json() as { draft: { roles: unknown[] }; uncertain: unknown[] })).toMatchObject({
        draft: { roles: expect.arrayContaining([expect.anything()]) },
        uncertain: [],
      });
      expect(mocks.client).not.toHaveBeenCalled();
    });
    it("loads saved drafts scoped to the authenticated operator and selected server", async () => {
      const savedDraft = { draft: { roles: [], categories: [] }, revision: 3, updatedAt: "2026-10-09T12:00:00.000Z" };
      mocks.getSavedSetupDraft.mockResolvedValueOnce(savedDraft);
      const response = await fetch(`${base}/server-setup/draft`);
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toEqual({ savedDraft });
      expect(mocks.getSavedSetupDraft).toHaveBeenCalledWith(guildId, actorId);
      expect(mocks.client).not.toHaveBeenCalled();
    });
    it("saves an explicit draft with the authenticated operator and expected revision", async () => {
      const draft = { roles: [], categories: [] };
      const response = await fetch(`${base}/server-setup/draft`, {
        ...post({ draft, expectedRevision: 0 }, { "x-csrf-token": "csrf" }),
        method: "PUT",
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ savedDraft: { draft, revision: 1 } });
      expect(mocks.saveSetupDraft).toHaveBeenCalledWith(guildId, actorId, {
        draft: { ...draft, deleteTargets: [] },
        expectedRevision: 0,
      });
      expect(mocks.client).not.toHaveBeenCalled();
    });
    it("requires CSRF and rejects stale saved-draft revisions without replacing the local draft", async () => {
      mocks.csrf.mockImplementationOnce(() => { throw new ModerationAuthError(403, "CSRF required"); });
      const draft = { roles: [], categories: [] };
      const denied = await fetch(`${base}/server-setup/draft`, {
        ...post({ draft, expectedRevision: 0 }),
        method: "PUT",
      });
      expect(denied.status).toBe(403);
      expect(mocks.saveSetupDraft).not.toHaveBeenCalled();

      mocks.saveSetupDraft.mockRejectedValueOnce(new mocks.SetupDraftRevisionConflictError());
      const conflict = await fetch(`${base}/server-setup/draft`, {
        ...post({ draft, expectedRevision: 1 }, { "x-csrf-token": "csrf" }),
        method: "PUT",
      });
      expect(conflict.status).toBe(409);
      expect(await conflict.json()).toMatchObject({ error: expect.stringContaining("modificat în altă sesiune") });
      expect(mocks.saveSetupDraft).toHaveBeenCalledWith(guildId, actorId, {
        draft: { ...draft, deleteTargets: [] },
        expectedRevision: 1,
      });
      expect(mocks.client).not.toHaveBeenCalled();
    });
    it("requires fresh inventory for owner reconciliation and audits confirmed absence", async () => {
      let journal: Record<string, any> = { lost_role: { name: "Lost role", kind: "role" } };
      mocks.withSetupJournal.mockImplementation(async (_guildId, run) =>
        run(journal, async (next: Record<string, any>) => { journal = structuredClone(next); }));
      const inventoryResponse = await fetch(`${base}/server-setup/reconciliation/lost_role/inventory`);
      expect(inventoryResponse.status).toBe(200);
      const inventory = await inventoryResponse.json() as { inventoryFingerprint: string; canConfirmAbsent: boolean };
      expect(inventory.canConfirmAbsent).toBe(true);
      const response = await fetch(`${base}/server-setup/reconciliation/lost_role`, post({
        action: "confirm-absent",
        inventoryFingerprint: inventory.inventoryFingerprint,
        confirmed: true,
      }));
      expect(response.status).toBe(200);
      expect(journal.lost_role).toBeUndefined();
      expect(mocks.writeAudit).toHaveBeenCalledWith(expect.objectContaining({
        guildId,
        actorId,
        eventType: "server_setup.reconciliation_absent",
        targetId: "lost_role",
        detail: expect.objectContaining({ action: "confirm-absent", name: "Lost role", kind: "role" }),
      }));
    });
  });

  describe("guild emoji upload", () => {
    const validPng = `data:image/png;base64,${Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0]).toString("base64")}`;

    it("requires authentication before touching Discord", async () => {
      mocks.session.mockRejectedValue(new ModerationAuthError(401, "Authentication required"));
      const response = await fetch(`${base}/emojis`, post({ name: "cenusa", image: validPng }));
      expect(response.status).toBe(401);
      expect(mocks.access).not.toHaveBeenCalled();
      expect(mocks.emojiCreate).not.toHaveBeenCalled();
    });

    it("enforces CSRF and selected-guild owner access", async () => {
      mocks.csrf.mockImplementationOnce(() => { throw new ModerationAuthError(403, "CSRF required"); });
      expect((await fetch(`${base}/emojis`, post({ name: "cenusa", image: validPng }))).status).toBe(403);
      expect(mocks.emojiCreate).not.toHaveBeenCalled();

      mocks.access.mockRejectedValueOnce(new ModerationAuthError(403, "Owner only"));
      expect((await fetch(`${base}/emojis`, post({ name: "cenusa", image: validPng }))).status).toBe(403);
      expect(mocks.access).toHaveBeenLastCalledWith(guildId, actorId, "config");
      expect(mocks.emojiCreate).not.toHaveBeenCalled();
    });

    it.each([
      [{ name: "bad name!", image: validPng }, "invalid name"],
      [{ name: "cenusa", image: "data:text/html;base64,PGgxPm5vPC9oMT4=" }, "invalid MIME"],
      [{ name: "cenusa", image: `data:image/png;base64,${Buffer.alloc(256 * 1024 + 1).toString("base64")}` }, "oversized image"],
    ])("rejects %s (%s) without a Discord mutation", async (payload) => {
      const response = await fetch(`${base}/emojis`, post(payload));
      expect(response.status).toBe(400);
      expect(mocks.emojiCreate).not.toHaveBeenCalled();
    });

    it("creates the emoji on the authorized URL guild and returns refreshed metadata shape", async () => {
      const response = await fetch(`${base}/emojis`, post({ name: "cenusa", image: validPng }, { "x-csrf-token": "csrf" }));
      expect(response.status).toBe(201);
      expect(mocks.access).toHaveBeenCalledWith(guildId, actorId, "config");
      expect(mocks.emojiCreate).toHaveBeenCalledWith(expect.objectContaining({
        name: "cenusa",
        attachment: expect.any(Buffer),
      }));
      await expect(response.json()).resolves.toMatchObject({
        id: "888888888",
        name: "cenusa",
        markup: "<:cenusa:888888888>",
        url: expect.stringContaining("/888888888.png"),
      });

      mocks.emojiFetch.mockResolvedValue(new Map([
        ["888888888", { id: "888888888", name: "cenusa", animated: false }],
      ]));
      const metadataResponse = await fetch(`${base}/metadata`);
      expect(metadataResponse.status).toBe(200);
      await expect(metadataResponse.json()).resolves.toMatchObject({
        guild: { id: guildId },
        emojis: [{ id: "888888888", markup: "<:cenusa:888888888>" }],
      });
    });
  });

  it("requires a configuration revision and passes it to the compare-and-swap write", async () => {
    const init = { ...post(defaultModerationConfig), method: "PUT" };
    expect((await fetch(`${base}/config`, init)).status).toBe(428);
    expect(mocks.putConfig).not.toHaveBeenCalled();
    const response = await fetch(`${base}/config`, {
      ...init, headers: { ...init.headers, "if-match": '"3"' },
    });
    expect(response.status).toBe(200);
    expect(mocks.putConfig).toHaveBeenCalledWith(guildId, expect.any(Object), actorId, 3);
    expect(response.headers.get("etag")).toBe('"4"');
  });

  it("creates and connects one activity-log destination without changing unrelated config", async () => {
    const config = structuredClone(defaultModerationConfig);
    config.audit.enabled = true;
    config.audit.channelId = "555555555555555555";
    config.permissions.staffRoleIds = ["888888888888888888"];
    mocks.getConfig.mockResolvedValue({ config, version: 3 });
    const nextActivityLog = {
      ...config.activityLog,
      categoryId: "666666666666666666",
      categories: { ...config.activityLog.categories, messages: true },
      channelIds: { ...config.activityLog.channelIds, messages: "777777777777777777" },
    };
    mocks.provisionActivityLogChannels.mockResolvedValue({
      activityLog: nextActivityLog,
      created: [{ key: "activityLog.messages", id: "777777777777777777", name: "jurnal-mesaje", type: "text" }],
      reused: [{ key: "activityLog.category", id: "666666666666666666", name: "jurnal-server", type: "category" }],
    });
    mocks.putConfig.mockImplementation(async (_guildId, savedConfig) => ({ config: savedConfig, version: 4 }));

    const response = await fetch(`${base}/config/channels`, {
      ...post({ destination: "activityLog.messages" }, { "if-match": '"3"', "x-csrf-token": "csrf" }),
    });
    const result = await response.json();

    expect(response.status).toBe(201);
    expect(result).toMatchObject({
      destination: "activityLog.messages",
      created: true,
      channel: { id: "777777777777777777", type: "text" },
      config: { audit: { enabled: true, channelId: "555555555555555555" } },
    });
    expect(mocks.provisionActivityLogChannels).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      activityLog: expect.objectContaining({
        roleIds: [],
        categories: expect.objectContaining({ messages: true }),
      }),
      onlyCategories: ["messages"],
    }));
    expect(mocks.provisionModerationDestination).not.toHaveBeenCalled();
    expect(mocks.putConfig).toHaveBeenCalledWith(
      "123456789",
      expect.objectContaining({ activityLog: expect.objectContaining({ channelIds: expect.objectContaining({ messages: "777777777777777777" }) }) }),
      "987654321",
      3,
    );
  });

  it("creates a private moderation-system destination without requiring configured staff roles", async () => {
    const config = structuredClone(defaultModerationConfig);
    config.permissions.staffRoleIds = [];
    mocks.getConfig.mockResolvedValue({ config, version: 3 });
    config.autoMod.logChannelId = "777777777777777777";
    mocks.provisionModerationDestination.mockResolvedValue({
      moderationConfig: config,
      channel: { key: "autoMod.logChannelId", id: "777777777777777777", name: "mod-automod", type: "text" },
      created: true,
    });
    mocks.putConfig.mockImplementation(async (_guildId, savedConfig) => ({ config: savedConfig, version: 4 }));

    const response = await fetch(`${base}/config/channels`, {
      ...post({ destination: "autoMod.logChannelId" }, { "if-match": '"3"', "x-csrf-token": "csrf" }),
    });
    const result = await response.json();

    expect(response.status).toBe(201);
    expect(result).toMatchObject({
      destination: "autoMod.logChannelId",
      channel: { id: "777777777777777777" },
      config: { autoMod: { logChannelId: "777777777777777777" } },
    });
    expect(mocks.provisionModerationDestination).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      destination: "autoMod.logChannelId",
      moderationConfig: expect.any(Object),
    }));
    expect(mocks.loadProvisioningPermissions).not.toHaveBeenCalled();
    expect(mocks.provisionActivityLogChannels).not.toHaveBeenCalled();
  });

  it("rejects a stale channel-creation revision before provisioning anything", async () => {
    mocks.getConfig.mockResolvedValue({ config: structuredClone(defaultModerationConfig), version: 4 });
    const response = await fetch(`${base}/config/channels`, {
      ...post({ destination: "activityLog.security" }, { "if-match": '"3"', "x-csrf-token": "csrf" }),
    });

    expect(response.status).toBe(409);
    expect(mocks.client).not.toHaveBeenCalled();
    expect(mocks.provisionActivityLogChannels).not.toHaveBeenCalled();
    expect(mocks.provisionModerationDestination).not.toHaveBeenCalled();
    expect(mocks.putConfig).not.toHaveBeenCalled();
  });

  it("rejects unknown sections and fields instead of silently reporting a successful save", async () => {
    for (const payload of [
      { ...defaultModerationConfig, embed: { titleTemplate: "Lost title" } },
      { ...defaultModerationConfig, embeds: { ...defaultModerationConfig.embeds, titleTemplte: "Lost title" } },
    ]) {
      const response = await fetch(`${base}/config`, {
        ...post(payload, { "if-match": '"3"' }), method: "PUT",
      });
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({ error: expect.stringContaining("Unknown configuration field") });
    }
    expect(mocks.putConfig).not.toHaveBeenCalled();
  });

  it("checks the revision before any Discord configuration side effects", async () => {
    const config = structuredClone(defaultModerationConfig);
    config.activityLog.enabled = true;
    config.activityLog.roleIds = ["111111111111111111"];
    const response = await fetch(`${base}/config`, {
      ...post(config, { "if-match": '"2"' }), method: "PUT",
    });
    expect(response.status).toBe(409);
    expect(mocks.client).not.toHaveBeenCalled();
    expect(mocks.putConfig).not.toHaveBeenCalled();
  });

  it("resets only the authorized guild configuration to defaults without touching case or audit history", async () => {
    const previousConfig = structuredClone(defaultModerationConfig);
    previousConfig.embeds.titleTemplate = "Server-specific title";
    previousConfig.cases.retentionDays = 45;
    mocks.getConfig.mockResolvedValue({ config: previousConfig, version: 3 });
    mocks.putConfig.mockImplementation(async (_guildId, config) => ({ config, version: 4 }));

    const response = await fetch(`${base}/config`, {
      ...post({}, { "if-match": '"3"' }),
      method: "PUT",
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ config: defaultModerationConfig });
    expect(mocks.putConfig).toHaveBeenCalledWith(guildId, defaultModerationConfig, actorId, 3);
    expect(mocks.listCases).not.toHaveBeenCalled();
    expect(mocks.listAudit).not.toHaveBeenCalled();
  });

  it("allows an embed-only save when an old configured channel was deleted from Discord", async () => {
    const config = structuredClone(defaultModerationConfig);
    config.audit.channelId = "555555555555555555";
    mocks.getConfig.mockResolvedValue({ config, version: 3 });
    const next = structuredClone(config);
    next.embeds.titleTemplate = "Updated title";
    const response = await fetch(`${base}/config`, {
      ...post(next, { "if-match": '"3"' }), method: "PUT",
    });
    expect(response.status).toBe(200);
    expect(mocks.putConfig).toHaveBeenCalledWith(guildId, next, actorId, 3);
  });

  it("announces module activation when a settings page saves through the full-config endpoint", async () => {
    const channelId = "555555555555555555";
    const previousConfig = structuredClone(defaultModerationConfig);
    previousConfig.audit.channelId = channelId;
    previousConfig.audit.enabled = false;
    const config = structuredClone(previousConfig);
    config.escalation.enabled = true;
    mocks.getConfig.mockResolvedValue({ config: previousConfig, version: 3 });
    mocks.putConfig.mockResolvedValue({ config, version: 4 });

    const send = vi.fn().mockResolvedValue({});
    const channel = { isTextBased: () => true, send };
    const guild = {
      id: guildId,
      ownerId: actorId,
      members: { me: { permissions: { has: () => false } } },
      roles: { fetch: vi.fn().mockResolvedValue(new Map()) },
      channels: {
        cache: new Map([[channelId, channel]]),
        fetch: vi.fn().mockImplementation(async (id?: string) =>
          id ? channel : new Map([[channelId, channel]]),
        ),
      },
      emojis: { fetch: mocks.emojiFetch, create: mocks.emojiCreate },
    };
    mocks.client.mockReturnValue({
      isReady: () => true,
      options: { intents: { has: () => true } },
      guilds: { cache: new Map([[guildId, guild]]), fetch: vi.fn().mockResolvedValue(guild) },
    });

    const response = await fetch(`${base}/config`, {
      ...post(config, { "if-match": '"3"' }),
      method: "PUT",
    });

    expect(response.status).toBe(200);
    const result = await response.json() as {
      notification: { status: string; modules: string[] };
    };
    expect(result.notification).toEqual({ status: "sent", modules: ["Escaladarea"] });
    expect(send).toHaveBeenCalledOnce();
  });

  it.each([
    "protection",
    "autoMod",
    "wordFilter",
    "linkBlock",
    "antiRaid",
    "antiSpam",
    "antiFlood",
    "suspiciousBehavior",
    "ai",
    "manualTools",
    "cases",
    "audit",
    "escalation",
    "embeds",
  ] as const)("saves disabling the %s protection toggle and returns the new revision", async (key) => {
    const initialConfig = structuredClone(defaultModerationConfig);
    initialConfig.protection.enabled = true;
    initialConfig.autoMod.enabled = true;
    initialConfig.autoMod.wordFilter.enabled = true;
    initialConfig.autoMod.linkBlock.enabled = true;
    initialConfig.antiRaid.enabled = true;
    initialConfig.antiSpam.enabled = true;
    initialConfig.antiFlood.enabled = true;
    initialConfig.ai.enabled = true;
    initialConfig.suspiciousBehavior.enabled = true;
    initialConfig.manualTools.enabled = true;
    initialConfig.cases.enabled = true;
    initialConfig.audit.enabled = true;
    initialConfig.escalation.enabled = true;
    initialConfig.embeds.enabled = true;
    mocks.getConfig.mockResolvedValue({ config: initialConfig, version: 8 });
    mocks.putProtectionToggle.mockImplementation(async (_guildId, key, enabled, _updatedBy) => {
      const config = structuredClone(initialConfig);
      if (key === "protection") config.protection.enabled = enabled;
      else if (key === "autoMod") config.autoMod.enabled = enabled;
      else if (key === "wordFilter") config.autoMod.wordFilter.enabled = enabled;
      else if (key === "linkBlock") config.autoMod.linkBlock.enabled = enabled;
      else if (key === "antiRaid") config.antiRaid.enabled = enabled;
      else if (key === "antiSpam") config.antiSpam.enabled = enabled;
      else if (key === "antiFlood") config.antiFlood.enabled = enabled;
      else if (key === "suspiciousBehavior") config.suspiciousBehavior.enabled = enabled;
      else if (key === "ai") config.ai.enabled = enabled;
      else if (key === "manualTools") config.manualTools.enabled = enabled;
      else if (key === "cases") config.cases.enabled = enabled;
      else if (key === "audit") config.audit.enabled = enabled;
      else if (key === "escalation") config.escalation.enabled = enabled;
      else config.embeds.enabled = enabled;
      return {
        config,
        previousConfig: structuredClone(initialConfig),
        version: 9,
      };
    });

    const response = await fetch(`${base}/protection-toggle`, {
      ...post({ key, enabled: false }),
      method: "PUT",
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("etag")).toBe('"9"');
    const result = await response.json() as { config: typeof initialConfig; version: number };
    expect(result.version).toBe(9);
    expect(result.config).toEqual(expect.objectContaining({
      protection: expect.objectContaining({ enabled: key === "protection" ? false : true }),
      ai: expect.objectContaining({ enabled: key === "ai" ? false : true }),
      antiRaid: expect.objectContaining({ enabled: key === "antiRaid" ? false : true }),
      antiSpam: expect.objectContaining({ enabled: key === "antiSpam" ? false : true }),
      antiFlood: expect.objectContaining({ enabled: key === "antiFlood" ? false : true }),
      suspiciousBehavior: expect.objectContaining({ enabled: key === "suspiciousBehavior" ? false : true }),
      manualTools: expect.objectContaining({ enabled: key === "manualTools" ? false : true }),
      cases: expect.objectContaining({ enabled: key === "cases" ? false : true }),
      audit: expect.objectContaining({ enabled: key === "audit" ? false : true }),
      escalation: expect.objectContaining({ enabled: key === "escalation" ? false : true }),
      embeds: expect.objectContaining({ enabled: key === "embeds" ? false : true }),
    }));
    expect(result.config.autoMod.enabled).toBe(key === "autoMod" ? false : true);
    expect(result.config.autoMod.wordFilter.enabled).toBe(key === "wordFilter" ? false : true);
    expect(result.config.autoMod.linkBlock.enabled).toBe(key === "linkBlock" ? false : true);
    expect(mocks.putProtectionToggle).toHaveBeenCalledWith(guildId, key, false, actorId);
  });

  it("uses the atomic store mutation for a toggle instead of a stale full-config write", async () => {
    const config = structuredClone(defaultModerationConfig);
    config.protection.enabled = false;
    config.ai.enabled = true;
    mocks.putProtectionToggle.mockResolvedValue({
      config,
      previousConfig: structuredClone(config),
      version: 5,
    });

    const response = await fetch(`${base}/protection-toggle`, {
      ...post({ key: "protection", enabled: false }),
      method: "PUT",
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("etag")).toBe('"5"');
    const result = await response.json() as { config: typeof config; version: number };
    expect(result.version).toBe(5);
    expect(result.config).toEqual(config);
    expect(mocks.putProtectionToggle).toHaveBeenCalledWith(guildId, "protection", false, actorId);
    expect(mocks.putConfig).not.toHaveBeenCalled();
  });

  it("announces a newly enabled module in the configured audit channel without pinging anyone", async () => {
    const channelId = "555555555555555555";
    const previousConfig = structuredClone(defaultModerationConfig);
    previousConfig.protection.enabled = true;
    previousConfig.audit.channelId = channelId;
    previousConfig.audit.enabled = false;
    const config = structuredClone(previousConfig);
    config.antiRaid.enabled = true;
    mocks.putProtectionToggle.mockResolvedValue({ config, previousConfig, version: 5 });

    const send = vi.fn().mockResolvedValue({});
    const channel = { isTextBased: () => true, send };
    const guild = {
      id: guildId,
      members: { me: { permissions: { has: () => false } } },
      channels: { cache: new Map(), fetch: vi.fn().mockResolvedValue(channel) },
    };
    mocks.client.mockReturnValue({
      isReady: () => true,
      options: { intents: { has: () => true } },
      guilds: { cache: new Map(), fetch: vi.fn().mockResolvedValue(guild) },
    });

    const response = await fetch(`${base}/protection-toggle`, {
      ...post({ key: "antiRaid", enabled: true }),
      method: "PUT",
    });

    expect(response.status).toBe(200);
    const result = await response.json() as {
      notification: { status: string; module: string };
    };
    expect(result.notification).toEqual({ status: "sent", modules: ["Anti-Raid"] });
    expect(send).toHaveBeenCalledWith(expect.objectContaining({
      content: expect.stringContaining("Anti-Raid activat"),
      allowedMentions: { parse: [] },
    }));
  });

  it("persists all custom ticket flows and returns them unchanged after a later GET", async () => {
    const payload = botControlPayload();
    const provisioningPermissions = {
      gameplay: {
        roleIds: ["222222222"],
        readMessageHistory: true,
        sendMessages: false,
        rolePermissions: {
          "222222222": { viewChannel: true, readMessageHistory: true, sendMessages: false },
        },
      },
    };
    payload.provisioningPermissions = provisioningPermissions;
    mocks.loadProvisioningPermissions.mockResolvedValue(provisioningPermissions);
    const putResponse = await fetch(`${base}/bot-control`, {
      ...post(payload),
      method: "PUT",
      headers: { "content-type": "application/json", "x-csrf-token": "csrf" },
    });

    expect(putResponse.status).toBe(200);
    expect(mocks.saveTicketConfig).toHaveBeenCalledWith(guildId, expect.objectContaining({
      staffReviewRoleId: "555555555",
    }));
    expect(mocks.saveTicketConfig.mock.calls[0]?.[1].flows).toEqual(
      expect.objectContaining({
        staff: expect.objectContaining({ mode: "custom" }),
        partnership: expect.objectContaining({ mode: "custom" }),
        help_report: expect.objectContaining({ mode: "custom" }),
      }),
    );
    expect(mocks.saveProvisioningPermissions).toHaveBeenCalledWith(guildId, provisioningPermissions);

    const getResponse = await fetch(`${base}/bot-control`);
    expect(getResponse.status).toBe(200);
    const result = await getResponse.json() as BotControlResponse;
    expect(result.provisioningPermissions).toEqual(provisioningPermissions);
    expect(result.tickets.staffReviewRoleId).toBe("555555555");
    expect(result.tickets.alliancePublicChannelId).toBe("666666666");
    expect(result.tickets.flows.staff.completionAction).toBe("notify_staff");
    expect(result.tickets.flows.partnership.completionAction).toBe("keep_open");
    expect(result.tickets.flows.help_report.completionAction).toBe("lock");
    expect(result.tickets.flows.staff.questions.map((question: { key: string }) => question.key))
      .toEqual(["staff_first", "staff_second"]);
    expect(result.tickets.flows.partnership.questions.map((question: { key: string }) => question.key))
      .toEqual(["partnership_first", "partnership_second"]);
    expect(result.tickets.flows.help_report.questions.map((question: { key: string }) => question.key))
      .toEqual(["help_first", "help_second"]);
    expect(result.tickets.flows.staff.title).toBe("Staff title");
    expect(result.tickets.flows.partnership.staffNotificationMessage).toBe("Partnership staff");
  });

  it("requires Manage Channels and persists the hybrid provisioning result", async () => {
    const guild = {
      members: { me: { permissions: { has: vi.fn().mockReturnValue(false) } } },
    };
    mocks.client.mockReturnValue({
      isReady: () => true,
      options: { intents: { has: () => true } },
      guilds: { fetch: vi.fn().mockResolvedValue(guild) },
    });
    const denied = await fetch(`${base}/bot-control/provision-channels`, post({}));
    expect(denied.status).toBe(403);
    expect(mocks.provisionGuildChannels).not.toHaveBeenCalled();

    guild.members.me.permissions.has.mockReturnValue(true);
    const response = await fetch(`${base}/bot-control/provision-channels`, post({}));
    expect(response.status).toBe(200);
    expect(mocks.provisionGuildChannels).toHaveBeenCalledWith(guild, expect.objectContaining({
      channelConfig: { main: "111111111" },
    }));
    expect(mocks.saveChannelConfig).toHaveBeenCalledWith(guildId, { main: "111111111" });
    expect(mocks.saveVerificationConfig).toHaveBeenCalledWith(guildId, expect.objectContaining({ channelId: "777777777" }));
    const result = await response.json() as { provisioning: { created: unknown[] } };
    expect(result.provisioning.created).toHaveLength(1);
  });

  it("publishes the verification panel after its channel is saved and routed", async () => {
    const verification = {
      enabled: true, channelId: "777777777", roleId: "444444444",
      title: "Verificare", message: "Confirmă", buttonLabel: "Verifică", buttonEmoji: "✅",
      successMessage: "Gata", alreadyVerifiedMessage: "Deja", panelMessageId: "",
    };
    mocks.provisionGuildChannels.mockResolvedValueOnce({
      channelConfig: { main: "111111111" },
      ticketConfig: structuredClone(DEFAULT_TICKET_CONFIG),
      moderationConfig: structuredClone(defaultModerationConfig),
      verification, created: [], reused: [],
    });
    const response = await fetch(`${base}/bot-control/provision-channels`, post({ categories: ["verification", "admin"] }));
    expect(response.status).toBe(200);
    expect(mocks.saveChannelConfig).toHaveBeenCalledWith(guildId, { main: "111111111" });
    expect(mocks.initChannelConfig).toHaveBeenCalledWith(guildId);
    expect(mocks.publishVerificationPanel).toHaveBeenCalledWith(expect.anything(), guildId, verification);
    expect(mocks.saveVerificationConfig.mock.invocationCallOrder[0]).toBeLessThan(mocks.publishVerificationPanel.mock.invocationCallOrder[0]);
    expect(await response.json()).toMatchObject({
      verification: { channelId: "777777777", panelMessageId: "888888888" },
      provisioning: { verificationPanel: "published" },
    });
  });

  it("saves the dedicated daily statistics channel provisioned for reports", async () => {
    const verification = {
      enabled: false, channelId: "777777777", roleId: "", title: "Verificare", message: "Mesaj",
      buttonLabel: "Verifică", buttonEmoji: "✅", successMessage: "Gata", alreadyVerifiedMessage: "Deja", panelMessageId: "",
    };
    mocks.provisionGuildChannels.mockResolvedValueOnce({
      channelConfig: { main: "111111111" },
      ticketConfig: structuredClone(DEFAULT_TICKET_CONFIG),
      moderationConfig: structuredClone(defaultModerationConfig),
      verification,
      dailyStatsChannelId: "222222222",
      created: [{ key: "dailyStats.channelId", id: "222222222", name: "statistici-zilnice", type: "text" }],
      reused: [],
    });

    const response = await fetch(`${base}/bot-control/provision-channels`, post({ categories: ["reports"] }));

    expect(response.status).toBe(200);
    expect(mocks.provisionGuildChannels).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      dailyStats: expect.objectContaining({ channelId: expect.any(String) }),
    }));
    expect(mocks.saveDailyStatsEmbedConfig).toHaveBeenCalledWith(
      guildId,
      expect.objectContaining({ channelId: "222222222" }),
    );
    expect(await response.json()).toMatchObject({ dailyStats: { channelId: "222222222" } });
  });

  it("does not publish on unrelated provisioning or when verification is disabled", async () => {
    const unrelated = await fetch(`${base}/bot-control/provision-channels`, post({ categories: ["admin"] }));
    expect(unrelated.status).toBe(200);
    expect(await unrelated.json()).toMatchObject({ provisioning: { verificationPanel: "not_requested" } });
    const retiredGame = await fetch(`${base}/bot-control/provision-channels`, post({ categories: ["gameplay"] }));
    expect(retiredGame.status).toBe(400);
    const disabled = await fetch(`${base}/bot-control/provision-channels`, post({ categories: ["verification"] }));
    expect(disabled.status).toBe(200);
    expect(await disabled.json()).toMatchObject({ provisioning: { verificationPanel: "disabled" } });
    expect(mocks.publishVerificationPanel).not.toHaveBeenCalled();
  });

  it("reports a partial result when the verification channel was saved but panel publication fails", async () => {
    mocks.provisionGuildChannels.mockResolvedValueOnce({
      channelConfig: { main: "111111111" },
      ticketConfig: structuredClone(DEFAULT_TICKET_CONFIG),
      moderationConfig: structuredClone(defaultModerationConfig),
      verification: {
        enabled: true, channelId: "777777777", roleId: "444444444",
        title: "Verificare", message: "Confirmă", buttonLabel: "Verifică", buttonEmoji: "✅",
        successMessage: "Gata", alreadyVerifiedMessage: "Deja", panelMessageId: "",
      }, created: [], reused: [],
    });
    mocks.publishVerificationPanel.mockRejectedValueOnce(new Error("missing Send Messages"));
    const response = await fetch(`${base}/bot-control/provision-channels`, post({ categories: ["verification"] }));
    expect(response.status).toBe(207);
    expect(await response.json()).toMatchObject({ provisioning: { verificationPanel: "failed" } });
    expect(mocks.saveVerificationConfig).toHaveBeenCalledOnce();
  });

  it("loads verified members through Discord REST instead of the rate-limited gateway request", async () => {
    const roleId = "444444444";
    const restGet = vi.fn().mockResolvedValue([
      {
        nick: "Membru verificat",
        roles: [roleId],
        joined_at: "2026-09-19T12:00:00.000Z",
        user: {
          id: "888888888",
          username: "verified-user",
          global_name: "Membru verificat",
          avatar: null,
          bot: false,
        },
      },
      {
        roles: [roleId],
        user: {
          id: "999999999",
          username: "bot-user",
          global_name: "Bot",
          avatar: null,
          bot: true,
        },
      },
    ]);
    const role = { id: roleId, name: "Verificat" };
    mocks.loadVerificationConfig.mockResolvedValue({ enabled: true, roleId });
    mocks.client.mockReturnValue({
      isReady: () => true,
      rest: { get: restGet },
      guilds: {
        fetch: vi.fn().mockResolvedValue({
          roles: { fetch: vi.fn().mockResolvedValue(role) },
        }),
      },
    });

    const response = await fetch(`${base}/verification/members`);
    expect(response.status).toBe(200);
    expect(restGet).toHaveBeenCalledWith(
      expect.stringContaining(guildId),
      expect.objectContaining({ query: expect.any(URLSearchParams) }),
    );
    const result = await response.json() as {
      total: number;
      members: Array<{ id: string; displayName: string; joinedAt: string | null }>;
    };
    expect(result.total).toBe(1);
    expect(result.members).toEqual([
      expect.objectContaining({
        id: "888888888",
        displayName: "Membru verificat",
        joinedAt: "2026-09-19T12:00:00.000Z",
      }),
    ]);
  });

  describe("manual verification of several members", () => {
    const roleId = "444444444";
    const categoryId = "555555555";
    const staffRoleId = "666666666";
    const role = (id: string, position: number, elevated = false) => ({
      id, name: `rol-${id}`, managed: false, position, permissions: { any: () => elevated },
    });

    function verificationGuild(members: Record<string, string[]>) {
      const given = new Map<string, string[]>();
      const actualRoles = new Map(Object.entries(members).map(([id, roleIds]) => [id, new Set(roleIds)]));
      const roles = new Map([[roleId, role(roleId, 2)], [categoryId, role(categoryId, 3)], [staffRoleId, role(staffRoleId, 4, true)]]);
      const botMember = { permissions: { has: () => true }, roles: { highest: { position: 10 } } };
      const guild = {
        id: guildId,
        members: {
          me: botMember,
          fetchMe: vi.fn(async () => botMember),
          fetch: vi.fn(async (input: string | { user: string; force?: boolean }) => {
            const id = typeof input === "string" ? input : input.user;
            if (!members[id]) throw Object.assign(new Error("Unknown Member"), { code: 10007 });
            return {
              id, displayName: `Membru ${id}`, user: { bot: false },
              roles: {
                cache: new Map([...(actualRoles.get(id) ?? new Set())].map((item) => [item, { id: item }])),
                add: vi.fn(async (list: Array<{ id: string }>) => {
                  given.set(id, list.map((item) => item.id));
                  for (const item of list) actualRoles.get(id)?.add(item.id);
                }),
              },
            };
          }),
        },
        roles: { fetch: vi.fn(async (id: string) => roles.get(id) ?? null) },
        channels: {
          fetch: vi.fn(async (id?: string) => id
            ? Object.assign(Object.create(TextChannel.prototype) as TextChannel, { guildId, permissionsFor: () => ({ has: () => true }) })
            : new Map()),
        },
      };
      mocks.client.mockReturnValue({
        isReady: () => true,
        guilds: { cache: new Map([[guildId, guild]]), fetch: vi.fn(async () => guild) },
      });
      return given;
    }

    it("verifies new members and gives the verified ones only the roles they miss", async () => {
      mocks.loadVerificationConfig.mockResolvedValue({ enabled: true, roleId, extraRoleIds: [categoryId] });
      const given = verificationGuild({ "111111111": [], "222222222": [roleId], "333333333": [roleId, categoryId] });

      const response = await fetch(`${base}/verification/members/verify`, post({
        userIds: ["111111111", "222222222", "333333333", "999999999"],
        roleIds: [categoryId, staffRoleId],
      }, { "x-csrf-token": "csrf" }));

      expect(response.status).toBe(200);
      const result = await response.json() as Record<string, unknown> & { results: Array<{ userId: string; result: string }> };
      expect(result).toMatchObject({ roleId, verified: 1, updated: 1, unchanged: 1, failed: 1 });
      expect(result.results.map((item) => item.result)).toEqual(["verified", "updated", "unchanged", "failed"]);
      expect(result.unavailableRoles).toEqual([{ roleId: staffRoleId, reason: "Rolul are drepturi de staff și nu se dă la verificare." }]);
      expect(given.get("111111111")).toEqual([roleId, categoryId]);
      expect(given.get("222222222")).toEqual([categoryId]);
      expect(given.has("333333333")).toBe(false);
      expect(mocks.csrf).toHaveBeenCalled();
    });

    it("refuses more members than one request may verify", async () => {
      const userIds = Array.from({ length: 26 }, (_, index) => String(100000000 + index));
      const response = await fetch(`${base}/verification/members/verify`, post({ userIds }, { "x-csrf-token": "csrf" }));
      expect(response.status).toBe(400);
    });

    it("says so when the verification role is not set", async () => {
      mocks.loadVerificationConfig.mockResolvedValue({ enabled: false, roleId: "" });
      verificationGuild({ "111111111": [] });
      const response = await fetch(`${base}/verification/members/verify`, post({ userIds: ["111111111"] }, { "x-csrf-token": "csrf" }));
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: "Verificarea nu este configurată pentru acest server." });
    });

    it("refuses to save a new extra role that carries staff powers", async () => {
      mocks.loadVerificationConfig.mockResolvedValue({ enabled: false, roleId, extraRoleIds: [] });
      verificationGuild({});
      const payload = botControlPayload();
      const response = await fetch(`${base}/bot-control`, {
        ...post({
          ...payload,
          verification: {
            enabled: false, channelId: "", roleId, title: "Verificare", message: "Confirmă", buttonLabel: "Verifică",
            buttonEmoji: "✅", successMessage: "Gata", alreadyVerifiedMessage: "Deja", imageUrl: "", thumbnailUrl: "",
            panelMessageId: "", extraRoleIds: [staffRoleId],
          },
        }),
        method: "PUT",
        headers: { "content-type": "application/json", "x-csrf-token": "csrf" },
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: expect.stringContaining("drepturi de staff") });
      expect(mocks.saveTicketConfig).not.toHaveBeenCalled();
    });
  });

  describe("the bot's own tickets", () => {
    const put = (payload: unknown) => fetch(`${base}/bot-control`, {
      ...post(payload), method: "PUT", headers: { "content-type": "application/json", "x-csrf-token": "csrf" },
    });
    const tickets = (patch: Record<string, unknown> = {}) => ({
      enabled: true, panelChannelId: "123456789012345678", panelMessageId: "", panelTitle: "🎫 Tichete", panelDescription: "Alege",
      color: "#d8a964", staffRoleIds: ["223456789012345678"], logChannelId: "", maxOpenPerUser: 1, deleteAfterClose: true,
      rating: { enabled: true, question: "Cum a fost?" },
      categories: [{ id: "ajutor", label: "Ajutor", emoji: "🙋", description: "", parentId: "", staffRoleIds: [], welcome: "Salut", askReason: false }],
      ...patch,
    });

    it("are read with the bot settings, off by default with four categories", async () => {
      mocks.loadSupportTicketsSetting.mockResolvedValueOnce(null);
      const body = await (await fetch(`${base}/bot-control`)).json() as { supportTickets: { enabled: boolean; categories: unknown[] } };
      expect(body.supportTickets.enabled).toBe(false);
      expect(body.supportTickets.categories).toHaveLength(4);
    });

    it("need a staff role and a category when switched on; the panel's message id stays the bot's", async () => {
      mocks.saveSupportTicketsSetting.mockClear();
      expect((await put({ ...botControlPayload(), supportTickets: tickets({ staffRoleIds: [] }) })).status).toBe(400);
      expect((await put({ ...botControlPayload(), supportTickets: tickets({ categories: [] }) })).status).toBe(400);
      expect(mocks.saveSupportTicketsSetting).not.toHaveBeenCalled();
      mocks.loadSupportTicketsSetting.mockResolvedValue({ panelMessageId: "323456789012345678" });
      expect((await put({ ...botControlPayload(), supportTickets: tickets({ panelMessageId: "" }) })).status).toBe(200);
      expect(mocks.saveSupportTicketsSetting).toHaveBeenCalledWith(guildId, expect.objectContaining({ enabled: true, panelMessageId: "323456789012345678" }));
      mocks.loadSupportTicketsSetting.mockResolvedValue(null);
      mocks.saveSupportTicketsSetting.mockClear();
      expect((await put(botControlPayload())).status).toBe(200);
      expect(mocks.saveSupportTicketsSetting).not.toHaveBeenCalled();
      });
    });

  describe("themed channel names", () => {
    const send = (method: string, path: string, payload: unknown) => fetch(`${base}${path}`, {
      ...post(payload), method, headers: { "content-type": "application/json", "x-csrf-token": "csrf" },
    });
    it("are read with the catalog of every channel the panel creates", async () => {
      mocks.loadChannelNamesSetting.mockResolvedValueOnce({ theme: "medieval", names: { "activityLog.messages": "cronica" } });
      const body = await (await fetch(`${base}/channel-names`)).json() as { theme: string; names: Record<string, string>; catalog: Array<{ key: string }>; aiAvailable: boolean };
      expect(body.theme).toBe("medieval");
      expect(body.names).toEqual({ "activityLog.messages": "cronica" });
      expect(body.catalog.some((entry) => entry.key === "category.admin")).toBe(true);
      expect(body.catalog.some((entry) => entry.key === "category.gameplay")).toBe(false);
    });
    it("are saved cleaned, and an unknown channel is refused", async () => {
      mocks.saveChannelNamesSetting.mockClear();
      expect((await send("PUT", "/channel-names", { theme: "x", names: { "nu.exista": "y" } })).status).toBe(400);
      expect(mocks.saveChannelNamesSetting).not.toHaveBeenCalled();
      const saved = await send("PUT", "/channel-names", { theme: " medieval ", names: { "activityLog.messages": "Cronica Scrisorilor" } });
      expect(saved.status).toBe(200);
      expect(mocks.saveChannelNamesSetting).toHaveBeenCalledWith(guildId, { theme: "medieval", names: { "activityLog.messages": "cronica-scrisorilor" } });
    });
    it("asking the AI without a theme is refused", async () => {
      expect((await send("POST", "/channel-names/suggest", { theme: "" })).status).toBe(400);
    });
  });

  describe("the top of the most active members", () => {
    const put = (payload: unknown) => fetch(`${base}/bot-control`, {
      ...post(payload), method: "PUT", headers: { "content-type": "application/json", "x-csrf-token": "csrf" },
    });
    const top = { enabled: true, channelId: "", intervalDays: 3, limit: 5, includeVoice: false, mention: false, color: "#112233" };

    it("is read with the bot settings, off by default", async () => {
      mocks.loadActiveTopSettings.mockResolvedValueOnce(null);
      const body = await (await fetch(`${base}/bot-control`)).json() as { activeTop: { enabled: boolean; intervalDays: number } };
      expect(body.activeTop).toMatchObject({ enabled: false, intervalDays: 7, limit: 10 });
    });

    it("needs a channel when switched on, is saved when sent and left alone when a page does not send it", async () => {
      mocks.saveActiveTopSettings.mockClear();
      expect((await put({ ...botControlPayload(), activeTop: top })).status).toBe(400);
      expect(mocks.saveActiveTopSettings).not.toHaveBeenCalled();
      const saved = await put({ ...botControlPayload(), activeTop: { ...top, enabled: false } });
      expect(saved.status).toBe(200);
      expect(mocks.saveActiveTopSettings).toHaveBeenCalledWith(guildId, { ...top, enabled: false });
      mocks.saveActiveTopSettings.mockClear();
      expect((await put(botControlPayload())).status).toBe(200);
      expect(mocks.saveActiveTopSettings).not.toHaveBeenCalled();
    });

    it("refuses an interval outside 1–7 days", async () => {
      expect((await put({ ...botControlPayload(), activeTop: { ...top, enabled: false, intervalDays: 9 } })).status).toBe(400);
    });
  });

  it("keeps the bot's look and self-repair to its owner, on the main server only", async () => {
    const json = { "content-type": "application/json", "x-csrf-token": "csrf" };
    for (const userId of ["123456789012345678", SUPER_ADMIN_ID]) {
      mocks.session.mockResolvedValue({ userId, csrfToken: "csrf" });
      const where = userId === SUPER_ADMIN_ID ? base : base.replace(guildId, MAIN_GUILD_ID);
      const answers = await Promise.all([
        fetch(`${where}/bot-look`), fetch(`${where}/bot-look/craciun/banner`), fetch(`${where}/self-check`),
        fetch(`${where}/bot-look`, { method: "PUT", headers: json, body: JSON.stringify({ pinned: "craciun" }) }),
        fetch(`${where}/self-check`, { method: "POST", headers: json, body: JSON.stringify({ enabled: false }) }),
      ]);
      expect(answers.map((answer) => answer.status)).toEqual([404, 404, 404, 404, 404]);
    }
  });

  describe("the Oracle's settings", () => {
    const oracle = {
      enabled: true,
      chat: { channelIds: ["777777777"], replyToReplies: false, tasks: false, tone: "sobru", length: "scurt", cooldownSeconds: 30 },
      prophecy: { commandEnabled: false, dailyLimit: 2, daily: { enabled: false, channelId: "", hour: 8, timeZone: "Europe/Paris" } },
      community: { dailyQuestion: { enabled: false, channelId: "", hour: 20, timeZone: "Europe/Paris", useOwnQuestions: true, ownQuestions: ["Ce faci azi?"] } },
    };

    it("are read with the bot settings, with defaults for a server that never chose them", async () => {
      const response = await fetch(`${base}/bot-control`);
      expect(response.status).toBe(200);
      const body = await response.json() as { oracle: { enabled: boolean; chat: { tone: string; channelIds: string[] } } };
      expect(body.oracle).toMatchObject({ enabled: true, chat: { tone: "implicit", channelIds: [] } });
    });

    it("are saved when sent and kept when a page does not send them", async () => {
      const put = (payload: unknown) => fetch(`${base}/bot-control`, {
        ...post(payload), method: "PUT", headers: { "content-type": "application/json", "x-csrf-token": "csrf" },
      });
      const saved = await put({ ...botControlPayload(), oracle });
      expect(saved.status).toBe(200);
      expect(mocks.saveOracleSettings).toHaveBeenCalledWith(guildId, oracle);
      expect((await saved.json() as { oracle: unknown }).oracle).toEqual(oracle);

      mocks.saveOracleSettings.mockClear();
      const without = await put(botControlPayload());
      expect(without.status).toBe(200);
      expect(mocks.saveOracleSettings).not.toHaveBeenCalled();
    });

    it("refuse a daily prophecy without its channel and an unknown time zone", async () => {
      const put = (payload: unknown) => fetch(`${base}/bot-control`, {
        ...post(payload), method: "PUT", headers: { "content-type": "application/json", "x-csrf-token": "csrf" },
      });
      const noChannel = await put({ ...botControlPayload(), oracle: { ...oracle, prophecy: { ...oracle.prophecy, daily: { ...oracle.prophecy.daily, enabled: true } } } });
      expect(noChannel.status).toBe(400);
      const badZone = await put({ ...botControlPayload(), oracle: { ...oracle, prophecy: { ...oracle.prophecy, daily: { ...oracle.prophecy.daily, timeZone: "Mars/Olympus" } } } });
      expect(badZone.status).toBe(400);
      expect(mocks.saveOracleSettings).not.toHaveBeenCalled();
    });

    it("refuse a daily question without its channel or without questions of its own", async () => {
      const put = (payload: unknown) => fetch(`${base}/bot-control`, {
        ...post(payload), method: "PUT", headers: { "content-type": "application/json", "x-csrf-token": "csrf" },
      });
      const question = (patch: Record<string, unknown>) => ({ ...oracle, community: { dailyQuestion: { ...oracle.community.dailyQuestion, ...patch } } });
      expect((await put({ ...botControlPayload(), oracle: question({ enabled: true }) })).status).toBe(400);
      expect((await put({ ...botControlPayload(), oracle: question({ enabled: true, channelId: "123456789012345678", ownQuestions: [] }) })).status).toBe(400);
      expect(mocks.saveOracleSettings).not.toHaveBeenCalled();
    });
  });

  it("round-trips a fresh empty alliance message instead of rejecting the whole bot configuration", async () => {
    const payload = botControlPayload();
    payload.allianceRecruitmentText = "";
    const response = await fetch(`${base}/bot-control`, {
      ...post(payload),
      method: "PUT",
      headers: { "content-type": "application/json", "x-csrf-token": "csrf" },
    });

    expect(response.status).toBe(200);
    expect(mocks.saveAllianceRecruitmentText).toHaveBeenCalledWith(guildId, "");
    expect(mocks.initChannelConfig).toHaveBeenCalledWith(guildId);
  });

  it("saves empty bot and ticket channel destinations without restoring defaults", async () => {
    const payload = botControlPayload();
    const channels = {
      main: "",
      event: "",
      boss: "",
      trader: "",
      eventTop: "",
      bossTop: "",
      council: "",
      fratia: "",
    };
    const categories = { staff: "", partnership: "", help_report: "", appeal: "" };
    const requestPayload = {
      ...payload,
      channels,
      tickets: {
        ...payload.tickets,
        categories,
        alliancePublicChannelId: "",
        allianceOwnerGuildId: "",
      },
    };

    const response = await fetch(`${base}/bot-control`, {
      ...post(requestPayload),
      method: "PUT",
      headers: { "content-type": "application/json", "x-csrf-token": "csrf" },
    });

    expect(response.status).toBe(200);
    expect(mocks.saveChannelConfig).toHaveBeenCalledWith(guildId, channels);
    expect(mocks.saveTicketConfig).toHaveBeenCalledWith(guildId, expect.objectContaining({
      categories: { staff: "", partnership: "", help_report: "", appeal: "" },
      alliancePublicChannelId: "",
      // Publishing alliances is switched off on this server.
      allianceOwnerGuildId: "",
    }));
    const result = await response.json() as BotControlResponse;
    expect(result.channels).toEqual(channels);
    expect(result.tickets.categories).toEqual(categories);
    expect(result.tickets.alliancePublicChannelId).toBe("");
  });

  it("allows unrelated bot-control saves when an unchanged daily-stats channel is no longer available", async () => {
    const staleChannelId = "777777777";
    const staleDailyStats = { ...mocks.defaultDailyStatsConfig, channelId: staleChannelId };
    mocks.loadDailyStatsEmbedConfig.mockResolvedValue(staleDailyStats);
    const fetchChannel = vi.fn(async () => null);
    mocks.client.mockReturnValue({
      isReady: () => true,
      guilds: {
        cache: new Map(),
        fetch: vi.fn().mockResolvedValue({
          id: guildId,
          channels: { fetch: fetchChannel },
        }),
      },
    });
    const payload = {
      ...botControlPayload(),
      channels: { main: "" },
      dailyStats: staleDailyStats,
    };

    const response = await fetch(`${base}/bot-control`, {
      ...post(payload),
      method: "PUT",
      headers: { "content-type": "application/json", "x-csrf-token": "csrf" },
    });

    expect(response.status).toBe(200);
    expect(fetchChannel).not.toHaveBeenCalled();
    expect(mocks.saveDailyStatsEmbedConfig).toHaveBeenCalledWith(
      guildId,
      expect.objectContaining({ channelId: staleChannelId }),
    );
  });

  it("still rejects a newly selected daily-stats channel that is not in the server", async () => {
    const selectedChannelId = "777777777";
    const fetchChannel = vi.fn(async () => null);
    mocks.client.mockReturnValue({
      isReady: () => true,
      guilds: {
        cache: new Map(),
        fetch: vi.fn().mockResolvedValue({
          id: guildId,
          channels: { fetch: fetchChannel },
        }),
      },
    });
    const payload = {
      ...botControlPayload(),
      channels: { main: "" },
      dailyStats: { ...mocks.defaultDailyStatsConfig, channelId: selectedChannelId },
    };

    const response = await fetch(`${base}/bot-control`, {
      ...post(payload),
      method: "PUT",
      headers: { "content-type": "application/json", "x-csrf-token": "csrf" },
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: "Alege un canal text valid din acest server pentru statisticile zilnice.",
    });
    expect(fetchChannel).toHaveBeenCalledWith(selectedChannelId);
    expect(mocks.saveChannelConfig).not.toHaveBeenCalled();
  });

  it("rejects configured channels that are missing from the target guild before persisting", async () => {
    mocks.client.mockReturnValue({
      isReady: () => true,
      guilds: {
        cache: new Map(),
        fetch: vi.fn().mockResolvedValue({
          members: {
            me: { permissions: { has: () => true } },
            fetchMe: vi.fn().mockResolvedValue({ permissions: { has: () => true } }),
          },
          channels: { fetch: vi.fn().mockResolvedValue(null) },
        }),
      },
    });

    const response = await fetch(`${base}/bot-control`, {
      ...post(botControlPayload()),
      method: "PUT",
      headers: { "content-type": "application/json", "x-csrf-token": "csrf" },
    });

    expect(response.status).toBe(400);
    expect(mocks.saveChannelConfig).not.toHaveBeenCalled();
    expect(mocks.saveAllianceRecruitmentText).not.toHaveBeenCalled();
    expect(mocks.saveGuildGameplayConfig).not.toHaveBeenCalled();
  });

  it("rejects configured channels where the bot cannot post embeds before persisting", async () => {
    const channel = Object.create(TextChannel.prototype) as TextChannel;
    const permissionHas = vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(true).mockReturnValueOnce(false);
    Object.assign(channel, { guildId, permissionsFor: () => ({ has: permissionHas }) });
    mocks.client.mockReturnValue({
      isReady: () => true,
      guilds: {
        cache: new Map(),
        fetch: vi.fn().mockResolvedValue({
          members: { me: { permissions: { has: () => true } } },
          channels: { fetch: vi.fn().mockResolvedValue(channel) },
        }),
      },
    });

    const response = await fetch(`${base}/bot-control`, {
      ...post(botControlPayload()),
      method: "PUT",
      headers: { "content-type": "application/json", "x-csrf-token": "csrf" },
    });

    expect(response.status).toBe(403);
    expect(mocks.saveChannelConfig).not.toHaveBeenCalled();
    expect(mocks.saveGuildGameplayConfig).not.toHaveBeenCalled();
  });

  it("rejects a nonexistent member-message channel before persisting bot-control settings", async () => {
    const payload = botControlPayload();
    delete (payload.channels as Record<string, string | undefined>).main;
    payload.gameplayConfig.memberMessages = {
      welcomeEnabled: true,
      leaveEnabled: false,
      channelId: "777777777",
      style: "normal",
      customStyle: "",
      cards: true,
      boostEnabled: false,
      boostChannelId: "",
    };
    mocks.client.mockReturnValue({
      isReady: () => true,
      options: { intents: { has: () => true } },
      guilds: {
        cache: new Map(),
        fetch: vi.fn().mockResolvedValue({
          members: { me: { permissions: { has: () => true } } },
          channels: { fetch: vi.fn().mockResolvedValue(null) },
        }),
      },
    });

    const response = await fetch(`${base}/bot-control`, {
      ...post(payload),
      method: "PUT",
      headers: { "content-type": "application/json", "x-csrf-token": "csrf" },
    });

    expect(response.status).toBe(400);
    expect(mocks.saveChannelConfig).not.toHaveBeenCalled();
    expect(mocks.saveAllianceRecruitmentText).not.toHaveBeenCalled();
    expect(mocks.saveGuildGameplayConfig).not.toHaveBeenCalled();
  });

  it("rejects an unwritable member-message channel before persisting bot-control settings", async () => {
    const payload = botControlPayload();
    delete (payload.channels as Record<string, string | undefined>).main;
    payload.gameplayConfig.memberMessages = {
      welcomeEnabled: false,
      leaveEnabled: true,
      channelId: "777777777",
      style: "normal",
      customStyle: "",
      cards: true,
      boostEnabled: false,
      boostChannelId: "",
    };
    const channel = Object.create(TextChannel.prototype) as TextChannel;
    const permissionHas = vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(true).mockReturnValueOnce(false);
    Object.assign(channel, { guildId, permissionsFor: () => ({ has: permissionHas }) });
    mocks.client.mockReturnValue({
      isReady: () => true,
      options: { intents: { has: () => true } },
      guilds: {
        cache: new Map(),
        fetch: vi.fn().mockResolvedValue({
          members: { me: { permissions: { has: () => true } } },
          channels: { fetch: vi.fn().mockResolvedValue(channel) },
        }),
      },
    });

    const response = await fetch(`${base}/bot-control`, {
      ...post(payload),
      method: "PUT",
      headers: { "content-type": "application/json", "x-csrf-token": "csrf" },
    });

    expect(response.status).toBe(403);
    expect(mocks.saveChannelConfig).not.toHaveBeenCalled();
    expect(mocks.saveAllianceRecruitmentText).not.toHaveBeenCalled();
    expect(mocks.saveGuildGameplayConfig).not.toHaveBeenCalled();
  });

  it("keeps offline bot-control writes honest when a member-message channel cannot be checked live", async () => {
    const payload = botControlPayload();
    delete (payload.channels as Record<string, string | undefined>).main;
    payload.gameplayConfig.memberMessages = {
      welcomeEnabled: true,
      leaveEnabled: false,
      channelId: "777777777",
      style: "normal",
      customStyle: "",
      cards: true,
      boostEnabled: false,
      boostChannelId: "",
    };
    mocks.client.mockReturnValue({
      isReady: () => false,
      options: { intents: { has: () => true } },
      guilds: { cache: new Map() },
    });

    const response = await fetch(`${base}/bot-control`, {
      ...post(payload),
      method: "PUT",
      headers: { "content-type": "application/json", "x-csrf-token": "csrf" },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ discordLive: false });
    expect(mocks.saveGuildGameplayConfig).toHaveBeenCalledOnce();
  });

  it("publishes verification before saving settings so Discord failures do not partially apply the request", async () => {
    const payload = {
      ...botControlPayload(),
      verification: {
      enabled: true,
      channelId: "777777777",
      roleId: "444444444",
      title: "Verificare",
      message: "Confirmă verificarea",
      buttonLabel: "Verifică",
      buttonEmoji: "✅",
      successMessage: "Gata",
      alreadyVerifiedMessage: "Deja verificat",
      imageUrl: "",
      thumbnailUrl: "",
      panelMessageId: "",
      },
    };
    mocks.publishVerificationPanel.mockRejectedValue(new Error("Discord publish failed"));

    const response = await fetch(`${base}/bot-control`, {
      ...post(payload),
      method: "PUT",
      headers: { "content-type": "application/json", "x-csrf-token": "csrf" },
    });

    expect(response.status).toBe(500);
    expect(mocks.publishVerificationPanel).toHaveBeenCalledOnce();
    expect(mocks.saveChannelConfig).not.toHaveBeenCalled();
    expect(mocks.saveAllianceRecruitmentText).not.toHaveBeenCalled();
    expect(mocks.saveTicketConfig).not.toHaveBeenCalled();
    expect(mocks.saveGuildGameplayConfig).not.toHaveBeenCalled();
    expect(mocks.saveVerificationConfig).not.toHaveBeenCalled();
  });

  it("reports the published panel when its verification record cannot be persisted", async () => {
    const payload = {
      ...botControlPayload(),
      verification: {
        enabled: true,
        channelId: "777777777",
        roleId: "444444444",
        title: "Verificare",
        message: "Confirmă verificarea",
        buttonLabel: "Verifică",
        buttonEmoji: "✅",
        successMessage: "Gata",
        alreadyVerifiedMessage: "Deja verificat",
        imageUrl: "",
        thumbnailUrl: "",
        panelMessageId: "",
      },
    };
    mocks.publishVerificationPanel.mockRejectedValue(
      new VerificationPanelPersistenceError({ ...payload.verification, panelMessageId: "888888888" }),
    );

    const response = await fetch(`${base}/bot-control`, {
      ...post(payload),
      method: "PUT",
      headers: { "content-type": "application/json", "x-csrf-token": "csrf" },
    });

    expect(response.status).toBe(207);
    expect(await response.json()).toMatchObject({
      partialApply: true,
      verificationPanelPublished: true,
      verification: { panelMessageId: "888888888" },
    });
    expect(mocks.saveChannelConfig).not.toHaveBeenCalled();
  });

  it("reports a partial apply if settings persistence fails after the verification panel was published", async () => {
    const payload = {
      ...botControlPayload(),
      verification: {
        enabled: true,
        channelId: "777777777",
        roleId: "444444444",
        title: "Verificare",
        message: "Confirmă verificarea",
        buttonLabel: "Verifică",
        buttonEmoji: "✅",
        successMessage: "Gata",
        alreadyVerifiedMessage: "Deja verificat",
        imageUrl: "",
        thumbnailUrl: "",
        panelMessageId: "",
      },
    };
    mocks.saveChannelConfig.mockRejectedValue(new Error("database unavailable"));

    const response = await fetch(`${base}/bot-control`, {
      ...post(payload),
      method: "PUT",
      headers: { "content-type": "application/json", "x-csrf-token": "csrf" },
    });

    expect(response.status).toBe(207);
    expect(await response.json()).toMatchObject({
      partialApply: true,
      verificationPanelPublished: true,
      message: expect.stringContaining("aplicată doar parțial"),
    });
    expect(mocks.publishVerificationPanel).toHaveBeenCalledOnce();
    expect(mocks.saveChannelConfig).toHaveBeenCalledOnce();
  });

  it("returns an explicit partial-apply response after an earlier write succeeds without verification", async () => {
    mocks.saveProvisioningPermissions.mockRejectedValue(new Error("database unavailable"));

    const response = await fetch(`${base}/bot-control`, {
      ...post(botControlPayload()),
      method: "PUT",
      headers: { "content-type": "application/json", "x-csrf-token": "csrf" },
    });

    expect(response.status).toBe(207);
    expect(await response.json()).toEqual({
      partialApply: true,
      verificationPanelPublished: false,
      message: expect.stringContaining("aplicată doar parțial"),
    });
    expect(mocks.saveChannelConfig).toHaveBeenCalledOnce();
    expect(mocks.saveProvisioningPermissions).toHaveBeenCalledOnce();
    expect(mocks.saveAllianceRecruitmentText).not.toHaveBeenCalled();
  });

  it("returns the ordinary error when the first bot-control write fails", async () => {
    mocks.saveChannelConfig.mockRejectedValue(new Error("database unavailable"));

    const response = await fetch(`${base}/bot-control`, {
      ...post(botControlPayload()),
      method: "PUT",
      headers: { "content-type": "application/json", "x-csrf-token": "csrf" },
    });

    expect(response.status).toBe(500);
    expect(await response.json()).not.toHaveProperty("partialApply");
    expect(mocks.saveChannelConfig).toHaveBeenCalledOnce();
    expect(mocks.saveProvisioningPermissions).not.toHaveBeenCalled();
  });

  it("publishes only the verification panel and persists its returned message ID", async () => {
    const verification = {
      enabled: true,
      channelId: "777777777",
      roleId: "444444444",
      title: "Verificare",
      message: "Confirmă verificarea",
      buttonLabel: "Verifică",
      buttonEmoji: "✅",
      successMessage: "Gata",
      alreadyVerifiedMessage: "Deja verificat",
      imageUrl: "",
      thumbnailUrl: "",
      panelMessageId: "",
    };

    const response = await fetch(`${base}/bot-control/verification-panel`, {
      ...post(verification, { "x-csrf-token": "csrf" }),
    });

    expect(response.status).toBe(200);
    // A request without extra roles or page texts (an older page) keeps working: none are given, the page keeps its texts.
    const page = expect.objectContaining({ title: "Verifică-ți accesul", runesEnabled: true });
    expect(await response.json()).toEqual({
      verification: { ...verification, extraRoleIds: [], page, panelMessageId: "888888888" },
    });
    expect(mocks.publishVerificationPanel).toHaveBeenCalledWith(expect.anything(), guildId, { ...verification, extraRoleIds: [], page }, true);
    expect(mocks.saveChannelConfig).not.toHaveBeenCalled();
    expect(mocks.saveTicketConfig).not.toHaveBeenCalled();
    expect(mocks.saveGuildGameplayConfig).not.toHaveBeenCalled();
  });

  it("reports the published panel when its verification config cannot be persisted", async () => {
    const verification = {
      enabled: true,
      channelId: "777777777",
      roleId: "444444444",
      title: "Verificare",
      message: "Confirmă verificarea",
      buttonLabel: "Verifică",
      buttonEmoji: "✅",
      successMessage: "Gata",
      alreadyVerifiedMessage: "Deja verificat",
      imageUrl: "",
      thumbnailUrl: "",
      panelMessageId: "",
    };
    mocks.publishVerificationPanel.mockRejectedValueOnce(
      new VerificationPanelPersistenceError({ ...verification, panelMessageId: "888888888" }),
    );

    const response = await fetch(`${base}/bot-control/verification-panel`, {
      ...post(verification, { "x-csrf-token": "csrf" }),
    });

    expect(response.status).toBe(207);
    expect(await response.json()).toMatchObject({
      partialApply: true,
      verificationPanelPublished: true,
      verification: { panelMessageId: "888888888" },
    });
    expect(mocks.saveChannelConfig).not.toHaveBeenCalled();
  });

  it("does not let the bot-control page change the separate gameplay pause state", async () => {
    const payload = botControlPayload();
    mocks.getGameplayConfig.mockReturnValue({
      ...structuredClone(DEFAULT_GAMEPLAY_CONFIG),
      paused: true,
    });
    mocks.saveGuildGameplayConfig.mockImplementation(async (_guildId, config) => config);

    const response = await fetch(`${base}/bot-control`, {
      ...post(payload),
      method: "PUT",
      headers: { "content-type": "application/json", "x-csrf-token": "csrf" },
    });

    expect(response.status).toBe(200);
    expect(mocks.saveGuildGameplayConfig).toHaveBeenCalledWith(
      guildId,
      expect.objectContaining({ paused: true }),
    );
  });

  it("does not expose the retired gameplay pause endpoint", async () => {
    const read = await fetch(`${base}/guilds/${guildId}/gameplay-state`);
    const write = await fetch(`${base}/guilds/${guildId}/gameplay-state`, post({ paused: false }));

    expect(read.status).toBe(404);
    expect(write.status).toBe(404);
  });

  it("rejects an invalid custom ticket payload before changing the existing configuration", async () => {
    const payload = botControlPayload();
    const initialPut = await fetch(`${base}/bot-control`, {
      ...post(payload),
      method: "PUT",
      headers: { "content-type": "application/json", "x-csrf-token": "csrf" },
    });
    expect(initialPut.status).toBe(200);
    mocks.saveTicketConfig.mockClear();
    mocks.saveChannelConfig.mockClear();
    mocks.saveAllianceRecruitmentText.mockClear();
    mocks.saveGuildGameplayConfig.mockClear();

    const invalidPayload = structuredClone(payload);
    invalidPayload.tickets.flows.staff.questions[0].label = "";
    const invalidPut = await fetch(`${base}/bot-control`, {
      ...post(invalidPayload),
      method: "PUT",
      headers: { "content-type": "application/json", "x-csrf-token": "csrf" },
    });

    expect(invalidPut.status).toBe(400);
    expect(mocks.saveTicketConfig).not.toHaveBeenCalled();
    expect(mocks.saveChannelConfig).not.toHaveBeenCalled();
    expect(mocks.saveAllianceRecruitmentText).not.toHaveBeenCalled();
    expect(mocks.saveGuildGameplayConfig).not.toHaveBeenCalled();

    const getResponse = await fetch(`${base}/bot-control`);
    const result = await getResponse.json() as BotControlResponse;
    expect(result.tickets.flows.staff.questions[0].label).toBe("Staff first");
    expect(result.tickets.flows.partnership.questions[1].key).toBe("partnership_second");
  });

  it("does not accept configured roles belonging to another server", async () => {
    const config = structuredClone(defaultModerationConfig);
    config.permissions.staffRoleIds = ["444444444"];
    const response = await fetch(`${base}/config`, { ...post(config, { "if-match": '"3"' }), method: "PUT" });
    expect(response.status).toBe(400);
    expect(mocks.putConfig).not.toHaveBeenCalled();
  });

  it("does not accept a channel reference that is not present in the authorized target guild", async () => {
    const config = structuredClone(defaultModerationConfig);
    config.audit.channelId = "444444444";
    const response = await fetch(`${base}/config`, { ...post(config, { "if-match": '"3"' }), method: "PUT" });
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: "Channel 444444444 is not in this guild",
    });
    expect(mocks.access).toHaveBeenCalledWith(guildId, actorId, "config");
    expect(mocks.putConfig).not.toHaveBeenCalled();
  });

  it.each([
    {
      name: "activity-log role IDs",
      assign: (config: any) => { config.activityLog.roleIds = ["444444444"]; },
    },
    {
      name: "AI excluded role IDs",
      assign: (config: any) => { config.ai.excludedRoleIds = ["444444444"]; },
    },
  ])("rejects foreign $name in the selected server config", async ({ assign }) => {
    const config = structuredClone(defaultModerationConfig);
    assign(config);
    const response = await fetch(`${base}/config`, { ...post(config, { "if-match": '"3"' }), method: "PUT" });
    expect(response.status).toBe(400);
    expect(mocks.putConfig).not.toHaveBeenCalled();
  });

  it.each([
    {
      name: "link-filter channel IDs",
      assign: (config: any) => { config.autoMod.linkBlock.channelIds = ["444444444"]; },
    },
    {
      name: "AI excluded channel IDs",
      assign: (config: any) => { config.ai.excludedChannelIds = ["444444444"]; },
    },
    {
      name: "activity-log category IDs",
      assign: (config: any) => { config.activityLog.categoryId = "444444444"; },
    },
  ])("rejects foreign $name in the selected server config", async ({ assign }) => {
    const config = structuredClone(defaultModerationConfig);
    assign(config);
    const response = await fetch(`${base}/config`, { ...post(config, { "if-match": '"3"' }), method: "PUT" });
    expect(response.status).toBe(400);
    expect(mocks.putConfig).not.toHaveBeenCalled();
  });

  it("keeps ordinary logs separate from owner-only audit", async () => {
    await fetch(`${base}/logs`);
    expect(mocks.access).toHaveBeenLastCalledWith(guildId, actorId, "operations");
    expect(mocks.listLogs).toHaveBeenCalledWith(guildId, 50, 0);
    await fetch(`${base}/logs/audit`);
    expect(mocks.access).toHaveBeenLastCalledWith(guildId, actorId, "audit");
    expect(mocks.listAudit).toHaveBeenCalledWith(guildId, {
      search: "",
      category: "all",
      start: undefined,
      end: undefined,
      limit: 50,
      offset: 0,
    });
  });

  it("applies validated audit filters through the authorized guild-scoped query", async () => {
    const response = await fetch(
      `${base}/logs/audit?search=actor&category=members&start=2026-09-24T10%3A00%3A00.000Z&end=2026-09-24T12%3A00%3A00.000Z&limit=25&offset=50`,
    );
    expect(response.status).toBe(200);
    expect(mocks.access).toHaveBeenLastCalledWith(guildId, actorId, "audit");
    expect(mocks.listAudit).toHaveBeenCalledWith(guildId, {
      search: "actor",
      category: "members",
      start: new Date("2026-09-24T10:00:00.000Z"),
      end: new Date("2026-09-24T12:00:00.000Z"),
      limit: 25,
      offset: 50,
    });
    await expect(response.json()).resolves.toMatchObject({ items: [], total: 0, limit: 25, offset: 50 });
  });

  it.each([
    "start=not-a-date",
    "start=2026-09-24T12%3A00%3A00.000Z&end=2026-09-24T10%3A00%3A00.000Z",
    "category=unknown",
  ])("rejects invalid audit filters (%s) before querying", async (query) => {
    expect((await fetch(`${base}/logs/audit?${query}`)).status).toBe(400);
    expect(mocks.listAudit).not.toHaveBeenCalled();
  });

  it("preserves audit guild authorization before querying filtered records", async () => {
    mocks.access.mockRejectedValueOnce(new ModerationAuthError(403, "Forbidden"));
    expect((await fetch(`${base}/logs/audit?category=members`)).status).toBe(403);
    expect(mocks.listAudit).not.toHaveBeenCalled();
  });

  it("rejects unbounded pagination before running the cases query", async () => {
    expect((await fetch(`${base}/cases?limit=100000`)).status).toBe(400);
    expect(mocks.listCases).not.toHaveBeenCalled();
  });

  it("filters cases by member and action and sends the open and closed counts", async () => {
    mocks.listCases.mockResolvedValueOnce([]);
    mocks.countCases.mockResolvedValueOnce({ open: 2, closed: 5 });
    const response = await fetch(`${base}/cases?actionType=ban&userId=555555555&status=open`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ items: [], counts: { open: 2, closed: 5 } });
    expect(mocks.listCases).toHaveBeenCalledWith(guildId, expect.objectContaining({ actionType: "ban", userId: "555555555", status: "open" }));
    expect(mocks.countCases).toHaveBeenCalledWith(guildId, { userId: "555555555", actionType: "ban" });
  });

  it("rejects a malformed action filter before running the cases query", async () => {
    expect((await fetch(`${base}/cases?actionType=${encodeURIComponent("ban' OR 1=1")}`)).status).toBe(400);
    expect(mocks.listCases).not.toHaveBeenCalled();
  });

  it("looks up names only for a short list of Discord IDs", async () => {
    expect((await fetch(`${base}/people?ids=abc`)).status).toBe(400);
    const many = Array.from({ length: 51 }, (_, index) => String(500000000 + index)).join(",");
    expect((await fetch(`${base}/people?ids=${many}`)).status).toBe(400);
    mocks.client.mockReturnValueOnce({ isReady: () => false });
    const offline = await fetch(`${base}/people?ids=555555555,555555555`);
    expect(offline.status).toBe(200);
    expect(await offline.json()).toEqual({ people: [] });
    mocks.access.mockRejectedValueOnce(new ModerationAuthError(403, "Forbidden"));
    expect((await fetch(`${base}/people?ids=555555555`)).status).toBe(403);
  });

  it("requires an idempotency key for destructive web actions", async () => {
    expect((await fetch(`${base}/actions`, post({ type: "ban", targetId: "555555555" }))).status).toBe(400);
    expect(mocks.beginAction).not.toHaveBeenCalled();
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it("refuses a warn, mute or ban without a reason", async () => {
    for (const body of [{ type: "warn", targetId: "555555555" }, { type: "ban", targetId: "555555555", reason: "  " }, { type: "mute", targetId: "555555555", durationMinutes: 10, reason: "ok" }]) {
      const response = await fetch(`${base}/actions`, post(body, { "idempotency-key": `test-no-reason-${body.type}-01` }));
      expect(response.status).toBe(400);
      expect(JSON.stringify(await response.json())).toMatch(/Scrie motivul/);
    }
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it("never trusts a client-supplied actor, guild, or automatic-enforcement source", async () => {
    const response = await fetch(`${base}/actions`, post({
      type: "warn", targetId: "555555555", reason: "spam în chat", actorId: "111111111",
      guildId: "222222222", source: "automod",
    }, { "idempotency-key": "test-action-unique-01" }));
    expect(response.status).toBe(201);
    expect(mocks.execute).toHaveBeenCalledWith(expect.objectContaining({ guildId, actorId, type: "warn" }));
    const input = mocks.execute.mock.calls[0]?.[0];
    expect(input.source).not.toBe("automod");
  });

  it("previews a bulk role grant using the route guild and authenticated actor", async () => {
    const preview = {
      previewToken: "preview-token-for-role-grant",
      guildId,
      guildName: "Guild",
      roleId: "333333333",
      roleName: "Members",
      totalMembers: 15,
      humanMemberCount: 12,
      eligibleCount: 8,
      alreadyAssignedCount: 2,
      skippedCount: 5,
      botCount: 3,
    };
    mocks.previewBulkRoleGrant.mockResolvedValueOnce(preview);
    const response = await fetch(`${base}/actions/role-preview`, post({ roleId: "333333333" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(preview);
    expect(mocks.previewBulkRoleGrant).toHaveBeenCalledWith({ guildId, actorId, roleId: "333333333" });
  });

  it("accepts a bulk role action only with its fresh preview token", async () => {
    const response = await fetch(`${base}/actions`, post({
      type: "role",
      roleId: "333333333",
      allMembers: true,
      previewToken: "preview-token-for-role-grant",
    }, { "idempotency-key": "test-bulk-role-action-unique" }));
    expect(response.status).toBe(201);
    expect(mocks.execute).toHaveBeenCalledWith(expect.objectContaining({
      guildId,
      actorId,
      type: "role",
      roleId: "333333333",
      allMembers: true,
      previewToken: "preview-token-for-role-grant",
    }));
  });

  it("returns a completed action without repeating its Discord side effect", async () => {
    mocks.getAction.mockResolvedValue({
      id: "ledger", status: "applied", result: { summary: "Already applied" },
    });
    const response = await fetch(`${base}/actions`, post({ type: "warn", targetId: "555555555", reason: "spam în chat" }, {
      "idempotency-key": "test-action-unique-02",
    }));
    expect(response.status).toBe(200);
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it("does not repeat a pending or uncertain action", async () => {
    mocks.getAction.mockResolvedValue({ id: "ledger", status: "pending" });
    const response = await fetch(`${base}/actions`, post({ type: "warn", targetId: "555555555", reason: "spam în chat" }, {
      "idempotency-key": "test-action-unique-03",
    }));
    expect(response.status).toBe(409);
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it.each([0, 600, 21600])("passes slowmode %i seconds unchanged, including disabling it", async (amount) => {
    const response = await fetch(`${base}/actions`, post({
      type: "slowmode", channelId: "555555555", amount,
    }, { "idempotency-key": `test-slowmode-${amount}-unique` }));
    expect(response.status).toBe(201);
    expect(mocks.execute).toHaveBeenCalledWith(expect.objectContaining({
      guildId, actorId, type: "slowmode", channelId: "555555555", amount,
    }));
  });

  it.each([
    { type: "purge", channelId: "555555555", amount: 0 },
    { type: "purge", channelId: "555555555", amount: 101 },
    { type: "purge", amount: 10 },
    { type: "slowmode", channelId: "555555555" },
    { type: "slowmode", channelId: "555555555", amount: 21601 },
    { type: "lock" },
    { type: "unlock" },
    { type: "nick", targetId: "555555555" },
    { type: "role", targetId: "555555555" },
    { type: "role", allMembers: true, roleId: "333333333" },
  ])("rejects incomplete command $type before calling Discord", async (payload) => {
    const response = await fetch(`${base}/actions`, post(payload, {
      "idempotency-key": "test-missing-argument-unique",
    }));
    expect(response.status).toBe(400);
    expect(mocks.execute).not.toHaveBeenCalled();
  });
});
