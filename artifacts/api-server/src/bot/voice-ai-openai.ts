/**
 * AI Voice Assistant — Replit OpenAI Integration, cu OPENAI_API_KEY ca fallback.
 * Răspunsurile rostite sunt generate dintr-un singur apel gpt-audio (text + audio).
 */
import OpenAI, { toFile } from "openai";
import { confidenceFromLogprobs } from "./voice-ai-audio";
import type { ChatMessage, TtsVoice, VoiceLanguage } from "./voice-ai-core";

export type OpenAiVoiceConfig = { apiKey: string; baseURL?: string };
export function resolveVoiceAiOpenAiConfig(env: NodeJS.ProcessEnv = process.env): OpenAiVoiceConfig | null {
  const integrationKey = env.AI_INTEGRATIONS_OPENAI_API_KEY?.trim();
  const integrationUrl = env.AI_INTEGRATIONS_OPENAI_BASE_URL?.trim();
  if (integrationKey && integrationUrl) return { apiKey: integrationKey, baseURL: integrationUrl };
  const directKey = env.OPENAI_API_KEY?.trim();
  return directKey ? { apiKey: directKey } : null;
}
export const isVoiceAiConfigured = (env: NodeJS.ProcessEnv = process.env) => Boolean(resolveVoiceAiOpenAiConfig(env));

export interface VoiceAi {
  available(): boolean;
  transcribe(wav: Buffer, language: VoiceLanguage): Promise<{ text: string; confidence: number | null }>;
  answer(messages: ChatMessage[]): Promise<string>;
  answerWithAudio(messages: ChatMessage[], voice: TtsVoice, format: "opus" | "mp3"): Promise<{ text: string; audio: Buffer }>;
  summarize(messages: ChatMessage[]): Promise<string>;
}
export class VoiceAiUnavailable extends Error {}

const TRANSCRIBE_MODEL = process.env.VOICE_AI_TRANSCRIBE_MODEL?.trim() || "gpt-4o-mini-transcribe";
const CHAT_MODEL = process.env.VOICE_AI_MODEL?.trim() || process.env.ORACLE_AI_MODEL?.trim() || "gpt-5.4-mini";
const SPEECH_MODEL = process.env.VOICE_AI_SPEECH_MODEL?.trim() || "gpt-audio";

function withTimeout<T>(work: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label}: timeout după ${Math.round(ms / 1000)} s`)), ms);
    work.then((value) => { clearTimeout(timer); resolve(value); }, (error) => { clearTimeout(timer); reject(error); });
  });
}

export function createOpenAiVoice(): VoiceAi {
  let client: OpenAI | null = null;
  const get = () => {
    const config = resolveVoiceAiOpenAiConfig();
    if (!config) throw new VoiceAiUnavailable("Configurează integrarea OpenAI Replit sau OPENAI_API_KEY.");
    client ??= new OpenAI({ ...config, maxRetries: 1, timeout: 45_000 });
    return client;
  };
  const chat = async (messages: ChatMessage[], maxTokens: number, json = false) => {
    const response = await withTimeout(get().chat.completions.create({
      model: CHAT_MODEL, messages, max_completion_tokens: maxTokens,
      ...(json ? { response_format: { type: "json_object" as const } } : {}),
    }), 45_000, "AI");
    return response.choices[0]?.message?.content?.trim() ?? "";
  };
  return {
    available: () => isVoiceAiConfigured(),
    async transcribe(wav, language) {
      const file = await toFile(wav, "segment.wav", { type: "audio/wav" });
      const result = await withTimeout(get().audio.transcriptions.create({
        file, model: TRANSCRIBE_MODEL, response_format: "json", include: ["logprobs"],
        ...(language === "auto" ? {} : { language }),
      } as never), 20_000, "Transcriere") as { text?: string; logprobs?: Array<{ logprob: number }> };
      return { text: (result.text ?? "").trim(), confidence: confidenceFromLogprobs(result.logprobs) };
    },
    answer: (messages) => chat(messages, 1200),
    async answerWithAudio(messages, voice, format) {
      const response = await withTimeout(get().chat.completions.create({
        model: SPEECH_MODEL,
        modalities: ["text", "audio"],
        audio: { voice, format },
        messages: [
          { role: "system", content: "Return one concise spoken answer in Romanian. Keep the generated text and audio consistent. Do not add markdown, lists, emoji, or links." },
          ...messages,
        ],
        max_completion_tokens: 600,
      } as never), 45_000, "Răspuns vocal");
      const message = response.choices[0]?.message as unknown as { content?: string | null; audio?: { data?: string; transcript?: string } } | undefined;
      const text = (message?.content?.trim() || message?.audio?.transcript?.trim() || "").trim();
      const encodedAudio = message?.audio?.data;
      if (!text || !encodedAudio) throw new Error("Modelul vocal nu a returnat răspuns text și audio.");
      return { text, audio: Buffer.from(encodedAudio, "base64") };
    },
    summarize: (messages) => chat(messages, 4000, true),
  };
}
