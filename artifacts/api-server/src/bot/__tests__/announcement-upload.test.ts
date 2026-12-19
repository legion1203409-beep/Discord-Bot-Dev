import { describe, expect, it, vi } from "vitest";
import { buildAnnouncement, decodeAnnouncementImage, editAnnouncement } from "../announcements";

const png = `data:image/png;base64,${Buffer.from("fake-png-bytes").toString("base64")}`;
const base = { channelId: "123456789012345678", title: "", body: "Salut", color: "#e2b467", imageUrl: "", mention: "" };

describe("announcement with an uploaded picture", () => {
  it("accepts only real image types and attaches the picture to the embed", () => {
    expect(decodeAnnouncementImage(png)?.name).toBe("imagine.png");
    expect(decodeAnnouncementImage("data:text/html;base64,PGh0bWw+")).toBeNull();
    const payload = buildAnnouncement({ ...base, imageData: png, imageUrl: "https://x.test/a.png" });
    expect(payload.embeds[0]!.toJSON().image?.url).toBe("attachment://imagine.png");
    expect(payload.files).toHaveLength(1);
  });

  it("edits the bot's own message, keeps the old uploaded picture and does not ping again", async () => {
    const edit = vi.fn(async (body: unknown) => ({ id: "m1", url: "https://discord.com/x", body }));
    const kept = { name: "imagine.png" };
    const message = { author: { id: "bot" }, attachments: new Map([["a", kept]]), edit };
    const channel = { guildId: "g1", isTextBased: () => true, messages: { fetch: async () => message } };
    const client = {
      isReady: () => true, user: { id: "bot" },
      guilds: { fetch: async () => ({ channels: { fetch: async () => channel } }) },
    };
    const result = await editAnnouncement(client as never, "g1", "m1", { ...base, mention: "everyone", design: false, body: "Text nou" });
    expect(result.ok).toBe(true);
    const sent = edit.mock.calls[0]![0] as { attachments: unknown[]; embeds: Array<{ toJSON(): { description?: string; image?: { url: string } } }>; allowedMentions: { parse: unknown[] } };
    expect(sent.attachments).toEqual([kept]);
    expect(sent.embeds[0]!.toJSON().image?.url).toBe("attachment://imagine.png");
    expect(sent.embeds[0]!.toJSON().description).toBe("Text nou");
    expect(sent.allowedMentions.parse).toEqual([]);
  });
});

import { listRecentAnnouncements } from "../announcements";

describe.skipIf(!process.env.DATABASE_URL?.includes("5433"))("older announcements", () => {
  it("are rebuilt from the Discord message so they can be edited too", async () => {
    const { pool } = await import("@workspace/db");
    const { moderationStore } = await import("../../moderation/store");
    const guildId = "990000000000000444";
    await moderationStore.getMemberJoinAt(guildId, "1");
    await pool.query("DELETE FROM moderation_audit_logs WHERE guild_id = $1", [guildId]);
    await moderationStore.writeAudit({ guildId, actorId: "1", eventType: "announcement.published", targetType: "channel", targetId: "123456789012345678", detail: { messageId: "222222222222222222" } } as never);
    const message = {
      content: "@everyone", attachments: new Map(),
      embeds: [{ title: null, description: "Ai o idee?", fields: [{ name: "**Cum funcționează**", value: "Votează toți" }], color: 0xe2b467, author: { name: "Bot" }, image: null }],
    };
    const client = { isReady: () => true, channels: { fetch: async () => ({ guildId, isTextBased: () => true, messages: { fetch: async () => message } }) } };
    const items = await listRecentAnnouncements(guildId, client as never);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ recovered: true, input: { body: "Ai o idee?\n\n**Cum funcționează**\nVotează toți", mention: "everyone", design: true, title: "" } });
  });
});
