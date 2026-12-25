import { describe, expect, it } from "vitest";
import { allianceAnnouncementText, longField } from "../ticket-ui";

describe("long partnership descriptions", () => {
  it("are split into several fields of at most 1024 characters, without losing text", () => {
    const text = Array.from({ length: 60 }, (_, i) => `• Rândul ${i} cu ceva text despre server`).join("\n");
    const fields = longField("📝 Descrierea serverului", text);
    expect(fields.length).toBeGreaterThan(1);
    expect(fields.every((field) => field.value.length <= 1024)).toBe(true);
    expect(fields[1]!.name).toContain("continuare");
    expect(fields.map((field) => field.value).join("\n")).toBe(text);
  });

  it("keep up to 2000 characters in the announcement", () => {
    const description = "a".repeat(1_900);
    expect(allianceAnnouncementText({ description }, "x", undefined, "{description}")).toHaveLength(1_900);
  });
});

import { allianceAnnouncementMessage, allianceAfterPostRow, chunkText } from "../ticket-ui";
import { DEFAULT_TICKET_CONFIG } from "../ticket-config";

describe("very long alliance announcements", () => {
  it("are split into several embeds that fit Discord's limits", () => {
    const text = Array.from({ length: 200 }, (_, i) => `Rândul ${i}: comunitatea noastră face multe lucruri`).join("\n");
    const message = allianceAnnouncementMessage(text, { ...DEFAULT_TICKET_CONFIG, allianceAnnouncementMode: "embed" } as never);
    const embeds = message.embeds!.map((embed) => ("toJSON" in embed ? embed.toJSON() : embed) as { description?: string });
    expect(embeds.length).toBeGreaterThan(1);
    expect(embeds.every((embed) => (embed.description?.length ?? 0) <= 4_096)).toBe(true);
    expect(embeds.reduce((sum, embed) => sum + (embed.description?.length ?? 0), 0)).toBeLessThanOrEqual(5_800);
  });

  it("switch from plain text to embeds above 2000 characters", () => {
    const short = allianceAnnouncementMessage("Salut", { ...DEFAULT_TICKET_CONFIG, allianceAnnouncementMode: "text" } as never);
    expect(short).toMatchObject({ content: "Salut" });
    const long = allianceAnnouncementMessage("a ".repeat(1_500), { ...DEFAULT_TICKET_CONFIG, allianceAnnouncementMode: "text" } as never);
    expect("content" in long).toBe(false);
    expect(chunkText("a b c", 2)).toEqual(["a", "b", "c"]);
  });

  it("offers a repost button after publishing", () => {
    const ids = allianceAfterPostRow("123").components.map((button) => (button.toJSON() as { custom_id?: string }).custom_id);
    expect(ids).toContain("ticket_alliance_repost_123");
  });
});
