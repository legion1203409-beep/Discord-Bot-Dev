import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HUB_HALLS, filterHalls, hubCardCount } from "./hub-model";

const app = readFileSync(new URL("../../../App.tsx", import.meta.url), "utf8");
const routes = new Set([...app.matchAll(/<Route path="([^"]+)"/g)].map((m) => m[1]));

describe("sala modulelor", () => {
  it("fiecare poartă și scurtătură duce la o pagină care există", () => {
    const hrefs = HUB_HALLS.flatMap((hall) => hall.cards.flatMap((card) => [card.href, ...(card.links ?? []).map((link) => link.href)]));
    expect(hrefs.length).toBeGreaterThan(30);
    for (const href of hrefs) expect(routes.has(href.split("?")[0]!), href).toBe(true);
  });
  it("nu mai are nimic din jocul vechi", () => {
    const text = JSON.stringify(HUB_HALLS).toLowerCase();
    expect(text).not.toMatch(/joc|rpg|cufer/);
  });
  it("id-urile sunt unice", () => {
    const ids = HUB_HALLS.flatMap((hall) => hall.cards.map((card) => card.id));
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("caută fără diacritice și după scurtături", () => {
    expect(filterHalls("tichete").flatMap((h) => h.cards.map((c) => c.id))).toContain("tickets");
    expect(filterHalls("profetii").flatMap((h) => h.cards.map((c) => c.id))).toEqual(["oracle"]);
    expect(filterHalls("daily streak").flatMap((h) => h.cards.map((c) => c.id))).toEqual(["xp"]);
    expect(filterHalls("anti-raid").flatMap((h) => h.cards.map((c) => c.id))).toContain("protection");
    expect(hubCardCount(filterHalls("zzzz"))).toBe(0);
    expect(hubCardCount(filterHalls(""))).toBe(hubCardCount(HUB_HALLS));
  });
});

describe("cardul codurilor de activare", () => {
  it("apare doar pentru proprietar și duce la o pagină care există", async () => {
    const { hallsFor, OWNER_CARD } = await import("./hub-model");
    const ids = (owner: boolean) => hallsFor(owner).flatMap((hall) => hall.cards.map((card) => card.id));
    expect(ids(false)).not.toContain("licenses");
    expect(ids(true)).toContain("licenses");
    expect(routes.has(OWNER_CARD.href)).toBe(true);
  });
});

describe("cardul stării botului", () => {
  it("apare doar pentru proprietar și duce la o pagină care există", async () => {
    const { hallsFor, OWNER_HEALTH_CARD } = await import("./hub-model");
    const ids = (owner: boolean) => hallsFor(owner).flatMap((hall) => hall.cards.map((card) => card.id));
    expect(ids(false)).not.toContain("bot-health");
    expect(ids(true)).toContain("bot-health");
    expect(routes.has(OWNER_HEALTH_CARD.href)).toBe(true);
  });
});

describe("promovarea și directorul", () => {
  it("apar doar pentru proprietar, doar pe Regatul Cenușii", async () => {
    const { hallsFor, MAIN_GUILD_ID } = await import("./hub-model");
    const ids = (owner: boolean, guild: string) => hallsFor(owner, undefined, guild).flatMap((hall) => hall.cards.map((card) => card.id));
    expect(ids(true, MAIN_GUILD_ID)).toEqual(expect.arrayContaining(["promo", "director"]));
    for (const [owner, guild] of [[false, MAIN_GUILD_ID], [true, "999999999999999999"], [false, "999999999999999999"]] as const) {
      expect(ids(owner, guild)).not.toContain("promo");
      expect(ids(owner, guild)).not.toContain("director");
    }
  });
});
