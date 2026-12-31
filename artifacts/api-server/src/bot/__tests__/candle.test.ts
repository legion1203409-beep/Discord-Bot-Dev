import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChannelType } from "discord.js";
import { existsSync } from "node:fs";
import { ModerationConfigSchema } from "../../moderation/config";
import { CANDLE_LIVES, CANDLE_WORDS, asCandleGuess, candleMask, newCandle, ownWord, pickWord, playCandle } from "../candle-core";
import { __candleGames, handleCandleMessage, setCandleXp, startCandle } from "../candle";
import * as gameplay from "../gameplay-store";
import * as cached from "../config-cache";
import { isOwnDelete } from "../own-deletes";
import { askedGame, freeChannel, gameOn, handleGameInvite, provisionGameChannel, startFrom, takeChannel, tidyGameChannels } from "../chat-games";

const settings = ModerationConfigSchema.parse({ lumanare: { enabled: true, channelId: "300000000000000001", words: ["cenușă | numele regatului"] } }).lumanare;
const cenusa = () => newCandle({ word: "cenușă", hint: "x" });

describe("regulile lumânării", () => {
  it("are doar cuvinte care se pot juca, fără repetări, și un film pentru fiecare greșeală", () => {
    expect(CANDLE_WORDS.length).toBeGreaterThan(200);
    for (const { word } of CANDLE_WORDS) expect(ownWord(word), word).not.toBeNull();
    const words = CANDLE_WORDS.map(({ word }) => word);
    expect(words.filter((word, i) => words.indexOf(word) !== i)).toEqual([]);
    for (const step of [...Array(CANDLE_LIVES + 1).keys(), "gata"]) expect(existsSync(new URL(`../../../../status/public/sali/lumanare-${step}.gif`, import.meta.url))).toBe(true);
  });

  it("primește cuvintele serverului și le ocolește pe cele jucate de curând", () => {
    expect(ownWord("Cenușă | numele regatului")).toEqual({ word: "cenușă", hint: "numele regatului" });
    for (const bad of ["două vorbe", "abc", "lol123", ""]) expect(ownWord(bad)).toBeNull();
    expect(pickWord(["cenușă"], [], () => 0).word).toBe("cenușă");
    expect(pickWord(["cenușă"], ["cenușă"], () => 0).word).toBe(CANDLE_WORDS[0]!.word);
  });

  it("dă prima literă, iar diacriticele nu contează", () => {
    const state = cenusa();
    expect(candleMask(state)).toBe("C _ _ _ _ _");
    expect(playCandle(state, asCandleGuess("S", state)!, "a")).toBe("hit");
    expect(playCandle(state, asCandleGuess("ă", state)!, "b")).toBe("hit");
    expect(candleMask(state)).toBe("C _ _ _ Ș Ă");
    expect(playCandle(state, asCandleGuess("a", state)!, "b")).toBe("repeat");
    expect(playCandle(state, asCandleGuess("x", state)!, "b")).toBe("miss");
    expect(playCandle(state, asCandleGuess("cenusa", state)!, "b")).toBe("win");
    expect([...state.helpers]).toEqual([["a", 1], ["b", 2]]);
  });

  it("lasă vorba obișnuită în pace: numără doar cuvintele care se potrivesc", () => {
    const state = cenusa();
    for (const chat of ["salut", "bună ziua", "pisica", "ok", "?", "🔥", "7"]) expect(asCandleGuess(chat, state), chat).toBeNull();
    expect(asCandleGuess("camera", state)).toEqual({ kind: "word", text: "camera" });
    playCandle(state, { kind: "letter", text: "s" }, "a");
    expect(asCandleGuess("camera", state)).toBeNull();
  });

  it("se stinge la a șasea greșeală", () => {
    const state = cenusa();
    const results = [..."xywqkz"].map((letter) => playCandle(state, { kind: "letter", text: letter }, "a"));
    expect(results).toEqual(["miss", "miss", "miss", "miss", "miss", "out"]);
  });
});

