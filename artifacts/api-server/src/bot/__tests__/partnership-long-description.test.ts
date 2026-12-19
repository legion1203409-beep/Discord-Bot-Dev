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
