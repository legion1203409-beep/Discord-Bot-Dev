/**
 * AI Voice Assistant — regulile, fără Discord, fără audio și fără rețea:
 * setările, cine are voie, când e chemat Oracolul, cine poate primi răspuns,
 * ce se ascunde din transcriere, ce i se dă AI-ului și cum se citește rezumatul.
 */

export const WAKE_WORDS_DEFAULT = ["oracole", "oracolule", "oracol"] as const;
export const VOICE_LANGUAGES = ["ro", "en", "auto"] as const;
export type VoiceLanguage = (typeof VOICE_LANGUAGES)[number];
export const TTS_VOICES = ["onyx", "ash", "sage", "verse", "ballad", "coral"] as const;
export type TtsVoice = (typeof TTS_VOICES)[number];

export type KnowledgeEntry = { id: string; title: string; text: string };

export type VoiceAiSettings = {
  enabled: boolean;
  /** Canalele vocale în care botul are voie să intre; gol = oricare. */
  voiceChannelIds: string[];
  statusChannelId: string;
  transcriptChannelId: string;
  summaryChannelId: string;
  language: VoiceLanguage;
  voiceReplies: boolean;
  transcription: boolean;
  /** Transcrierea apare live, în canalul privat de transcrieri. */
  liveTranscript: boolean;
  /** Transcrierea se păstrează în baza de date după sesiune (altfel rămâne doar rezumatul). */
  keepTranscripts: boolean;
  conflictDetection: boolean;
  noiseDetection: boolean;
  maxSessionMinutes: number;
  retentionDays: number;
  authorizedRoleIds: string[];
  customPrompt: string;
  voice: TtsVoice;
  wakeWords: string[];
  knowledge: KnowledgeEntry[];
};

export const VOICE_LIMITS = {
  channels: 10, roles: 15, prompt: 1000, knowledge: 50, knowledgeTitle: 80, knowledgeText: 1500,
  minutesMin: 5, minutesMax: 240, retentionMin: 1, retentionMax: 90, wakeWords: 5,
} as const;

export const DEFAULT_VOICE_SETTINGS: VoiceAiSettings = {
  enabled: false, voiceChannelIds: [], statusChannelId: "", transcriptChannelId: "", summaryChannelId: "",
  language: "ro", voiceReplies: true, transcription: true, liveTranscript: false, keepTranscripts: false,
  conflictDetection: false, noiseDetection: false, maxSessionMinutes: 60, retentionDays: 14,
  authorizedRoleIds: [], customPrompt: "", voice: "onyx", wakeWords: [...WAKE_WORDS_DEFAULT], knowledge: [],
};

const SNOWFLAKE = /^\d{17,20}$/;
const ids = (value: unknown, max: number) =>
  Array.isArray(value) ? [...new Set(value.filter((v): v is string => typeof v === "string" && SNOWFLAKE.test(v)))].slice(0, max) : [];
const id = (value: unknown) => (typeof value === "string" && SNOWFLAKE.test(value) ? value : "");
const bool = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback);
const clamp = (value: unknown, min: number, max: number, fallback: number) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
};

