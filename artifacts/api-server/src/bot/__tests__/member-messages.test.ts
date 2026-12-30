import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { Events, type Client, type GuildMember } from "discord.js";

const mocks = vi.hoisted(() => ({
  constructor: vi.fn(),
  create: vi.fn(),
  getGameplayConfig: vi.fn(),
}));

vi.mock("openai", () => ({
  default: class OpenAIMock {
    chat = { completions: { create: mocks.create } };

    constructor(options: unknown) {
      mocks.constructor(options);
    }
  },
}));

vi.mock("../gameplay-store", () => ({
  getGameplayConfig: mocks.getGameplayConfig,
}));

import {
  buildMemberMessagePrompt,
  registerMemberLeaveHandler,
  registerMemberWelcomeHandler,
  resolveMemberMessageOpenAIConfig,
  sendAiMemberMessage,
} from "../member-messages";

const originalEnv = {
  integrationKey: process.env.AI_INTEGRATIONS_OPENAI_API_KEY,
  integrationBaseUrl: process.env.AI_INTEGRATIONS_OPENAI_BASE_URL,
  directKey: process.env.OPENAI_API_KEY,
};

const configuredMemberMessages = {
  welcomeEnabled: true,
  leaveEnabled: true,
  channelId: "44444444444444444",
  style: "medieval" as const,
  customStyle: "",
};

function createMember() {
  const send = vi.fn().mockResolvedValue({});
  const channel = { isTextBased: () => true, send };
  const fetch = vi.fn().mockResolvedValue(channel);
  const member = {
    id: "55555555555555555",
    user: { bot: false },
    guild: { id: "11111111111111111", channels: { fetch } },
  } as unknown as GuildMember;
  return { member, send, fetch };
}

