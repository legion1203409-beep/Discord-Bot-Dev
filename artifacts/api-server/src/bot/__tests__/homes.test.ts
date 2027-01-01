import { pool } from "@workspace/db";
import { ChannelType, Collection, PermissionsBitField } from "discord.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ModerationConfigSchema } from "../../moderation/config";
const kingdomMap = ModerationConfigSchema.parse({}).kingdomMap;
vi.mock("../config-cache", () => ({ getConfigCached: async () => ({ kingdomMap, permissions: { staffRoleIds: [] } }) }));
import { ensureActivityRanksTable } from "../activity-ranks";
import { BoostersPostError, postBoosters } from "../boosters";
import { gateLook } from "../cards";
import { ensureDailyStatsTables } from "../daily-stats";
import { ensureBotStateTable } from "../db";
import { __homes, announceHome, buildHome, decorateHome, handleHomeButton, homeId, publicHomes, siteHome, visitHome } from "../homes";
import { BRICKS_A_DAY, BUILDINGS, VISITS_A_DAY, wornStyle } from "../home-style";

const G = "881000000000000001";
const person = (id: string, name: string, boost = false, bot = false) => ({ id, displayName: name, premiumSince: boost ? new Date(1_000 + Number(id.slice(-2))) : null, user: { bot } });
const people = [person("881000000000000011", "  Ana\nMaria "), person("881000000000000012", "Vlad", true), person("881000000000000013", "Robot", false, true)];
const fetch = vi.fn(async (_options?: any) => new Collection([["881000000000000014", person("881000000000000014", "Nou")]]));
const guild: any = { id: G, members: { cache: new Collection(people.map((item) => [item.id, item])), fetch, me: {} } };
const xp = (id: string, total: number) => pool.query("INSERT INTO activity_ranks (guild_id, discord_id, total_xp, daily_key, month_key) VALUES ($1, $2, $3, 'd', 'm')", [G, id, total]);
const clean = async () => { await pool.query("DELETE FROM discord_daily_users WHERE guild_id = $1", [G]); await pool.query("DELETE FROM activity_ranks WHERE guild_id = $1", [G]); await pool.query("DELETE FROM bot_state WHERE key LIKE $1", [`%:${G}:%`]); };
const press = (customId: string, id = "881000000000000011") => {
  const interaction = { customId, guild, user: { id }, reply: vi.fn(async (_: any) => undefined), deferReply: vi.fn(async () => undefined), deferUpdate: vi.fn(async () => undefined), editReply: vi.fn(async (_: any) => undefined) };
  return handleHomeButton(interaction as never).then(() => interaction);
};

beforeAll(async () => { await ensureActivityRanksTable(); await ensureBotStateTable(); await ensureDailyStatsTables(); });
beforeEach(async () => {
  await clean(); __homes.gone.clear(); fetch.mockClear();
  await xp("881000000000000011", 25_000); await xp("881000000000000012", 60_000); await xp("881000000000000013", 90_000); await xp("881000000000000014", 19_000); await xp("881000000000000015", 19_100); await xp("881000000000000016", 18_999);
});
afterAll(clean);

describe("casele membrilor", () => {
  it("arată doar membrii de la nivelul 20 în sus, de pe server, fără ID-uri și fără boți", async () => {
    const homes = await publicHomes(guild, kingdomMap);
    expect(homes.map(({ name, boost }) => [name, boost])).toEqual([["Vlad", true], ["Ana Maria", false], ["Nou", false]]);
    expect(homes[0]!.level).toBeGreaterThan(homes[1]!.level);
    expect(homes.at(-1)).toMatchObject({ level: 20, theme: "cenusa" });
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
    expect(mine.components[0].toJSON().components[0].url).toBe("https://codelinked.app/harta?casa=mea");
    expect(mine.components[0].toJSON().components[1].url).toBe(`https://codelinked.app/harta?casa=${homeId(G, "881000000000000011")}`);
    expect((await press("home_hide")).editReply.mock.calls[0]![0].content).toContain("ascunsă");
    expect((await publicHomes(guild, kingdomMap)).map((home) => home.name)).not.toContain("Ana Maria");
    expect((await press("home_show")).editReply.mock.calls[0]![0].content).toContain("cort");
    expect((await publicHomes(guild, kingdomMap)).map((home) => home.name)).toContain("Ana Maria");
    expect((await press("home_mine", "881000000000000099")).editReply.mock.calls[0]![0].content).toContain("nivelul 20");
  });
});

