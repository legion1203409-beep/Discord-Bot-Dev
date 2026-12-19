import { describe, expect, it } from "vitest";
import { ModerationConfigSchema } from "../../moderation/config";
import {
  FAZAN_START_WORDS, applyFazanMove, asFazanWord, checkFazanMove, fazanEnding, fazanStandings, inHourWindow, newFazanState, normalizeWord,
} from "../fazan-core";

describe("fazan rules", () => {
  it("ignores diacritics when matching letters", () => {
    expect(normalizeWord("Ștrumf")).toBe("strumf");
    expect(fazanEnding("pădure")).toBe("re");
    expect(fazanEnding("cenușă")).toBe("sa");
  });

  it("treats only single words as moves, so people can still chat", () => {
    expect(asFazanWord("elefant")).toBe("elefant");
    expect(asFazanWord("  Ursuleț ")).toBe("Ursuleț");
    expect(asFazanWord("hai că e greu")).toBeNull();
    expect(asFazanWord("ok")).toBeNull();
    expect(asFazanWord("lol123")).toBeNull();
  });

  it("checks the start letters, repeats and the same player twice", () => {
    const state = newFazanState("castel");
    expect(checkFazanMove(state, "elefant", "a")).toEqual({ ok: true });
    expect(checkFazanMove(state, "masă", "a")).toEqual({ ok: false, reason: "wrong-start" });
    applyFazanMove(state, "elefant", "a");
    expect(checkFazanMove(state, "ntru", "a")).toEqual({ ok: false, reason: "same-author" });
    expect(checkFazanMove(state, "ntru", "b")).toEqual({ ok: true });
    applyFazanMove(state, "ntru", "b");
    applyFazanMove(state, "rucsac", "a");
    expect(fazanStandings(state)).toEqual([{ userId: "a", words: 2 }, { userId: "b", words: 1 }]);
    const loop = newFazanState("orator");
    expect(checkFazanMove(loop, "orator", "a")).toEqual({ ok: false, reason: "used" });
  });

  it("starts only with words someone can continue, and knows the time window", () => {
    for (const word of FAZAN_START_WORDS) expect(fazanEnding(word)).toHaveLength(2);
    expect(inHourWindow(13, 12, 23)).toBe(true);
    expect(inHourWindow(23, 12, 23)).toBe(false);
    expect(inHourWindow(1, 22, 3)).toBe(true);
  });

  it("is off by default", () => {
    expect(ModerationConfigSchema.parse({}).fazan).toMatchObject({ enabled: false, channelId: null, autoStart: true, maxPerDay: 2, closeSeconds: 60 });
  });
});
