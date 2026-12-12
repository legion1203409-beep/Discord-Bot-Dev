import { describe, expect, it, vi } from "vitest";
import { createVoiceAi } from "../voice-ai";
import { normalizeVoiceSettings, type ChatMessage, type TranscriptLine, type VoiceAiSettings } from "../voice-ai-core";
import type { VoiceLink } from "../voice-ai-link";
import type { VoiceAi } from "../voice-ai-openai";
import type { VoiceAiStore, VoiceIncident, VoiceNote, VoiceSessionRow } from "../voice-ai-store";

const G1 = "200000000000000001";
const G2 = "200000000000000002";
const VOICE = "300000000000000001";
const OTHER_VOICE = "300000000000000002";
const STATUS = "300000000000000010";
const SUMMARY = "300000000000000011";
const TRANSCRIPTS = "300000000000000012";
const ANA = "500000000000000001";
const BOB = "500000000000000002";

/* ------------------------------------------------------------------ */

function memoryStore() {
  const settings = new Map<string, VoiceAiSettings>();
  const sessions = new Map<number, VoiceSessionRow>();
  const transcripts = new Map<number, TranscriptLine[]>();
  const notes = new Map<number, VoiceNote[]>();
  const incidents = new Map<number, VoiceIncident[]>();
  const summaries = new Map<number, unknown>();
  const purges: Array<[string, Date]> = [];
  let seq = 0;
  const store: VoiceAiStore = {
    async loadSettings(guildId) { return settings.get(guildId) ?? normalizeVoiceSettings({}); },
    async saveSettings(guildId, value) { const s = normalizeVoiceSettings(value); settings.set(guildId, s); return s; },
    async createSession(input) {
      const id = ++seq;
      sessions.set(id, { id, guildId: input.guildId, voiceChannelId: input.voiceChannelId, textChannelId: input.textChannelId, startedBy: input.startedBy, startedAt: new Date(), endedAt: null, state: "joined", endReason: "", participants: 0, hasSummary: false, transcriptLines: 0 });
      return id;
    },
    async setSessionState(id, state, reason) { const s = sessions.get(id)!; s.state = state; if (reason) s.endReason = reason; if (state === "ended") s.endedAt = new Date(); },
    async closeInterrupted(reason) { let n = 0; for (const s of sessions.values()) if (s.state !== "ended") { s.state = "ended"; s.endReason = reason; n += 1; } return n; },
    async addConsent() {},
    async addTranscript(id, _g, line) { transcripts.set(id, [...(transcripts.get(id) ?? []), line]); },
    async loadTranscript(id) { return transcripts.get(id) ?? []; },
    async deleteTranscript(id) { transcripts.delete(id); },
    async addNote(note) { const saved = { ...note, id: (notes.get(note.sessionId)?.length ?? 0) + 1 }; notes.set(note.sessionId, [...(notes.get(note.sessionId) ?? []), saved]); return saved; },
    async loadNotes(id) { return notes.get(id) ?? []; },
    async addIncident(incident) { incidents.set(incident.sessionId, [...(incidents.get(incident.sessionId) ?? []), { ...incident, id: 1 }]); },
    async loadIncidents(id) { return incidents.get(id) ?? []; },
    async saveSummary(id, _g, summary) { summaries.set(id, summary); },
    async loadSummary(id) { return (summaries.get(id) as never) ?? null; },
    async listSessions(guildId) { return [...sessions.values()].filter((s) => s.guildId === guildId); },
    async getSession(guildId, id) { const s = sessions.get(id); return s?.guildId === guildId ? s : null; },
    async deleteSession(guildId, id) { const s = sessions.get(id); if (!s || s.guildId !== guildId || s.state !== "ended") return false; sessions.delete(id); transcripts.delete(id); return true; },
    async forgetUser(guildId, userId) { let n = 0; for (const [id, lines] of transcripts) { const kept = lines.filter((l) => l.userId !== userId); n += lines.length - kept.length; transcripts.set(id, kept); } void guildId; return n; },
    async purgeExpired(guildId, before) { purges.push([guildId, before]); return 0; },
    async guildsWithSettings() { return [...settings.keys()]; },
  };
  return { store, settings, sessions, transcripts, summaries, incidents, purges };
}

