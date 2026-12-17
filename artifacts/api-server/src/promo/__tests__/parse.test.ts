import { describe, expect, it } from "vitest";
import {
  cleanPromoText,
  extractImages,
  extractInviteCodes,
  parsePromoMessage,
  type PromoMessageLike,
} from "../parse";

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

describe("promo message parsing", () => {
  it("extracts only unique Discord invite codes", () => {
    expect(extractInviteCodes(
      "discord.gg/Regat123 https://discord.com/invite/Regat123 https://evil-discord.gg/nope",
    )).toEqual(["Regat123"]);
  });

  it("removes invite links and markdown without returning empty link markers", () => {
    expect(cleanPromoText("**Bine ai venit** <https://discord.gg/Regat123>\n\n\nAlătură-te nouă"))
      .toBe("Bine ai venit\n\nAlătură-te nouă");
  });

  it("accepts only HTTPS Discord images and skips spoiler attachments", () => {
    const images = extractImages(message({
      attachments: {
        values: () => [
          { url: "https://cdn.discordapp.com/attachments/1/2/cover.png", name: "cover.png", contentType: "image/png" },
          { url: "https://example.com/tracker.png", name: "tracker.png", contentType: "image/png" },
          { url: "https://cdn.discordapp.com/attachments/1/2/SPOILER_secret.png", name: "SPOILER_secret.png", contentType: "image/png" },
          { url: "http://cdn.discordapp.com/attachments/1/2/insecure.png", name: "insecure.png", contentType: "image/png" },
        ],
      },
    }));
    expect(images.urls).toEqual(["https://cdn.discordapp.com/attachments/1/2/cover.png"]);
  });

  it("keeps the poster private in the parsed public-facing content", () => {
    const parsed = parsePromoMessage(message());
    expect(parsed.authorName).toBe("Membru");
    expect(parsed.inviteCodes).toEqual(["Regat123"]);
    expect(parsed.text).toBe("Comunitatea noastră");
    expect(parsed.guildId).toBe("100000000000000002");
  });
});
