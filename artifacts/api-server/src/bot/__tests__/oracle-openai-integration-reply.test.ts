import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const openAIMocks = vi.hoisted(() => ({
  constructor: vi.fn(),
  createCompletion: vi.fn(),
}));

vi.mock("openai", () => ({
  default: class MockOpenAI {
    chat = { completions: { create: openAIMocks.createCompletion } };

    constructor(options: unknown) {
      openAIMocks.constructor(options);
    }
  },
}));

vi.mock("../db", () => ({
  getPlayerById: vi.fn().mockResolvedValue(null),
  loadOracleCouncil: vi.fn().mockResolvedValue(null),
  recordOracleInteraction: vi.fn(),
}));

vi.mock("../oracle", () => ({
  getCurrentMood: vi.fn(() => "calm"),
  isOracleEnabled: vi.fn(() => true),
}));

const originalEnv = {
  integrationKey: process.env.AI_INTEGRATIONS_OPENAI_API_KEY,
  integrationBaseUrl: process.env.AI_INTEGRATIONS_OPENAI_BASE_URL,
  directKey: process.env.OPENAI_API_KEY,
};

describe("Oracle replies through the configured OpenAI integration", () => {
  beforeEach(() => {
    vi.resetModules();
    process.env.AI_INTEGRATIONS_OPENAI_API_KEY = "integration-test-key";
    process.env.AI_INTEGRATIONS_OPENAI_BASE_URL = "https://openai.integration.test/v1";
    delete process.env.OPENAI_API_KEY;
    openAIMocks.constructor.mockClear();
    openAIMocks.createCompletion.mockReset().mockResolvedValue({
      choices: [{ message: { content: "Răspuns simulat al Oracolului." } }],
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

  it("generates an Oracle reply without OPENAI_API_KEY and makes only a mocked request", async () => {
    const { answerHelpQuestion } = await import("../oracle-chat");

    const reply = await answerHelpQuestion("Cum găsesc drumul prin Regat?", "user-1", "guild-1");

    expect(reply).toBe("Răspuns simulat al Oracolului.");
    expect(openAIMocks.constructor).toHaveBeenCalledWith({
      apiKey: "integration-test-key",
      baseURL: "https://openai.integration.test/v1",
    });
    expect(openAIMocks.createCompletion).toHaveBeenCalledWith(
      expect.objectContaining({
        model: expect.any(String),
        messages: expect.arrayContaining([
          expect.objectContaining({ role: "user", content: expect.stringContaining("Cum găsesc drumul prin Regat?") }),
        ]),
      }),
      expect.objectContaining({ timeout: expect.any(Number), maxRetries: 1 }),
    );
  });
});
