import { describe, expect, it } from "vitest";
import {
  canManageVoiceAi, DEFAULT_VOICE_SETTINGS, detectWake, maskSensitive, normalizeVoiceSettings,
  parseSummary, speakable,
} from "./voice-ai-core";

describe("voice assistant core", () => {
  it("normalizes settings and rejects invalid channel IDs and voices", () => {
    const settings = normalizeVoiceSettings({ ...DEFAULT_VOICE_SETTINGS, voiceChannelIds: ["123", "123456789012345678"], voice: "invalid", retentionDays: 900 });
    expect(settings.voiceChannelIds).toEqual(["123456789012345678"]);
    expect(settings.voice).toBe(DEFAULT_VOICE_SETTINGS.voice);
    expect(settings.retentionDays).toBe(90);
  });
  it("limits moderator access to owners, administrators, bot owner, or configured roles", () => {
    const settings = { ...DEFAULT_VOICE_SETTINGS, authorizedRoleIds: ["moderator"] };
    expect(canManageVoiceAi({ userId: "user", isGuildOwner: false, isAdministrator: false, isBotOwner: false, roleIds: ["moderator"] }, settings)).toBe(true);
    expect(canManageVoiceAi({ userId: "user", isGuildOwner: false, isAdministrator: false, isBotOwner: false, roleIds: [] }, settings)).toBe(false);
  });
  it("only wakes on configured names near the start and masks sensitive data", () => {
    expect(detectWake("Hei, Oracole, care e regulamentul?", ["oracole"])).toEqual({ called: true, question: "care e regulamentul?" });
    expect(detectWake("Am întrebat deja Oracole ieri", ["oracole"]).called).toBe(false);
    expect(maskSensitive("Contact: user@example.com")).toContain("[email ascuns]");
  });
  it("keeps spoken answers short and safely parses summary output", () => {
    expect(speakable("**Salut!** [Regulament](https://example.com)")).toBe("Salut! Regulament");
    expect(parseSummary("not json").conflictLevel).toBe("niciunul");
    expect(parseSummary('{"overview":"Bun","conflictLevel":"ridicat"}').overview).toBe("Bun");
  });
});
