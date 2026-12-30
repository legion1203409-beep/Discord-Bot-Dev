import { describe, expect, it } from "vitest";
import { allianceAnnouncementText, longField, partnershipEditModal, ticketModal, ticketQuestionModal } from "../ticket-ui";

describe("long partnership descriptions", () => {
  it("are split into several fields of at most 1024 characters, without losing text", () => {
    const text = Array.from({ length: 60 }, (_, i) => `• Rândul ${i} cu ceva text despre server`).join("\n");
    const fields = longField("📝 Descrierea serverului", text);
    expect(fields.length).toBeGreaterThan(1);
    expect(fields.every((field) => field.value.length <= 1024)).toBe(true);
    expect(fields[1]!.name).toContain("continuare");
    expect(fields.map((field) => field.value).join("\n")).toBe(text);
  });

  it("cere între 200 și 1500 de caractere de la partener, dar staff-ul poate modifica liber", () => {
    const field = (modal: { toJSON(): unknown } | null, id: string) => (modal!.toJSON() as { components: Array<{ components: Array<{ custom_id: string; min_length?: number; max_length?: number; placeholder?: string }> }> }).components.flatMap((row) => row.components).find((item) => item.custom_id === id)!;
    for (const own of [field(ticketQuestionModal("partnership", "description"), "answer"), field(ticketModal("partnership"), "partnership_description")]) {
      expect(own).toMatchObject({ min_length: 200, max_length: 1_500 });
      expect(own.placeholder).toContain("200");
    }
    expect(field(ticketQuestionModal("partnership", "offer"), "answer").min_length).toBeUndefined();
    expect(field(partnershipEditModal("1", { description: "scurt" }), "alliance_description").min_length).toBeUndefined();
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