describe("un joc pe chat", () => {
  const awards: Array<[string, number]> = [];
  beforeEach(() => { awards.length = 0; setCandleXp(async (_g, user, amount) => { awards.push([user, amount]); }); vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, headers: new Headers({ "content-type": "image/gif" }) }))); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); for (const id of __candleGames().keys()) freeChannel(id, "lumanare"); __candleGames().clear(); });

  const channelOf = (id: string) => {
    const sent: Array<{ text: string; deleted: boolean }> = [];
    return { id, sent, send: vi.fn(async (payload: { components: unknown }) => {
      const row = { text: JSON.stringify(payload.components), deleted: false }; sent.push(row);
      return { edit: async (next: { components: unknown }) => { row.text = JSON.stringify(next.components); }, delete: async () => { row.deleted = true; } };
    }) };
  };
  const say = async (channel: ReturnType<typeof channelOf>, author: string, content: string) => {
    const react = vi.fn(async (_emoji: string) => undefined);
    await handleCandleMessage({ author: { id: author, bot: false }, guildId: "g1", channelId: channel.id, channel, content, member: null, react } as never);
    const game = __candleGames().get(channel.id); await game?.queue; await game?.drawing;
    await new Promise((resolve) => setImmediate(resolve));
    return react.mock.calls[0]?.[0];
  };

  it("topește lumânarea la greșeli, premiază pe toți cei care au ajutat și pune butonul de joc nou", async () => {
    const channel = channelOf("c1");
    expect(await startCandle(channel as never, "g1", settings, "<@a>")).toBe(true);
    expect(await startCandle(channel as never, "g1", settings, null)).toBe(false);
    __candleGames().get("c1")!.state = cenusa();
    expect(await say(channel, "a", "x")).toBe("❌");
    expect(channel.sent[0]!.text).toContain("lumanare-1.gif");
    expect(await say(channel, "a", "e")).toBe("✅");
    expect(await say(channel, "b", "ce mai faceți")).toBeUndefined();
    expect(channel.sent[0]!.text).toContain("C E _ _ _ _");
    expect(await say(channel, "b", "cenușă")).toBe("🎉");
    expect(channel.sent).toHaveLength(2);
    expect(channel.sent[0]!.deleted).toBe(true);
    expect(channel.sent[1]!.text).toContain("lumanare-gata.gif");
    expect(channel.sent[1]!.text).toContain("game_lumanare");
    expect(awards).toEqual([["b", 40], ["a", 10]]);
    expect(gameOn("c1")).toBeNull();
  });

  it("mută tabla jos când a rămas mult în sus", async () => {
    const channel = channelOf("c2");
    await startCandle(channel as never, "g1", settings, null);
    __candleGames().get("c2")!.state = cenusa();
    for (let i = 0; i < 7; i++) await say(channel, "a", "vorbim și noi");
    await say(channel, "a", "e");
    expect(channel.sent.map((row) => row.deleted)).toEqual([true, false]);
  });

  it("se stinge singură dacă nu mai încearcă nimeni", async () => {
    vi.useFakeTimers();
    const channel = channelOf("c3");
    await startCandle(channel as never, "g1", settings, null);
    await vi.advanceTimersByTimeAsync(301_000);
    expect(channel.sent.at(-1)!.text).toContain("s-a stins singură");
    expect(awards).toEqual([]);
  });

  it("dă XP doar la câteva jocuri pe zi", async () => {
    const few = { ...settings, xpGamesPerDay: 2 };
    for (let i = 0; i < 3; i++) {
      const channel = channelOf(`x${i}`);
      await startCandle(channel as never, "g1", few, null);
      __candleGames().get(`x${i}`)!.state = cenusa();
      await say(channel, "lacom", "cenușă");
    }
    expect(awards).toEqual([["lacom", 40], ["lacom", 40]]);
  });
});

describe("invitația din chat", () => {
  it("cheamă lumea doar când chatul e viu, cu link spre canale, și o înlocuiește pe cea veche", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-30T15:00:00Z") });
    vi.spyOn(Math, "random").mockReturnValue(0);
    const config = ModerationConfigSchema.parse({ fazan: { enabled: true, channelId: "300000000000000011" }, lumanare: { enabled: true, channelId: "300000000000000012" }, gameInvite: { enabled: true, channelId: "300000000000000010" } });
    vi.spyOn(cached, "getConfigCached").mockResolvedValue(config);
    const gone = vi.fn(async () => undefined), send = vi.fn(async (_payload: unknown) => ({ delete: gone }));
    let n = 0;
    const talk = async (times: number) => { for (let i = 0; i < times; i++) await handleGameInvite({ id: `m${n++}`, author: { id: i % 2 ? "a" : "b", bot: false }, guildId: "gi", guild: { id: "gi", channels: { cache: new Map([["300000000000000011", 1], ["300000000000000012", 1]]) } }, channelId: "300000000000000010", channel: { send } } as never); };
    try {
      await talk(5); expect(send).not.toHaveBeenCalled();
      await talk(20); expect(send).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(send.mock.calls[0]![0])).toContain("/channels/gi/300000000000000012");
      vi.setSystemTime(new Date("2026-12-30T17:30:00Z"));
      await talk(8); expect(send).toHaveBeenCalledTimes(2); expect(gone).toHaveBeenCalledTimes(1);
      vi.setSystemTime(new Date("2026-12-31T02:00:00Z"));
      await talk(8); expect(send).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); vi.restoreAllMocks(); }
  });
});

