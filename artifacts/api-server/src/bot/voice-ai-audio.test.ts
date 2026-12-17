import { describe, expect, it } from "vitest";
import { confidenceFromLogprobs, downmixTo16kMono, durationMs, judgeSegment, toWav } from "./voice-ai-audio";

describe("voice audio conversion", () => {
  it("converts stereo PCM to mono 16 kHz WAV in memory", () => {
    const pcm = Buffer.alloc(48_000 * 4);
    for (let i = 0; i < pcm.length; i += 2) pcm.writeInt16LE(1200, i);
    const mono = downmixTo16kMono(pcm);
    const wav = toWav(mono);
    expect(mono.length).toBe(16_000);
    expect(durationMs(mono)).toBe(1000);
    expect(wav.toString("ascii", 0, 4)).toBe("RIFF");
    expect(judgeSegment(mono).send).toBe(true);
    expect(confidenceFromLogprobs([{ logprob: 0 }])).toBe(1);
  });
});
