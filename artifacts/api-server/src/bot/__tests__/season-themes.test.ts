import { describe, expect, it } from "vitest";
import { ThemeApplySchema, defaultSeasonEnd, keepsChannelText } from "../season-themes";

describe("season themes", () => {
  it("keeps the same channels: only emoji and decoration may change", () => {
    expect(keepsChannelText("💬・general", "🎄・general")).toBe(true);
    expect(keepsChannelText("🔊 Voice 1", "❄️ Voice 1")).toBe(true);
    expect(keepsChannelText("anunțuri", "🔔 anunturi")).toBe(true);
    expect(keepsChannelText("general", "🎄・general-craciun")).toBe(false);
    expect(keepsChannelText("voice 1", "voice 2")).toBe(false);
  });

  it("ends Christmas on 7 January and other seasons after the holiday", () => {
    expect(defaultSeasonEnd("craciun", new Date("2026-12-19T10:00:00Z"))).toBe("2027-01-07T10:00:00.000Z");
    expect(defaultSeasonEnd("craciun", new Date("2027-01-02T10:00:00Z"))).toBe("2027-01-07T10:00:00.000Z");
    expect(defaultSeasonEnd("halloween", new Date("2026-10-20T10:00:00Z"))).toBe("2026-11-02T10:00:00.000Z");
    expect(defaultSeasonEnd("aniversare", new Date("2026-05-01T10:00:00Z"))).toBe("2026-05-08T10:00:00.000Z");
  });

  it("accepts only valid apply requests", () => {
    expect(() => ThemeApplySchema.parse({ season: "craciun", endsAt: "2027-01-07T10:00:00.000Z", roles: [{ id: "123456789012345678", color: "red" }] })).toThrow();
    expect(ThemeApplySchema.parse({ season: "craciun", endsAt: "2027-01-07T10:00:00.000Z" })).toMatchObject({ channels: [], roles: [], guildName: null, announce: null });
  });
});

import { commonSeparator, decorateName, fallbackEmoji } from "../season-themes";

describe("Christmas names for every channel", () => {
  it("swaps the emoji and keeps the text and separators", () => {
    expect(decorateName("💬・general", "🎄", ["❄️"], "・", false)).toBe("🎄・general");
    expect(decorateName("🔊 Voice 1", "❄️", ["⛄"], "・", true)).toBe("❄️ Voice 1");
    expect(decorateName("━━ 🎮 GAMING 🎮 ━━", "🎁", ["⭐"], "・", true)).toBe("━━ 🎁 GAMING ⭐ ━━");
    expect(decorateName("👨‍👩‍👧┃familie", "🎅", [], "・", false)).toBe("🎅┃familie");
  });

  it("gives a name without emoji one in front, in the server's own separator style", () => {
    expect(commonSeparator(["💬┃general", "📢┃anunturi", "🎮・gaming", "reguli"])).toBe("┃");
    expect(decorateName("reguli", "⭐", [], "┃", false)).toBe("⭐┃reguli");
    expect(decorateName("General", "❄️", [], "┃", true)).toBe("❄️ General");
  });

  it("picks a fitting emoji without AI", () => {
    expect(fallbackEmoji("craciun", "📢・anunturi", 3)).toBe("🔔");
    expect(fallbackEmoji("craciun", "muzica", 0)).toBe("🎶");
  });
});

import { vi } from "vitest";
import { discordReason, loadActiveTheme, startApplyTheme, startRevertTheme, themeJob } from "../season-themes";

describe("why Discord refused", () => {
  it("says it in plain words", () => {
    expect(discordReason({ code: 50013 })).toContain("Gestionează canalele");
    expect(discordReason({ code: 50001 })).toBe("botul nu vede canalul");
    expect(discordReason({ status: 429 })).toContain("2 ori la 10 minute");
    expect(discordReason({ code: 50013 }, "rol")).toContain("mai sus");
  });
});

