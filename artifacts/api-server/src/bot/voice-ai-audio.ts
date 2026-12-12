/**
 * Audio pentru AI Voice Assistant, fără Discord: din PCM-ul primit de la Discord
 * (48 kHz, stereo, 16 biți) în WAV mono 16 kHz pentru transcriere, plus semnalele
 * simple (durată, volum) care spun dacă un segment merită trimis. Nimic nu se
 * scrie pe disc; bufferele se golesc după folosire.
 */

export const DISCORD_RATE = 48_000;
export const TARGET_RATE = 16_000;
/** Un segment nu trece de atât: vorbirea lungă se taie în bucăți. */
export const MAX_SEGMENT_MS = 15_000;
export const MAX_SEGMENT_BYTES = (DISCORD_RATE * 2 * 2 * MAX_SEGMENT_MS) / 1000;

/** 48 kHz stereo s16le → 16 kHz mono s16le (media canalelor, apoi media a câte 3 eșantioane). */
export function downmixTo16kMono(pcm: Buffer): Int16Array {
  const frames = Math.floor(pcm.length / 4);
  const out = new Int16Array(Math.floor(frames / 3));
  for (let i = 0; i < out.length; i += 1) {
    let sum = 0;
    for (let k = 0; k < 3; k += 1) {
      const offset = (i * 3 + k) * 4;
      sum += pcm.readInt16LE(offset) + pcm.readInt16LE(offset + 2);
    }
    out[i] = Math.max(-32768, Math.min(32767, Math.round(sum / 6)));
  }
  return out;
}

export function durationMs(samples: Int16Array, rate = TARGET_RATE): number {
  return (samples.length / rate) * 1000;
}

/** Volumul mediu (RMS) între 0 și 1. */
export function rms(samples: Int16Array): number {
  if (!samples.length) return 0;
  let sum = 0;
  for (const s of samples) sum += s * s;
  return Math.sqrt(sum / samples.length) / 32768;
}

/** Cât din segment e vorbire (ferestre de 20 ms peste un prag), între 0 și 1. */
export function voicedRatio(samples: Int16Array, threshold = 0.02, rate = TARGET_RATE): number {
  const win = Math.round(rate * 0.02);
  let voiced = 0;
  let total = 0;
  for (let start = 0; start + win <= samples.length; start += win) {
    total += 1;
    if (rms(samples.subarray(start, start + win)) >= threshold) voiced += 1;
  }
  return total ? voiced / total : 0;
}

export type SegmentVerdict = { send: true } | { send: false; reason: "too-short" | "silence" | "noise" };

/** Segmentul merită transcris? Prea scurt, liniște sau zgomot constant fără vorbire nu se trimit. */
export function judgeSegment(samples: Int16Array): SegmentVerdict {
  if (durationMs(samples) < 600) return { send: false, reason: "too-short" };
  const level = rms(samples);
  if (level < 0.008) return { send: false, reason: "silence" };
  const voiced = voicedRatio(samples);
  if (voiced < 0.12) return { send: false, reason: "silence" };
  // Zgomot constant: totul peste prag, fără pauzele vorbirii.
  if (voiced > 0.985 && level > 0.05 && durationMs(samples) > 4_000) return { send: false, reason: "noise" };
  return { send: true };
}

/** WAV mono 16 biți, în memorie. */
export function toWav(samples: Int16Array, rate = TARGET_RATE): Buffer {
  const data = Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

/** Încrederea transcrierii din logprob-uri (media probabilităților), între 0 și 1; null dacă nu există. */
export function confidenceFromLogprobs(logprobs: ReadonlyArray<{ logprob: number }> | null | undefined): number | null {
  if (!logprobs?.length) return null;
  const mean = logprobs.reduce((sum, item) => sum + Math.exp(item.logprob), 0) / logprobs.length;
  return Math.round(Math.min(1, Math.max(0, mean)) * 100) / 100;
}
