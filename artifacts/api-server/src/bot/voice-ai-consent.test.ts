import { describe, expect, it, vi } from "vitest";
import type { Client, Guild } from "discord.js";
import { DEFAULT_VOICE_SETTINGS } from "./voice-ai-core";
import { createVoiceAi } from "./voice-ai";
import type { VoiceAiStore } from "./voice-ai-store";
import type { VoiceAi } from "./voice-ai-openai";
import type { VoiceLink } from "./voice-ai-link";

const guildId = "123456789012345678", userId = "223456789012345678";

function makeHarness(transcribe: VoiceAi["transcribe"]) {
  const settings = { ...DEFAULT_VOICE_SETTINGS, enabled: true, keepTranscripts: true, summaryChannelId: "323456789012345678" };
  const store = {
    loadSettings: vi.fn(async () => settings), saveSettings: vi.fn(async () => settings),
    createSession: vi.fn(async () => 1), setSessionState: vi.fn(async () => undefined),
    addConsent: vi.fn(async () => undefined), addTranscript: vi.fn(async () => undefined),
    deleteUserTranscript: vi.fn(async () => 1),
  } as unknown as VoiceAiStore;
  const ai = { available: () => true, transcribe, answer: vi.fn(), answerWithAudio: vi.fn(), summarize: vi.fn() } as unknown as VoiceAi;
  const message = { edit: vi.fn(async function (this: unknown) { return this; }) };
  const channel = {
    id: "423456789012345678", isVoiceBased: () => true, isTextBased: () => true, isDMBased: () => false,
    permissionsFor: (target: { id?: string } | unknown) => ({ has: () => (target as { id?: string })?.id !== guildId }),
    send: vi.fn(async () => message),
  };
  const guild = {
    id: guildId, name: "Test", ownerId: "523456789012345678", roles: { everyone: { id: guildId } },
    channels: { fetch: vi.fn(async () => channel) },
    members: { me: { nickname: null, user: { username: "Bot" }, setNickname: vi.fn(async () => undefined) } },
    voiceAdapterCreator: {},
  } as unknown as Guild;
  const link: VoiceLink = { onSegment: vi.fn(), onLost: vi.fn(), play: vi.fn(async () => undefined), isSpeaking: () => false, activeSpeakers: () => 0, destroy: vi.fn() };
  const service = createVoiceAi({ store, ai, connect: vi.fn(async () => link), now: () => new Date("2026-12-12T12:00:00Z") });
  service.attach({ guilds: { cache: { get: () => guild } } } as unknown as Client);
  return { service, store, guild };
}

function spokenPcm() {
  const pcm = Buffer.alloc(48_000 * 4);
  for (let i = 0; i < pcm.length; i += 2) pcm.writeInt16LE(1200, i);
  return pcm;
}

describe("voice consent withdrawal", () => {
  it("removes already saved lines when a member withdraws consent", async () => {
    const transcribe = vi.fn(async () => ({ text: "Salut tuturor", confidence: 0.9 }));
    const { service, store, guild } = makeHarness(transcribe);
    await service.join(guild, userId, "423456789012345678");
    await service.consent(guildId, userId, "Membru", true);
    await service.start(guildId);
    await service.handleSegment(guildId, userId, spokenPcm());
    expect(service.status(guildId)?.lines).toBe(1);
    expect(store.addTranscript).toHaveBeenCalledOnce();

    await service.consent(guildId, userId, "Membru", false);
    expect(service.status(guildId)?.lines).toBe(0);
    expect(store.deleteUserTranscript).toHaveBeenCalledWith(1, userId);
  });

  it("does not store a transcription that finishes after consent is withdrawn", async () => {
    let resolveTranscription!: (value: { text: string; confidence: number | null }) => void;
    const transcribe = vi.fn(() => new Promise<{ text: string; confidence: number | null }>((resolve) => { resolveTranscription = resolve; }));
    const { service, store, guild } = makeHarness(transcribe);
    await service.join(guild, userId, "423456789012345678");
    await service.consent(guildId, userId, "Membru", true);
    await service.start(guildId);
    const work = service.handleSegment(guildId, userId, spokenPcm());
    for (let i = 0; i < 10 && !resolveTranscription; i += 1) await Promise.resolve();
    await service.consent(guildId, userId, "Membru", false);
    resolveTranscription({ text: "Nu trebuie să fie păstrat", confidence: 0.9 });
    await work;
    expect(store.addTranscript).not.toHaveBeenCalled();
    expect(service.status(guildId)?.lines).toBe(0);
  });
});
