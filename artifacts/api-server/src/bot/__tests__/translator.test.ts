import { beforeEach, describe, expect, it, vi } from "vitest";

const { query, create, ensureBotStateTable } = vi.hoisted(() => ({
  query: vi.fn(),
  create: vi.fn(),
  ensureBotStateTable: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@workspace/db", () => ({ pool: { query } }));
vi.mock("../db", () => ({ ensureBotStateTable }));
vi.mock("openai", () => ({
  default: class {
    chat = { completions: { create } };
  },
}));

import { getTranslationChannel, saveTranslationChannel, translateText } from "../translator";

describe("translation service", () => {
  beforeEach(() => {
    query.mockReset().mockResolvedValue({ rows: [] });
    create.mockReset().mockResolvedValue({ choices: [{ message: { content: "Salut" } }] });
    ensureBotStateTable.mockClear();
    process.env.AI_INTEGRATIONS_OPENAI_BASE_URL = "https://integration.test";
    process.env.AI_INTEGRATIONS_OPENAI_API_KEY = "test";
  });

  it("translates manual text to the selected supported language", async () => {
    await expect(translateText("Hello", "Romanian")).resolves.toBe("Salut");
    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      model: "gpt-5-mini",
      messages: expect.arrayContaining([expect.objectContaining({ role: "user", content: "Hello" })]),
    }));
  });

  it("rejects unsupported targets and missing integration setup", async () => {
    await expect(translateText("Hello", "Klingon")).rejects.toThrow("Limba aleasă nu este acceptată");
    delete process.env.AI_INTEGRATIONS_OPENAI_BASE_URL;
    await expect(translateText("Hello", "Romanian")).rejects.toThrow("nu este configurată");
    expect(create).not.toHaveBeenCalled();
  });

  it("persists a chosen channel and supports turning automation off", async () => {
    await saveTranslationChannel("guild-translator-test", "channel-translator-test");
    await expect(getTranslationChannel("guild-translator-test")).resolves.toBe("channel-translator-test");
    expect(query).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO bot_state"), [
      "translation_channel:guild-translator-test", "channel-translator-test",
    ]);
    await saveTranslationChannel("guild-translator-test", null);
    await expect(getTranslationChannel("guild-translator-test")).resolves.toBeNull();
    expect(query).toHaveBeenLastCalledWith("DELETE FROM bot_state WHERE key = $1", ["translation_channel:guild-translator-test"]);
  });
});
