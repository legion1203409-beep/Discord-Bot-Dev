/** AI Voice Assistant în site: tipurile de la server și verificările de dinainte de salvare. */
export type KnowledgeEntry = { id: string; title: string; text: string };
export type VoiceSettings = {
  enabled: boolean; voiceChannelIds: string[]; statusChannelId: string; transcriptChannelId: string; summaryChannelId: string;
  language: "ro" | "en" | "auto"; voiceReplies: boolean; transcription: boolean; liveTranscript: boolean; keepTranscripts: boolean;
  conflictDetection: boolean; noiseDetection: boolean; maxSessionMinutes: number; retentionDays: number;
  authorizedRoleIds: string[]; customPrompt: string; voice: string; wakeWords: string[]; knowledge: KnowledgeEntry[];
};
export type VoiceSessionRow = {
  id: number; voiceChannelId: string; startedBy: string; startedAt: string; endedAt: string | null;
  state: "joined" | "listening" | "paused" | "ended"; endReason: string; participants: number; hasSummary: boolean; transcriptLines: number;
};
export type VoiceOverview = {
  settings: VoiceSettings; aiAvailable: boolean;
  live: { id: number; state: string; voiceChannelId: string; startedAt: string; consented: number; lines: number; transcriptErrors: number } | null;
  sessions: VoiceSessionRow[];
};
export type VoiceSessionDetail = {
  session: VoiceSessionRow;
  summary: null | { overview: string; topics: string[]; decisions: string[]; problems: string[]; actions: Array<{ who: string; what: string }>; quotes: Array<{ who: string; text: string }>; conflictLevel: string; durationMs: number; participants: string[]; transcriptErrors: number };
  transcript: Array<{ at: string; userId: string; displayName: string; text: string; confidence: number | null }>;
  notes: Array<{ id: number; authorName: string; text: string; at: string }>;
  incidents: Array<{ id: number; kind: string; severity: string; userIds: string[]; detail: string; at: string }>;
};

export const VOICE_LIMITS = { minutesMin: 5, minutesMax: 240, retentionMin: 1, retentionMax: 90, knowledge: 50, title: 80, text: 1500, prompt: 1000 } as const;
export const VOICES = [
  { id: "alloy", name: "Alloy — echilibrat" }, { id: "echo", name: "Echo — clar" }, { id: "fable", name: "Fable — povestitor" },
  { id: "onyx", name: "Onyx — grav" }, { id: "nova", name: "Nova — cald" }, { id: "shimmer", name: "Shimmer — expresiv" },
] as const;

export function voiceProblem(s: VoiceSettings): string | null {
  if (s.enabled && !s.summaryChannelId) return "Alege canalul privat pentru rezumate.";
  if (s.liveTranscript && !s.transcriptChannelId) return "Transcrierea live are nevoie de canalul privat de transcrieri.";
  if (!s.wakeWords.some((w) => w.trim().length >= 3)) return "Păstrează cel puțin un nume cu care e chemat Oracolul.";
  const bad = s.knowledge.find((k) => !k.title.trim() || !k.text.trim());
  if (bad) return "Fiecare informație are nevoie de titlu și text.";
  return null;
}

export function newKnowledge(list: KnowledgeEntry[]): KnowledgeEntry {
  let n = list.length + 1;
  while (list.some((k) => k.id === `k${n}`)) n += 1;
  return { id: `k${n}`, title: "", text: "" };
}

export const STATE_LABEL: Record<VoiceSessionRow["state"], string> = { joined: "în canal", listening: "🔴 transcrie", paused: "pe pauză", ended: "încheiată" };

export function minutesBetween(start: string, end: string | null, now = Date.now()): number {
  return Math.max(0, Math.round(((end ? Date.parse(end) : now) - Date.parse(start)) / 60_000));
}
