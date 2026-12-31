import { EventEmitter } from "node:events";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { pool } from "@workspace/db";
import { moderationCommands } from "../commands";
import { buildSanctionDm, humanDuration } from "../sanction-dm";
import { defaultModerationConfig } from "../../../moderation/config";
import { commandDuration, DISCORD_MUTE_MS, durationMs, forgetTimed, rememberTimed, startTimedSanctions, sweepTimedSanctions } from "../timed-sanctions";

const G = "910000000000000001", U = "910000000000000002", DAY = 86_400_000;
const rows = async () => (await pool.query("SELECT kind, ends_at, applied_until, retry_at FROM moderation_timed_sanctions WHERE guild_id = $1", [G])).rows;
const clean = async () => { await forgetTimed(G, U, "ban"); await forgetTimed(G, U, "mute"); };
const world = (member: unknown = null) => {
  const remove = vi.fn(async () => undefined), fetch = vi.fn(async () => { if (!member) throw Object.assign(new Error("x"), { code: 10007 }); return member; });
  const client = Object.assign(new EventEmitter(), { isReady: () => true, guilds: { cache: new Map([[G, { id: G, bans: { remove }, members: { fetch } }]]) } });
  return { client: client as never, remove, emitter: client };
};

beforeEach(clean);
afterAll(clean);

describe("durata din comandă", () => {
  it("înțelege toate unitățile", () => {
    expect(["secunde", "minute", "ore", "zile", "saptamani", "luni"].map((unit) => durationMs(commandDuration(2, unit).minutes!))).toEqual([2_000, 120_000, 7_200_000, 2 * DAY, 14 * DAY, 60 * DAY]);
    expect(commandDuration(null, null)).toEqual({});
    for (const [amount, unit] of [[2, null], [null, "zile"], [13, "luni"]] as const) expect(commandDuration(amount, unit).problem).toBeTruthy();
    expect(commandDuration(12, "luni").problem).toBeUndefined();
  });

  it("o cere la mute și o lasă opțională la ban", () => {
    const options = (name: string) => moderationCommands.find((command) => command.name === name)!.options!.map((option) => [option.name, Boolean((option as { required?: boolean }).required)]);
    expect(options("mute")).toEqual([["user", true], ["timp", true], ["unitate", true], ["reason", true]]);
    expect(options("ban")).toEqual([["user", true], ["reason", true], ["timp", false], ["unitate", false]]);
  });

  it("se scrie pe înțeles, și în mesajul privat al banului temporar", () => {
    expect([0.75, 1 / 60, 1.5, 43_200, 129_600].map(humanDuration)).toEqual(["45 de secunde", "o secundă", "un minut și 30 de secunde", "o lună", "3 luni"]);
    const dm = (durationMinutes?: number) => JSON.stringify(buildSanctionDm(defaultModerationConfig, { type: "ban", guildName: "R", reason: "Spam", durationMinutes }).embeds);
    expect(dm(2_880)).toContain("2 zile"); expect(dm()).not.toContain("Durată");
  });
});

describe("termenele", () => {
  it("scoate banul abia la termen și suportă un ban scos deja", async () => {
    const { client, remove } = world();
    await rememberTimed(G, U, "ban", new Date(Date.now() + DAY));
    await sweepTimedSanctions(client); expect(remove).not.toHaveBeenCalled();
    await sweepTimedSanctions(client, Date.now() + DAY + 1_000); expect(remove).toHaveBeenCalledTimes(1); expect(await rows()).toEqual([]);
    await rememberTimed(G, U, "ban", new Date(Date.now() - 1));
    remove.mockRejectedValueOnce(Object.assign(new Error("Unknown Ban"), { code: 10026 }) as never);
    await sweepTimedSanctions(client); expect(await rows()).toEqual([]);
  });

  it("păstrează termenul dacă Discord nu răspunde", async () => {
    const { client, remove } = world();
    await rememberTimed(G, U, "ban", new Date(Date.now() - 1));
    remove.mockRejectedValueOnce(new Error("503") as never);
    await sweepTimedSanctions(client); expect((await rows())[0].retry_at).toBeTruthy();
    await sweepTimedSanctions(client); expect(remove).toHaveBeenCalledTimes(1);
  });

  it("prelungește mute-ul de peste 28 de zile, dar nu unul ridicat de mână", async () => {
    const applied = Date.now() + DISCORD_MUTE_MS, later = applied - DAY / 2;
    const member = { communicationDisabledUntilTimestamp: applied as number | null, timeout: vi.fn(async (_ms: number) => undefined) };
    const { client } = world(member);
    await rememberTimed(G, U, "mute", new Date(Date.now() + 60 * DAY), new Date(applied));
    await sweepTimedSanctions(client); expect(member.timeout).not.toHaveBeenCalled();
    await sweepTimedSanctions(client, later); expect(member.timeout.mock.calls[0]![0]).toBe(DISCORD_MUTE_MS);
    expect((await rows())[0].applied_until.getTime()).toBe(later + DISCORD_MUTE_MS);
    member.communicationDisabledUntilTimestamp = null;
    await sweepTimedSanctions(client, later + DISCORD_MUTE_MS - DAY / 2);
    expect(member.timeout).toHaveBeenCalledTimes(1); expect(await rows()).toEqual([]);
  });

  it("uită termenul când cineva scoate banul de mână", async () => {
    const { client, emitter } = world();
    startTimedSanctions(client);
    await rememberTimed(G, U, "ban", new Date(Date.now() + DAY));
    emitter.emit("guildBanRemove", { guild: { id: G }, user: { id: U } });
    await vi.waitFor(async () => expect(await rows()).toEqual([]));
  });
});
