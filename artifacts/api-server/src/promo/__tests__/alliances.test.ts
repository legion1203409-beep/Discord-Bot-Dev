import { describe, expect, it } from "vitest";
import { projectPublishedAlliance } from "../alliances";

describe("public alliance projection", () => {
  it("shows only public server details and builds a safe Discord invite", () => {
    const messageId = "1460000000000000000";
    const projected = projectPublishedAlliance({
      key: "ticket_progress:private-channel:private-applicant",
      value: JSON.stringify({
        status: "completed",
        applicantUsername: "Private name",
        applicantId: "private-applicant",
        alliancePosted: true,
        alliancePublicMessageId: messageId,
        alliancePublicChannelId: "100000000000000002",
        answers: {
          server_name: "Regatul de test",
          description: "O comunitate **românească**.",
          invite: "https://discord.gg/testinvite",
          terms: "Condiții private",
        },
      }),
      updated_at: new Date("2026-12-15T12:00:00Z"),
    }, "100000000000000001");

    expect(projected).toEqual({
      id: `alliance-${messageId}`,
      name: "Regatul de test",
      description: "O comunitate românească.",
      inviteUrl: "https://discord.gg/testinvite",
      discordUrl: `https://discord.com/channels/100000000000000001/100000000000000002/${messageId}`,
      postedAt: expect.any(String),
    });
    expect(JSON.stringify(projected)).not.toContain("Private name");
    expect(JSON.stringify(projected)).not.toContain("Condiții private");
  });

  it("does not expose a malformed record without its public message", () => {
    expect(projectPublishedAlliance({
      key: "ticket_progress:private-channel:private-applicant",
      value: JSON.stringify({ answers: { server_name: "Server" } }),
      updated_at: new Date(),
    }, "100000000000000001")).toBeNull();
  });
});
