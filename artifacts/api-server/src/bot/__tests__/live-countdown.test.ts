import { describe, expect, it, vi } from "vitest";
import type { TextChannel } from "discord.js";
import {
  LiveCountdownPublishError,
  liveCountdownMessage,
  parseLiveCountdownTarget,
  publishLiveCountdown,
} from "../live-countdown";

const guildId = "123456789";
const botMember = {} as never;

function fakeChannel(id: string, canSend = true) {
  const oldMessage = {
    id: "987654321",
    channelId: id,
    edit: vi.fn(async () => oldMessage),
    delete: vi.fn(async () => undefined),
  };
  const newMessage = {
    id: "987654322",
    channelId: id,
    edit: vi.fn(async () => newMessage),
    delete: vi.fn(async () => undefined),
  };
  return {
    channel: {
      id,
      guildId,
      permissionsFor: vi.fn(() => ({ has: vi.fn(() => canSend) })),
      messages: { fetch: vi.fn(async () => oldMessage) },
      send: vi.fn(async () => newMessage),
    } as unknown as TextChannel,
    oldMessage,
    newMessage,
  };
}

describe("live countdown", () => {
  it("converts Bucharest time to a Discord timestamp and relative countdown", () => {
    const now = Date.parse("2026-01-01T00:00:00.000Z");
    const target = parseLiveCountdownTarget("2026-06-15", "21:30", now);

    expect(target).toBe(Date.parse("2026-06-15T18:30:00.000Z"));
    expect(liveCountdownMessage(target!)).toContain(
      `<t:${Math.floor(target! / 1000)}:R>`,
    );
  });

  it("rejects invalid formats, impossible dates, past dates, and distant dates", () => {
    const now = Date.parse("2026-06-15T00:00:00.000Z");
    expect(parseLiveCountdownTarget("15-06-2026", "21:30", now)).toBeNull();
    expect(parseLiveCountdownTarget("2026-02-30", "21:30", now)).toBeNull();
    expect(parseLiveCountdownTarget("2026-06-14", "21:30", now)).toBeNull();
    expect(parseLiveCountdownTarget("2027-07-01", "21:30", now)).toBeNull();
    expect(parseLiveCountdownTarget("2026-06-16", "25:00", now)).toBeNull();
  });

  it("rejects a local time that does not exist during the spring DST change", () => {
    const now = Date.parse("2026-01-01T00:00:00.000Z");
    expect(parseLiveCountdownTarget("2026-03-29", "03:30", now)).toBeNull();
  });

  it("edits the saved countdown channel when the command is run elsewhere without choosing a new channel", async () => {
    const saved = fakeChannel("222222222");
    const current = fakeChannel("333333333");
    const saveState = vi.fn(async () => undefined);

    const result = await publishLiveCountdown({
      guildId,
      targetTimestamp: 1_800_000_000_000,
      selectedChannel: null,
      currentChannel: current.channel,
      previous: { channelId: "222222222", messageId: "987654321", targetTimestamp: 1_700_000_000_000 },
      fetchChannel: vi.fn(async () => saved.channel),
      botMember,
      saveState,
    });

    expect(saved.oldMessage.edit).toHaveBeenCalledWith({
      content: liveCountdownMessage(1_800_000_000_000),
    });
    expect(current.channel.send).not.toHaveBeenCalled();
    expect(result.state).toEqual({
      channelId: "222222222",
      messageId: "987654321",
      targetTimestamp: 1_800_000_000_000,
    });
    expect(saveState).toHaveBeenCalledWith(result.state);
  });

  it("uses the current channel for the first countdown and persists it per guild", async () => {
    const current = fakeChannel("333333333");
    const saveState = vi.fn(async () => undefined);

    const result = await publishLiveCountdown({
      guildId,
      targetTimestamp: 1_800_000_000_000,
      selectedChannel: null,
      currentChannel: current.channel,
      previous: null,
      fetchChannel: vi.fn(),
      botMember,
      saveState,
    });

    expect(current.channel.send).toHaveBeenCalledWith({
      content: liveCountdownMessage(1_800_000_000_000),
    });
    expect(result.state.channelId).toBe("333333333");
    expect(result.state.messageId).toBe("987654322");
    expect(saveState).toHaveBeenCalledWith(result.state);
  });

  it("moves the announcement when an admin explicitly selects another channel", async () => {
    const previous = fakeChannel("222222222");
    const selected = fakeChannel("444444444");
    const saveState = vi.fn(async () => undefined);

    const result = await publishLiveCountdown({
      guildId,
      targetTimestamp: 1_800_000_000_000,
      selectedChannel: selected.channel,
      currentChannel: null,
      previous: { channelId: "222222222", messageId: "987654321", targetTimestamp: 1_700_000_000_000 },
      fetchChannel: vi.fn(async () => previous.channel),
      botMember,
      saveState,
    });

    expect(selected.channel.send).toHaveBeenCalledTimes(1);
    expect(previous.oldMessage.delete).toHaveBeenCalledTimes(1);
    expect(result.state.channelId).toBe("444444444");
    expect(result.oldAnnouncementCouldNotBeRemoved).toBe(false);
  });

  it("warns when the old announcement cannot be removed after moving channels", async () => {
    const previous = fakeChannel("222222222");
    previous.oldMessage.delete.mockRejectedValue(new Error("Missing Permissions"));
    const selected = fakeChannel("444444444");

    const result = await publishLiveCountdown({
      guildId,
      targetTimestamp: 1_800_000_000_000,
      selectedChannel: selected.channel,
      currentChannel: null,
      previous: { channelId: "222222222", messageId: "987654321", targetTimestamp: 1_700_000_000_000 },
      fetchChannel: vi.fn(async () => previous.channel),
      botMember,
      saveState: vi.fn(async () => undefined),
    });

    expect(result.state.channelId).toBe("444444444");
    expect(result.oldAnnouncementCouldNotBeRemoved).toBe(true);
  });

  it("reports missing channel permissions instead of silently creating another announcement", async () => {
    const destination = fakeChannel("444444444", false);

    await expect(publishLiveCountdown({
      guildId,
      targetTimestamp: 1_800_000_000_000,
      selectedChannel: destination.channel,
      currentChannel: null,
      previous: null,
      fetchChannel: vi.fn(),
      botMember,
      saveState: vi.fn(async () => undefined),
    })).rejects.toBeInstanceOf(LiveCountdownPublishError);

    expect(destination.channel.send).not.toHaveBeenCalled();
  });
});
