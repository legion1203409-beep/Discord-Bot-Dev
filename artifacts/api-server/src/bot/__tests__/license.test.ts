import { describe, expect, it } from "vitest";
import { AttemptLimiter, MAIN_GUILD_ID, generateLicenseCode, guildIdFromEventArgs, normalizeLicenseCode } from "../license-core";

describe("license code handling", () => {
  it("generates readable unique-looking codes and accepts common input formats", () => {
    const codes = Array.from({ length: 50 }, () => generateLicenseCode());
    expect(codes.every((code) => /^RC-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/.test(code))).toBe(true);
    expect(normalizeLicenseCode(" rc-ab23-cd45-ef67 ")).toBe("RC-AB23-CD45-EF67");
    expect(normalizeLicenseCode("AB23CD45EF67")).toBe("RC-AB23-CD45-EF67");
    expect(normalizeLicenseCode("RC AB23 CD45 EF67")).toBe("RC-AB23-CD45-EF67");
    expect(normalizeLicenseCode("RC-AB23-CD45-EF6")).toBeNull();
    expect(normalizeLicenseCode("RC-AB23-CD45-EF60")).toBeNull();
  });

  it("finds guild ids in Discord event shapes and rejects missing ids", () => {
    const isGuild = (value: unknown) => (value as { kind?: string }).kind === "guild";
    expect(guildIdFromEventArgs([{ guildId: "1" }], isGuild)).toBe("1");
    expect(guildIdFromEventArgs([{ guild: { id: "2" } }], isGuild)).toBe("2");
    expect(guildIdFromEventArgs([{ message: { guildId: "3" } }, {}], isGuild)).toBe("3");
    expect(guildIdFromEventArgs([{ kind: "guild", id: "4" }], isGuild)).toBe("4");
    expect(guildIdFromEventArgs([{ d: { guild_id: "5" } }], isGuild)).toBe("5");
    expect(guildIdFromEventArgs([{ guildId: null }], isGuild)).toBeNull();
  });

  it("limits repeated invalid attempts and exempts the main server from licensing", () => {
    const limiter = new AttemptLimiter(2, 1_000);
    limiter.fail("guild", 0);
    limiter.fail("guild", 10);
    expect(limiter.blocked("guild", 20)).toBe(true);
    expect(limiter.blocked("guild", 2_000)).toBe(false);
    expect(MAIN_GUILD_ID).toMatch(/^\d{17,20}$/);
  });
});
