import { pool } from "@workspace/db";
import { ChannelType, Collection, PermissionsBitField } from "discord.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ModerationConfigSchema } from "../../moderation/config";
const kingdomMap = ModerationConfigSchema.parse({}).kingdomMap;
vi.mock("../config-cache", () => ({ getConfigCached: async () => ({ kingdomMap }) }));
import { ensureActivityRanksTable } from "../activity-ranks";
import { BoostersPostError, postBoosters } from "../boosters";
import { gateLook } from "../cards";
import { ensureBotStateTable } from "../db";
import { __homes, handleHomeButton, homeId, publicHomes } from "../homes";

const G = "881000000000000001";
const person = (id: string, name: string, boost = false, bot = false) => ({ id, displayName: name, premiumSince: boost ? new Date(1_000 + Number(id.slice(-2))) : null, user: { bot } });
const people = [person("881000000000000011", "  Ana\nMaria "), person("881000000000000012", "Vlad", true), person("881000000000000013", "Robot", false, true)];
const fetch = vi.fn(async (_options?: any) => new Collection([["881000000000000014", person("881000000000000014", "Nou")]]));
const guild: any = { id: G, members: { cache: new Collection(people.map((item) => [item.id, item])), fetch, me: {} } };
const xp = (id: string, total: number) => pool.query("INSERT INTO activity_ranks (guild_id, discord_id, total_xp, daily_key, month_key) VALUES ($1, $2, $3, 'd', 'm')", [G, id, total]);
const clean = async () => { await pool.query("DELETE FROM activity_ranks WHERE guild_id = $1", [G]); await pool.query("DELETE FROM bot_state WHERE key LIKE $1", [`%:${G}:%`]); };
const press = (customId: string, id = "881000000000000011") => {
  const interaction = { customId, guild, user: { id }, reply: vi.fn(async (_: any) => undefined), deferReply: vi.fn(async () => undefined), deferUpdate: vi.fn(async () => undefined), editReply: vi.fn(async (_: any) => undefined) };
  return handleHomeButton(interaction as never).then(() => interaction);
};

beforeAll(async () => { await ensureActivityRanksTable(); await ensureBotStateTable(); });
beforeEach(async () => {
  await clean(); __homes.gone.clear(); fetch.mockClear();
  await xp("881000000000000011", 700); await xp("881000000000000012", 20_000); await xp("881000000000000013", 90_000); await xp("881000000000000014", 50); await xp("881000000000000015", 60); await xp("881000000000000016", 0);
});
afterAll(clean);

describe("casele membrilor", () => {
  it("arată doar membrii de pe server, fără ID-uri și fără boți", async () => {
    const homes = await publicHomes(guild, kingdomMap);
    expect(homes.map(({ name, boost }) => [name, boost])).toEqual([["Vlad", true], ["Ana Maria", false], ["Nou", false]]);
    expect(homes[0]!.level).toBeGreaterThan(homes[1]!.level);
    expect(homes.at(-1)).toMatchObject({ level: 1, theme: "cenusa" });
    expect(JSON.stringify(homes)).not.toContain("8810000");
    // Cine a plecat e întrebat la Discord o singură dată.
    await publicHomes(guild, kingdomMap);
    expect(fetch.mock.calls.map(([options]) => options.user)).toEqual([["881000000000000015", "881000000000000014"], ["881000000000000014"]]);
  });

  it("tace când casele sau harta sunt oprite din panou", async () => {
    expect(await publicHomes(guild, { ...kingdomMap, homes: false })).toEqual([]);
    expect(await publicHomes(guild, { ...kingdomMap, enabled: false })).toEqual([]);
  });

  it("butonul spune ce casă ai și o poate ascunde", async () => {
    const mine = (await press("home_mine")).editReply.mock.calls[0]![0];
    expect(mine.content).toContain("cort");
    expect(mine.components[0].toJSON().components[0].url).toBe(`https://codelinked.app/harta?casa=${homeId(G, "881000000000000011")}`);
    expect((await press("home_hide")).editReply.mock.calls[0]![0].content).toContain("ascunsă");
    expect((await publicHomes(guild, kingdomMap)).map((home) => home.name)).not.toContain("Ana Maria");
    expect((await press("home_show")).editReply.mock.calls[0]![0].content).toContain("cort");
    expect((await publicHomes(guild, kingdomMap)).map((home) => home.name)).toContain("Ana Maria");
    expect((await press("home_mine", "881000000000000099")).editReply.mock.calls[0]![0].content).toContain("n-ai casă");
  });
});

describe("animația cu boosterii", () => {
  const send = vi.fn(async (_: any) => ({ url: "u" }));
  const client = (own = guild): any => ({ channels: { fetch: async () => ({ type: ChannelType.GuildText, guild: own, isTextBased: () => true, send, permissionsFor: () => new PermissionsBitField(PermissionsBitField.All) }) } });
  it("îi pune pe toți într-o singură animație, fără notificări", async () => {
    expect(await postBoosters(client(), G, "1")).toEqual({ url: "u", count: 1 });
    expect(send.mock.calls[0]![0]).toMatchObject({ files: [{ name: "boosters.gif" }], allowedMentions: { parse: [] } });
    expect(send.mock.calls[0]![0].content).toContain("<@881000000000000012>");
  }, 20_000);
  it("spune clar când nu dă nimeni boost sau canalul e pe alt server", async () => {
    const empty = { ...guild, members: { ...guild.members, cache: new Collection([[people[0]!.id, people[0]]]) } };
    await expect(postBoosters(client(empty), G, "1")).rejects.toThrow("Nimeni nu dă boost");
    await expect(postBoosters(client({ ...guild, id: "alt" }), G, "1")).rejects.toBeInstanceOf(BoostersPostError);
  });
  it("schimbă poarta după luna din România", () => {
    expect(["2026-12-28T12:00:00Z", "2027-01-07T12:00:00Z", "2027-01-07T22:30:00Z", "2027-02-28T12:00:00Z", "2027-07-01T12:00:00Z"].map((at) => gateLook(new Date(at)))).toEqual(["craciun", "craciun", "iarna", "iarna", "vara"]);
  });
});