function fakeAi(over: Partial<VoiceAi> = {}) {
  const calls = { transcribe: 0, answer: [] as ChatMessage[][], speak: [] as string[], summarize: 0 };
  const queue: string[] = [];
  const ai: VoiceAi & { calls: typeof calls; say: (...texts: string[]) => void } = {
    calls,
    say: (...texts) => queue.push(...texts),
    available: () => true,
    async transcribe() { calls.transcribe += 1; return { text: queue.shift() ?? "salut", confidence: 0.9 }; },
    async answer(messages) { calls.answer.push(messages); return "Regula unu: fără spam."; },
    async speak(text) { calls.speak.push(text); return Buffer.from("OggS"); },
    async summarize() { calls.summarize += 1; return JSON.stringify({ overview: "Discuție despre suport.", topics: ["suport"], decisions: ["canal nou"], problems: [], actions: [{ who: "Admin", what: "face canalul" }], quotes: [], conflictLevel: "niciunul" }); },
    ...over,
  };
  return ai;
}

function world(perms = true) {
  const sent: Array<{ channelId: string; payload: any }> = [];
  const channel = (id: string, voice = false): any => ({
    id, isVoiceBased: () => voice, isTextBased: () => true, isDMBased: () => false,
    permissionsFor: () => ({ has: () => perms }),
    send: async (payload: any) => { sent.push({ channelId: id, payload }); return { edit: async (p: any) => { sent.push({ channelId: id, payload: { edited: p } }); return null; } }; },
  });
  const channels = new Map([VOICE, OTHER_VOICE].map((id) => [id, channel(id, true)]));
  for (const id of [STATUS, SUMMARY, TRANSCRIPTS]) channels.set(id, channel(id));
  const nick: string[] = [];
  const guild = (id: string): any => ({
    id, name: "Regatul Cenușii",
    channels: { fetch: async (cid: string) => channels.get(cid) ?? null },
    members: { me: { nickname: null, user: { username: "Oracol" }, setNickname: async (n: string | null) => { nick.push(String(n)); } } },
  });
  const guilds = new Map([[G1, guild(G1)], [G2, guild(G2)]]);
  const client: any = { guilds: { cache: guilds }, application: { commands: { cache: new Map([["1", { name: "rank", description: "nivelul" }]]) } } };
  return { client, guilds, sent, nick, channels };
}

function fakeLink() {
  let onSegment: (userId: string, pcm: Buffer) => void = () => undefined;
  let onLost: (reason: string) => void = () => undefined;
  const played: Buffer[] = [];
  let canHear: (id: string) => boolean = () => false;
  const link: VoiceLink & { played: Buffer[]; lose: (r: string) => void; destroyed: boolean } = {
    played, destroyed: false,
    onSegment(h) { onSegment = h; }, onLost(h) { onLost = h; },
    async play(b) { played.push(b); }, isSpeaking: () => false, activeSpeakers: () => 0,
    destroy() { link.destroyed = true; },
    lose: (r) => onLost(r),
  };
  return { link, emit: (u: string, pcm: Buffer) => onSegment(u, pcm), hear: (id: string) => canHear(id), setHear: (fn: (id: string) => boolean) => { canHear = fn; } };
}

/** 2 secunde de „vorbire”: ton cu pauze, cum arată vocea pentru detectorul de segmente. */
function speech(ms = 2000): Buffer {
  const frames = (48_000 * ms) / 1000;
  const buf = Buffer.alloc(frames * 4);
  for (let i = 0; i < frames; i += 1) {
    const v = Math.floor(i / 9600) % 3 === 2 ? 0 : Math.round(Math.sin(i / 10) * 9000);
    buf.writeInt16LE(v, i * 4);
    buf.writeInt16LE(v, i * 4 + 2);
  }
  return buf;
}

async function setup(options: { perms?: boolean; settings?: Partial<VoiceAiSettings>; ai?: Partial<VoiceAi> } = {}) {
  const mem = memoryStore();
  const w = world(options.perms ?? true);
  const ai = fakeAi(options.ai);
  const link = fakeLink();
  let clock = new Date("2026-12-12T20:00:00Z");
  const service = createVoiceAi({
    store: mem.store, ai, now: () => clock, liveFlushMs: 1_000_000,
    connect: async (_channel, canHear) => { link.setHear(canHear); return link.link; },
  });
  service.attach(w.client);
  await mem.store.saveSettings(G1, normalizeVoiceSettings({ enabled: true, statusChannelId: STATUS, summaryChannelId: SUMMARY, transcriptChannelId: TRANSCRIPTS, ...options.settings }));
  const guild = w.guilds.get(G1);
  const advance = (ms: number) => { clock = new Date(+clock + ms); };
  return { service, mem, w, ai, link, guild, advance };
}

