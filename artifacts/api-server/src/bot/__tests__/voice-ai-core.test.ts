import { describe, expect, it } from "vitest";
import {
  ReplyGate, buildAnswerMessages, canManageVoiceAi, detectWake, durationLabel, maskSensitive, normalizeVoiceSettings,
  parseSummary, retentionCutoff, speakable,
} from "../voice-ai-core";
import { confidenceFromLogprobs, downmixTo16kMono, judgeSegment, rms, toWav } from "../voice-ai-audio";

const ROLE = "100000000000000009";

describe("setări", () => {
  it("curăță ce nu e valid și păstrează limitele", () => {
    const s = normalizeVoiceSettings({ maxSessionMinutes: 999, retentionDays: 0, voice: "robot", language: "de", voiceChannelIds: ["x", "200000000000000001"], wakeWords: ["Oracole!", "hi"] });
    expect(s.maxSessionMinutes).toBe(240);
    expect(s.retentionDays).toBe(1);
    expect(s.voice).toBe("onyx");
    expect(s.language).toBe("ro");
    expect(s.voiceChannelIds).toEqual(["200000000000000001"]);
    expect(s.wakeWords).toEqual(["oracole"]);
    expect(s.keepTranscripts).toBe(false);
  });

  it("două servere au setări separate", () => {
    const a = normalizeVoiceSettings({ language: "en", voiceReplies: false });
    const b = normalizeVoiceSettings({ language: "ro" });
    expect([a.language, a.voiceReplies]).toEqual(["en", false]);
    expect([b.language, b.voiceReplies]).toEqual(["ro", true]);
  });
});

describe("autorizare", () => {
  const base = { userId: "1", isGuildOwner: false, isAdministrator: false, isBotOwner: false, roleIds: [] as string[] };
  it("owner, admin, proprietarul botului și rolurile autorizate; restul nu", () => {
    const settings = normalizeVoiceSettings({ authorizedRoleIds: [ROLE] });
    expect(canManageVoiceAi(base, settings)).toBe(false);
    expect(canManageVoiceAi({ ...base, isAdministrator: true }, settings)).toBe(true);
    expect(canManageVoiceAi({ ...base, isGuildOwner: true }, settings)).toBe(true);
    expect(canManageVoiceAi({ ...base, isBotOwner: true }, settings)).toBe(true);
    expect(canManageVoiceAi({ ...base, roleIds: [ROLE] }, settings)).toBe(true);
  });
});

describe("chemarea", () => {
  const wake = ["oracole", "oracolule", "oracol"];
  it("răspunde doar când propoziția începe cu numele lui", () => {
    expect(detectWake("Oracole, care sunt regulile?", wake)).toEqual({ called: true, question: "care sunt regulile?" });
    expect(detectWake("hei Oracolule ce comenzi ai", wake)).toEqual({ called: true, question: "ce comenzi ai" });
    expect(detectWake("ORACOLE: cum dau ticket", wake).called).toBe(true);
    expect(detectWake("am vorbit ieri cu oracolul despre asta", wake).called).toBe(false);
    expect(detectWake("care sunt regulile?", wake).called).toBe(false);
  });

  it("un singur răspuns odată, cu pauze între ele", () => {
    const gate = new ReplyGate(6_000, 15_000);
    expect(gate.take("a", 0)).toEqual({ ok: true });
    expect(gate.take("b", 100)).toEqual({ ok: false, reason: "busy" });
    gate.release("a", 1_000);
    expect(gate.take("b", 3_000)).toEqual({ ok: false, reason: "cooldown" });
    expect(gate.take("a", 8_000)).toEqual({ ok: false, reason: "user-cooldown" });
    expect(gate.take("b", 8_000)).toEqual({ ok: true });
  });
});

describe("ce nu ajunge în transcriere", () => {
  it("ascunde tokenuri, chei, emailuri, numere și parole", () => {
    // Un token fals, compus aici ca să nu semene cu un secret în cod.
    const fakeToken = ["MTEy", "M".repeat(20), ".", "GaBcDe", ".", "x".repeat(30)].join("");
    const text = maskSensitive(`tokenul e ${fakeToken} și cheia sk-abcdefghijklmnop1234, mail ion@exemplu.ro, card 4111 1111 1111 1111, parola este Dragon123`);
    expect(text).not.toContain("MTEy");
    expect(text).not.toContain("sk-abc");
    expect(text).not.toContain("ion@");
    expect(text).not.toContain("4111");
    expect(text).not.toContain("Dragon123");
  });
  it("nu strică o propoziție obișnuită", () => {
    expect(maskSensitive("evenimentul începe sâmbătă la 20:00 în canalul 3")).toBe("evenimentul începe sâmbătă la 20:00 în canalul 3");
  });
});

