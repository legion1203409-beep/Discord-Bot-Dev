import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { filterHalls, hallsFor, hubCardCount, MAIN_GUILD_ID, ownerOnMain } from "./hub-model";

const app = readFileSync(new URL("../../../App.tsx", import.meta.url), "utf8");

describe("module hall model", () => {
  it("filters Romanian text without diacritics and counts only visible cards", () => {
    const halls = filterHalls("tichet");
    expect(halls.some((hall) => hall.id === "comunitate")).toBe(true);
    expect(hubCardCount(halls)).toBeGreaterThan(0);
    expect(filterHalls("nu-exista")).toEqual([]);
  });
  it("shows activation codes only to the bot owner", () => {
    expect(hallsFor(false).flatMap((hall) => hall.cards).some((card) => card.id === "licenses")).toBe(false);
    expect(hallsFor(true).flatMap((hall) => hall.cards).some((card) => card.id === "licenses")).toBe(true);
  });
  it("limits site promotion and directory controls to the owner on the main server", () => {
    const ids = (isOwner: boolean, guildId: string) => hallsFor(isOwner, undefined, guildId).flatMap((hall) => hall.cards).map((card) => card.id);
    expect(ownerOnMain(true, MAIN_GUILD_ID)).toBe(true);
    expect(ownerOnMain(true, "100000000000000001")).toBe(false);
    const mainIds = hallsFor(true, undefined, MAIN_GUILD_ID).flatMap((hall) => hall.cards.map((card) => card.id));
    const otherIds = hallsFor(true, undefined, "100000000000000001").flatMap((hall) => hall.cards.map((card) => card.id));
    const memberIds = hallsFor(false, undefined, MAIN_GUILD_ID).flatMap((hall) => hall.cards.map((card) => card.id));
    expect(mainIds).toEqual(expect.arrayContaining(["promo", "director"]));
    expect(otherIds).not.toEqual(expect.arrayContaining(["promo", "director"]));
    expect(memberIds).not.toEqual(expect.arrayContaining(["promo", "director"]));
  });

  it("adds the bot-health route only to the owner hub", () => {
    const ids = (owner: boolean) => hallsFor(owner).flatMap((hall) => hall.cards.map((card) => card.id));
    expect(ids(false)).not.toContain("bot-health");
    expect(ids(true)).toContain("bot-health");
    expect(app).toContain('path="/stare-bot"');
  });
});