describe("decorul și vizitele", () => {
  const ANA = "881000000000000011", VLAD = "881000000000000012";
  const style = { roof: "rubin", flag: "fara", light: "calda" };
  const homeOf = async (id: string) => (await publicHomes(guild, kingdomMap)).find((home) => home.id === homeId(G, id))!;

  it("salvează decorul permis și refuză ce e încuiat", async () => {
    await decorateHome(guild, ANA, style);
    expect(await homeOf(ANA)).toMatchObject({ roof: "#a3201c", flag: null, light: null });
    await expect(decorateHome(guild, ANA, { ...style, roof: "aur" })).rejects.toThrow("nivelul 70");
    await expect(decorateHome(guild, ANA, { ...style, flag: "aur" })).rejects.toThrow("boost");
    await expect(decorateHome(guild, ANA, { ...style, roof: "#ffffff" })).rejects.toMatchObject({ status: 400 });
    await expect(decorateHome(guild, "881000000000000016", style)).rejects.toMatchObject({ status: 404 });
    expect((await siteHome(guild, ANA)).home).toMatchObject({ id: homeId(G, ANA), hidden: false, style });
  });

  it("boosterii au steag de aur din start și îl pierd când se oprește boostul", async () => {
    expect((await homeOf(VLAD)).flag).toBe("#ffcf3a");
    expect(wornStyle({ roof: "trandafir", flag: "aur" }, { level: 3, boost: false })).toEqual({ model: "clasica", roof: "tema", flag: "fara", light: "calda" });
    expect(wornStyle({ model: "cristal" }, { level: 99, boost: false }).model).toBe("clasica"); expect(wornStyle({ model: "pagoda" }, { level: 35, boost: false }).model).toBe("pagoda");
    expect(wornStyle({ flag: "fara" }, { level: 3, boost: true }).flag).toBe("fara");
  });

  it("un dar pe zi la aceeași casă, văzut cu nume doar de stăpân", async () => {
    const id = homeId(G, ANA);
    await visitHome(guild, VLAD, id, "torta");
    expect((await homeOf(ANA)).gifts).toEqual({ torta: 1, floare: 0 });
    await expect(visitHome(guild, VLAD, id, "floare")).rejects.toMatchObject({ status: 409 });
    expect((await siteHome(guild, ANA)).home!.visits).toMatchObject([{ name: "Vlad", gift: "torta" }]);
    expect((await siteHome(guild, VLAD)).visited).toEqual([id]);
    await pool.query("UPDATE bot_state SET updated_at = now() - interval '25 hours' WHERE key = $1", [`home_visit:${G}:${ANA}:${VLAD}`]);
    await visitHome(guild, VLAD, id, "floare");
    expect((await homeOf(ANA)).gifts).toEqual({ torta: 0, floare: 1 });
    await pool.query("UPDATE bot_state SET updated_at = now() - interval '8 days' WHERE key = $1", [`home_visit:${G}:${ANA}:${VLAD}`]);
    expect((await homeOf(ANA)).gifts).toEqual({ torta: 0, floare: 0 });
  });

  it("două apăsări deodată lasă un singur dar", async () => {
    const results = await Promise.allSettled([1, 2, 3].map(() => visitHome(guild, VLAD, homeId(G, ANA), "torta")));
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  });

  it("nu poți vizita casa ta, una ascunsă sau una inventată, nici prea multe pe zi", async () => {
    await expect(visitHome(guild, ANA, homeId(G, ANA), "torta")).rejects.toThrow("casa ta");
    await expect(visitHome(guild, VLAD, "inventat", "torta")).rejects.toMatchObject({ status: 404 });
    await expect(visitHome(guild, VLAD, homeId(G, ANA), "bombă")).rejects.toMatchObject({ status: 400 });
    for (let i = 0; i < VISITS_A_DAY; i++) await pool.query("INSERT INTO bot_state (key, value, updated_at) VALUES ($1, 'torta', now())", [`home_visit:${G}:99900000000000${100 + i}:${VLAD}`]);
    await expect(visitHome(guild, VLAD, homeId(G, ANA), "torta")).rejects.toMatchObject({ status: 429 });
    await press("home_hide");
    await expect(visitHome(guild, VLAD, homeId(G, ANA), "torta")).rejects.toMatchObject({ status: 404 });
  });

  it("strălucesc doar cele mai vizitate case, de la 3 oameni în sus", async () => {
    for (let i = 0; i < 3; i++) await pool.query("INSERT INTO bot_state (key, value, updated_at) VALUES ($1, 'floare', now())", [`home_visit:${G}:${ANA}:99900000000000${100 + i}`]);
    await visitHome(guild, ANA, homeId(G, VLAD), "torta");
    expect([(await homeOf(ANA)).star, (await homeOf(VLAD)).star]).toEqual([true, false]);
  });
});

