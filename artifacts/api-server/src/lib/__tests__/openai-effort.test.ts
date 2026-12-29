import { describe, expect, it, vi } from "vitest";
import { resilientOpenAI } from "../openai-resilient";
import { effortFor, lowestEffort } from "../openai-effort";

describe("cât gândește modelul", () => {
  it("trimite doar valori pe care modelul le știe", () => {
    expect(lowestEffort("gpt-5.4-mini")).toEqual({ reasoning_effort: "none" });
    expect(lowestEffort("gpt-5.4-mini-2026-03-17")).toEqual({ reasoning_effort: "none" });
    expect(lowestEffort("gpt-5-mini")).toEqual({ reasoning_effort: "minimal" });
    expect(lowestEffort("gpt-4o-mini")).toEqual({});
    expect(effortFor("gpt-5.4-mini", "high")).toEqual({ reasoning_effort: "high" });
  });
  it("Oracolul nu mai trimite o valoare refuzată", async () => {
    const create = vi.fn(async () => ({ choices: [] }));
    const client = resilientOpenAI({ OPENAI_API_KEY: "x" } as never, () => ({ chat: { completions: { create } } }) as never)!;
    await client.chat.completions.create({ model: "gpt-5.4-mini", reasoning_effort: "minimal", messages: [] });
    expect(create).toHaveBeenCalledWith({ model: "gpt-5.4-mini", reasoning_effort: "none", messages: [] }, undefined);
  });
});
