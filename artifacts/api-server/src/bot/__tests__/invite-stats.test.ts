import { describe, expect, it, vi } from "vitest";
import { pool } from "@workspace/db";
import { DEFAULT_INVITE_TRACKING_CONFIG, normalizeInviteTrackingConfig } from "../db";
import {
  allocateInviteUseCredits,
  buildInviteJoinLogEmbed,
  buildInviteStatsEmbed,
  createVanityInviteSnapshot,
  fetchGuildInviteSnapshotRows,
  getInviteStats,
  getDueInviteReportPeriod,
  reconcileInviteUseSnapshot,
  restoreInviteUsageSnapshot,
  resolveInviteCodesForJoinBatch,
  type InviteStatsResponse,
} from "../invite-stats";

describe("invite statistics attribution", () => {
  it("attributes only as many joins as there are confirmed invite-use credits", () => {
    const pendingUses = new Map([
      ["alpha", 2],
      ["beta", 1],
    ]);

    const attributed = allocateInviteUseCredits(2, pendingUses);

    expect(attributed).toEqual(new Map([["alpha", 2]]));
    expect(pendingUses).toEqual(new Map([["beta", 1]]));
  });

  it("keeps joins without a confirmed invite use in the unknown bucket", () => {
    const pendingUses = new Map([["alpha", 1]]);

    expect(allocateInviteUseCredits(3, pendingUses)).toEqual(new Map([
      ["alpha", 1],
      ["", 2],
    ]));
    expect(pendingUses.size).toBe(0);
  });

  it("restores persisted use counts after restart and keeps changes captured during startup", () => {
    const persisted = restoreInviteUsageSnapshot([
      { invite_code: "alpha", discord_uses: "5" },
      { invite_code: "invalid", discord_uses: "-1" },
    ]);
    const reconciled = reconcileInviteUseSnapshot(
      persisted,
      new Map(),
      [{ code: "alpha", uses: 7 }],
      true,
    );

    expect(reconciled.deltas).toEqual(new Map([["alpha", 2]]));
    expect(reconciled.pendingUsesByCode).toEqual(new Map([["alpha", 2]]));
    expect(resolveInviteCodesForJoinBatch(2, reconciled.pendingUsesByCode)).toEqual(["alpha", "alpha"]);
  });

  it("removes invalid invite credits when Discord resets or deletes a code", () => {
    const reconciled = reconcileInviteUseSnapshot(
      new Map([["alpha", 5], ["deleted", 2]]),
      new Map([["alpha", 1], ["deleted", 1]]),
      [{ code: "alpha", uses: 0 }],
      true,
    );

    expect(reconciled.pendingUsesByCode).toEqual(new Map());
  });

  it("marks expired invite records inactive while keeping their statistics", async () => {
    const statements: string[] = [];
    const query = vi.spyOn(pool, "query").mockImplementation(async (sql) => {
      const statement = String(sql);
      statements.push(statement);
      if (statement.includes("SELECT i.invite_code")) {
        return {
          rows: [{
            invite_code: "expired-code",
            inviter_id: "123456789",
            inviter_name: "Inviter",
            channel_id: null,
            discord_uses: 2,
            max_uses: 10,
            expires_at: new Date(Date.now() - 60_000),
            active: false,
            last_synced_at: new Date(),
            attributed_joins: 2,
          }],
        } as never;
      }
      if (statement.includes("COALESCE(SUM(join_count)")) {
        return { rows: [{ attributed_joins: 2, unknown_joins: 0 }] } as never;
      }
      return { rows: [] } as never;
    });

    try {
      const stats = await getInviteStats("guild-with-expired-invite");
      expect(statements.some((sql) =>
        sql.includes("UPDATE discord_invite_links")
        && sql.includes("expires_at <= now()")
        && sql.includes("SET active = false"),
      )).toBe(true);
      expect(statements.some((sql) => sql.startsWith("DELETE FROM discord_invite_links"))).toBe(false);
      expect(stats.rows).toMatchObject([{ code: "expired-code", active: false, attributedJoins: 2 }]);
    } finally {
      query.mockRestore();
    }
  });
});

