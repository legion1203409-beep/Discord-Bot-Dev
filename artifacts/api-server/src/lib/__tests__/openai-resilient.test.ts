import { describe, expect, it } from "vitest";
import { FALLBACK_CHAT_MODEL, openAICredentials, resilientOpenAI } from "../openai-resilient";

const fail = (status: number, message: string) => Object.assign(new Error(message), { status });

describe("the Oracle's OpenAI client", () => {
  it("prefers the owner's own key, then the Replit integration", () => {
    expect(openAICredentials({ OPENAI_API_KEY: "own", AI_INTEGRATIONS_OPENAI_API_KEY: "rep", AI_INTEGRATIONS_OPENAI_BASE_URL: "https://x" }).map((c) => c.label))
      .toEqual(["OPENAI_API_KEY", "Replit AI integration"]);
    expect(resilientOpenAI({})).toBeNull();
  });

  it("tries the translator's model when a model is refused, and the integration when the own key has no credit", async () => {
    const calls: string[] = [];
    const client = resilientOpenAI(
      { OPENAI_API_KEY: "own", AI_INTEGRATIONS_OPENAI_API_KEY: "rep", AI_INTEGRATIONS_OPENAI_BASE_URL: "https://x" },
      (c) => ({ chat: { completions: { create: async (p: { model: string }) => {
        calls.push(`${c.label}:${p.model}`);
        if (c.label === "OPENAI_API_KEY") throw fail(429, "insufficient_quota");
        if (p.model !== FALLBACK_CHAT_MODEL) throw fail(400, "The model `gpt-5-mini` is not supported");
        return { choices: [{ message: { content: "ok" } }] };
      } } } }) as never,
    )!;
    const result = await client.chat.completions.create({ model: "gpt-5-mini", messages: [] });
    expect(result.choices[0]!.message.content).toBe("ok");
    expect(calls).toEqual(["OPENAI_API_KEY:gpt-5-mini", "Replit AI integration:gpt-5-mini", `Replit AI integration:${FALLBACK_CHAT_MODEL}`]);
  });
});
