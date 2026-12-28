import { pool } from "@workspace/db";
import { ChannelType, Collection } from "discord.js";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ModerationConfigSchema } from "../../moderation/config";
import { __map, noteMapBoost, noteMapMessage, placesFor, postMap, publicMap } from "../kingdom-map";

const G = "880000000000000001", STAFF_ROLE = "880000000000000002", MEMBER = "880000000000000003";
const secret = new Set(["s1", "t1"]);
const role = (id: string, staff = false) => ({ id, managed: false, permissions: { any: () => staff }, permissionsIn: (channel: string) => ({ has: () => staff || (id === MEMBER && !secret.has(channel)) }) });
const text = (id: string, name: string, own = false) => ({
  id, name, type: ChannelType.GuildText, parentId: null, isVoiceBased: () => false, permissionOverwrites: { cache: new Collection(own ? [["9", { type: 1, id: "9" }]] : []) },
  messages: { fetch: vi.fn(async () => new Collection<string, object>()) },
});
const voice = (id: string, people: number) => ({ ...text(id, `voce ${id}`), type: ChannelType.GuildVoice, isVoiceBased: () => true, members: new Collection(Array.from({ length: people }, (_, i) => [`${id}${i}`, { user: { bot: i === 0 } }])) });
const channels = [text("a1", "📣・anunțuri"), text("g1", "💬・general"), text("g2", "general-gaming"), text("m1", "𝐦𝐞𝐦𝐞"), text("s1", "general-staff"), text("t1", "ajutor-ana", true), voice("v1", 4), voice("v2", 1)];
const guild = {
  id: G, afkChannelId: null, memberCount: 640, premiumSubscriptionCount: 7, client: { user: { id: "bot" } },
  channels: { cache: new Collection(channels.map((item) => [item.id, item])) },
  roles: { everyone: role(G), cache: new Collection([[G, role(G)], [MEMBER, role(MEMBER)], [STAFF_ROLE, role(STAFF_ROLE, true)]]) },
};
const config = (kingdomMap: object = {}) => ModerationConfigSchema.parse({ kingdomMap });
const say = (channel: object, by: string, at: number, extra: object = {}) => noteMapMessage({ guildId: G, author: { id: by, bot: false }, webhookId: null, channel, createdTimestamp: at, ...extra } as never, at);
const clean = () => pool.query("DELETE FROM bot_state WHERE key = $1", [`kingdom_map_post:${G}`]).catch(() => undefined);
beforeEach(async () => { __map.seen.clear(); __map.filled.clear(); __map.boosts.clear(); await clean(); });
afterAll(clean);

describe("harta regatului", () => {
  it("potrivește singură canalele, fără cele de staff și fără tichete", () => {
    const found = Object.fromEntries(placesFor(guild as never, config().kingdomMap, []).map((item) => [item.id, item.channel?.id ?? null]));
    expect(found).toMatchObject({ castel: "a1", taverna: "g1", arena: "g2", piata: "m1", sfatul: null, solia: null });
  });

  it("nu arată un canal de staff nici dacă e ales", () => {
    const places = placesFor(guild as never, config({ places: { taverna: "880000000000000099", piata: "none" } }).kingdomMap, []);
    expect(places.find((item) => item.id === "taverna")).toMatchObject({ channel: null, why: "hidden" });
    expect(places.find((item) => item.id === "piata")).toMatchObject({ channel: null, why: "none" });
  });

  it("numără mesajele din ultima oră, inclusiv din fire, fără boți", async () => {
    const now = Date.now(), general = channels[1]!;
    say(general, "ana", now - 2 * 3_600_000);
    say(general, "ana", now - 50 * 60_000);
    say(general, "ana", now - 60_000);
    say({ id: "fir", parentId: "g1", isThread: () => true }, "vlad", now - 1_000);
    say(general, "robot", now, { author: { id: "robot", bot: true } });
    const map = await publicMap(guild as never, config(), now);
    expect(map.places.find((item) => item.id === "taverna")).toEqual({ id: "taverna", channel: "#💬・general", url: `https://discord.com/channels/${G}/g1`, messages: 3, people: 2, lastAt: now - 1_000 });
    expect(map.places.find((item) => item.id === "hanul")).toMatchObject({ people: 3, url: `https://discord.com/channels/${G}/v1` });
    expect(map).toMatchObject({ members: 640, boosts: 7 });
    expect(JSON.stringify(map)).not.toMatch(/"ana"|"vlad"|staff/);
  });

  it("după o repornire citește ultima oră o singură dată", async () => {
    const now = Date.now();
    channels[1]!.messages.fetch.mockResolvedValueOnce(new Collection([["1", { createdTimestamp: now - 5_000, author: { id: "ana", bot: false }, webhookId: null }], ["2", { createdTimestamp: now - 9e6, author: { id: "ana", bot: false }, webhookId: null }]]));
    const first = await publicMap(guild as never, config(), now);
    expect(first.places.find((item) => item.id === "taverna")?.messages).toBe(1);
    const calls = channels[1]!.messages.fetch.mock.calls.length;
    await publicMap(guild as never, config(), now);
    expect(channels[1]!.messages.fetch.mock.calls.length).toBe(calls);
  });

  it("închisă nu spune nimic, iar boostul ajunge fără nume", async () => {
    noteMapBoost(G);
    expect(await publicMap(guild as never, config({ enabled: false }))).toEqual({ enabled: false, places: [], boostAt: null, members: 640, boosts: 7 });
    expect((await publicMap(guild as never, config())).boostAt).toBeTypeOf("number");
  });

  it("a doua oară schimbă mesajul de pe Discord, nu face altul", async () => {
    const edit = vi.fn(async () => ({ id: "55", url: "u" })), send = vi.fn(async (_payload: any) => ({ id: "55", url: "u" }));
    const channel = { guildId: G, isTextBased: () => true, send, messages: { fetch: vi.fn(async () => ({ edit })) } };
    const client = { channels: { fetch: vi.fn(async () => channel) } };
    expect(await postMap(client as never, G, "77")).toEqual({ url: "u" });
    await postMap(client as never, G, "77");
    expect(send).toHaveBeenCalledTimes(1);
    expect(edit).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![0].components[0].toJSON().components[0].url).toBe("https://codelinked.app/harta");
    await expect(postMap({ channels: { fetch: async () => ({ ...channel, guildId: "alt" }) } } as never, G, "77")).rejects.toThrow("Nu găsesc");
  });
});