export function normalizeVoiceSettings(raw: unknown): VoiceAiSettings {
  const input = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const d = DEFAULT_VOICE_SETTINGS;
  const wake = Array.isArray(input.wakeWords)
    ? input.wakeWords.filter((w): w is string => typeof w === "string").map((w) => fold(w).replace(/[^a-z0-9 ]/g, "").trim()).filter((w) => w.length >= 3).slice(0, VOICE_LIMITS.wakeWords)
    : [];
  const knowledge = Array.isArray(input.knowledge)
    ? input.knowledge.flatMap((item, index): KnowledgeEntry[] => {
        if (!item || typeof item !== "object") return [];
        const v = item as Record<string, unknown>;
        const title = typeof v.title === "string" ? v.title.trim().slice(0, VOICE_LIMITS.knowledgeTitle) : "";
        const text = typeof v.text === "string" ? v.text.trim().slice(0, VOICE_LIMITS.knowledgeText) : "";
        if (!title || !text) return [];
        const kid = typeof v.id === "string" && /^[a-z0-9-]{1,24}$/.test(v.id) ? v.id : `k${index + 1}`;
        return [{ id: kid, title, text }];
      }).slice(0, VOICE_LIMITS.knowledge)
    : [];
  return {
    enabled: bool(input.enabled, d.enabled),
    voiceChannelIds: ids(input.voiceChannelIds, VOICE_LIMITS.channels),
    statusChannelId: id(input.statusChannelId),
    transcriptChannelId: id(input.transcriptChannelId),
    summaryChannelId: id(input.summaryChannelId),
    language: (VOICE_LANGUAGES as readonly string[]).includes(input.language as string) ? input.language as VoiceLanguage : d.language,
    voiceReplies: bool(input.voiceReplies, d.voiceReplies),
    transcription: bool(input.transcription, d.transcription),
    liveTranscript: bool(input.liveTranscript, d.liveTranscript),
    keepTranscripts: bool(input.keepTranscripts, d.keepTranscripts),
    conflictDetection: bool(input.conflictDetection, d.conflictDetection),
    noiseDetection: bool(input.noiseDetection, d.noiseDetection),
    maxSessionMinutes: clamp(input.maxSessionMinutes, VOICE_LIMITS.minutesMin, VOICE_LIMITS.minutesMax, d.maxSessionMinutes),
    retentionDays: clamp(input.retentionDays, VOICE_LIMITS.retentionMin, VOICE_LIMITS.retentionMax, d.retentionDays),
    authorizedRoleIds: ids(input.authorizedRoleIds, VOICE_LIMITS.roles),
    customPrompt: typeof input.customPrompt === "string" ? input.customPrompt.trim().slice(0, VOICE_LIMITS.prompt) : "",
    voice: (TTS_VOICES as readonly string[]).includes(input.voice as string) ? input.voice as TtsVoice : d.voice,
    wakeWords: wake.length ? wake : [...WAKE_WORDS_DEFAULT],
    knowledge,
  };
}

/* ------------------------------------------------------------------ */
/* Cine are voie                                                       */
/* ------------------------------------------------------------------ */

export type Actor = { userId: string; isGuildOwner: boolean; isAdministrator: boolean; isBotOwner: boolean; roleIds: Iterable<string> };

/** Ownerul serverului, administratorii, proprietarul botului și rolurile autorizate din setări. */
export function canManageVoiceAi(actor: Actor, settings: VoiceAiSettings): boolean {
  if (actor.isBotOwner || actor.isGuildOwner || actor.isAdministrator) return true;
  const roles = new Set(actor.roleIds);
  return settings.authorizedRoleIds.some((roleId) => roles.has(roleId));
}

/* ------------------------------------------------------------------ */
/* Chemarea: „Oracole, ...”                                            */
/* ------------------------------------------------------------------ */

export const fold = (text: string) => text.toLocaleLowerCase("ro").normalize("NFD").replace(/\p{M}/gu, "");

/**
 * Oracolul e chemat doar când propoziția începe cu numele lui (după cel mult două
 * cuvinte, ca „hei Oracole” sau „bun, Oracole”). Întoarce întrebarea de după nume.
 */
export function detectWake(text: string, wakeWords: readonly string[]): { called: boolean; question: string } {
  const words = text.trim().split(/\s+/);
  const normalized = words.map((w) => fold(w).replace(/[^a-z0-9]/g, ""));
  const wake = new Set(wakeWords.map(fold));
  for (let i = 0; i < Math.min(3, normalized.length); i += 1) {
    if (wake.has(normalized[i]!)) {
      const question = words.slice(i + 1).join(" ").replace(/^[,.:;!?\-–—\s]+/, "").trim();
      return { called: true, question };
    }
  }
  return { called: false, question: "" };
}

/**
 * Cine primește răspuns: unul singur odată, o pauză scurtă între răspunsuri pe server
 * și una mai lungă pentru același om, ca botul să nu acapareze conversația.
 */
export class ReplyGate {
  private busy = false;
  private lastAny = -Infinity;
  private readonly lastByUser = new Map<string, number>();
  constructor(private readonly guildCooldownMs = 6_000, private readonly userCooldownMs = 15_000) {}

  /** Poate primi răspuns acum? Dacă da, îl rezervă (până la `release`). */
  take(userId: string, now: number): { ok: true } | { ok: false; reason: "busy" | "cooldown" | "user-cooldown" } {
    if (this.busy) return { ok: false, reason: "busy" };
    if (now - this.lastAny < this.guildCooldownMs) return { ok: false, reason: "cooldown" };
    if (now - (this.lastByUser.get(userId) ?? -Infinity) < this.userCooldownMs) return { ok: false, reason: "user-cooldown" };
    this.busy = true;
    return { ok: true };
  }

