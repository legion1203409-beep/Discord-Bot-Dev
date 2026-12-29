import { describe, expect, it, vi } from "vitest";
vi.mock("@workspace/db", async (original) => ({ ...await original<object>(), pool: { query: vi.fn(async () => ({ rows: [], rowCount: 0 })), connect: vi.fn() } }));
import { xpForActivityLevel } from "../activity-ranks-core";
import { handleOracleTask, mightBeTask, pickMember, toLevelText, understandTask } from "../oracle-tasks";

const who = (id: string, displayName: string, username = displayName): any => ({ id, displayName, user: { id, username, globalName: null, bot: false } });
describe("Oracolul face ce îi ceri", () => {
  it("nu întreabă AI-ul la orice mesaj", () => {
    expect(["cât mai am până la nivelul 30?", "arată-mi casa lui Vlad", "cine a scris cel mai mult azi", "topul invitațiilor"].every(mightBeTask)).toBe(true);
    expect(["ce faci azi?", "spune-mi o glumă", "te iubesc oracole"].some(mightBeTask)).toBe(false);
  });
  it("găsește omul după nume și nu ghicește între doi", () => {
    const people = [who("1", "✦ Vlăduț ✦", "vld"), who("2", "Andrei"), who("3", "Andreea"), who("4", "Radu V")];
    expect(pickMember(people, "vladut")).toMatchObject({ member: { id: "1" } });
    expect(pickMember(people, "Andrei")).toMatchObject({ member: { id: "2" } });
    expect(pickMember(people, "Andre")).toMatchObject({ several: [{ id: "2" }, { id: "3" }] });
    expect(pickMember(people, "Mihai")).toBeNull();
  });
  it("socotește cât mai e până la nivel", () => {
    const xp = xpForActivityLevel(10);
    expect(toLevelText(xp, 12, null)).toContain(`${(xpForActivityLevel(12) - xp).toLocaleString("ro-RO")} XP`);
    expect(toLevelText(xp, 5, null)).toContain("trecut deja");
    expect(toLevelText(xpForActivityLevel(100), null, null)).toContain("maxim");
  });
  it("lasă conversația Oracolului când nu e o cerere sau AI-ul nu răspunde", async () => {
    const reply = vi.fn(), message: any = { client: { user: { id: "77777" } }, guild: {}, guildId: "1", author: { id: "5" }, reply };
    expect(await handleOracleTask(message, "<@77777> ce crezi despre topul ăsta", { understand: async () => ({ do: "none", who: null, level: null, days: null }) })).toBe(false);
    expect(await handleOracleTask(message, "<@77777> arată topul", { understand: async () => null })).toBe(false);
    expect(reply).not.toHaveBeenCalled();
  });
  it("mențiunile ajung ca @1 și un nume necunoscut e spus clar", async () => {
    const reply = vi.fn(), seen: string[] = [];
    const message: any = { client: { user: { id: "77777" } }, guildId: "1", author: { id: "5" }, reply, guild: { members: { cache: new Map(), search: async () => new Map() } } };
    const understand = async (text: string) => { seen.push(text); return { do: "home" as const, who: "Mihai", level: null, days: null }; };
    expect(await handleOracleTask(message, "<@77777> casa lui <@88888>", { understand })).toBe(true);
    expect(seen).toEqual(["casa lui @1"]);
    expect(reply.mock.lastCall![0].embeds[0].data.description).toContain("Mihai");
  });
  it("un răspuns stricat de la AI nu face nimic", async () => {
    const client: any = { chat: { completions: { create: async () => ({ choices: [{ message: { content: '{"do":"ban"}' } }] }) } } };
    expect(await understandTask("top", client)).toBeNull();
  });
});
