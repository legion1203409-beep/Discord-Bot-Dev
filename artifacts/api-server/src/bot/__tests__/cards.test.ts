import { PermissionFlagsBits, PermissionsBitField } from "discord.js";
import { describe, expect, it } from "vitest";
import { canAttach, memberPodium, renderCard } from "../cards";
import { voteBar } from "../suggestions";

const isGif = (file: { attachment: Buffer } | null) => file?.attachment.subarray(0, 4).toString("latin1") === "GIF8";

describe("cardurile botului", () => {
  it("se desenează toate, și cu nume ciudate sau poze stricate", async () => {
    const broken = Buffer.from("nu e poză");
    const made = await Promise.all([
      renderCard({ kind: "fazan", word: "cenușă", note: "Următorul cuvânt începe cu ȘĂ" }),
      renderCard({ kind: "fazan", word: "a".repeat(60), note: "x".repeat(300) }),
      renderCard({ kind: "fazan-win", name: "🔥🔥", word: "înțelept", detail: "3 cuvinte", avatar: broken }),
      renderCard({ kind: "suggestion", id: 7, name: "Ana", status: "open", up: 0, down: 0, avatar: null }),
      renderCard({ kind: "suggestion", id: 7, name: "Ana", status: "accepted", up: 0, down: 0, avatar: null }),
      renderCard({ kind: "suggestion", id: 7, name: "Ana", status: "rejected", up: 1, down: 900, avatar: null }),
      renderCard({ kind: "room", name: "🔊", owner: "", state: "hidden", limit: 0, avatar: broken }),
      renderCard({ kind: "lfg", game: "CS2", details: "", here: 1, total: 21, faces: [] }),
      renderCard({ kind: "podium", title: "Top", period: "azi", rows: [{ name: "", value: "1 mesaj", avatar: broken }] }),
    ]);
    for (const file of made) expect(isGif(file)).toBe(true);
  }, 30_000);

  it("podiumul păstrează și pe cine a plecat, iar topul gol n-are podium", async () => {
    const guild = { members: { cache: new Map(), fetch: async () => { throw new Error("plecat"); } } } as never;
    expect(isGif(await memberPodium(guild, "Top", "azi", [{ userId: "1", name: "Vechi", value: "3 membri noi" }]))).toBe(true);
    expect(await memberPodium(guild, "Top", "azi", [])).toBeNull();
  }, 15_000);

  it("nu atașează nimic fără drept", () => {
    const channel = (bits: bigint) => ({ guild: { members: { me: {} } }, permissionsFor: () => new PermissionsBitField(bits) }) as never;
    expect(canAttach(channel(PermissionFlagsBits.AttachFiles))).toBe(true);
    expect(canAttach(channel(PermissionFlagsBits.SendMessages))).toBe(false);
    expect(canAttach(null)).toBe(false);
  });

  it("bara de voturi arată și un singur vot diferit", () => {
    expect(voteBar({ up: 0, down: 0 })).toBe("⬛".repeat(10));
    expect(voteBar({ up: 3, down: 1 })).toContain("**75%**");
    expect(voteBar({ up: 100, down: 1 })).toContain("🟥");
    expect(voteBar({ up: 1, down: 100 })).toContain("🟩");
    expect(voteBar({ up: 4, down: 0 })).not.toContain("🟥");
  });
});
