import { pool } from "@workspace/db";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../activity-ranks", () => ({ getActivityRank: vi.fn(async () => ({ totalXp: 1_240 })), getActivityMonthlyPlace: vi.fn(async () => ({ place: 4, monthlyXp: 200 })) }));
vi.mock("../db", () => ({ ensureBotStateTable: vi.fn(async () => undefined) }));
vi.mock("../cards", () => ({ avatarOf: vi.fn(async () => null) }));
import { RANK_THEMES, handleRankThemeSelect, rankMessage, rankThemeOf, renderRankImage } from "../rank-themes";

const G = "550000000000000001", ME = "550000000000000002";
const user = { id: ME, username: "ana", globalName: "Ana", displayAvatarURL: () => "https://cdn.discordapp.com/a.png" };
const stored = new Map<string, string>();
beforeEach(() => {
  stored.clear();
  vi.spyOn(pool, "query").mockImplementation((async (sql: string, values: string[]) => {
    if (sql.includes("INSERT")) { stored.set(values[0]!, values[1]!); return { rows: [] }; }
    return { rows: stored.has(values[0]!) ? [{ value: stored.get(values[0]!) }] : [] };
  }) as never);
});
afterEach(() => vi.restoreAllMocks());

function choose(value: string, userId = ME, premiumSince: Date | null = null) {
  const interaction = {
    customId: `ranktheme_${ME}`, values: [value], user: { ...user, id: userId }, guild: { id: G, members: { fetch: async () => ({ displayName: "Ana", premiumSince }) } },
    reply: vi.fn(async (_payload: { content: string }) => undefined), deferUpdate: vi.fn(), editReply: vi.fn(async (_payload: any) => undefined),
  };
  return { interaction, run: () => handleRankThemeSelect(interaction as never) };
}

describe("temele de la /rank", () => {
  it("fiecare temă se desenează ca GIF animat, sub limita Discord", async () => {
    for (const theme of RANK_THEMES) {
      const image = await renderRankImage({ scene: theme.id, name: "Ștefan 🔥", level: 12, next: 13, progress: 0.68, xp_text: "1 / 2 XP", total: "10", place: "", left: "", avatar: null, booster: false });
      expect(image?.subarray(0, 6).toString(), theme.id).toBe("GIF89a");
      expect(image!.length).toBeLessThan(2_000_000);
    }
  }, 60_000);

  it("arată cardul cu meniul doar pentru cardul propriu", async () => {
    const mine = await rankMessage(G, user as never, null, true);
    expect(mine.level).toBe(5);
    expect(mine.payload.files).toHaveLength(1);
    const options = (mine.payload.components[0]!.toJSON().components[0] as any).options;
    expect(options).toHaveLength(9);
    expect(options.find((option: any) => option.default).value).toBe("cenusa");
    expect((await rankMessage(G, user as never, null, false)).payload.components).toEqual([]);
  }, 30_000);

  it("ține minte tema aleasă și redesenează cardul", async () => {
    const { interaction, run } = choose("ocean");
    await run();
    expect(await rankThemeOf(G, ME, false)).toMatchObject({ id: "ocean" });
    expect(interaction.editReply.mock.calls[0]![0]).toMatchObject({ attachments: [], files: [{ name: "rank.gif" }] });
  }, 30_000);

  it("altcineva nu-ți schimbă tema, iar cele speciale cer boost", async () => {
    const other = choose("ocean", "550000000000000009");
    await other.run();
    expect(other.interaction.reply.mock.calls[0]![0].content).toContain("altcuiva");
    const free = choose("neon");
    await free.run();
    expect(free.interaction.reply.mock.calls[0]![0].content).toContain("boost");
    expect(stored.size).toBe(0);
    const booster = choose("neon", ME, new Date());
    await booster.run();
    expect(await rankThemeOf(G, ME, true)).toMatchObject({ id: "neon" });
    // Fără boost revine la cea obișnuită, iar alegerea rămâne pentru când dă din nou.
    expect(await rankThemeOf(G, ME, false)).toMatchObject({ id: "cenusa" });
  }, 30_000);
});