const summaryPosts = (w: ReturnType<typeof world>) => w.sent.filter((s) => s.channelId === SUMMARY && s.payload.embeds);

/* ------------------------------------------------------------------ */

describe("pornirea sesiunii", () => {
  it("intră, scrie mesajul de informare și nu ascultă încă", async () => {
    const { service, w, guild, link } = await setup();
    const result = await service.join(guild, "1", VOICE);
    expect(result).toMatchObject({ ok: true, sessionId: 1 });
    expect(w.sent.find((s) => s.channelId === STATUS)?.payload.embeds[0].data.title).toContain("a intrat");
    await service.consent(G1, ANA, "Ana", true);
    expect(link.hear(ANA)).toBe(false);
    expect(service.status(G1)).toMatchObject({ state: "joined", consented: 1 });
  });

  it("previne sesiunile duplicate", async () => {
    const { service, guild } = await setup();
    await service.join(guild, "1", VOICE);
    expect(await service.join(guild, "1", OTHER_VOICE)).toMatchObject({ ok: false });
  });

  it("refuză: oprit, fără canal de rezumate, canal nepermis, canal invalid, permisiuni lipsă", async () => {
    expect(await (await setup({ settings: { enabled: false } })).service.join((await setup()).guild, "1", VOICE)).toMatchObject({ ok: false });
    const noSummary = await setup({ settings: { summaryChannelId: "" } });
    expect(await noSummary.service.join(noSummary.guild, "1", VOICE)).toMatchObject({ ok: false, error: expect.stringContaining("rezumate") });
    const limited = await setup({ settings: { voiceChannelIds: [VOICE] } });
    expect(await limited.service.join(limited.guild, "1", OTHER_VOICE)).toMatchObject({ ok: false, error: expect.stringContaining("nu are voie") });
    const invalid = await setup();
    expect(await invalid.service.join(invalid.guild, "1", "399999999999999999")).toMatchObject({ ok: false, error: expect.stringContaining("nu există") });
    const noPerms = await setup({ perms: false });
    const result = await noPerms.service.join(noPerms.guild, "1", VOICE);
    expect(result).toMatchObject({ ok: false });
    expect((result as { error: string }).error).toContain("Connect");
  });

  it("fără AI disponibil nu pornește transcrierea, dar rămâne în canal", async () => {
    const { service, guild, link } = await setup({ ai: { available: () => false } });
    await service.join(guild, "1", VOICE);
    expect(await service.start(G1)).toMatchObject({ ok: false, error: expect.stringContaining("OPENAI_API_KEY") });
    expect(link.link.destroyed).toBe(false);
  });
});

describe("acord și transcriere", () => {
  it("ascultă doar pe cine și-a dat acordul; retragerea șterge ce a spus", async () => {
    const { service, guild, link, ai, w } = await setup();
    await service.join(guild, "1", VOICE);
    await service.consent(G1, ANA, "Ana", true);
    await service.start(G1);
    expect(link.hear(ANA)).toBe(true);
    expect(link.hear(BOB)).toBe(false);
    expect(w.nick.at(-1)).toContain("🔴");
    ai.say("bună seara tuturor");
    await service.handleSegment(G1, ANA, speech());
    await service.handleSegment(G1, BOB, speech());
    expect(ai.calls.transcribe).toBe(1);
    expect(service.status(G1)!.lines).toBe(1);
    await service.consent(G1, ANA, "Ana", false);
    expect(service.status(G1)!.lines).toBe(0);
  });

  it("liniștea și bucățile scurte nu se trimit la transcriere", async () => {
    const { service, guild, ai } = await setup();
    await service.join(guild, "1", VOICE);
    await service.consent(G1, ANA, "Ana", true);
    await service.start(G1);
    await service.handleSegment(G1, ANA, Buffer.alloc(48_000 * 4 * 2));
    await service.handleSegment(G1, ANA, speech(300));
    expect(ai.calls.transcribe).toBe(0);
  });

  it("transcrierea are oră, utilizator, nume, text și încredere; datele sensibile sunt ascunse", async () => {
    const { service, guild, ai, mem } = await setup({ settings: { keepTranscripts: true } });
    await service.join(guild, "1", VOICE);
    await service.consent(G1, ANA, "Ana", true);
    await service.start(G1);
    ai.say("emailul meu e ana@exemplu.ro");
    await service.handleSegment(G1, ANA, speech());
    const line = mem.transcripts.get(1)![0]!;
    expect(line).toMatchObject({ userId: ANA, displayName: "Ana", confidence: 0.9, at: expect.any(Date) });
    expect(line.text).toBe("emailul meu e [email ascuns]");
  });
});