describe("răspunsul AI", () => {
  it("primește doar informațiile serverului și regula de a nu inventa", () => {
    const settings = normalizeVoiceSettings({ knowledge: [{ id: "k1", title: "Regula 1", text: "Fără spam." }], customPrompt: "Fii scurt." });
    const messages = buildAnswerMessages({ settings, guildName: "Regatul", commands: [{ name: "rank", description: "nivelul tău" }], recent: [], askerName: "Ana", question: "care e regula 1?" });
    expect(messages[0]!.content).toContain("Fără spam.");
    expect(messages[0]!.content).toContain("Nu inventa");
    expect(messages[0]!.content).toContain("/rank");
    expect(messages[0]!.content).toContain("Fii scurt.");
    expect(messages[1]!.content).toContain("Ana te întreabă: care e regula 1?");
  });
  it("textul pentru voce e scurt și fără markdown", () => {
    expect(speakable("**Da.** Vezi https://x.ro aici.")).toBe("Da. Vezi aici.");
    expect(speakable("A. ".repeat(400)).length).toBeLessThanOrEqual(421);
  });
});

describe("rezumatul", () => {
  it("citește JSON-ul AI-ului și ignoră ce e stricat", () => {
    const s = parseSummary('bla {"overview":"Discuție calmă.","topics":["suport"],"decisions":["canal nou"],"actions":[{"who":"Admin","what":"configurează canalul"},{"x":1}],"conflictLevel":"mediu"} bla');
    expect(s).toMatchObject({ overview: "Discuție calmă.", topics: ["suport"], decisions: ["canal nou"], conflictLevel: "mediu" });
    expect(s.actions).toEqual([{ who: "Admin", what: "configurează canalul" }]);
    expect(parseSummary("nu e json")).toMatchObject({ topics: [], conflictLevel: "niciunul" });
  });
  it("durata și retenția", () => {
    expect(durationLabel(42 * 60_000)).toBe("42 de minute");
    expect(durationLabel(65 * 60_000)).toBe("1 oră și 5 minute");
    expect(retentionCutoff(14, new Date("2026-12-15T00:00:00Z")).toISOString()).toBe("2026-12-01T00:00:00.000Z");
  });
});

describe("audio", () => {
  const tone = (ms: number, amp: number, gaps = true) => {
    const frames = (48_000 * ms) / 1000;
    const buf = Buffer.alloc(frames * 4);
    for (let i = 0; i < frames; i += 1) {
      const silent = gaps && Math.floor(i / 9600) % 3 === 2;
      const v = silent ? 0 : Math.round(Math.sin(i / 10) * amp);
      buf.writeInt16LE(v, i * 4);
      buf.writeInt16LE(v, i * 4 + 2);
    }
    return buf;
  };
  it("48 kHz stereo devine 16 kHz mono", () => {
    expect(downmixTo16kMono(tone(1000, 8000)).length).toBe(16_000);
  });
  it("trimite vorbirea, oprește liniștea, bucățile scurte și zgomotul constant", () => {
    expect(judgeSegment(downmixTo16kMono(tone(2000, 9000)))).toEqual({ send: true });
    expect(judgeSegment(downmixTo16kMono(tone(2000, 20)))).toEqual({ send: false, reason: "silence" });
    expect(judgeSegment(downmixTo16kMono(tone(300, 9000)))).toEqual({ send: false, reason: "too-short" });
    expect(judgeSegment(downmixTo16kMono(tone(6000, 12000, false)))).toEqual({ send: false, reason: "noise" });
  });
  it("WAV corect și încrederea transcrierii", () => {
    const wav = toWav(new Int16Array(16_000));
    expect(wav.toString("ascii", 0, 4)).toBe("RIFF");
    expect(wav.length).toBe(44 + 32_000);
    expect(rms(new Int16Array([16384, -16384]))).toBeCloseTo(0.5, 2);
    expect(confidenceFromLogprobs([{ logprob: 0 }, { logprob: Math.log(0.5) }])).toBe(0.75);
    expect(confidenceFromLogprobs(undefined)).toBeNull();
  });
});
