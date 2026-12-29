import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { filterHalls, HUB_HALLS, hallCount, hallOf, hallsFor, hubCardCount, hubState, MAIN_GUILD_ID, ownerOnMain } from "./hub-model";

const app = readFileSync(new URL("../../../App.tsx", import.meta.url), "utf8");

describe("module hall model", () => {
  it("filters Romanian text without diacritics and counts only visible cards", () => {
    const halls = filterHalls("tichet");
    expect(halls.some((hall) => hall.id === "tichete")).toBe(true);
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
    expect(mainIds).toEqual(expect.arrayContaining(["promo", "director", "kingdom-map", "bot-look"]));
    expect([...otherIds, ...memberIds]).not.toContain("kingdom-map");
    expect([...otherIds, ...memberIds]).not.toContain("bot-look");
    expect(otherIds).not.toEqual(expect.arrayContaining(["promo", "director"]));
    expect(memberIds).not.toEqual(expect.arrayContaining(["promo", "director"]));
  });

  it("adds the bot-health route only to the owner hub", () => {
    const ids = (owner: boolean) => hallsFor(owner).flatMap((hall) => hall.cards.map((card) => card.id));
    expect(ids(false)).not.toContain("bot-health");
    expect(ids(true)).toContain("bot-health");
    expect(app).toContain('path="/stare-bot"');
  });

  it("puts every module in one place and sends each one to a page that exists", () => {
    const cards = HUB_HALLS.flatMap((hall) => hall.cards);
    expect(new Set(cards.map((card) => card.id)).size).toBe(cards.length);
    for (const href of cards.flatMap((card) => [card.href, ...(card.links ?? []).map((link) => link.href)])) expect(app).toContain(`path="${href.split("#")[0]}"`);
  });
  it("says what each module really does, and nothing before the settings arrive", () => {
    const card = (id: string) => HUB_HALLS.flatMap((hall) => hall.cards).find((item) => item.id === id)!;
    const config = { protection: { enabled: false }, antiSpam: { enabled: true }, fazan: { enabled: true } };
    expect(hubState(card("fazan"), config, null)).toEqual({ tone: "on", text: "Activ" });
    expect(hubState(card("anti-spam"), config, null)?.tone).toBe("paused");
    expect(hubState(card("guard"), config, null)).toEqual({ tone: "off", text: "Inactiv" });
    expect(hubState(card("welcome"), config, null)).toBeNull();
    expect(hubState(card("announce"), null, null)?.tone).toBe("none");
    expect(hallCount([card("fazan"), card("guard"), card("announce")], config, null)).toEqual({ on: 1, total: 2 });
  });
  it("finds the category of any page", () => {
    const at = (path: string) => { const found = hallOf(path); return [found?.hall.id, found?.card?.id]; };
    expect(at("/setari/bun-venit")).toEqual(["mesaje", "welcome"]);
    expect(at("/tichete/reputatie")).toEqual(["staff", "reputation"]);
    expect(at("/verificare/mesaje")).toEqual(["siguranta", "verification"]);
    expect(at("/sanctiuni")).toEqual(["comenzi", "escalation"]);
    expect(at("/oracol/comunitate")).toEqual(["comunitate", "question"]);
    expect(hallOf("/categorie/mesaje")).toMatchObject({ hall: { id: "mesaje" }, card: null });
    expect(hallOf("/")).toBeNull();
  });
});
