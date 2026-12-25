import { expect, it } from "vitest";
import { byInviter, bestSource, shareText, sourceName, type InviteSource } from "./invite-sources-model";

const row = (code: string | null, joined: number, wrote: number, label: string | null = null): InviteSource =>
  ({ code, label, inviterName: null, active: true, joined, here: joined, mature: 0, kept: 0, wrote, messages: wrote });

it("alege sursa cu oameni activi, nu pe cea cu cei mai mulți", () => {
  expect(bestSource([row("mare", 100, 5), row("bun", 10, 6), row("mic", 1, 1), row(null, 50, 50)])!.code).toBe("bun");
  expect(bestSource([row("singur", 10, 6)])).toBeNull();
  expect(shareText(8, 10)).toBe("8 din 10 · 80%");
  expect(shareText(0, 0, "prea devreme")).toBe("prea devreme");
  expect([sourceName(row("abc", 1, 0, "TikTok")), sourceName(row(null, 1, 0))]).toEqual(["TikTok", "Link necunoscut"]);
});

it("adună linkurile aceluiași om", () => {
  const rows = [{ ...row("a", 3, 1), inviterId: "1", inviterName: "Ana" }, { ...row("b", 2, 2), inviterId: "1", inviterName: "Ana" }, { ...row("c", 9, 0), inviterId: "2", inviterName: "Dan" }, row(null, 5, 5), row("gol", 0, 0)];
  expect(byInviter(rows).map((item) => [item.name, item.links, item.joined, item.wrote])).toEqual([["Ana", 2, 5, 3], ["Dan", 1, 9, 0]]);
});