describe("construcțiile din mesaje", () => {
  const ANA = "881000000000000011";
  const wrote = (day: string, messages: number) => pool.query("INSERT INTO discord_daily_users (guild_id, day, user_id, message_count) VALUES ($1, $2, $3, $4)", [G, day, ANA, messages]);
  const yard = async () => (await publicHomes(guild, kingdomMap)).find((home) => home.id === homeId(G, ANA))!.built;

  it("fiecare mesaj aduce o cărămidă, cu limită pe zi", async () => {
    await wrote("2026-12-01", 30); await wrote("2026-12-02", 5_000);
    expect((await siteHome(guild, ANA)).home).toMatchObject({ bricks: 30 + BRICKS_A_DAY });
  });
  it("construiește, scade cărămizile și nu lasă pe datorie sau de două ori", async () => {
    await wrote("2026-12-01", 200); await wrote("2026-12-02", 180);
    await buildHome(guild, ANA, "gard");
    expect(await yard()).toEqual(["gard"]);
    expect((await siteHome(guild, ANA)).home!.bricks).toBe(180);
    await expect(buildHome(guild, ANA, "gard")).rejects.toMatchObject({ status: 409 });
    await expect(buildHome(guild, ANA, "gradina")).rejects.toThrow("420 cărămizi");
    await expect(buildHome(guild, ANA, "palat")).rejects.toMatchObject({ status: 400 });
  });
  it("îmbunătățirea cere construcția de dinainte și se plătește separat", async () => {
    for (let day = 1; day < 10; day++) await wrote(`2026-12-0${day}`, 200);
    await expect(buildHome(guild, ANA, "gard2")).rejects.toThrow("Întâi construiește: Gard de lemn");
    await buildHome(guild, ANA, "gard"); await buildHome(guild, ANA, "gard2");
    expect(await yard()).toEqual(["gard", "gard2"]);
    expect((await siteHome(guild, ANA)).home!.bricks).toBe(100);
    for (const item of BUILDINGS) if ("after" in item) expect(BUILDINGS.findIndex((other) => other.id === item.after)).toBeLessThan(BUILDINGS.indexOf(item)); // și niciuna nu se cere pe ea însăși
  });
  it("două construcții cerute deodată nu trec peste ce ai strâns", async () => {
    for (let day = 10; day < 13; day++) await wrote(`2026-12-${day}`, 200);
    await Promise.allSettled([buildHome(guild, ANA, "gard"), buildHome(guild, ANA, "gradina")]);
    expect(await yard()).toHaveLength(1);
  });
});

describe("anunțul că ai casă", () => {
  const ANA = "881000000000000011", CHAT = "881000000000000091";
  const send = vi.fn(async (_: any) => undefined);
  const channels = new Collection([[CHAT, { id: CHAT, type: ChannelType.GuildText, name: "x", isTextBased: () => true, send, permissionsFor: () => new PermissionsBitField(PermissionsBitField.All) }]]);
  const member: any = { id: ANA, user: { bot: false }, displayAvatarURL: () => "https://cdn.discordapp.com/x.png", guild: { ...guild, channels: { cache: channels }, client: { user: { id: "1" } }, roles: { everyone: { permissionsIn: () => ({ has: () => false }) }, cache: new Collection() } } };
  it("scrie o singură dată, cu linkul spre casa lui, și îl anunță doar pe el", async () => {
    send.mockClear();
    expect(await announceHome(member, 20, CHAT)).toBe(true);
    const sent = send.mock.calls[0]![0];
    expect(sent.content).toContain(`<@${ANA}>`);
    expect(sent.allowedMentions).toEqual({ users: [ANA] });
    expect(sent.components[0].toJSON().components[0].url).toBe(`https://codelinked.app/harta?casa=${homeId(G, ANA)}`);
    expect(await announceHome(member, 20, CHAT)).toBe(false);
    expect(send).toHaveBeenCalledTimes(1);
  });
  it("tace dacă omul și-a ascuns casa sau n-are unde scrie, și încearcă iar dacă trimiterea pică", async () => {
    send.mockClear();
    expect(await announceHome(member, 20, null)).toBe(false);
    send.mockRejectedValueOnce(new Error("Discord"));
    await expect(announceHome(member, 20, CHAT)).rejects.toThrow("Discord");
    expect(await announceHome(member, 20, CHAT)).toBe(true);
    await clean(); await xp(ANA, 25_000); await press("home_hide");
    expect(await announceHome(member, 20, CHAT)).toBe(false);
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
