import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearActiveConfigs,
  getPurgeProgress,
  ingestMessage,
  isPromoChannel,
  isShownOnSite,
  revalidateInvites,
  setActiveConfig,
  startDeadInvitePurge,
} from "../service";
import type { PromoMessageLike } from "../parse";
import type { PromoConfig, PromoListing, PromoStore } from "../store";

const config: PromoConfig = {
  enabled: true,
  channelIds: ["100000000000000003"],
  requireInvite: true,
  replyWithSiteLink: true,
  sweepChannelIds: [],
};

function message(patch: Partial<PromoMessageLike> = {}): PromoMessageLike {
  return {
    id: "100000000000000001",
    guildId: "100000000000000002",
    channelId: "100000000000000003",
    cleanContent: "Comunitatea noastră https://discord.gg/Regat123",
    createdTimestamp: Date.parse("2026-12-06T12:00:00Z"),
    author: { id: "100000000000000004", bot: false, username: "membru" },
    member: { displayName: "Membru" },
    attachments: { values: () => [] },
    embeds: [],
    ...patch,
  };
}

function listing(input: Parameters<PromoStore["upsertListing"]>[0]): PromoListing {
  const { inviteChecked, ...fields } = input;
  return {
    id: 1,
    ...fields,
    inviteCheckedAt: inviteChecked ? new Date() : null,
    hidden: false,
  };
}

