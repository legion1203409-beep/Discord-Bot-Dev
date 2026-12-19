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
