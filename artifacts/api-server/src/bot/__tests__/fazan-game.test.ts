import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../moderation/engine", () => ({ getConfig: vi.fn() }));
import { ModerationConfigSchema } from "../../moderation/config";
import { __fazanGames, handleFazanMessage, setFazanXp, startFazan } from "../fazan";

const settings = ModerationConfigSchema.parse({ fazan: { enabled: true, channelId: "300000000000000001", aiCheck: false, closeSeconds: 30, xpPerWord: 2, xpWinner: 40 } }).fazan;

function fakeChannel() {
  const sent: unknown[] = [];
  return { id: "c1", sent, send: vi.fn(async (payload: unknown) => { sent.push(payload); return { id: "m" }; }) };
}
function fakeMessage(channel: ReturnType<typeof fakeChannel>, author: string, content: string) {
  const reactions: string[] = [];
  return {
    reactions,
    author: { id: author, bot: false }, guildId: "g1", channelId: "c1", channel, content, member: null,
    react: vi.fn(async (emoji: string) => { reactions.push(emoji); }),
    reply: vi.fn(async () => ({ delete: vi.fn(async () => undefined) })),
  };
}

afterEach(() => { vi.useRealTimers(); __fazanGames().clear(); });

describe("a fazan game on chat", () => {
  it("accepts good words, rejects bad ones, and the last good word closes the round", async () => {
    vi.useFakeTimers();
    const awards: Array<[string, number]> = [];
    setFazanXp(async (_g, user, amount) => { awards.push([user, amount]); });
    const channel = fakeChannel();
    expect(await startFazan(channel as never, "g1", settings, null)).toBe(true);
    const game = __fazanGames().get("c1")!;
    game.state.current = "castel";
    game.state.used = new Set(["castel"]);

    const good = fakeMessage(channel, "a", "elefant");
    await handleFazanMessage(good as never); await game.queue;
    expect(good.reactions).toEqual(["✅"]);

    const wrong = fakeMessage(channel, "b", "masă");
    await handleFazanMessage(wrong as never); await game.queue;
    expect(wrong.reactions).toEqual(["❌"]);

    const chat = fakeMessage(channel, "b", "e greu asta");
    await handleFazanMessage(chat as never); await game.queue;
    expect(chat.reactions).toEqual([]);

    const next = fakeMessage(channel, "b", "ntru");
    await handleFazanMessage(next as never); await game.queue;
    expect(next.reactions).toEqual(["✅"]);

    await vi.advanceTimersByTimeAsync(31_000);
    expect(__fazanGames().has("c1")).toBe(false);
    const last = channel.sent.at(-1) as { embeds: Array<{ toJSON(): { title?: string; description?: string } }> };
    expect(last.embeds[0]!.toJSON().title).toBe("🏁 FAZAN!");
    expect(last.embeds[0]!.toJSON().description).toContain("<@b>");
    expect(awards).toEqual([["a", 2], ["b", 2], ["b", 40]]);
  });
});
