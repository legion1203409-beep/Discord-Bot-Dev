import { describe, expect, it } from "vitest";
import { toPublicListing } from "../present";
import type { PromoListing } from "../store";

describe("public promo listing projection", () => {
  it("does not expose the author or channel identifiers", () => {
    const listing: PromoListing = {
      id: 7,
      guildId: "100000000000000001",
      channelId: "100000000000000002",
      messageId: "100000000000000003",
      authorName: "Nume privat",
      title: "Server de test",
      description: "O comunitate românească.",
      images: [],
      imagesExpireAt: null,
      inviteCode: "regat123",
      targetGuildId: "100000000000000004",
      targetGuildName: "Regatul de test",
      targetGuildIcon: null,
      memberCount: 12,
      onlineCount: 3,
      inviteStatus: "valid",
      inviteCheckedAt: new Date("2026-12-06T12:00:00Z"),
      hidden: false,
      postedAt: new Date("2026-12-06T11:00:00Z"),
      editedAt: null,
    };

    const publicListing = toPublicListing(listing);
    expect(publicListing.inviteUrl).toBe("https://discord.gg/regat123");
    expect(publicListing.server.name).toBe("Regatul de test");
    expect(publicListing.rating).toBeNull();
    expect(publicListing).not.toHaveProperty("authorName");
    expect(publicListing).not.toHaveProperty("channelId");
    expect(publicListing).not.toHaveProperty("guildId");
    expect(publicListing).not.toHaveProperty("messageId");
    expect(publicListing).not.toHaveProperty("description");

    expect(toPublicListing(listing, { rating: { average: 4.5, count: 2 } }).rating)
      .toEqual({ average: 4.5, count: 2 });
  });
});
