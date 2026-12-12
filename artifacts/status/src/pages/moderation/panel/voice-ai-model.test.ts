import { describe, expect, it } from "vitest";
import { minutesBetween, newKnowledge, voiceProblem, type VoiceSettings } from "./voice-ai-model";

const base: VoiceSettings = {
  enabled: true, voiceChannelIds: [], statusChannelId: "", transcriptChannelId: "", summaryChannelId: "300000000000000011",
  language: "ro", voiceReplies: true, transcription: true, liveTranscript: false, keepTranscripts: false, conflictDetection: false,
  noiseDetection: false, maxSessionMinutes: 60, retentionDays: 14, authorizedRoleIds: [], customPrompt: "", voice: "onyx", wakeWords: ["oracole"], knowledge: [],
};

describe("AI Voice Assistant în site", () => {
  it("spune ce lipsește înainte de salvare", () => {
    expect(voiceProblem(base)).toBeNull();
    expect(voiceProblem({ ...base, summaryChannelId: "" })).toContain("rezumate");
    expect(voiceProblem({ ...base, liveTranscript: true })).toContain("transcrieri");
    expect(voiceProblem({ ...base, wakeWords: [] })).toContain("nume");
    expect(voiceProblem({ ...base, knowledge: [{ id: "k1", title: "", text: "x" }] })).toContain("titlu");
  });
  it("informații noi cu id unic și durata sesiunii", () => {
    expect(newKnowledge([{ id: "k1", title: "a", text: "b" }]).id).toBe("k2");
    expect(minutesBetween("2026-12-12T20:00:00Z", "2026-12-12T20:42:00Z")).toBe(42);
  });
});
