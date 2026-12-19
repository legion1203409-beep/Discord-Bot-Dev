import { describe, expect, it } from "vitest";
import { ThemeApplySchema, defaultSeasonEnd, keepsChannelText } from "../season-themes";

describe("season themes", () => {
  it("keeps the same channels: only emoji and decoration may change", () => {
    expect(keepsChannelText("💬・general", "🎄・general")).toBe(true);
    expect(keepsChannelText("🔊 Voice 1", "❄️ Voice 1")).toBe(true);
    expect(keepsChannelText("anunțuri", "🔔 anunturi")).toBe(true);
    expect(keepsChannelText("general", "🎄・general-craciun")).toBe(false);
    expect(keepsChannelText("voice 1", "voice 2")).toBe(false);
  });

  it("ends Christmas on 7 January and other seasons after the holiday", () => {
    expect(defaultSeasonEnd("craciun", new Date("2026-12-19T10:00:00Z"))).toBe("2027-01-07T10:00:00.000Z");
    expect(defaultSeasonEnd("craciun", new Date("2027-01-02T10:00:00Z"))).toBe("2027-01-07T10:00:00.000Z");
    expect(defaultSeasonEnd("halloween", new Date("2026-10-20T10:00:00Z"))).toBe("2026-11-02T10:00:00.000Z");
    expect(defaultSeasonEnd("aniversare", new Date("2026-05-01T10:00:00Z"))).toBe("2026-05-08T10:00:00.000Z");
  });

  it("accepts only valid apply requests", () => {
    expect(() => ThemeApplySchema.parse({ season: "craciun", endsAt: "2027-01-07T10:00:00.000Z", roles: [{ id: "123456789012345678", color: "red" }] })).toThrow();
    expect(ThemeApplySchema.parse({ season: "craciun", endsAt: "2027-01-07T10:00:00.000Z" })).toMatchObject({ channels: [], roles: [], guildName: null, announce: null });
  });
});

import { commonSeparator, decorateName, fallbackEmoji } from "../season-themes";

describe("Christmas names for every channel", () => {
  it("swaps the emoji and keeps the text and separators", () => {
    expect(decorateName("💬・general", "🎄", ["❄️"], "・", false)).toBe("🎄・general");
    expect(decorateName("🔊 Voice 1", "❄️", ["⛄"], "・", true)).toBe("❄️ Voice 1");
    expect(decorateName("━━ 🎮 GAMING 🎮 ━━", "🎁", ["⭐"], "・", true)).toBe("━━ 🎁 GAMING ⭐ ━━");
    expect(decorateName("👨‍👩‍👧┃familie", "🎅", [], "・", false)).toBe("🎅┃familie");
  });

  it("gives a name without emoji one in front, in the server's own separator style", () => {
    expect(commonSeparator(["💬┃general", "📢┃anunturi", "🎮・gaming", "reguli"])).toBe("┃");
    expect(decorateName("reguli", "⭐", [], "┃", false)).toBe("⭐┃reguli");
    expect(decorateName("General", "❄️", [], "┃", true)).toBe("❄️ General");
  });

  it("picks a fitting emoji without AI", () => {
    expect(fallbackEmoji("craciun", "📢・anunturi", 3)).toBe("🔔");
    expect(fallbackEmoji("craciun", "muzica", 0)).toBe("🎶");
  });
});
