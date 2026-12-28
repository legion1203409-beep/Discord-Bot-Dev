import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TREASURE_AT } from "./treasure";

describe("comoara ascunsă", () => {
  it("are un loc pe insulă pentru fiecare indiciu al botului", () => {
    const bot = readFileSync(new URL("../../../../../api-server/src/bot/treasure.ts", import.meta.url), "utf8");
    const ids = [...bot.slice(bot.indexOf("TREASURE_SPOTS = {"), bot.indexOf("} as const")).matchAll(/^ {2}"?([\w-]+)"?: \[/gm)].map((match) => match[1]);
    expect(ids.length).toBeGreaterThan(10);
    expect(Object.keys(TREASURE_AT).sort()).toEqual(ids.sort());
    for (const [x, z] of Object.values(TREASURE_AT)) expect(Math.hypot(x, z)).toBeLessThan(17.9);
  });
});
