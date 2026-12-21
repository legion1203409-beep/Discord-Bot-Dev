import { describe, expect, it } from "vitest";
import { DEFAULT_ALLIANCE_RULES, allianceRulesEmbed, evaluateAllianceRules, inviteCode, inviteFacts } from "../alliance-rules";
import { allianceMentionPayload, partnershipToolsRow } from "../ticket-ui";
import { normalizeTicketConfig } from "../ticket-config";

const facts = { valid: true, code: "abc", guildName: "DominosLand", members: 120, online: 30, expiresAt: null, nsfwLevel: 0, features: ["COMMUNITY"] };

describe("alliance rules", () => {
  it("reads invite codes from any link form", () => {
    expect(inviteCode("https://discord.gg/AbC123")).toBe("AbC123");
    expect(inviteCode("discord.com/invite/xyz")).toBe("xyz");
    expect(inviteCode("")).toBeNull();
  });

  it("passes a good server and lists what fails on a bad one", () => {
    const rules = { ...DEFAULT_ALLIANCE_RULES, minOnline: 10, community: true };
    expect(evaluateAllianceRules(rules, facts, false).every((item) => item.ok)).toBe(true);
    const bad = evaluateAllianceRules(rules, { ...facts, members: 20, expiresAt: new Date(Date.now() + 3_600_000), nsfwLevel: 1, features: [] }, true);
    expect(bad.filter((item) => item.ok === false).map((item) => item.text).join(" | ")).toMatch(/expiră.*20 membri.*NSFW.*Comunitate.*deja partener/);
    expect(allianceRulesEmbed(bad).toJSON().description).toContain("Nu trece 5 reguli");
  });

  it("says when the invite cannot be checked", async () => {
    const result = await inviteFacts({ fetchInvite: async () => { throw new Error("Unknown Invite"); } }, "discord.gg/gone");
    expect(result.valid).toBe(false);
    expect(evaluateAllianceRules(DEFAULT_ALLIANCE_RULES, result, false)[0]!.ok).toBe(false);
  });

  it("tags at publishing only when chosen, and the staff can switch it off per ticket", () => {
    expect(allianceMentionPayload("everyone", true)).toMatchObject({ content: "@everyone", allowedMentions: { parse: ["everyone"] } });
    expect(allianceMentionPayload("123456789012345678", true)).toMatchObject({ content: "<@&123456789012345678>", allowedMentions: { roles: ["123456789012345678"] } });
    expect(allianceMentionPayload("everyone", false)).toBeNull();
    const ids = partnershipToolsRow("1", true, "everyone").components.map((button) => (button.toJSON() as { custom_id?: string; label?: string }));
    expect(ids.map((item) => item.custom_id)).toEqual(["ticket_alliance_rules_1", "ticket_alliance_ping_1"]);
    expect(ids[1]!.label).toContain("@everyone");
    expect(normalizeTicketConfig({ allianceMention: "nope" }).allianceMention).toBe("");
  });
});
