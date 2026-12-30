import { describe, expect, it } from "vitest";
import { renderCard } from "../cards";
import { renderAnnouncementBanner } from "../announcements";
import { renderRankImage } from "../rank-themes";

const sizeOf = (gif: Buffer | null | undefined) => gif && gif.subarray(0, 4).toString("latin1") === "GIF8" ? [gif.readUInt16LE(6), gif.readUInt16LE(8)] : null;
const broken = Buffer.from("nu e poză");
const ticket = { id: 37, type: "partnership", label: "Parteneriate", name: "Ștefan 🔥", avatar: broken };
const people = (count: number) => Array.from({ length: count }, (_, i) => ({ name: `Omul ${i}`, avatar: null }));

describe("filmele 3D cu membri", () => {
  const films: Array<[string, Parameters<typeof renderCard>[0], number]> = [
    ["intrarea", { kind: "welcome", name: "ツ", number: 1_240, server: "Regatul", inviter: null, avatar: null }, 360],
    ["ieșirea", { kind: "leave", name: "a".repeat(80), stayed: "2 zile", avatar: broken }, 360],
    ["podiumul cu un singur om", { kind: "podium", title: "Top", period: "azi", rows: [{ name: "Ana", value: "3 mesaje" }] }, 560],
    ["tichetul deschis", { kind: "ticket", ...ticket }, 360],
    ["tichetul fără număr și de alt fel", { kind: "ticket", ...ticket, id: null, type: "altceva" }, 360],
    ["tichetul închis", { kind: "ticket-done", ...ticket, id: 37, duration: "2 h 15 min", stars: 9 }, 360],
    ["cererea respinsă", { kind: "ticket-verdict", ...ticket, verdict: "rejected" }, 360],
    ["gradul nou", { kind: "grade", name: "ᴀꜱʜ ꕤ", from: "🕳️Străjer Novic", to: "🕯️Străjer al Regatului", avatar: null }, 360],
    ["boostul", { kind: "boost", name: "Ana", count: 12, tier: 2, next: 14, look: "vara", avatar: null }, 400],
    ["boosterii, câți încap", { kind: "boosters", people: people(24), more: 7, look: "vara" }, 640],
    ["un singur booster", { kind: "boosters", people: people(1), more: 0, look: "vara" }, 640],
  ];
  it.each(films)("%s", async (_name, card, height) => {
    const image = (await renderCard(card))?.attachment;
    expect(sizeOf(image)).toEqual([1_040, height]);
    // Discord primește 10 MB; peste 8 cardul ar fi aruncat și ar rămâne cel simplu.
    expect(image!.length).toBeLessThan(8_000_000);
  }, 45_000);

  it("anunțul are crainicii, și cu un titlu lung sau gol", async () => {
    const guild = { id: "g1", name: "Regatul", iconURL: () => null } as never;
    for (const title of ["Căutăm oameni noi în echipa de staff, aplicațiile sunt deschise până duminică seara", "🔥"]) {
      const banner = await renderAnnouncementBanner(title, "Anunț · Regatul", guild, null);
      expect(sizeOf(banner)).toEqual([1_040, 360]);
      expect(banner!.length).toBeLessThan(8_000_000);
    }
    expect(sizeOf(await renderAnnouncementBanner("Simplu", "Anunț"))).toEqual([1_040, 320]);
  }, 60_000);

  it("nivelul nou merge cu numere scurte și lungi, iar varianta simplă rămâne", async () => {
    const level = { kind: "level" as const, scene: "neon", name: "Ana", progress: 0.4, xp_text: "1 / 2 XP", total: "10", avatar: null };
    for (const [from, to] of [[0, 1], [99, 100]] as const) {
      const image = await renderRankImage({ ...level, from, level: to });
      expect(sizeOf(image)).toEqual([1_040, 400]);
      expect(image!.length).toBeLessThan(8_000_000);
    }
    const simple = await renderRankImage({ ...level, from: 1, level: 2, simple: true });
    expect(sizeOf(simple)).toEqual([1_040, 400]);
    expect(simple!.length).toBeLessThan(2_500_000);
  }, 60_000);

  it("când intră mulți deodată, unii primesc cardul simplu, dar nimeni nu rămâne fără", async () => {
    const all = await Promise.all(Array.from({ length: 6 }, (_, i) => renderCard({ kind: "welcome", name: `Om ${i}`, number: i, server: "Regatul", inviter: null, avatar: null })));
    const sizes = all.map((file) => file?.attachment.length ?? 0);
    expect(all.every((file) => sizeOf(file?.attachment))).toBe(true);
    // Trei filme (unul se face, doi așteaptă), restul simple și mult mai mici.
    expect(sizes.filter((size) => size > 2_500_000)).toHaveLength(3);
  }, 60_000);
});
