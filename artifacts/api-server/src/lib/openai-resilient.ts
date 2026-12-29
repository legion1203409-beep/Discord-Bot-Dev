/**
 * One OpenAI client for the Oracle's chat features that keeps working when one
 * path fails: the owner's own key first (OPENAI_API_KEY), then the Replit
 * integration; and when a model is refused, the model the translator uses.
 * Every failure is logged with its real reason, so it shows in the logs.
 */
import OpenAI from "openai";
import { logger } from "./logger";
import { effortFor, type Effort } from "./openai-effort";

/** The model the translator already uses through the Replit integration. */
export const FALLBACK_CHAT_MODEL = "gpt-5.4-mini";

type Credentials = { apiKey: string; baseURL?: string; label: string };

export function openAICredentials(env: {
  OPENAI_API_KEY?: string;
  AI_INTEGRATIONS_OPENAI_API_KEY?: string;
  AI_INTEGRATIONS_OPENAI_BASE_URL?: string;
} = process.env): Credentials[] {
  const list: Credentials[] = [];
  const own = env.OPENAI_API_KEY?.trim();
  if (own) list.push({ apiKey: own, label: "OPENAI_API_KEY" });
  const integrationKey = env.AI_INTEGRATIONS_OPENAI_API_KEY?.trim();
  const integrationUrl = env.AI_INTEGRATIONS_OPENAI_BASE_URL?.trim();
  if (integrationKey && integrationUrl) list.push({ apiKey: integrationKey, baseURL: integrationUrl, label: "Replit AI integration" });
  return list;
}

function status(error: unknown): number | undefined {
  return typeof (error as { status?: unknown })?.status === "number" ? (error as { status: number }).status : undefined;
}

/** A refused model: try another model on the same credentials. */
export function isModelError(error: unknown): boolean {
  const code = status(error);
  const text = `${(error as { code?: unknown })?.code ?? ""} ${(error as Error)?.message ?? ""}`.toLowerCase();
  return (code === 400 || code === 404) && text.includes("model");
}

type Create = OpenAI["chat"]["completions"]["create"];

/** Null when no credentials exist at all. Same shape as the SDK for `chat.completions.create`. */
export function resilientOpenAI(env = process.env, makeClient = (c: Credentials) => new OpenAI({ apiKey: c.apiKey, baseURL: c.baseURL })): OpenAI | null {
  const credentials = openAICredentials(env);
  if (!credentials.length) return null;
  const clients = credentials.map((c) => ({ label: c.label, client: makeClient(c) }));
  const create = (async (given: Parameters<Create>[0], options?: Parameters<Create>[1]) => {
    const { reasoning_effort: wanted, ...params } = given;
    let lastError: unknown;
    for (const { label, client } of clients) {
      const models = [params.model, ...(params.model === FALLBACK_CHAT_MODEL ? [] : [FALLBACK_CHAT_MODEL])];
      for (const model of models) {
        try {
          return await client.chat.completions.create({ ...params, model, ...(wanted ? effortFor(model, wanted as Effort) : {}) } as never, options);
        } catch (error) {
          lastError = error;
          logger.warn({ via: label, model, status: status(error), err: (error as Error)?.message }, "OpenAI call failed");
          if (!isModelError(error)) break;
        }
      }
    }
    throw lastError;
  }) as unknown as Create;
  return { chat: { completions: { create } } } as unknown as OpenAI;
}