describe.skipIf(!process.env.DATABASE_URL)("applying a theme in the background", () => {
  it("renames what it can, says why the rest failed, and puts everything back", async () => {
    const names = new Map([["111111111111111111", "💬・general"], ["222222222222222222", "📢・anunturi"], ["333333333333333333", "🔒・staff"]]);
    const channel = (id: string, allowed: boolean, refuse = false) => ({
      id, get name() { return names.get(id)!; }, type: 0,
      permissionsFor: () => ({ has: () => allowed }),
      setName: vi.fn(async (next: string) => { if (refuse) throw Object.assign(new Error("Missing Permissions"), { code: 50013 }); names.set(id, next); }),
    });
    const channels = new Map([
      ["111111111111111111", channel("111111111111111111", true)],
      ["222222222222222222", channel("222222222222222222", true, true)],
      ["333333333333333333", channel("333333333333333333", false)],
    ]);
    const rest = { on: vi.fn(), off: vi.fn() };
    const guild = {
      id: "990000000000000999", name: "Regat", features: [],
      channels: { cache: channels }, roles: { cache: new Map() },
      members: { me: { permissions: { has: () => true }, roles: { highest: { position: 10 } } } },
      client: { rest },
    } as never;
    const { pool } = await import("@workspace/db");
    await pool.query("DELETE FROM bot_state WHERE key = $1", ["990000000000000999:season_theme"]).catch(() => undefined);
    await startApplyTheme(guild, {
      season: "craciun", endsAt: "2027-01-07T10:00:00.000Z", guildName: null, roles: [], announce: null,
      channels: [{ id: "111111111111111111", name: "🎄・general" }, { id: "222222222222222222", name: "🔔・anunturi" }, { id: "333333333333333333", name: "⭐・staff" }],
    }, "1");
    await vi.waitFor(() => expect(themeJob("990000000000000999")?.running).toBe(false));
    const job = themeJob("990000000000000999")!;
    expect(job.changed).toBe(1);
    expect(job.failed.map((item) => item.reason)).toEqual(["botul nu are „Gestionează canalele” în canalul ăsta", "botul nu vede canalul"]);
    expect(names.get("111111111111111111")).toBe("🎄・general");
    expect((await loadActiveTheme("990000000000000999"))?.channels).toHaveLength(1);

    await startRevertTheme(guild);
    await vi.waitFor(() => expect(themeJob("990000000000000999")?.running).toBe(false));
    expect(names.get("111111111111111111")).toBe("💬・general");
    expect(await loadActiveTheme("990000000000000999")).toBeNull();
  });
});

import { startRetryTheme } from "../season-themes";

describe.skipIf(!process.env.DATABASE_URL)("completing a half-applied theme", () => {
  it("applies again only what is missing, keeps the original names, and refuses another season", async () => {
    const names = new Map([["411111111111111111", "💬・general"], ["422222222222222222", "📢・anunturi"]]);
    let allowed = false;
    const channel = (id: string, gated: boolean) => ({
      id, get name() { return names.get(id)!; }, type: 0,
      permissionsFor: () => ({ has: () => !gated || allowed }),
      setName: vi.fn(async (next: string) => { names.set(id, next); }),
    });
    const a = channel("411111111111111111", false), b = channel("422222222222222222", true);
    const guild = {
      id: "990000000000000888", name: "Regat", features: [],
      channels: { cache: new Map([["411111111111111111", a], ["422222222222222222", b]]) }, roles: { cache: new Map() },
      members: { me: { permissions: { has: () => true }, roles: { highest: { position: 10 } } } },
      client: { rest: { on: vi.fn(), off: vi.fn() } },
    } as never;
    const { pool } = await import("@workspace/db");
    await pool.query("DELETE FROM bot_state WHERE key = $1", ["990000000000000888:season_theme"]);
    const input = { season: "craciun" as const, endsAt: "2027-01-07T10:00:00.000Z", guildName: null, roles: [], announce: null,
      channels: [{ id: "411111111111111111", name: "🎄・general" }, { id: "422222222222222222", name: "🔔・anunturi" }] };
    await startApplyTheme(guild, input, "1");
    await vi.waitFor(() => expect(themeJob("990000000000000888")?.running).toBe(false));
    expect(themeJob("990000000000000888")!.changed).toBe(1);

    allowed = true;
    await startRetryTheme(guild, "1");
    await vi.waitFor(() => expect(themeJob("990000000000000888")?.running).toBe(false));
    expect(themeJob("990000000000000888")!.changed).toBe(1);
    expect(a.setName).toHaveBeenCalledTimes(1);
    expect(names.get("422222222222222222")).toBe("🔔・anunturi");
    const theme = await loadActiveTheme("990000000000000888");
    expect(theme?.channels.map((item) => item.before)).toEqual(["💬・general", "📢・anunturi"]);

    await expect(startApplyTheme(guild, { ...input, season: "halloween" }, "1")).rejects.toThrow("Pune-o la loc");
    await startRevertTheme(guild);
    await vi.waitFor(() => expect(themeJob("990000000000000888")?.running).toBe(false));
    expect([...names.values()]).toEqual(["💬・general", "📢・anunturi"]);
  });
});