describe("invite join log attribution", () => {
  it("attributes a batch only when one invite accounts for every joined member", () => {
    expect(resolveInviteCodesForJoinBatch(2, new Map([["alpha", 2]]))).toEqual(["alpha", "alpha"]);
    expect(resolveInviteCodesForJoinBatch(2, new Map([["alpha", 1], ["beta", 1]]))).toEqual([null, null]);
    expect(resolveInviteCodesForJoinBatch(1, new Map())).toEqual([null]);
  });

  it("builds a member and inviter log entry without triggering mentions", () => {
    const embed = buildInviteJoinLogEmbed("Server", {
      memberId: "111111111",
      inviteCode: "alpha",
      inviterId: "222222222",
      inviterName: "Inviter",
      attributionAmbiguous: false,
    }).toJSON();

    expect(embed.title).toBe("🎟️ Membru nou prin invitație");
    expect(embed.description).toContain("<@111111111>");
    expect(embed.description).toContain("<@222222222>");
    expect(embed.description).toContain("alpha");
    expect(embed.fields?.map((field) => field.name)).toEqual(["👤 Membru", "🤝 Invitat de", "🔗 Invitația"]);
  });

  it("adds the member's photo, the invite's uses and a warning for a new account", () => {
    const embed = buildInviteJoinLogEmbed("Server", {
      memberId: "111111111", inviteCode: "alpha", inviterId: "222222222", inviterName: "Inviter", attributionAmbiguous: false,
      memberName: "ion", memberAvatarUrl: "https://cdn.discordapp.com/embed/avatars/1.png",
      accountCreatedAt: new Date(Date.now() - 2 * 86_400_000), inviteUses: 4, inviteMaxUses: 10,
    }).toJSON();
    expect(embed.thumbnail?.url).toBe("https://cdn.discordapp.com/embed/avatars/1.png");
    expect(embed.fields?.find((field) => field.name === "🔗 Invitația")?.value).toContain("4 din 10 folosiri");
    expect(embed.fields?.find((field) => field.name === "📅 Cont creat")?.value).toContain("⚠️ 2 zile");
  });

  it("recognizes the server's vanity invite without inventing a personal inviter", () => {
    const vanity = createVanityInviteSnapshot("server", "ashes", 12);
    expect(vanity).toMatchObject({
      code: "ashes",
      inviterId: null,
      inviterName: "Linkul personalizat al serverului",
      uses: 12,
    });
    expect(createVanityInviteSnapshot("server", null, null)).toBeNull();

    const embed = buildInviteJoinLogEmbed("Server", {
      memberId: "111111111",
      inviteCode: vanity!.code,
      inviterId: vanity!.inviterId,
      inviterName: vanity!.inviterName,
      attributionAmbiguous: false,
    }).toJSON();
    expect(embed.title).toBe("🎟️ Membru nou prin invitație");
    expect(embed.description).toContain("Linkul personalizat al serverului");
    expect(embed.description).toContain("ashes");
  });

  it("fetches the server vanity code when the guild supports vanity URLs", async () => {
    const fetchVanityData = vi.fn().mockResolvedValue({ code: "ashes", uses: 12 });
    const guild = {
      id: "server",
      features: ["VANITY_URL"],
      members: { me: { permissions: { has: () => true } } },
      invites: { fetch: async () => new Map() },
      fetchVanityData,
    };

    await expect(fetchGuildInviteSnapshotRows(guild as never)).resolves.toMatchObject([
      {
        guildId: "server",
        code: "ashes",
        inviterName: "Linkul personalizat al serverului",
        uses: 12,
      },
    ]);
    expect(fetchVanityData).toHaveBeenCalledOnce();
  });

  it("says plainly when the inviter is unknown", () => {
    const embed = buildInviteJoinLogEmbed("Server", {
      memberId: "111111111", inviteCode: null, inviterId: null, inviterName: null, attributionAmbiguous: true,
    }).toJSON();
    expect(embed.title).toBe("🎟️ Membru nou");
    expect(embed.description).toContain("au intrat mai mulți membri simultan");
  });

  it("defaults the optional join-log channel for previously saved settings", () => {
    expect(normalizeInviteTrackingConfig({
      enabled: true,
      reportEnabled: false,
      reportChannelId: "",
      reportFrequency: "daily",
      reportTime: "09:00",
      reportWeekday: 1,
      reportTimeZone: "UTC",
      reportTopLimit: 5,
    }).joinLogChannelId).toBe("");
  });
});

describe("scheduled invite report periods", () => {
  it("respects the configured timezone and report time", () => {
    const config = {
      ...DEFAULT_INVITE_TRACKING_CONFIG,
      enabled: true,
      reportEnabled: true,
      reportTime: "10:00",
      reportTimeZone: "Europe/Bucharest" as const,
    };

    expect(getDueInviteReportPeriod(config, Date.parse("2026-02-02T07:59:00.000Z"))).toBeNull();
    expect(getDueInviteReportPeriod(config, Date.parse("2026-02-02T08:00:00.000Z"))).toMatchObject({
      startDay: "2026-02-01",
      endDay: "2026-02-01",
      reportKey: "daily:2026-02-01",
      frequency: "daily",
    });
  });

  it("creates a seven-day report ending the day before the scheduled weekday", () => {
    const config = {
      ...DEFAULT_INVITE_TRACKING_CONFIG,
      enabled: true,
      reportEnabled: true,
      reportFrequency: "weekly" as const,
      reportWeekday: 1,
      reportTime: "09:00",
      reportTimeZone: "Europe/Bucharest" as const,
    };

    expect(getDueInviteReportPeriod(config, Date.parse("2026-01-05T07:00:00.000Z"))).toMatchObject({
      startDay: "2025-12-29",
      endDay: "2026-01-04",
      reportKey: "weekly:2026-01-04",
      frequency: "weekly",
    });
    expect(getDueInviteReportPeriod(config, Date.parse("2026-01-06T07:00:00.000Z"))).toBeNull();
  });
});

describe("invite report embed", () => {
  it("shows attributed links and unknown joins without allowing user mentions", () => {
    const period = {
      startDay: "2026-09-23",
      endDay: "2026-09-23",
      reportKey: "daily:2026-09-23",
      frequency: "daily" as const,
    };
    const stats: InviteStatsResponse = {
      range: "7",
      startDay: "2026-09-23",
      endDay: "2026-09-23",
      totals: { attributedJoins: 4, unknownJoins: 2 },
      rows: [{
        code: "alpha",
        url: "https://discord.gg/alpha",
        inviterId: "123456789",
        inviterName: "@everyone",
        channelId: null,
        totalDiscordUses: 4,
        attributedJoins: 4,
        maxUses: null,
        expiresAt: null,
        active: true,
        lastSyncedAt: null,
      }],
    };

    const embed = buildInviteStatsEmbed("Server", period, stats, 5).toJSON();

    expect(embed.description).toContain("alpha");
    expect(embed.description).toContain("@​everyone");
    expect(embed.fields).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "Intrări atribuite", value: "4" }),
      expect.objectContaining({ name: "Neatribuite", value: "2" }),
    ]));
  });
});