describe("jocul cerut pe chat", () => {
  it("înțelege numele jocului, nu orice propoziție", () => {
    for (const text of ["fazan", "Fazan!", "hai la fazan", "un fazan"]) expect(askedGame(text), text).toBe("fazan");
    for (const text of ["lumânarea", "LUMANAREA", "hai să jucăm lumânarea", "lumanare?"]) expect(askedGame(text), text).toBe("lumanare");
    for (const text of ["am văzut un fazan", "fazan e fain", "salut", ""]) expect(askedGame(text), text).toBeNull();
  });

  it("se joacă pe canalul lui, iar când serverul vrea, doar în chat", async () => {
    const CHAT = "300000000000000020", OWN = "300000000000000021";
    const make = (playInChat: boolean) => ModerationConfigSchema.parse({ lumanare: { enabled: true, channelId: OWN }, gameInvite: { playInChat, channelId: CHAT } });
    vi.stubGlobal("fetch", vi.fn(async () => null));
    const config = vi.spyOn(cached, "getConfigCached"), react = vi.fn(async () => undefined);
    const end = () => { for (const [id, game] of __candleGames()) { clearTimeout(game.timer!); freeChannel(id, "lumanare"); } __candleGames().clear(); };
    const room = (id: string) => ({ id, isTextBased: () => true, send: async () => ({ id: `b-${id}`, edit: async () => undefined, delete: async () => undefined }) });
    const say = (channelId: string) => handleGameInvite({ id: "m", author: { id: "9", bot: false }, content: "lumânarea", guildId: "gc", guild: { id: "gc" }, channelId, channel: room(channelId), react } as never);
    try {
      config.mockResolvedValue(make(false));
      await say(CHAT); expect(gameOn(CHAT)).toBeNull();
      await say(OWN); expect(gameOn(OWN)).toBe("lumanare"); end();
      config.mockResolvedValue(make(true));
      await say(OWN); expect(gameOn(OWN)).toBeNull();
      await say(CHAT); expect(gameOn(CHAT)).toBe("lumanare"); end();
      // Butonul din canalul jocului pornește jocul în chat și spune unde.
      const reply = vi.fn(async (_payload: unknown) => undefined), editReply = vi.fn(async (_payload: unknown) => undefined), start = vi.fn(async (_channel: unknown) => true);
      const press = (channelId: string) => startFrom({ channelId, channel: room(channelId), guild: { channels: { cache: new Map([[CHAT, room(CHAT)]]) } }, reply, editReply } as never, "lumanare", make(true), start as never);
      await press(OWN); expect(start.mock.calls[0]![0]).toMatchObject({ id: CHAT }); expect(JSON.stringify(editReply.mock.calls[0])).toContain(CHAT);
      await press("300000000000000099"); expect(start).toHaveBeenCalledTimes(1);
    } finally { end(); vi.unstubAllGlobals(); vi.restoreAllMocks(); }
  });

  it("curăță după joc: încercările și cererea dispar, vorba obișnuită rămâne, rezultatul pleacă după 10 minute", async () => {
    vi.useFakeTimers(); vi.stubGlobal("fetch", vi.fn(async () => null));
    const wiped: string[] = [], gone: string[] = []; let n = 0;
    const channel = { id: "c9", bulkDelete: vi.fn(async (ids: string[]) => { wiped.push(...ids); }), send: async () => { const id = `bot${++n}`; return { id, edit: async () => undefined, delete: async () => { gone.push(id); } }; } };
    const say = async (id: string, content: string) => { await handleCandleMessage({ id, author: { id: "a", bot: false }, guildId: "g1", channelId: "c9", channel, content, member: null, react: async () => undefined } as never); await __candleGames().get("c9")?.queue; await vi.advanceTimersByTimeAsync(1); };
    try {
      await startCandle(channel as never, "g1", settings, null, "cerere");
      __candleGames().get("c9")!.state = cenusa();
      await say("m1", "x"); await say("m2", "ce mai faceți"); await say("m3", "cenușă");
      expect(wiped).toEqual(["cerere", "m1", "m3"]); expect(isOwnDelete("m1")).toBe(true); expect(isOwnDelete("m2")).toBe(false);
      expect(gone).toEqual(["bot1"]);
      await vi.advanceTimersByTimeAsync(10 * 60_000 + 1); expect(gone).toEqual(["bot1", "bot2"]);
    } finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
  });

  it("lasă canalele jocurilor doar cu butonul, fără să atingă chatul", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => null)); vi.spyOn(gameplay, "getGameplayConfig").mockReturnValue({ memberMessages: { channelId: null } } as never);
    const TALK = 2048n, room = (id: string, parent: string) => {
      const items = [{ id: "g1", type: 0, allow: { bitfield: 0n }, deny: { bitfield: 1024n } }, { id: "rol", type: 0, allow: { bitfield: 1024n | TALK }, deny: { bitfield: 0n } }, { id: "bot", type: 1, allow: { bitfield: 1024n | TALK }, deny: { bitfield: 0n } }];
      const messages = new Map(["v1", "v2"].map((key) => [key, { id: key, createdTimestamp: Date.now() }]));
      return { id, name: id, type: ChannelType.GuildText, parent: { name: parent }, guild: { id: "g1" }, permissionOverwrites: { cache: new Map(items.map((item) => [item.id, item])), set: vi.fn(async (_rows: Array<{ id: string; allow: bigint; deny: bigint }>) => undefined) },
        send: async () => { messages.set("nou", { id: "nou", createdTimestamp: Date.now() }); return { id: "nou", pin: async () => undefined }; }, messages: { fetch: async () => new Map(messages), all: messages }, bulkDelete: vi.fn(async (ids: string[]) => { for (const key of ids) messages.delete(key); }) };
    };
    const CHAT = "300000000000000030", GAME = "300000000000000031", chat = room(CHAT, "TÂRG"), own = room(GAME, "⚜ ──ARENA JOCURILOR── ⚜");
    const guild = { id: "g1", client: { user: { id: "bot" } }, channels: { cache: new Map([[CHAT, chat], [GAME, own]]) } };
    const config = ModerationConfigSchema.parse({ fazan: { enabled: true, channelId: CHAT }, lumanare: { enabled: true, channelId: GAME }, gameInvite: { playInChat: true, channelId: CHAT } });
    expect(await tidyGameChannels(guild as never, config)).toEqual({ done: [GAME], skipped: [CHAT] });
    expect([...own.messages.all.keys()]).toEqual(["nou"]); expect(chat.bulkDelete).not.toHaveBeenCalled(); expect(chat.permissionOverwrites.set).not.toHaveBeenCalled();
    const rows = own.permissionOverwrites.set.mock.calls[0]![0];
    expect(rows.map((row) => [row.id, Boolean(row.allow & TALK), Boolean(row.deny & TALK)])).toEqual([["g1", false, true], ["rol", false, true], ["bot", true, false]]);
    expect(rows[0]!.deny & 1024n).toBe(1024n);
    vi.unstubAllGlobals(); vi.restoreAllMocks();
  });
});

