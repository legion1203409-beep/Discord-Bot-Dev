import { expect, it } from "vitest";
import { isPublish, touchedBy } from "./posted-bar";

it("știe ce mesaje postate depind de o salvare", () => {
  expect(touchedBy("/guilds/1/rulebook", "/regulament")).toEqual(["rulebook"]);
  expect(touchedBy("/guilds/1/bot-control", "/tichete/aplicatii")).toContain("forms");
  expect(touchedBy("/guilds/1/bot-control", "/tichete/bot")).toEqual(["tickets"]);
  expect(touchedBy("/guilds/1/bot-control", "/oracol")).toEqual([]);
  expect(touchedBy("/guilds/1/config", "/sugestii")).toEqual(["suggestions"]);
  expect(touchedBy("/guilds/1/bot-control", "/tichete/parteneriate")).toContain("alliances");
  expect(touchedBy("/guilds/1/config", "/automod")).toEqual([]);
  expect(touchedBy("/guilds/1/card-theme", "/tema-poze")).toEqual(expect.arrayContaining(["tickets", "verification", "recruitment"]));
});
it("nu mai întreabă când publici din pagină", () => {
  expect(isPublish("/guilds/1/rulebook/publish")).toBe(true);
  expect(isPublish("/guilds/1/rulebook")).toBe(false);
});