describe("răspunsul vocal", () => {
  it("„Oracole, …” primește răspuns pe voce și în scris; a doua chemare imediată așteaptă", async () => {
    const { service, guild, ai, link, w } = await setup({ settings: { knowledge: [{ id: "k1", title: "Regula 1", text: "Fără spam." }] } });
    await service.join(guild, "1", VOICE);
    await service.consent(G1, ANA, "Ana", true);
    await service.start(G1);
    ai.say("Oracole, care e regula unu?", "Oracole, și regula doi?");
    await service.handleSegment(G1, ANA, speech());
    expect(ai.calls.answer).toHaveLength(1);
    expect(ai.calls.answer[0]![0]!.content).toContain("Fără spam.");
    expect(link.link.played).toHaveLength(1);
    expect(w.sent.some((s) => s.channelId === STATUS && String(s.payload.content).includes("Oracolul** către **Ana"))).toBe(true);
    await service.handleSegment(G1, ANA, speech());
    expect(ai.calls.answer).toHaveLength(1);
  });

  it("vorbirea obișnuită nu primește răspuns", async () => {
    const { service, guild, ai } = await setup();
    await service.join(guild, "1", VOICE);
    await service.consent(G1, ANA, "Ana", true);
    await service.start(G1);
    ai.say("am vorbit cu oracolul ieri");
    await service.handleSegment(G1, ANA, speech());
    expect(ai.calls.answer).toHaveLength(0);
  });

  it("AI indisponibil în timpul sesiunii: după 3 erori pune pauză, rămâne conectat și anunță staff-ul", async () => {
    const { service, guild, link, w } = await setup({ ai: { transcribe: vi.fn().mockRejectedValue(new Error("503")) } });
    await service.join(guild, "1", VOICE);
    await service.consent(G1, ANA, "Ana", true);
    await service.start(G1);
    for (let i = 0; i < 3; i += 1) await service.handleSegment(G1, ANA, speech());
    expect(service.status(G1)).toMatchObject({ state: "paused", transcriptErrors: 3 });
    expect(link.link.destroyed).toBe(false);
    expect(w.sent.some((s) => s.channelId === SUMMARY && String(s.payload.content).includes("pe pauză"))).toBe(true);
  });
});

