import { describe, expect, it } from "vitest";
import { isVoiceAiConfigured, resolveVoiceAiOpenAiConfig } from "./voice-ai-openai";

describe("OpenAI configuration for voice AI", () => {
  it("prefers the configured Replit integration", () => {
    expect(resolveVoiceAiOpenAiConfig({
      AI_INTEGRATIONS_OPENAI_API_KEY: "integration-test",
      AI_INTEGRATIONS_OPENAI_BASE_URL: "https://example.test/v1",
      OPENAI_API_KEY: "direct-test",
    })).toEqual({ apiKey: "integration-test", baseURL: "https://example.test/v1" });
  });
  it("uses a direct OpenAI key only when the integration is unavailable", () => {
    expect(resolveVoiceAiOpenAiConfig({ OPENAI_API_KEY: "direct-test" })).toEqual({ apiKey: "direct-test" });
    expect(isVoiceAiConfigured({})).toBe(false);
  });
});
