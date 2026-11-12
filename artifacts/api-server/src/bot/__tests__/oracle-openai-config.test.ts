import { describe, expect, it } from "vitest";
import { resolveOracleOpenAIConfig } from "../oracle-chat";

describe("resolveOracleOpenAIConfig", () => {
  it("uses the configured Replit OpenAI integration", () => {
    expect(resolveOracleOpenAIConfig({
      AI_INTEGRATIONS_OPENAI_API_KEY: "integration-key",
      AI_INTEGRATIONS_OPENAI_BASE_URL: "https://openai.integration.test/v1",
    })).toEqual({
      apiKey: "integration-key",
      baseURL: "https://openai.integration.test/v1",
    });
  });

  it("prefers a complete integration configuration over a direct key", () => {
    expect(resolveOracleOpenAIConfig({
      AI_INTEGRATIONS_OPENAI_API_KEY: "integration-key",
      AI_INTEGRATIONS_OPENAI_BASE_URL: "https://openai.integration.test/v1",
      OPENAI_API_KEY: "direct-key",
    })).toEqual({
      apiKey: "integration-key",
      baseURL: "https://openai.integration.test/v1",
    });
  });

  it("falls back to a direct OpenAI key when the integration is incomplete", () => {
    expect(resolveOracleOpenAIConfig({
      AI_INTEGRATIONS_OPENAI_API_KEY: "integration-key",
      OPENAI_API_KEY: "direct-key",
    })).toEqual({ apiKey: "direct-key" });
  });

  it("stays disabled when neither configuration is usable", () => {
    expect(resolveOracleOpenAIConfig({
      AI_INTEGRATIONS_OPENAI_API_KEY: "integration-key",
    })).toBeNull();
  });
});
