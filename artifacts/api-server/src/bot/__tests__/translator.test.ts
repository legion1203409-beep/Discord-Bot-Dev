import { beforeEach, describe, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import { Events } from "discord.js";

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
  getTranslationUsage,
  handleTranslateCommand,
  handleTranslateMessageContext,
  handleTranslationConfigCommand,
  MAX_TRANSLATION_INPUT_LENGTH,
  registerTranslationMessageHandler,
  reserveTranslationUsage,
  saveTranslationChannel,
  saveTranslationDailyLimit,
  splitDiscordTranslation,
  translateDiscordMessage,
  translateText,
} from "../translator";

describe("translation service", () => {
  beforeEach(() => {
    query.mockReset().mockImplementation(async (sql: string) => ({
      rows: sql.includes("RETURNING value") ? [{ value: "reserved" }] : [],
    }));
    create.mockReset().mockResolvedValue({ choices: [{ message: { content: "Salut" } }] });
    ensureBotStateTable.mockClear();
    process.env.AI_INTEGRATIONS_OPENAI_BASE_URL = "https://integration.test";
    process.env.AI_INTEGRATIONS_OPENAI_API_KEY = "test";
  });

  it("translates manual text to the selected supported language", async () => {
    await expect(translateText("Hello", "Romanian")).resolves.toBe("Salut");
    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      model: "gpt-5.4-mini",
      max_completion_tokens: 8192,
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

  it("splits long translations at readable boundaries without losing text or breaking emoji", () => {
    const text = `${"Cuvinte traduse într-o frază lungă. ".repeat(80)}${"😀".repeat(1100)}`;
    const chunks = splitDiscordTranslation(text, 2000);

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.join("")).toBe(text);
    expect(chunks.every((chunk) => chunk.length <= 2000)).toBe(true);
    expect(chunks.every((chunk) => !/[\uD800-\uDBFF]$/.test(chunk))).toBe(true);
    expect(chunks.every((chunk) => !/^[\uDC00-\uDFFF]/.test(chunk))).toBe(true);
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

  it("persists a configurable daily server limit", async () => {
    await saveTranslationDailyLimit("guild-translator-test", 75);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO bot_state"), [
      "translation_daily_limit:guild-translator-test", "75",
    ]);
    await expect(saveTranslationDailyLimit("guild-translator-test", 0)).rejects.toThrow("Limita zilnică");
  });

  it("reports the default cap and today's remaining usage", async () => {
    const day = new Date().toISOString().slice(0, 10);
    query.mockImplementation(async (_sql: string, params: unknown[] = []) => {
      if (params[0] === "translation_daily_limit:guild-translator-test") return { rows: [{ value: "12" }] };
      if (params[0] === "translation_daily_usage:guild-translator-test") return { rows: [{ value: `${day}:5` }] };
      return { rows: [] };
    });

    await expect(getTranslationUsage("guild-translator-test")).resolves.toMatchObject({
      dailyLimit: 12,
      usedToday: 5,
      remainingToday: 7,
      limitReached: false,
    });
  });

  it("does not reserve another request after the daily cap is reached", async () => {
    const day = new Date().toISOString().slice(0, 10);
    query.mockImplementation(async (_sql: string, params: unknown[] = []) => {
      if (params[0] === "translation_daily_limit:guild-translator-test") return { rows: [{ value: "2" }] };
      if (params[0] === "translation_daily_usage:guild-translator-test") return { rows: [{ value: `${day}:2` }] };
      return { rows: [] };
    });

    await expect(reserveTranslationUsage("guild-translator-test")).resolves.toBe(false);
    expect(query).not.toHaveBeenCalledWith(expect.stringContaining("RETURNING value"), expect.anything());
  });

  it("atomically reserves a translation request while usage remains", async () => {
    await expect(reserveTranslationUsage("guild-translator-test")).resolves.toBe(true);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("ON CONFLICT(key) DO UPDATE"), expect.arrayContaining([
      "translation_daily_usage:guild-translator-test",
    ]));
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
      content: "Salut",
      allowedMentions: { parse: [] },
    });
    expect(interaction.followUp).not.toHaveBeenCalled();
  });

  it("sends long slash-command translations as public text follow-ups", async () => {
    const translation = "Traducere în română. ".repeat(240);
    create.mockResolvedValueOnce({ choices: [{ message: { content: translation } }] });
    const interaction = {
      options: { getString: vi.fn((name: string) => name === "text" ? "Hello" : "Romanian") },
      deferReply: vi.fn().mockResolvedValue(undefined),
      editReply: vi.fn().mockResolvedValue(undefined),
      followUp: vi.fn().mockResolvedValue(undefined),
      guildId: "guild",
      user: { id: "member" },
    };

    await handleTranslateCommand(interaction as never);

    const chunks = [
      interaction.editReply.mock.calls[0]?.[0],
      ...interaction.followUp.mock.calls.map(([payload]) => payload),
    ];
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((payload) => payload.content.length <= 2000)).toBe(true);
    expect(chunks.map((payload) => payload.content).join("")).toBe(translation.trim());
    expect(chunks.every((payload) => payload.allowedMentions?.parse.length === 0)).toBe(true);
  });

  it("posts a selected Discord message translation publicly from the Applications menu", async () => {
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
    expect(interaction.deferReply).toHaveBeenCalledWith();
    expect(interaction.editReply).toHaveBeenCalledWith({
      content: "Salut",
      allowedMentions: { parse: [] },
    });
    expect(interaction.followUp).not.toHaveBeenCalled();
  });

  it("splits long message-context translations across normal public messages", async () => {
    const translation = "Traducere în română. ".repeat(240);
    create.mockResolvedValueOnce({ choices: [{ message: { content: translation } }] });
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

    const chunks = [
      interaction.editReply.mock.calls[0]?.[0],
      ...interaction.followUp.mock.calls.map(([payload]) => payload),
    ];
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((payload) => payload.content.length <= 2000)).toBe(true);
    expect(chunks.map((payload) => payload.content).join("")).toBe(translation.trim());
    expect(chunks.every((payload) => payload.allowedMentions?.parse.length === 0)).toBe(true);
  });

  it("blocks Discord context-menu translation after the server reaches its daily cap", async () => {
    const day = new Date().toISOString().slice(0, 10);
    query.mockImplementation(async (_sql: string, params: unknown[] = []) => {
      if (params[0] === "translation_daily_limit:guild") return { rows: [{ value: "1" }] };
      if (params[0] === "translation_daily_usage:guild") return { rows: [{ value: `${day}:1` }] };
      return { rows: [] };
    });
    const interaction = {
      targetMessage: { id: "message", content: "Hello" },
      guildId: "guild",
      user: { id: "member" },
      reply: vi.fn().mockResolvedValue(undefined),
      deferReply: vi.fn().mockResolvedValue(undefined),
      editReply: vi.fn().mockResolvedValue(undefined),
    };

    await handleTranslateMessageContext(interaction as never);

    expect(interaction.editReply).toHaveBeenCalledWith(expect.stringContaining("limita zilnică"));
    expect(create).not.toHaveBeenCalled();
  });

  it("lets administrators configure public auto-translation with a command", async () => {
    const configure = {
      guildId: "guild-translation-config",
      memberPermissions: { has: vi.fn(() => true) },
      options: {
        getSubcommand: vi.fn(() => "canal"),
        getChannel: vi.fn(() => ({ id: "channel-translation-config", name: "traduceri", type: 0 })),
      },
      reply: vi.fn().mockResolvedValue(undefined),
    };
    await handleTranslationConfigCommand(configure as never);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO bot_state"), [
      "translation_channel:guild-translation-config", "channel-translation-config",
    ]);
    expect(configure.reply).toHaveBeenCalledWith(expect.stringContaining("activată public"));

    query.mockClear();
    const disable = {
      guildId: "guild-translation-config",
      memberPermissions: { has: vi.fn(() => true) },
      options: { getSubcommand: vi.fn(() => "opreste") },
      reply: vi.fn().mockResolvedValue(undefined),
    };
    await handleTranslationConfigCommand(disable as never);
    expect(query).toHaveBeenCalledWith("DELETE FROM bot_state WHERE key = $1", [
      "translation_channel:guild-translation-config",
    ]);
    expect(disable.reply).toHaveBeenCalledWith(expect.stringContaining("a fost oprită"));
  });

  it("prevents non-administrators from changing automatic translation", async () => {
    const interaction = {
      guildId: "guild-translation-nonadmin",
      memberPermissions: { has: vi.fn(() => false) },
      options: { getSubcommand: vi.fn(() => "opreste") },
      reply: vi.fn().mockResolvedValue(undefined),
    };
    await handleTranslationConfigCommand(interaction as never);
    expect(interaction.reply).toHaveBeenCalledWith(expect.stringContaining("Doar administratorii"));
    expect(query).not.toHaveBeenCalled();
  });

  it("splits long automatic translations into normal messages within Discord's limit", async () => {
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

    const payloads = reply.mock.calls.map(([payload]) => payload);
    expect(payloads.length).toBeGreaterThan(1);
    expect(payloads.every((payload) => payload.content.length <= 2000)).toBe(true);
    expect(payloads.map((payload) => payload.content).join("")).toBe(translation.trim());
    expect(payloads.every((payload) => payload.embeds === undefined && payload.files === undefined)).toBe(true);
    expect(payloads.every((payload) => payload.allowedMentions?.parse.length === 0)).toBe(true);
  });

  it("posts a normal public text reply when the translation fits Discord's limit", async () => {
    const translation = "Traducere în română. ".repeat(70);
    create.mockResolvedValueOnce({ choices: [{ message: { content: translation } }] });
    query.mockResolvedValueOnce({ rows: [{ value: "channel-embed-translation" }] });
    const reply = vi.fn().mockResolvedValue(undefined);
    const message = {
      guildId: "guild-embed-translation",
      channelId: "channel-embed-translation",
      author: { bot: false },
      webhookId: null,
      content: "Please translate this message.",
      reply,
    };

    await translateDiscordMessage(message as never);

    expect(reply).toHaveBeenCalledOnce();
    const payload = reply.mock.calls[0]?.[0];
    expect(payload?.content).toBe(translation.trim());
    expect(payload?.embeds).toBeUndefined();
    expect(payload?.files).toBeUndefined();
  });

  it("routes Discord message-create events to the configured channel only", async () => {
    const guildId = "guild-message-event-translation";
    const channelId = "channel-message-event-translation";
    query.mockResolvedValueOnce({ rows: [{ value: channelId }] });
    create.mockResolvedValueOnce({ choices: [{ message: { content: "Salut din răspunsul automat." } }] });

    const events = new EventEmitter();
    registerTranslationMessageHandler(events as never);

    const configuredReply = vi.fn().mockResolvedValue(undefined);
    const wrongChannelReply = vi.fn().mockResolvedValue(undefined);
    const botReply = vi.fn().mockResolvedValue(undefined);
    const makeMessage = (id: string, messageChannelId: string, isBot: boolean, reply: ReturnType<typeof vi.fn>) => ({
      id,
      guildId,
      channelId: messageChannelId,
      author: { bot: isBot },
      webhookId: null,
      content: "Please translate this message.",
      reply,
    });

    events.emit(Events.MessageCreate, makeMessage("configured", channelId, false, configuredReply));
    events.emit(Events.MessageCreate, makeMessage("other", "different-channel", false, wrongChannelReply));
    events.emit(Events.MessageCreate, makeMessage("bot", channelId, true, botReply));

    await vi.waitFor(() => expect(configuredReply).toHaveBeenCalledOnce());

    expect(configuredReply).toHaveBeenCalledWith({
      content: "Salut din răspunsul automat.",
      allowedMentions: { parse: [] },
    });
    expect(wrongChannelReply).not.toHaveBeenCalled();
    expect(botReply).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledOnce();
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
