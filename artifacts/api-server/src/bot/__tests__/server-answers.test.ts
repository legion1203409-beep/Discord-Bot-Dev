import { pool } from "@workspace/db";
import { ChannelType, Collection } from "discord.js";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ModerationConfigSchema } from "../../moderation/config";

const G = "770000000000000001", ASK = "770000000000000002", TICKETS = "770000000000000003", STAFF = "770000000000000004", BOT = "770000000000000005", ANA = "770000000000000006", ROOM = "770000000000000007";
const config = ModerationConfigSchema.parse({ serverAnswers: { enabled: true, channelIds: [ASK], notes: "Staff: nivelul 10." } });
vi.mock("../config-cache", () => ({ getConfigCached: vi.fn(async () => config) }));
const book = vi.hoisted(() => ({ value: { posted: null as null | object, chapters: [{ title: "Chat", rules: ["fără spam"], sanction: "" }], penalties: { enabled: false, steps: [], note: "" } } }));
vi.mock("../rulebook", () => ({ PENALTY_NAMES: {}, loadRulebook: vi.fn(async () => book.value) }));
vi.mock("../support-tickets", () => ({ loadSupportTicketsConfig: vi.fn(async () => ({ enabled: true, panelChannelId: TICKETS, categories: [{ label: "Aplicații", description: "Vrei în staff", panelChannelId: "" }] })) }));
import { __answers, askAboutServer, forgetMissed, handleServerAnswer, loadMissed, looksLikeQuestion, serverFacts } from "../server-answers";

const everyone = { permissionsIn: (id: string) => ({ has: () => id !== STAFF }) };
const channel = (id: string, name: string, own = false) => ({ id, name, type: ChannelType.GuildText, topic: null, permissionOverwrites: { cache: new Collection(own ? [[ANA, { type: 1, id: ANA }]] : []) } });
const guild = {
  id: G, name: "Regat", client: { user: { id: BOT } }, roles: { everyone, cache: new Collection() },
  channels: { cache: new Collection([[ASK, channel(ASK, "întrebări")], [TICKETS, channel(TICKETS, "tichete")], [STAFF, channel(STAFF, "staff-secret")], [ROOM, channel(ROOM, "ticket-ana", true)]]) },
};
const say = (content: string, extra: object = {}) => ({
  guild, guildId: G, content, webhookId: null, author: { id: ANA, bot: false }, channelId: ASK, channel: { id: ASK, parentId: null, sendTyping: vi.fn(async () => undefined), messages: { cache: new Map() } },
  client: { user: { id: BOT, displayAvatarURL: () => "https://cdn.discordapp.com/a.png" } }, mentions: { users: new Collection<string, { id: string }>() }, reference: null, reply: vi.fn(async (_p: any) => undefined), fetchReference: async () => null, ...extra,
});
const answers = (answer: string | null, about: "server" | "other" = "server") => vi.fn(async () => ({ about, answer }));
const ai = (reply: object) => ({ chat: { completions: { create: vi.fn(async (_p: any) => ({ choices: [{ message: { content: JSON.stringify(reply) } }] })) } } });
const clean = () => pool.query("DELETE FROM bot_state WHERE key = $1", [`answers_missed:${G}`]).catch(() => undefined);
beforeEach(async () => { await clean(); __answers.lastAsk.clear(); __answers.hourly.clear(); __answers.factsCache.clear(); config.serverAnswers.helpChannelId = null; });
afterAll(clean);

describe("răspunsuri cu AI", () => {
  it("deosebește o întrebare de o vorbă", () => {
    for (const text of ["cum intru în staff", "Salut, unde fac parteneriat?", "vreau sa aplic la staff", "bună, am voie cu link-uri"]) expect(looksLikeQuestion(text), text).toBe(true);
    for (const text of ["ce", "haha bravo", "https://x.ro/?a=1 uite aici", "am intrat și eu azi"]) expect(looksLikeQuestion(text), text).toBe(false);
  });

  it("nu știe de canalele de staff, de tichetele altora și nici de regulamentul nepostat", async () => {
    const facts = await serverFacts(guild as never, ASK, config.serverAnswers, []);
    expect(facts.text).toContain("nivelul 10");
    expect(facts.text).toContain(`<#${TICKETS}>`);
    expect(facts.text).not.toMatch(/staff-secret|ticket-ana|fără spam/);
    book.value.posted = { channelId: TICKETS };
    __answers.factsCache.clear();
    expect((await serverFacts(guild as never, ASK, config.serverAnswers, [])).text).toContain("fără spam");
    book.value.posted = null;
  });

  it("păstrează doar răspunsurile sigure și canalele adevărate", async () => {
    const facts = { text: "x", channelIds: new Set([TICKETS]) };
    const reply = (value: object) => askAboutServer(facts, "cum intru?", null, ai(value) as never);
    expect(await reply({ about: "server", answer: `Mergi pe <#${TICKETS}> sau <#123456>, @everyone`, sure: 90 })).toEqual({ about: "server", answer: `Mergi pe <#${TICKETS}> sau canalul potrivit,` });
    expect(await reply({ about: "server", answer: "Cred că da", sure: 40 })).toEqual({ about: "server", answer: null });
    expect(await reply({ altceva: 1 })).toBe("unavailable");
    expect(await askAboutServer(facts, "cum?", null, null)).toBe("unavailable");
  });

  it("răspunde doar pe canalele alese și nu intră în discuția altora", async () => {
    const ask = answers("Deschizi un tichet.");
    const message = say("cum intru în staff?");
    expect(await handleServerAnswer(message as never, { ask, now: 1_000_000 })).toBe(true);
    expect(message.reply.mock.calls[0]![0].embeds[0].toJSON().description).toBe("Deschizi un tichet.");
    expect(await handleServerAnswer(say("cum intru?", { channel: { id: "1", parentId: null } }) as never, { ask, now: 2_000_000 })).toBe(false);
    expect(await handleServerAnswer(say("cum ai făcut?", { reference: { messageId: "5" } }) as never, { ask, now: 2_000_000 })).toBe(false);
    expect(await handleServerAnswer(say("unde ești?", { mentions: { users: new Collection([["9", { id: "9" }]]) } }) as never, { ask, now: 2_000_000 })).toBe(false);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("când nu știe tace, ține minte întrebarea sau trimite la staff", async () => {
    const silent = say("când e evenimentul?");
    expect(await handleServerAnswer(silent as never, { ask: answers(null), now: 1_000_000 })).toBe(false);
    expect(silent.reply).not.toHaveBeenCalled();
    config.serverAnswers.helpChannelId = TICKETS;
    const sent = say("cand e evenimentul?");
    expect(await handleServerAnswer(sent as never, { ask: answers(null), now: 2_000_000 })).toBe(true);
    expect(sent.reply.mock.calls[0]![0].embeds[0].toJSON().description).toContain(`<#${TICKETS}>`);
    const missed = await loadMissed(G);
    expect(missed.map((item) => item.question)).toEqual(["când e evenimentul?"]);
    expect(await forgetMissed(G, missed[0]!.id)).toEqual([]);
  });

  it("lasă Oracolul să răspundă la vorbele care nu țin de server", async () => {
    const chat = say("ce mai faci?", { mentions: { users: new Collection([[BOT, { id: BOT }]]) } });
    expect(await handleServerAnswer(chat as never, { ask: answers(null, "other"), now: 1_000_000 })).toBe(false);
    expect(await loadMissed(G)).toEqual([]);
  });
});
