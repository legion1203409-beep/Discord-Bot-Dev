/**
 * AI Voice Assistant — legătura cu OpenAI, prin aceeași cheie ca restul botului
 * (OPENAI_API_KEY). Audio trimis: doar segmentele scurte ale membrilor care și-au
 * dat acordul; nimic nu se păstrează pe disc. Fiecare apel are o limită de timp.
 */
import OpenAI, { toFile } from "openai";
import { confidenceFromLogprobs } from "./voice-ai-audio";
import type { ChatMessage, TtsVoice, VoiceLanguage } from "./voice-ai-core";

export interface VoiceAi {
  available(): boolean;
  transcribe(wav: Buffer, language: VoiceLanguage): Promise<{ text: string; confidence: number | null }>;
  answer(messages: ChatMessage[]): Promise<string>;
  /** `opus` = Ogg/Opus pentru Discord; `mp3` pentru butonul de test din site. */
  speak(text: string, voice: TtsVoice, format: "opus" | "mp3"): Promise<Buffer>;
  summarize(messages: ChatMessage[]): Promise<string>;
}

export class VoiceAiUnavailable extends Error {}

const TRANSCRIBE_MODEL = process.env.VOICE_AI_TRANSCRIBE_MODEL?.trim() || "gpt-4o-mini-transcribe";
const TTS_MODEL = process.env.VOICE_AI_TTS_MODEL?.trim() || "gpt-4o-mini-tts";
const CHAT_MODEL = process.env.VOICE_AI_MODEL?.trim() || process.env.ORACLE_AI_MODEL?.trim() || "gpt-5-mini";

function withTimeout<T>(work: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label}: timeout după ${Math.round(ms / 1000)} s`)), ms);
    work.then((value) => { clearTimeout(timer); resolve(value); }, (error) => { clearTimeout(timer); reject(error); });
  });
}

export function createOpenAiVoice(): VoiceAi {
  let client: OpenAI | null = null;
  const get = () => {
    if (!process.env.OPENAI_API_KEY) throw new VoiceAiUnavailable("OPENAI_API_KEY nu este setată.");
    client ??= new OpenAI({ apiKey: process.env.OPENAI_API_KEY, maxRetries: 1 });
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
    available: () => Boolean(process.env.OPENAI_API_KEY),
    async transcribe(wav, language) {
      const file = await toFile(wav, "segment.wav", { type: "audio/wav" });
      const result = await withTimeout(get().audio.transcriptions.create({
        file, model: TRANSCRIBE_MODEL, response_format: "json", include: ["logprobs"],
        ...(language === "auto" ? {} : { language }),
      } as never), 20_000, "Transcriere") as { text?: string; logprobs?: Array<{ logprob: number }> };
      return { text: (result.text ?? "").trim(), confidence: confidenceFromLogprobs(result.logprobs) };
    },
    answer: (messages) => chat(messages, 1200),
    async speak(text, voice, format) {
      const response = await withTimeout(get().audio.speech.create({
        model: TTS_MODEL, voice, input: text, response_format: format,
        instructions: "Vorbește calm și cald, ca un oracol dintr-un regat medieval. Ritm natural, fără grabă.",
      } as never), 30_000, "Voce");
      return Buffer.from(await response.arrayBuffer());
    },
    summarize: (messages) => chat(messages, 4000, true),
  };
}