describe("promo service", () => {
  beforeEach(() => clearActiveConfigs());

  it("deletes a saved listing when the edited message no longer has a required invite", async () => {
    const deleteByMessage = vi.fn(async () => 1);
    const upsertListing = vi.fn();
    const store = { deleteByMessage, upsertListing } as unknown as PromoStore;

    const result = await ingestMessage({
      store,
      invites: { resolve: vi.fn() },
      gateway: { channel: vi.fn() },
    }, message({ cleanContent: "Am șters invitația din postare." }), config);

    expect(result).toEqual({ kind: "skipped", reason: "no-invite" });
    expect(deleteByMessage).toHaveBeenCalledWith("100000000000000002", "100000000000000001");
    expect(upsertListing).not.toHaveBeenCalled();
  });

  it("saves a valid server invite using Discord-resolved server details", async () => {
    const upsertListing = vi.fn(async (input: Parameters<PromoStore["upsertListing"]>[0]) => ({
      listing: listing(input),
      created: true,
    }));
    const result = await ingestMessage({
      store: { upsertListing } as unknown as PromoStore,
      invites: {
        resolve: vi.fn(async () => ({
          status: "valid" as const,
          guildId: "100000000000000005",
          guildName: "Regatul de test",
          guildIcon: null,
          memberCount: 42,
          onlineCount: 8,
        })),
      },
      gateway: { channel: vi.fn() },
    }, message(), config);

    expect(result.kind).toBe("saved");
    expect(upsertListing).toHaveBeenCalledWith(expect.objectContaining({
      inviteCode: "Regat123",
      targetGuildId: "100000000000000005",
      title: "Regatul de test",
      memberCount: 42,
      onlineCount: 8,
    }));
  });

  it("confirms a dead invite twice, hides it from the site, and keeps its listing", async () => {
    const resolve = vi.fn()
      .mockResolvedValueOnce({ status: "invalid" })
      .mockResolvedValueOnce({ status: "invalid" });
    const upsertListing = vi.fn(async (input: Parameters<PromoStore["upsertListing"]>[0]) => ({
      listing: listing(input),
      created: true,
    }));
    const result = await ingestMessage({
      store: { upsertListing } as unknown as PromoStore,
      invites: { resolve },
      gateway: { channel: vi.fn() },
      confirmMs: 0,
    }, message(), config);

    expect(result.kind).toBe("saved");
    expect(resolve).toHaveBeenCalledTimes(2);
    expect(upsertListing).toHaveBeenCalledWith(expect.objectContaining({ inviteStatus: "invalid" }));
    expect(upsertListing).not.toHaveBeenCalledWith(expect.objectContaining({ hidden: true }));
  });

  it("does not ingest bot messages", async () => {
    const deleteByMessage = vi.fn();
    const upsertListing = vi.fn();
    const result = await ingestMessage({
      store: { deleteByMessage, upsertListing } as unknown as PromoStore,
      invites: { resolve: vi.fn() },
      gateway: { channel: vi.fn() },
    }, message({ author: { id: "100000000000000006", bot: true, username: "bot" } }), config);

    expect(result).toEqual({ kind: "skipped", reason: "bot" });
    expect(deleteByMessage).not.toHaveBeenCalled();
    expect(upsertListing).not.toHaveBeenCalled();
  });

  it("activates only configured channels", () => {
    setActiveConfig("100000000000000002", config);
    expect(isPromoChannel("100000000000000002", "100000000000000003")).toBe(true);
    expect(isPromoChannel("100000000000000002", "100000000000000007")).toBe(false);
    expect(isPromoChannel(null, "100000000000000003")).toBe(false);
  });

  it("confirms an invalid promo invite twice before marking it invalid", async () => {
    const row = { id: 1, inviteCode: "expired" } as PromoListing;
    const dueForRevalidation = vi.fn(async () => [row]);
    const updateInviteInfo = vi.fn(async () => {});
    const deleteById = vi.fn(async () => {});
    const deleteMessage = vi.fn(async () => true);
    const channel = vi.fn(async () => ({
      id: "100000000000000009",
      fetchPage: vi.fn(async () => []),
      fetchMessage: vi.fn(async () => null),
      deleteMessage,
    }));
    const resolve = vi.fn()
      .mockResolvedValueOnce({ status: "invalid" })
      .mockResolvedValueOnce({ status: "invalid" });

    await revalidateInvites({
      store: { dueForRevalidation, updateInviteInfo, deleteById } as unknown as PromoStore,
      invites: { resolve },
      gateway: { channel },
    }, { confirmMs: 0 });

    expect(resolve).toHaveBeenCalledTimes(2);
    expect(resolve).toHaveBeenNthCalledWith(1, "expired", { fresh: true });
    expect(resolve).toHaveBeenNthCalledWith(2, "expired", { fresh: true });
    expect(updateInviteInfo).toHaveBeenCalledWith(1, { status: "invalid" });
    expect(channel).not.toHaveBeenCalled();
    expect(deleteMessage).not.toHaveBeenCalled();
    expect(deleteById).not.toHaveBeenCalled();
  });

  it("automatically deletes a tracked promo post after two fresh invalid checks", async () => {
    const sourceMessage = message();
    const row = {
      ...listing({
        guildId: "100000000000000002",
        channelId: config.channelIds[0]!,
        messageId: sourceMessage.id,
        authorName: "Membru",
        title: "Comunitatea",
        description: "Comunitatea",
        images: [],
        imagesExpireAt: null,
        inviteCode: "Regat123",
        targetGuildId: null,
        targetGuildName: null,
        targetGuildIcon: null,
        memberCount: null,
        onlineCount: null,
        inviteStatus: "valid",
        inviteChecked: false,
        postedAt: new Date(),
        editedAt: null,
      }),
      id: 8,
    } as PromoListing;
    const deleteMessage = vi.fn(async () => true);
    const updateInviteInfo = vi.fn(async () => undefined);
    const resolve = vi.fn().mockResolvedValue({ status: "invalid" });
    setActiveConfig("100000000000000002", config);

    await revalidateInvites({
      store: {
        dueForRevalidation: vi.fn(async () => [row]),
        updateInviteInfo,
      } as unknown as PromoStore,
      invites: { resolve },
      gateway: {
        channel: vi.fn(async () => ({
          id: config.channelIds[0]!,
          fetchPage: vi.fn(async () => []),
          fetchMessage: vi.fn(async () => sourceMessage),
          deleteMessage,
        })),
      },
      confirmMs: 0,
    }, { confirmMs: 0 });

    expect(resolve).toHaveBeenCalledTimes(2);
    expect(updateInviteInfo).toHaveBeenCalledWith(8, { status: "invalid" });
    expect(deleteMessage).toHaveBeenCalledWith(sourceMessage.id);
  });

  it("keeps a promo listing visible if the second invite check succeeds", async () => {
    const row = { id: 2, inviteCode: "temporary-error" } as PromoListing;
    const updateInviteInfo = vi.fn(async () => {});
    const resolve = vi.fn()
      .mockResolvedValueOnce({ status: "invalid" })
      .mockResolvedValueOnce({
        status: "valid",
        guildId: "100000000000000008",
        guildName: "Regatul",
        guildIcon: null,
        memberCount: 42,
        onlineCount: 8,
      });

    await revalidateInvites({
      store: {
        dueForRevalidation: vi.fn(async () => [row]),
        updateInviteInfo,
      } as unknown as PromoStore,
      invites: { resolve },
      gateway: { channel: vi.fn() },
    }, { confirmMs: 0 });

    expect(updateInviteInfo).toHaveBeenCalledWith(2, {
      status: "valid",
      targetGuildId: "100000000000000008",
      targetGuildName: "Regatul",
      targetGuildIcon: null,
      memberCount: 42,
      onlineCount: 8,
    });
  });

  it("deletes a tracked promo post only after two invalid checks and keeps its listing data", async () => {
    const sourceMessage = message();
    let stored: PromoListing | null = null;
    const updates: Array<[number, unknown]> = [];
    const deleteMessage = vi.fn(async () => true);
    const channel = {
      id: config.channelIds[0]!,
      fetchPage: vi.fn(async (before?: string) => before ? [] : [sourceMessage]),
      fetchMessage: vi.fn(async () => sourceMessage),
      deleteMessage,
    };
    const store = {
      upsertListing: vi.fn(async (input: Parameters<PromoStore["upsertListing"]>[0]) => {
        stored = listing(input);
        return { listing: stored, created: true };
      }),
      listWithInvites: vi.fn(async () => stored ? [{ ...stored, inviteStatus: "valid" }] : []),
      updateInviteInfo: vi.fn(async (id: number, info: unknown) => { updates.push([id, info]); }),
    } as unknown as PromoStore;
    const resolve = vi.fn(async () => ({ status: "invalid" as const }));
    const result = await startDeadInvitePurge({
      store,
      invites: { resolve },
      gateway: { channel: vi.fn(async () => channel) },
      confirmMs: 0,
    }, "100000000000000002", { config, pauseMs: 0 });

    for (let attempt = 0; attempt < 100 && getPurgeProgress("100000000000000002").state === "running"; attempt += 1) {
      await new Promise((resolveWait) => setTimeout(resolveWait, 5));
    }

    expect(result.started).toBe(true);
    expect(getPurgeProgress("100000000000000002")).toMatchObject({
      state: "done", scanned: 1, checked: 1, total: 1, hidden: 1, removed: 1,
    });
    expect(stored).toMatchObject({ inviteCode: "Regat123", inviteStatus: "invalid" });
    expect(stored && isShownOnSite(stored)).toBe(false);
    expect(updates).toEqual([[1, { status: "invalid" }]]);
    expect(deleteMessage).toHaveBeenCalledWith(sourceMessage.id);
    expect(resolve).toHaveBeenCalledTimes(4);
  });

  it("keeps a tracked promo post when any invite remains valid", async () => {
    const sourceMessage = message({ cleanContent: "Comunitatea discord.gg/DeadCode sau discord.gg/LiveCode" });
    const deleteMessage = vi.fn(async () => true);
    const channel = {
      id: config.channelIds[0]!,
      fetchPage: vi.fn(async (before?: string) => before ? [] : [sourceMessage]),
      fetchMessage: vi.fn(async () => sourceMessage),
      deleteMessage,
    };
    const store = {
      upsertListing: vi.fn(async (input: Parameters<PromoStore["upsertListing"]>[0]) => ({
        listing: listing({ ...input, inviteCode: "DeadCode", inviteStatus: "invalid" }),
        created: true,
      })),
      listWithInvites: vi.fn(async () => [listing({
        guildId: "100000000000000002",
        channelId: config.channelIds[0]!,
        messageId: sourceMessage.id,
        authorName: "Membru",
        title: "Comunitatea",
        description: "Comunitatea",
        images: [],
        imagesExpireAt: null,
        inviteCode: "DeadCode",
        targetGuildId: null,
        targetGuildName: null,
        targetGuildIcon: null,
        memberCount: null,
        onlineCount: null,
        inviteStatus: "valid",
        inviteChecked: false,
        postedAt: new Date(),
        editedAt: null,
      })]),
      updateInviteInfo: vi.fn(async () => undefined),
    } as unknown as PromoStore;
    const resolve = vi.fn()
      .mockResolvedValueOnce({ status: "invalid" })
      .mockResolvedValueOnce({ status: "valid", guildId: "100000000000000008", guildName: "Live", guildIcon: null, memberCount: 5, onlineCount: 2 })
      .mockResolvedValueOnce({ status: "invalid" })
      .mockResolvedValueOnce({ status: "invalid" })
      .mockResolvedValueOnce({ status: "valid", guildId: "100000000000000008", guildName: "Live", guildIcon: null, memberCount: 5, onlineCount: 2 });

    await startDeadInvitePurge({
      store,
      invites: { resolve },
      gateway: { channel: vi.fn(async () => channel) },
      confirmMs: 0,
    }, "100000000000000002", { config, pauseMs: 0 });
    for (let attempt = 0; attempt < 100 && getPurgeProgress("100000000000000002").state === "running"; attempt += 1) {
      await new Promise((resolveWait) => setTimeout(resolveWait, 5));
    }

    expect(deleteMessage).not.toHaveBeenCalled();
    expect(getPurgeProgress("100000000000000002")).toMatchObject({ state: "done", removed: 0 });
  });

  it("times out a stalled Discord history request and finishes with a visible warning", async () => {
    const never = new Promise<PromoMessageLike[]>(() => undefined);
    await startDeadInvitePurge({
      store: { listWithInvites: vi.fn(async () => []) } as unknown as PromoStore,
      invites: { resolve: vi.fn() },
      gateway: {
        channel: vi.fn(async () => ({
          id: config.channelIds[0]!,
          fetchPage: vi.fn(() => never),
          fetchMessage: vi.fn(async () => null),
          deleteMessage: vi.fn(async () => false),
        })),
      },
      purgeTimeoutMs: 5,
    }, "100000000000000002", { config, pauseMs: 0 });
    for (let attempt = 0; attempt < 100 && getPurgeProgress("100000000000000002").state === "running"; attempt += 1) {
      await new Promise((resolveWait) => setTimeout(resolveWait, 5));
    }

    expect(getPurgeProgress("100000000000000002")).toMatchObject({
      state: "done",
      failed: 1,
      lastError: "Discord nu a răspuns la timp. Mesajele neverificate au fost păstrate.",
    });
  });

  it("deletes from a manually selected extra channel only after two fresh invalid checks", async () => {
    const extra = message({ channelId: "100000000000000009" });
    const deleteMessage = vi.fn(async () => true);
    const channel = {
      id: extra.channelId,
      fetchPage: vi.fn(async (before?: string) => before ? [] : [extra]),
      fetchMessage: vi.fn(async () => extra),
      deleteMessage,
    };
    const resolve = vi.fn()
      .mockResolvedValueOnce({ status: "invalid" })
      .mockResolvedValueOnce({ status: "invalid" });
    const store = { listWithInvites: vi.fn(async () => []) } as unknown as PromoStore;

    await startDeadInvitePurge({
      store,
      invites: { resolve },
      gateway: { channel: vi.fn(async () => channel) },
      confirmMs: 0,
    }, "100000000000000002", {
      config: { ...config, enabled: false, channelIds: [], sweepChannelIds: [extra.channelId] },
      pauseMs: 0,
    });
    for (let attempt = 0; attempt < 100 && getPurgeProgress("100000000000000002").state === "running"; attempt += 1) {
      await new Promise((resolveWait) => setTimeout(resolveWait, 5));
    }

    expect(resolve).toHaveBeenCalledTimes(2);
    expect(resolve).toHaveBeenNthCalledWith(1, "Regat123", { fresh: true });
    expect(resolve).toHaveBeenNthCalledWith(2, "Regat123", { fresh: true });
    expect(deleteMessage).toHaveBeenCalledOnce();
    expect(getPurgeProgress("100000000000000002")).toMatchObject({ state: "done", removed: 1 });
  });

  it("does not delete an extra-channel message when a fresh invite check is unknown", async () => {
    const extra = message({ channelId: "100000000000000009" });
    const deleteMessage = vi.fn(async () => true);
    const channel = {
      id: extra.channelId,
      fetchPage: vi.fn(async (before?: string) => before ? [] : [extra]),
      fetchMessage: vi.fn(async () => extra),
      deleteMessage,
    };
    const resolve = vi.fn()
      .mockResolvedValueOnce({ status: "invalid" })
      .mockResolvedValueOnce({ status: "unknown" });
    const store = { listWithInvites: vi.fn(async () => []) } as unknown as PromoStore;

    await startDeadInvitePurge({
      store,
      invites: { resolve },
      gateway: { channel: vi.fn(async () => channel) },
      confirmMs: 0,
    }, "100000000000000002", {
      config: { ...config, enabled: false, channelIds: [], sweepChannelIds: [extra.channelId] },
      pauseMs: 0,
    });
    for (let attempt = 0; attempt < 100 && getPurgeProgress("100000000000000002").state === "running"; attempt += 1) {
      await new Promise((resolveWait) => setTimeout(resolveWait, 5));
    }

    expect(deleteMessage).not.toHaveBeenCalled();
    expect(getPurgeProgress("100000000000000002")).toMatchObject({ state: "done", removed: 0 });
  });
});
