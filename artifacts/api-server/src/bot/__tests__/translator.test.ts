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

import {
  getTranslationChannel,
  handleTranslateCommand,
  handleTranslateMessageContext,
  MAX_TRANSLATION_INPUT_LENGTH,
  saveTranslationChannel,
  translateDiscordMessage,
  translateText,
} from "../translator";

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
      model: "gpt-4o-mini",
      max_tokens: 2500,
      messages: expect.arrayContaining([expect.objectContaining({ role: "user", content: "Hello" })]),
    }));
  });

  it("rejects unsupported targets and missing integration setup", async () => {
    await expect(translateText("Hello", "Klingon")).rejects.toThrow("Limba aleasă nu este acceptată");
    delete process.env.AI_INTEGRATIONS_OPENAI_BASE_URL;
    await expect(translateText("Hello", "Romanian")).rejects.toThrow("nu este configurată");
    expect(create).not.toHaveBeenCalled();
  });

  it("accepts inputs up to 4,000 characters and rejects larger ones before calling OpenAI", async () => {
    const longText = "a".repeat(MAX_TRANSLATION_INPUT_LENGTH);
    await expect(translateText(longText, "Romanian")).resolves.toBe("Salut");
    create.mockClear();
    await expect(translateText(`${longText}a`, "Romanian")).rejects.toThrow("4.000");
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

  it("answers the Discord slash command in the same channel without enabling mention pings", async () => {
    const interaction = {
      options: { getString: vi.fn((name: string) => name === "text" ? "Hello" : "Romanian") },
      deferReply: vi.fn().mockResolvedValue(undefined),
      editReply: vi.fn().mockResolvedValue(undefined),
      followUp: vi.fn().mockResolvedValue(undefined),
      guildId: "guild",
      user: { id: "member" },
    };
    await handleTranslateCommand(interaction as never);
    expect(interaction.deferReply).toHaveBeenCalledOnce();
    expect(interaction.editReply).toHaveBeenCalledWith({
      content: "🌐 **Traducere în română:**\nSalut",
      allowedMentions: { parse: [] },
    });
  });

  it("translates a selected Discord message privately from the Applications menu", async () => {
    const interaction = {
      targetMessage: { id: "message", content: "Hello" },
      guildId: "guild",
      user: { id: "member" },
      reply: vi.fn().mockResolvedValue(undefined),
      deferReply: vi.fn().mockResolvedValue(undefined),
      editReply: vi.fn().mockResolvedValue(undefined),
      followUp: vi.fn().mockResolvedValue(undefined),
    };
    await handleTranslateMessageContext(interaction as never);
    expect(interaction.deferReply).toHaveBeenCalledWith({ flags: expect.any(Number) });
    expect(interaction.editReply).toHaveBeenCalledWith({
      content: "🇷🇴 **Traducere în română:**\nSalut",
      allowedMentions: { parse: [] },
    });
  });

  it("translates messages longer than 1,800 characters and splits the reply under Discord's limit", async () => {
    const translation = "Traducere în română. ".repeat(240);
    create.mockResolvedValueOnce({ choices: [{ message: { content: translation } }] });
    query.mockResolvedValueOnce({ rows: [{ value: "channel-long-translation" }] });
    const reply = vi.fn().mockResolvedValue(undefined);
    const message = {
      guildId: "guild-long-translation",
      channelId: "channel-long-translation",
      author: { bot: false },
      webhookId: null,
      content: "This message is longer than eighteen hundred characters. ".repeat(40),
      reply,
    };

    await translateDiscordMessage(message as never);

    expect(reply.mock.calls.length).toBeGreaterThan(1);
    expect(reply.mock.calls[0]?.[0].content).toMatch(/^🇷🇴 /);
    expect(reply.mock.calls.every(([payload]) => payload.content.length <= 2000)).toBe(true);
  });

  it("posts a visible notice when automatic translation fails", async () => {
    create.mockRejectedValueOnce(new Error("translation service unavailable"));
    query.mockResolvedValueOnce({ rows: [{ value: "channel-failed-translation" }] });
    const reply = vi.fn().mockResolvedValue(undefined);
    const message = {
      guildId: "guild-failed-translation",
      channelId: "channel-failed-translation",
      author: { bot: false },
      webhookId: null,
      content: "Please translate this message.",
      reply,
    };

    await translateDiscordMessage(message as never);

    expect(reply).toHaveBeenCalledWith({
      content: expect.stringContaining("Traducerea nu a reușit"),
      allowedMentions: { parse: [] },
    });
  });
});
