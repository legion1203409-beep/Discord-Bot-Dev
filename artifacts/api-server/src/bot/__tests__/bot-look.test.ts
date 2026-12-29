import { beforeEach, describe, expect, it, vi } from "vitest";
const store = vi.hoisted(() => new Map<string, string>());
vi.mock("@workspace/db", () => ({ pool: { query: async (sql: string, args: string[]) => { if (sql.startsWith("INSERT")) { store.set(args[0]!, args[1]!); return { rows: [] }; } const value = store.get(args[0]!); return { rows: value ? [{ value }] : [] }; } } }));
vi.mock("../db", () => ({ ensureBotStateTable: async () => undefined }));
import { __look, changeLook, loadLook, lookFor, orthodoxEaster, wanted } from "../bot-look";

const edits: any[] = []; let refuse = false;
const client: any = { user: { avatar: "a1", displayAvatarURL: () => "https://cdn/x.png", setPresence: vi.fn() } };
const guild: any = { members: { fetchMe: async () => ({ avatarURL: () => null, bannerURL: () => null }), editMe: async (value: any) => { if (refuse) throw Object.assign(new Error("You are changing avatars too fast"), { status: 400 }); edits.push(value); } } };
const all = ["craciun", "valentine", "paste", "vara", "halloween"] as any;
const dec = new Date("2026-12-29T12:00:00Z");
// 1×1 px, ca să treacă prin Pillow adevărat.
const dot = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
beforeEach(() => { store.clear(); edits.length = 0; refuse = false; __look.reset(); client.user.setPresence.mockClear(); vi.stubGlobal("fetch", async () => new Response(dot)); });

describe("hainele de sezon", () => {
  it("știe sezonul, și Paștele ortodox", () => {
    expect([2025, 2026, 2027, 2028].map((year) => orthodoxEaster(year).toISOString().slice(0, 10))).toEqual(["2025-04-20", "2026-04-12", "2027-05-02", "2028-04-16"]);
    const at = (iso: string) => lookFor(new Date(iso));
    expect([at("2026-12-29T12:00:00Z"), at("2027-01-07T12:00:00Z"), at("2027-01-08T12:00:00Z"), at("2027-02-14T12:00:00Z"), at("2027-04-24T12:00:00Z"), at("2027-04-25T12:00:00Z"), at("2027-05-04T12:00:00Z"), at("2027-05-05T12:00:00Z"), at("2027-07-01T12:00:00Z"), at("2027-10-31T12:00:00Z")])
      .toEqual(["craciun", "craciun", null, "valentine", null, "paste", "paste", null, "vara", "halloween"]);
  });
  it("e oprit până îl pornește proprietarul, apoi se îmbracă și revine", async () => {
    expect(wanted(await loadLook(), dec)).toBeNull();
    await changeLook(client, guild, { settings: { enabled: true, status: true, seasons: all } }, dec);
    expect(edits).toHaveLength(1);
    expect(edits[0].avatar.subarray(1, 4).toString()).toBe("PNG");
    expect(edits[0].banner.length).toBeGreaterThan(50_000);
    expect(client.user.setPresence.mock.lastCall[0].activities[0].state).toContain("Sărbători");
    // „Scoate hainele” oprește și schimbarea automată, altfel le-ar pune la loc.
    const state = await changeLook(client, guild, { pinned: null }, dec);
    expect(edits[1]).toMatchObject({ avatar: null, banner: null });
    expect(state).toMatchObject({ enabled: false, worn: null });
    expect(client.user.setPresence.mock.lastCall[0].activities).toEqual([]);
  }, 30_000);
  it("dacă Discord refuză, rămâne tot ce era", async () => {
    refuse = true;
    await expect(changeLook(client, guild, { pinned: "halloween" }, dec)).rejects.toMatchObject({ message: expect.stringContaining("așa des") });
    expect(await loadLook()).toMatchObject({ pinned: null, worn: null });
  }, 30_000);
  it("ține minte poza pusă de mână pe server", async () => {
    guild.members.fetchMe = async () => ({ avatarURL: () => "https://cdn/mine.png", bannerURL: () => null });
    await changeLook(client, guild, { pinned: "vara" }, dec);
    await changeLook(client, guild, { pinned: "halloween" }, dec);
    await changeLook(client, guild, { pinned: null }, dec);
    expect(edits.at(-1).avatar).toBe(`data:image/png;base64,${dot.toString("base64")}`);
  }, 30_000);
});
