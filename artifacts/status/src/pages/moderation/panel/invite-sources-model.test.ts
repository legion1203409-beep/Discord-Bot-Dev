import { expect, it } from "vitest";
import { byInviter, bestSource, partnerAdvice, partnerRanking, partnersWithoutLink, shareText, sourceName, type InviteSource } from "./invite-sources-model";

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

it("face topul doar din parteneri și spune cine n-are link", () => {
  const p = (code: string, joined: number, wrote: number, label: string) => ({ ...row(code, joined, wrote, label), partner: true });
  const rows = [p("a", 40, 3, "Mare"), p("b", 6, 4, "Bun"), p("c", 2, 1, "bun"), row("d", 99, 99, "TikTok"), p("e", 0, 0, "Gol")];
  const top = partnerRanking(rows);
  expect(top.map((item) => [item.name, item.joined, item.wrote])).toEqual([["Bun", 8, 5], ["Mare", 40, 3], ["Gol", 0, 0]]);
  expect(top.map(partnerAdvice)).toEqual(["merită repostat", "vin, dar nu scriu", "n-a adus pe nimeni"]);
  expect(partnersWithoutLink(["BUN", "Nou"], rows)).toEqual(["Nou"]);
});
