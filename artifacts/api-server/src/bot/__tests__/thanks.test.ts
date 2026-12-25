import { beforeEach, describe, expect, it, vi } from "vitest";
import { ModerationConfigSchema } from "../../moderation/config";

const config = ModerationConfigSchema.parse({});
vi.mock("../config-cache", () => ({ getConfigCached: vi.fn(async () => config) }));
import { pool } from "@workspace/db";
import { meets, promoteRequirement, requirementText } from "../staff-ranks-core";
import { ensureThanksTable, giveThanks, handleThanksCommand, reasonProblem, setThanksXp, thanksReceived, thanksTop } from "../thanks";

const GUILD = "999000000000000777";
const limits = { perDay: 2, samePersonHours: 24 };
const give = (fromId: string, toId: string, at: string) => giveThanks({ guildId: GUILD, fromId, toId, reason: null }, limits, new Date(at));

beforeEach(async () => { await ensureThanksTable(); await pool.query("DELETE FROM member_thanks WHERE guild_id = $1", [GUILD]); });

describe("mulțumirile", () => {
  it("țin limita pe zi și pe om", async () => {
    expect(await give("a", "b", "2026-12-20T10:00:00Z")).toEqual({ ok: true, total: 1, left: 1 });
    expect(await give("a", "b", "2026-12-20T12:00:00Z")).toEqual({ ok: false, why: "same", retryAt: new Date("2026-12-21T10:00:00Z") });
    expect(await give("a", "c", "2026-12-20T12:00:00Z")).toMatchObject({ ok: true, left: 0 });
    expect(await give("a", "d", "2026-12-20T13:00:00Z")).toEqual({ ok: false, why: "daily", retryAt: new Date("2026-12-21T10:00:00Z") });
    expect(await give("a", "b", "2026-12-21T10:00:01Z")).toMatchObject({ ok: true, total: 2 });
    expect(await thanksReceived(GUILD, ["b"], "2026-12-20", "2026-12-20", "Europe/Bucharest")).toEqual([{ user_id: "b", day: "2026-12-20", total: "1" }]);
  });

  it("nu trec de limită nici când vin deodată", async () => {
    const results = await Promise.all(["b", "c", "d", "e"].map((to) => give("a", to, "2026-12-20T10:00:00Z")));
    expect(results.filter((item) => item.ok)).toHaveLength(2);
  });

  it("comanda mulțumește public, dă XP și îl refuză pe cel care se laudă singur", async () => {
    const xp = vi.fn(async () => undefined);
    setThanksXp(xp);
    const member = { displayName: "Maria", displayAvatarURL: () => "https://cdn.discordapp.com/embed/avatars/0.png" };
    const guild = { id: GUILD, members: { cache: new Map([["b", member]]), fetch: vi.fn(async (id: string) => { if (id === "b") return member; throw new Error("Unknown Member"); }) } };
    const run = async (target: string, reason: string | null = null) => {
      const interaction = {
        guild, user: { id: "a" }, deferReply: vi.fn(), editReply: vi.fn(async (_: { content: string }) => undefined), followUp: vi.fn(async (_: unknown) => undefined),
        options: { getUser: () => ({ id: target, bot: false }), getString: () => reason },
      };
      await handleThanksCommand(interaction as never);
      return interaction;
    };
    const self = await run("a");
    expect(self.followUp).not.toHaveBeenCalled();
    expect((await run("b", "vezi discord.gg/abc")).editReply.mock.calls[0]![0].content).toContain("linkuri");
    const ok = await run("b", "m-a ajutat");
    const sent = ok.followUp.mock.calls[0]![0] as { allowedMentions: unknown; embeds: Array<{ toJSON(): { description: string; footer: { text: string } } }> };
    expect(sent.allowedMentions).toEqual({ users: ["b"] });
    expect(sent.embeds[0]!.toJSON().description).toContain("> m-a ajutat");
    expect(sent.embeds[0]!.toJSON().footer.text).toBe("Maria are acum un punct de respect");
    expect(xp).toHaveBeenCalledExactlyOnceWith(GUILD, "b", 10, member);
    expect((await run("b")).editReply.mock.calls[0]![0].content).toContain("deja");
    await give("a", "plecat", new Date().toISOString());
    expect(await thanksTop(guild as never, true)).toMatchObject({ total: 2, top: [{ name: "Maria", count: 1 }] });
  });

  it("pot fi cerute la urcarea în grad", () => {
    const rank = { id: "h", name: "Helper", roleId: "1", keepMessages: 0, keepVoiceMinutes: 0, keepActions: 0, promoteMessages: 100, promoteVoiceMinutes: 0, promoteActions: 0, promoteThanks: 3 };
    const need = promoteRequirement(rank);
    expect(requirementText(need, "all")).toBe("100 mesaje și 3 mulțumiri");
    expect(meets({ messages: 200, voiceMinutes: 0, actions: 0 }, need, "all")).toBe(false);
    expect(meets({ messages: 200, voiceMinutes: 0, actions: 0, thanks: 3 }, need, "all")).toBe(true);
    expect(reasonProblem("mersi. Ai fost super!")).toBeNull();
  });
});