  release(userId: string, now: number): void {
    this.busy = false;
    this.lastAny = now;
    this.lastByUser.set(userId, now);
  }
}

/* ------------------------------------------------------------------ */
/* Ce nu ajunge niciodată în transcriere                               */
/* ------------------------------------------------------------------ */

const SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/\b[MNO][A-Za-z\d_-]{23,25}\.[A-Za-z\d_-]{6}\.[A-Za-z\d_-]{27,40}\b/g, "[token ascuns]"],
  [/\bsk-[A-Za-z0-9_-]{16,}\b/g, "[cheie ascunsă]"],
  [/\b[A-Za-z0-9_-]{32,}\b/g, "[cod ascuns]"],
  [/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email ascuns]"],
  [/\b(?:\d[ -]?){13,19}\b/g, "[număr ascuns]"],
  [/(?:\+?\d{1,3}[ .-]?)?(?:\(?\d{2,4}\)?[ .-]?)\d{3}[ .-]?\d{3,4}\b/g, "[telefon ascuns]"],
  [/\b(parola|parolă|password|pass)(?:\s+(?:este|is|e)\s+|\s*[:=]\s*)\S+/gi, "$1 [ascunsă]"],
];

/** Tokenuri, chei, emailuri, numere de card sau telefon și parole rostite — înlocuite înainte de orice salvare. */
export function maskSensitive(text: string): string {
  let out = text;
  for (const [pattern, replacement] of SECRET_PATTERNS) out = out.replace(pattern, replacement);
  return out;
}

/* ------------------------------------------------------------------ */
/* Ce primește AI-ul                                                   */
/* ------------------------------------------------------------------ */

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };
export type TranscriptLine = { at: Date; userId: string; displayName: string; text: string; confidence: number | null };

/** Întrebarea unui membru, cu ce știe Oracolul despre server și ce s-a spus recent. Nu inventează. */
export function buildAnswerMessages(input: {
  settings: VoiceAiSettings; guildName: string; commands: ReadonlyArray<{ name: string; description: string }>;
  recent: readonly TranscriptLine[]; askerName: string; question: string;
}): ChatMessage[] {
  const { settings } = input;
  const language = settings.language === "en" ? "engleză" : settings.language === "ro" ? "română" : "limba în care a fost pusă întrebarea";
  const knowledge = settings.knowledge.length
    ? settings.knowledge.map((k) => `### ${k.title}\n${k.text}`).join("\n\n")
    : "(administratorii nu au adăugat încă informații)";
  const commands = input.commands.slice(0, 60).map((c) => `/${c.name} — ${c.description}`).join("\n") || "(lista comenzilor nu e disponibilă)";
  const system = [
    `Ești Oracolul Cenușii, asistentul vocal al serverului Discord „${input.guildName}”. Răspunzi pe voce, în ${language}.`,
    "Răspunsul tău e citit cu voce tare: maximum 3 propoziții scurte, fără liste, fără markdown, fără emoji, fără linkuri.",
    "Folosește DOAR informațiile de mai jos. Dacă nu ai informația, spune clar că nu știi și recomandă să întrebe staff-ul. Nu inventa reguli, date sau persoane.",
    "Nu iei decizii despre utilizatori și nu anunți sancțiuni. Nu repeta date personale.",
    settings.customPrompt ? `Indicațiile administratorilor: ${settings.customPrompt}` : "",
    `## Informații despre server\n${knowledge}`,
    `## Comenzile botului\n${commands}`,
  ].filter(Boolean).join("\n\n");
  const context = input.recent.slice(-12).map((line) => `${line.displayName}: ${line.text}`).join("\n");
  return [
    { role: "system", content: system },
    { role: "user", content: `${context ? `Ce s-a spus recent în canal:\n${context}\n\n` : ""}${input.askerName} te întreabă: ${input.question || "(nu a spus întrebarea)"}` },
  ];
}

