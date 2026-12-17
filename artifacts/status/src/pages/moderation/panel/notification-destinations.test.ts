import { describe, expect, it } from "vitest";
import { ACTIVITY_CATEGORIES } from "./logs-model";
import { findNotificationDestinationProblems, isNotificationDestinationChannel, notificationChannelTargetId } from "./notification-destinations";

describe("notification destination health", () => {
  it("ignores unset destinations and valid text or announcement channels", () => {
    const config = {
      autoMod: { logChannelId: "100000000000000001" },
      antiRaid: { alertChannelId: null },
      audit: { channelId: "" },
      activityLog: { channelIds: { messages: "100000000000000002" } },
    };
    const channels = [
      { id: "100000000000000001", name: "mod-log", type: 0 },
      { id: "100000000000000002", name: "announcements", type: 5 },
    ];

    expect(findNotificationDestinationProblems(config, channels)).toEqual([]);
  });

  it("reports every configured missing destination with its page and selector", () => {
    const problems = findNotificationDestinationProblems({
      autoMod: { logChannelId: "100000000000000001" },
      activityLog: { channelIds: { messages: "100000000000000002", voice: null } },
    }, []);

    expect(problems).toHaveLength(2);
    expect(problems.map(({ selector, route, reason }) => [selector, route, reason])).toEqual([
      ["Canal jurnal AutoMod", "/automod#notification-channel-autoMod-logChannelId", "unavailable"],
      ["Canal Mesaje", "/jurnale/activitate#notification-channel-activityLog-channelIds-messages", "unavailable"],
    ]);
    expect(problems.map(({ path }) => path)).toEqual([
      ["autoMod", "logChannelId"],
      ["activityLog", "channelIds", "messages"],
    ]);
  });

  it("builds stable selector IDs from destination paths", () => {
    expect(notificationChannelTargetId(["activityLog", "channelIds", "members"]))
      .toBe("notification-channel-activityLog-channelIds-members");
  });

  it("covers every notification destination in protection, AI, audit, and activity logs", () => {
    const config = {
      autoMod: { logChannelId: "channel-1" },
      antiSpam: { logChannelId: "channel-2" },
      antiFlood: { logChannelId: "channel-3" },
      antiRaid: { alertChannelId: "channel-4" },
      suspiciousBehavior: { alertChannelId: "channel-5" },
      ai: { logChannelId: "channel-6" },
      audit: { channelId: "channel-7" },
      activityLog: {
        channelIds: Object.fromEntries(ACTIVITY_CATEGORIES.map(({ key }, index) => [key, `channel-${index + 8}`])),
      },
    };

    expect(findNotificationDestinationProblems(config, [])).toHaveLength(7 + ACTIVITY_CATEGORIES.length);
  });

  it("reports a configured channel with a non-text type", () => {
    const problems = findNotificationDestinationProblems({
      audit: { channelId: "100000000000000001" },
    }, [{ id: "100000000000000001", name: "voice", type: 2 }]);

    expect(problems).toMatchObject([{
      selector: "Canal de audit",
      page: "Audit",
      reason: "not-text",
      channelName: "#voice",
    }]);
  });

  it("uses only channel types accepted by the notification selector", () => {
    expect(isNotificationDestinationChannel(0)).toBe(true);
    expect(isNotificationDestinationChannel("GuildAnnouncement")).toBe(true);
    expect(isNotificationDestinationChannel(2)).toBe(false);
    expect(isNotificationDestinationChannel("GuildForum")).toBe(false);
  });

  it("waits until channel metadata is available instead of flagging every saved ID", () => {
    expect(findNotificationDestinationProblems({ audit: { channelId: "100000000000000001" } }, undefined)).toEqual([]);
  });
});