describe("canalele jocurilor", () => {
  it("ține un singur joc pe un canal", () => {
    expect(takeChannel("z", "fazan")).toBe(true);
    expect(takeChannel("z", "lumanare")).toBe(false);
    freeChannel("z", "lumanare");
    expect(gameOn("z")).toBe("fazan");
    freeChannel("z", "fazan");
    expect(gameOn("z")).toBeNull();
  });

  it("face un canal pentru fiecare joc, în aceeași categorie, cu mesajul fixat", async () => {
    const made: Array<{ id: string; name: string; type: number; parent?: string }> = [], cache = new Map<string, unknown>(), pin = vi.fn(async () => undefined);
    const guild = { id: "g1", client: { user: { id: "bot" } }, channels: {
      cache: Object.assign(cache, { find: (test: (channel: unknown) => boolean) => [...cache.values()].find(test) }),
      create: vi.fn(async (options: { name: string; type: number; parent?: string; permissionOverwrites?: Array<{ id: string }> }) => { const channel = { ...options, permissionOverwrites: { cache: new Map((options.permissionOverwrites ?? []).map((item) => [item.id, item])) }, id: String(made.length + 1), guild: { id: "g1" }, send: vi.fn(async (_payload: unknown) => ({ pin })) }; made.push(channel); cache.set(channel.id, channel); return channel; }),
    } };
    vi.stubGlobal("fetch", vi.fn(async () => null));
    vi.spyOn(gameplay, "getGameplayConfig").mockReturnValue({ memberMessages: { channelId: "chat" } } as never);
    const rule = { id: "g1", type: 0, allow: { bitfield: 0n }, deny: { bitfield: 1024n } };
    cache.set("chat", { id: "chat", type: ChannelType.GuildText, name: "chat", parent: { position: 4 }, permissionOverwrites: { cache: new Map([["g1", rule]]) } });
    const config = ModerationConfigSchema.parse({});
    await provisionGameChannel(guild as never, "fazan", config);
    await provisionGameChannel(guild as never, "lumanare", config);
    expect(made.map(({ type, parent }) => [type, parent])).toEqual([[ChannelType.GuildCategory, undefined], [ChannelType.GuildText, "1"], [ChannelType.GuildText, "1"]]);
    // Ce nu se vede în chatul mare nu se vede nici aici.
    for (const channel of made) expect((channel as unknown as { permissionOverwrites: { cache: Map<string, unknown> } }).permissionOverwrites.cache.get("g1")).toMatchObject({ deny: 1024n });
    expect((made[0] as { position?: number }).position).toBe(5);
    await vi.waitFor(() => expect(pin).toHaveBeenCalledTimes(2));
    vi.unstubAllGlobals();
  });
});