describe("oprirea și raportul", () => {
  it("rezumatul ajunge în canalul privat, cu notițele staff-ului; transcrierea nu se păstrează", async () => {
    const { service, guild, ai, w, mem, advance } = await setup();
    await service.join(guild, "1", VOICE);
    await service.consent(G1, ANA, "Ana", true);
    await service.start(G1);
    ai.say("facem un canal nou de suport");
    await service.handleSegment(G1, ANA, speech());
    await service.note(G1, { id: "9", name: "Mod" }, STATUS, "de verificat verificarea");
    advance(42 * 60_000);
    expect(await service.end(G1, "Oprită de admin.", { leave: false })).toMatchObject({ ok: true });
    const report = summaryPosts(w).at(-1)!.payload.embeds[0].data;
    expect(report.title).toContain("Rezumat Voice Session #1");
    expect(report.description).toContain("42 de minute");
    expect(JSON.stringify(report.fields)).toContain("canal nou");
    expect(JSON.stringify(report.fields)).toContain("de verificat verificarea");
    expect(report.footer.text).toContain("Nicio sancțiune automată");
    expect(mem.transcripts.get(1)).toBeUndefined();
    expect(service.status(G1)).toMatchObject({ state: "joined" });
  });

  it("conflict detectat: apare ca estimare, fără nicio sancțiune", async () => {
    const { service, guild, ai, w } = await setup({ ai: { summarize: async () => JSON.stringify({ overview: "Ceartă între doi membri.", conflictLevel: "ridicat", problems: ["posibil conflict între Ana și Bob"] }) } });
    await service.join(guild, "1", VOICE);
    await service.consent(G1, ANA, "Ana", true);
    await service.start(G1);
    ai.say("taci din gură");
    await service.handleSegment(G1, ANA, speech());
    await service.end(G1, "gata", { leave: true });
    const report = summaryPosts(w).at(-1)!.payload.embeds[0].data;
    expect(JSON.stringify(report.fields)).toContain("ridicat");
    expect(JSON.stringify(report.fields)).toContain("posibil conflict");
  });

  it("fals pozitiv: o discuție calmă nu creează semnale", async () => {
    const { service, guild, ai, mem } = await setup({ settings: { noiseDetection: true } });
    await service.join(guild, "1", VOICE);
    await service.consent(G1, ANA, "Ana", true);
    await service.start(G1);
    ai.say("ce mai faceți", "eu bine", "mergem la eveniment");
    for (let i = 0; i < 3; i += 1) await service.handleSegment(G1, ANA, speech());
    expect(mem.incidents.size).toBe(0);
  });

  it("același mesaj repetat: semnal de spam vocal (doar recomandare)", async () => {
    const { service, guild, ai, mem } = await setup();
    await service.join(guild, "1", VOICE);
    await service.consent(G1, ANA, "Ana", true);
    await service.start(G1);
    ai.say("hahaha hahaha", "hahaha hahaha", "hahaha hahaha");
    for (let i = 0; i < 3; i += 1) await service.handleSegment(G1, ANA, speech());
    expect(mem.incidents.get(1)?.[0]).toMatchObject({ kind: "spam vocal", severity: "scăzută", userIds: [ANA] });
  });

  it("conexiunea pierdută: sesiunea se oprește cu raport", async () => {
    const { service, guild, ai, link, w, mem } = await setup();
    await service.join(guild, "1", VOICE);
    await service.consent(G1, ANA, "Ana", true);
    await service.start(G1);
    ai.say("ceva");
    await service.handleSegment(G1, ANA, speech());
    link.link.lose("Botul a pierdut legătura cu canalul vocal.");
    await new Promise((r) => setTimeout(r, 20));
    expect(service.status(G1)).toBeNull();
    expect(mem.sessions.get(1)).toMatchObject({ state: "ended", endReason: expect.stringContaining("legătura") });
    expect(summaryPosts(w)).toHaveLength(1);
  });
});

describe("date și retenție", () => {
  it("ștergerea unei sesiuni și cererea unui membru de a-i șterge datele", async () => {
    const { service, guild, ai, mem } = await setup({ settings: { keepTranscripts: true } });
    await service.join(guild, "1", VOICE);
    await service.consent(G1, ANA, "Ana", true);
    await service.start(G1);
    ai.say("ceva de păstrat");
    await service.handleSegment(G1, ANA, speech());
    expect(await service.deleteSession(G1, 1)).toMatchObject({ ok: false });
    expect(await service.forgetUser(G1, ANA)).toMatchObject({ ok: true });
    expect(mem.transcripts.get(1)).toEqual([]);
    await service.end(G1, "gata", { leave: true });
    expect(await service.deleteSession(G1, 1)).toMatchObject({ ok: true });
    expect(mem.sessions.has(1)).toBe(false);
  });

  it("la repornire închide sesiunile rămase deschise și aplică retenția fiecărui server", async () => {
    const { mem, w } = await setup({ settings: { retentionDays: 7 } });
    await mem.store.saveSettings(G2, normalizeVoiceSettings({ retentionDays: 30 }));
    await mem.store.createSession({ guildId: G1, voiceChannelId: VOICE, textChannelId: STATUS, startedBy: "1" });
    const fresh = createVoiceAi({ store: mem.store, ai: fakeAi(), now: () => new Date("2026-12-31T00:00:00Z"), connect: async () => fakeLink().link });
    await fresh.startup(w.client);
    await new Promise((r) => setTimeout(r, 10));
    expect(mem.sessions.get(1)).toMatchObject({ state: "ended", endReason: expect.stringContaining("repornit") });
    expect(mem.purges.map(([g, d]) => [g, d.toISOString().slice(0, 10)])).toEqual([[G1, "2026-12-24"], [G2, "2026-12-01"]]);
  });

  it("două servere cu setări diferite", async () => {
    const { service, mem } = await setup({ settings: { language: "ro" } });
    await mem.store.saveSettings(G2, normalizeVoiceSettings({ language: "en", voiceReplies: false }));
    expect((await service.settingsOf(G1)).language).toBe("ro");
    expect((await service.settingsOf(G2))).toMatchObject({ language: "en", voiceReplies: false });
  });
});