it("setările mesajelor se încarcă la fiecare pornire și la fiecare server nou", () => {
  // Botul are două porniri (cu și fără jocul vechi); lipsa din cea folosită live oprea mesajele după fiecare publicare.
  const source = readFileSync(new URL("../index.ts", import.meta.url), "utf8");
  expect(source.match(/await initGameplayConfig\(/g)).toHaveLength(source.match(/await initChannelConfig\(/g)!.length);
});

describe("AI-generated member messages", () => {
  beforeEach(() => {
    process.env.AI_INTEGRATIONS_OPENAI_API_KEY = "integration-test-key";
    process.env.AI_INTEGRATIONS_OPENAI_BASE_URL = "https://openai.integration.test/v1";
    delete process.env.OPENAI_API_KEY;
    mocks.constructor.mockClear();
    mocks.create.mockReset().mockResolvedValue({
      choices: [{ message: { content: "Bine ai venit, călător! @everyone" } }],
    });
    mocks.getGameplayConfig.mockReset().mockReturnValue({
      memberMessages: { ...configuredMemberMessages },
    });
  });

  afterEach(() => {
    if (originalEnv.integrationKey === undefined) {
      delete process.env.AI_INTEGRATIONS_OPENAI_API_KEY;
    } else {
      process.env.AI_INTEGRATIONS_OPENAI_API_KEY = originalEnv.integrationKey;
    }
    if (originalEnv.integrationBaseUrl === undefined) {
      delete process.env.AI_INTEGRATIONS_OPENAI_BASE_URL;
    } else {
      process.env.AI_INTEGRATIONS_OPENAI_BASE_URL = originalEnv.integrationBaseUrl;
    }
    if (originalEnv.directKey === undefined) {
      delete process.env.OPENAI_API_KEY;
    } else {
      process.env.OPENAI_API_KEY = originalEnv.directKey;
    }
  });

  it("prefers the configured Replit OpenAI integration", () => {
    expect(resolveMemberMessageOpenAIConfig({
      AI_INTEGRATIONS_OPENAI_API_KEY: "integration-key",
      AI_INTEGRATIONS_OPENAI_BASE_URL: "https://openai.integration.test/v1",
      OPENAI_API_KEY: "direct-key",
    })).toEqual({
      apiKey: "integration-key",
      baseURL: "https://openai.integration.test/v1",
    });
  });

  it("keeps supporting a direct OpenAI key when the integration is unavailable", () => {
    expect(resolveMemberMessageOpenAIConfig({
      AI_INTEGRATIONS_OPENAI_API_KEY: "integration-key",
      OPENAI_API_KEY: "direct-key",
    })).toEqual({ apiKey: "direct-key" });
  });

  it("reports no usable OpenAI configuration when all credentials are missing", () => {
    expect(resolveMemberMessageOpenAIConfig({})).toBeNull();
  });

  it("generates a fresh welcome in the selected style and adds a safe Discord mention", async () => {
    const { member, send, fetch } = createMember();

    await expect(sendAiMemberMessage(member, "welcome")).resolves.toBe(true);

    expect(fetch).toHaveBeenCalledWith(configuredMemberMessages.channelId);
    expect(mocks.constructor).toHaveBeenCalledWith({
      apiKey: "integration-test-key",
      baseURL: "https://openai.integration.test/v1",
    });
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({
        messages: [{ role: "system", content: expect.stringContaining("ton medieval") }],
      }),
      expect.objectContaining({ timeout: 15_000, maxRetries: 1 }),
    );
    expect(send).toHaveBeenCalledWith({
      content: "<@55555555555555555> Bine ai venit, călător!",
      allowedMentions: { parse: [], users: ["55555555555555555"] },
    });
  });

  it("sends a public welcome when AI generation fails", async () => {
    const { member, send } = createMember();
    mocks.create.mockRejectedValueOnce(new Error("AI integration unavailable"));

    await expect(sendAiMemberMessage(member, "welcome")).resolves.toBe(true);

    expect(send).toHaveBeenCalledWith({
      content: "<@55555555555555555> Bine ai venit în Regat, călătorule! Ne bucurăm că ai ajuns.",
      allowedMentions: { parse: [], users: ["55555555555555555"] },
    });
  });

  it("sends the fallback when a human join event reaches the Discord client handler", async () => {
    const client = new EventEmitter();
    registerMemberWelcomeHandler(client as unknown as Pick<Client, "on">);
    const { member, send, fetch } = createMember();
    mocks.create.mockRejectedValueOnce(new Error("AI integration unavailable"));

    client.emit(Events.GuildMemberAdd, member);

    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(fetch).toHaveBeenCalledWith(configuredMemberMessages.channelId);
    expect(send).toHaveBeenCalledWith({
      content: "<@55555555555555555> Bine ai venit în Regat, călătorule! Ne bucurăm că ai ajuns.",
      allowedMentions: { parse: [], users: ["55555555555555555"] },
    });

    const botMember = { ...member, user: { bot: true } } as GuildMember;
    client.emit(Events.GuildMemberAdd, botMember);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("does not call AI or send a welcome when the join handler is disabled", async () => {
    const client = new EventEmitter();
    registerMemberWelcomeHandler(client as unknown as Pick<Client, "on">);
    const { member, send, fetch } = createMember();
    mocks.getGameplayConfig.mockReturnValue({
      memberMessages: { ...configuredMemberMessages, welcomeEnabled: false },
    });

    client.emit(Events.GuildMemberAdd, member);
    await new Promise<void>((resolve) => setImmediate(resolve));

    expect(mocks.create).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("la ieșire pleacă textul gata scris, chiar dacă AI-ul pică sau nu mai răspunde deloc", async () => {
    const { member, send } = createMember();
    mocks.create.mockRejectedValueOnce(new Error("AI integration unavailable"));
    await expect(sendAiMemberMessage(member, "leave")).resolves.toBe(true);
    expect(send.mock.calls[0]![0].content).toContain("Drum bun, călătorule!");

    mocks.create.mockReturnValueOnce(new Promise(() => undefined));
    await expect(sendAiMemberMessage(member, "leave", 20)).resolves.toBe(true);
    expect(send.mock.calls[1]![0].content).toContain("Drum bun, călătorule!");
  });

  it("sends a generated farewell when a human departure event reaches the Discord client handler", async () => {
    const client = new EventEmitter();
    registerMemberLeaveHandler(client as unknown as Pick<Client, "on">);
    const { member, send, fetch } = createMember();
    mocks.create.mockResolvedValueOnce({
      choices: [{ message: { content: "Drum bun și mult succes!" } }],
    });

    client.emit(Events.GuildMemberRemove, member);

    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(fetch).toHaveBeenCalledWith(configuredMemberMessages.channelId);
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({
        messages: [{ role: "system", content: expect.stringContaining("a părăsit serverul") }],
      }),
      expect.objectContaining({ timeout: 15_000, maxRetries: 1 }),
    );
    expect(send).toHaveBeenCalledWith({
      content: "<@55555555555555555> Drum bun și mult succes!",
      allowedMentions: { parse: [], users: ["55555555555555555"] },
    });

    const botMember = { ...member, user: { bot: true } } as GuildMember;
    client.emit(Events.GuildMemberRemove, botMember);
    await Promise.resolve();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("trimite un rămas-bun gata scris când AI-ul pică la evenimentul de ieșire", async () => {
    const client = new EventEmitter();
    registerMemberLeaveHandler(client as unknown as Pick<Client, "on">);
    const { member, send } = createMember();
    mocks.create.mockRejectedValueOnce(new Error("AI integration unavailable"));

    client.emit(Events.GuildMemberRemove, member);

    await vi.waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  });

  it("sends a public welcome when no AI credentials are configured", async () => {
    delete process.env.AI_INTEGRATIONS_OPENAI_API_KEY;
    delete process.env.AI_INTEGRATIONS_OPENAI_BASE_URL;
    delete process.env.OPENAI_API_KEY;
    const { member, send } = createMember();

    await expect(sendAiMemberMessage(member, "welcome")).resolves.toBe(true);

    expect(mocks.create).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith({
      content: "<@55555555555555555> Bine ai venit în Regat, călătorule! Ne bucurăm că ai ajuns.",
      allowedMentions: { parse: [], users: ["55555555555555555"] },
    });
  });

  it("uses a separate farewell prompt for member departures", () => {
    expect(buildMemberMessagePrompt("leave", "normal", "")).toContain("a părăsit serverul");
    expect(buildMemberMessagePrompt("welcome", "custom", "ton de basm")).toContain("ton de basm");
  });

  it("adds Halloween and Christmas themes to both welcome and departure messages in season", () => {
    const halloween = new Date("2026-10-31T12:00:00Z");
    const christmas = new Date("2026-12-24T12:00:00Z");

    for (const event of ["welcome", "leave"] as const) {
      expect(buildMemberMessagePrompt(event, "normal", "", halloween)).toContain("atmosferă veselă de Halloween");
      expect(buildMemberMessagePrompt(event, "normal", "", christmas)).toContain("atmosferă caldă de sărbătoare");
    }
  });

  it("keeps the configured style outside Halloween and Christmas season", () => {
    const prompt = buildMemberMessagePrompt("welcome", "fantasy", "", new Date("2026-03-15T12:00:00Z"));
    expect(prompt).toContain("ton de poveste fantasy");
    expect(prompt).not.toContain("Halloween");
    expect(prompt).not.toContain("Crăciun");
  });

  it("does not call AI or fetch a channel for a disabled event", async () => {
    const { member, fetch } = createMember();
    mocks.getGameplayConfig.mockReturnValue({
      memberMessages: { ...configuredMemberMessages, welcomeEnabled: false },
    });

    await expect(sendAiMemberMessage(member, "welcome")).resolves.toBe(false);
    expect(fetch).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });
});