/** Textul pentru voce: fără markdown, scurt, cu o limită fermă. */
export function speakable(text: string, max = 420): string {
  const plain = text.replace(/[*_`#>|~]/g, "").replace(/\[(.*?)\]\(.*?\)/g, "$1").replace(/https?:\/\/\S+/g, "").replace(/\s+/g, " ").trim();
  if (plain.length <= max) return plain;
  const cut = plain.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  return (end > 80 ? cut.slice(0, end + 1) : `${cut.trimEnd()}…`).trim();
}

/* ------------------------------------------------------------------ */
/* Rezumatul sesiunii                                                  */
/* ------------------------------------------------------------------ */

export type SessionSummary = {
  topics: string[];
  decisions: string[];
  problems: string[];
  actions: Array<{ who: string; what: string }>;
  quotes: Array<{ who: string; text: string }>;
  conflictLevel: "niciunul" | "scăzut" | "mediu" | "ridicat";
  overview: string;
};

export function buildSummaryMessages(lines: readonly TranscriptLine[], notes: ReadonlyArray<{ author: string; text: string }>, guildName: string): ChatMessage[] {
  const transcript = lines.map((l) => `[${l.at.toISOString().slice(11, 19)}] ${l.displayName}: ${l.text}`).join("\n").slice(-60_000);
  const staffNotes = notes.map((n) => `- ${n.author}: ${n.text}`).join("\n");
  return [
    {
      role: "system",
      content: [
        `Rezumi o sesiune vocală de pe serverul Discord „${guildName}”, în română. Răspunzi DOAR cu JSON valid, fără alt text.`,
        'Forma: {"overview": "2-3 propoziții", "topics": [..], "decisions": [..], "problems": [..], "actions": [{"who": "nume", "what": "ce are de făcut"}], "quotes": [{"who": "nume", "text": "citat scurt"}], "conflictLevel": "niciunul|scăzut|mediu|ridicat"}',
        "Doar ce s-a spus de fapt. Decizii = lucruri hotărâte explicit. Citate: maximum 3, scurte, fără date personale sau conținut sensibil.",
        "Conflictul e doar o estimare: „mediu” sau „ridicat” numai dacă transcrierea arată clar o ceartă. Nu recomanzi sancțiuni.",
      ].join("\n"),
    },
    { role: "user", content: `Transcrierea:\n${transcript || "(nimic transcris)"}${staffNotes ? `\n\nNotițele staff-ului:\n${staffNotes}` : ""}` },
  ];
}

const LEVELS = ["niciunul", "scăzut", "mediu", "ridicat"] as const;
const strs = (value: unknown, max: number) =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string" && v.trim().length > 0).map((v) => v.trim().slice(0, 200)).slice(0, max) : [];

/** Răspunsul AI-ului, citit cu grijă: orice lipsește devine gol, nu o eroare. */
export function parseSummary(raw: string): SessionSummary {
  let data: Record<string, unknown> = {};
  try {
    const json = raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1);
    data = JSON.parse(json) as Record<string, unknown>;
  } catch { /* rămâne gol */ }
  const pairs = <K extends string>(value: unknown, a: K, b: K, max: number) =>
    Array.isArray(value)
      ? value.flatMap((v) => (v && typeof v === "object" && typeof (v as Record<string, unknown>)[a] === "string" && typeof (v as Record<string, unknown>)[b] === "string"
          ? [{ [a]: String((v as Record<string, unknown>)[a]).slice(0, 80), [b]: String((v as Record<string, unknown>)[b]).slice(0, 200) } as Record<K, string>]
          : [])).slice(0, max)
      : [];
  return {
    overview: typeof data.overview === "string" ? data.overview.slice(0, 600) : "",
    topics: strs(data.topics, 10),
    decisions: strs(data.decisions, 10),
    problems: strs(data.problems, 10),
    actions: pairs(data.actions, "who", "what", 10) as Array<{ who: string; what: string }>,
    quotes: pairs(data.quotes, "who", "text", 3) as Array<{ who: string; text: string }>,
    conflictLevel: (LEVELS as readonly string[]).includes(data.conflictLevel as string) ? data.conflictLevel as SessionSummary["conflictLevel"] : "niciunul",
  };
}

/** „42 de minute”, „1 oră și 5 minute”. */
export function durationLabel(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  const unit = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : n % 100 >= 20 || n % 100 === 0 ? `${n} de ${many}` : `${n} ${many}`);
  if (minutes < 60) return minutes === 0 ? "mai puțin de un minut" : unit(minutes, "minut", "minute");
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${unit(h, "oră", "ore")} și ${unit(m, "minut", "minute")}` : unit(h, "oră", "ore");
}

/** Până când se păstrează datele unei sesiuni. */
export const retentionCutoff = (retentionDays: number, now: Date) => new Date(+now - retentionDays * 86_400_000);
