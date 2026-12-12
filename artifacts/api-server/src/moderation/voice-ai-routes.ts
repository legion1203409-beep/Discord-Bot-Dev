/**
 * AI Voice Assistant în panou (sub /api/moderation/guilds/:guildId/voice-ai):
 * setările, sesiunile cu rezumatul și transcrierea (doar pentru staff), ștergerea
 * unei sesiuni și „Test Assistant”. Același acces ca restul setărilor.
 */
import type { RequestHandler, Response, Router } from "express";
import { z } from "zod";
import type { AuthenticatedRequest } from "./auth";
import { TTS_VOICES, VOICE_LANGUAGES, VOICE_LIMITS, normalizeVoiceSettings } from "../bot/voice-ai-core";
import type { VoiceAiService } from "../bot/voice-ai";
import type { VoiceAiStore } from "../bot/voice-ai-store";

export interface VoiceAiRouteDeps {
  asyncRoute: (handler: (req: AuthenticatedRequest, res: Response) => Promise<void>) => RequestHandler;
  parse: <T extends z.ZodTypeAny>(schema: T, value: unknown) => z.infer<T>;
  snowflake: z.ZodType<string>;
  sessionAndGuild: (req: AuthenticatedRequest, guildId: string, purpose: "operations" | "config" | "audit", csrf?: boolean) => Promise<{ userId: string }>;
  audit: (entry: { guildId: string; actorId: string; eventType: string; targetType: string; targetId: string; detail: Record<string, unknown> }) => Promise<unknown>;
  fail: (status: number, message: string) => Error;
  aiAvailable: () => boolean;
  service: () => Promise<VoiceAiService>;
  store: () => Promise<VoiceAiStore>;
}

const L = VOICE_LIMITS;
const sf = z.string().regex(/^\d{17,20}$/);
const channel = sf.or(z.literal(""));
const settingsSchema = z.object({
  enabled: z.boolean(),
  voiceChannelIds: z.array(sf).max(L.channels),
  statusChannelId: channel,
  transcriptChannelId: channel,
  summaryChannelId: channel,
  language: z.enum(VOICE_LANGUAGES),
  voiceReplies: z.boolean(),
  transcription: z.boolean(),
  liveTranscript: z.boolean(),
  keepTranscripts: z.boolean(),
  conflictDetection: z.boolean(),
  noiseDetection: z.boolean(),
  maxSessionMinutes: z.number().int().min(L.minutesMin).max(L.minutesMax),
  retentionDays: z.number().int().min(L.retentionMin).max(L.retentionMax),
  authorizedRoleIds: z.array(sf).max(L.roles),
  customPrompt: z.string().max(L.prompt),
  voice: z.enum(TTS_VOICES),
  wakeWords: z.array(z.string().trim().min(3).max(24)).min(1).max(L.wakeWords),
  knowledge: z.array(z.object({
    id: z.string().regex(/^[a-z0-9-]{1,24}$/),
    title: z.string().trim().min(1, "Fiecare informație are nevoie de un titlu.").max(L.knowledgeTitle),
    text: z.string().trim().min(1, "Fiecare informație are nevoie de text.").max(L.knowledgeText),
  }).strict()).max(L.knowledge),
}).strict().superRefine((value, ctx) => {
  if (value.enabled && !value.summaryChannelId) ctx.addIssue({ code: "custom", message: "Alege canalul privat pentru rezumate.", path: ["summaryChannelId"] });
});
const testSchema = z.object({ question: z.string().trim().min(2).max(300), voice: z.boolean().default(false) }).strict();
const sessionId = z.coerce.number().int().min(1).max(Number.MAX_SAFE_INTEGER);

export function registerVoiceAiRoutes(router: Router, deps: VoiceAiRouteDeps): void {
  const { asyncRoute, parse, snowflake, sessionAndGuild, audit, fail } = deps;
  const noStore = (res: Response) => res.set("Cache-Control", "no-store");

  async function overview(guildId: string) {
    const service = await deps.service();
    const store = await deps.store();
    return {
      settings: await service.settingsOf(guildId),
      aiAvailable: deps.aiAvailable(),
      live: service.status(guildId),
      sessions: (await store.listSessions(guildId, 25)).map((s) => ({ ...s, startedAt: s.startedAt.toISOString(), endedAt: s.endedAt?.toISOString() ?? null })),
    };
  }

  router.get("/guilds/:guildId/voice-ai", asyncRoute(async (req, res) => {
    const guildId = parse(snowflake, req.params.guildId);
    await sessionAndGuild(req, guildId, "config");
    noStore(res).json(await overview(guildId));
  }));

  router.put("/guilds/:guildId/voice-ai", asyncRoute(async (req, res) => {
    const guildId = parse(snowflake, req.params.guildId);
    const session = await sessionAndGuild(req, guildId, "config", true);
    const input = parse(settingsSchema, req.body);
    const service = await deps.service();
    const saved = await service.saveSettings(guildId, normalizeVoiceSettings(input));
    await audit({ guildId, actorId: session.userId, eventType: "voice_ai.settings_saved", targetType: "guild", targetId: guildId, detail: { enabled: saved.enabled, keepTranscripts: saved.keepTranscripts, retentionDays: saved.retentionDays } }).catch(() => undefined);
    noStore(res).json(await overview(guildId));
  }));

  router.get("/guilds/:guildId/voice-ai/sessions/:sessionId", asyncRoute(async (req, res) => {
    const guildId = parse(snowflake, req.params.guildId);
    await sessionAndGuild(req, guildId, "audit");
    const id = parse(sessionId, req.params.sessionId);
    const store = await deps.store();
    const row = await store.getSession(guildId, id);
    if (!row) throw fail(404, "Sesiunea nu există.");
    const [summary, transcript, notes, incidents] = await Promise.all([store.loadSummary(id), store.loadTranscript(id), store.loadNotes(id), store.loadIncidents(id)]);
    noStore(res).json({
      session: { ...row, startedAt: row.startedAt.toISOString(), endedAt: row.endedAt?.toISOString() ?? null },
      summary,
      transcript: transcript.map((l) => ({ ...l, at: l.at.toISOString() })),
      notes: notes.map((n) => ({ ...n, at: n.at.toISOString() })),
      incidents: incidents.map((i) => ({ ...i, at: i.at.toISOString() })),
    });
  }));

  router.delete("/guilds/:guildId/voice-ai/sessions/:sessionId", asyncRoute(async (req, res) => {
    const guildId = parse(snowflake, req.params.guildId);
    const session = await sessionAndGuild(req, guildId, "config", true);
    const id = parse(sessionId, req.params.sessionId);
    const result = await (await deps.service()).deleteSession(guildId, id);
    if (!result.ok) throw fail(400, result.error);
    await audit({ guildId, actorId: session.userId, eventType: "voice_ai.session_deleted", targetType: "voice_session", targetId: String(id), detail: {} }).catch(() => undefined);
    noStore(res).json(await overview(guildId));
  }));

  router.post("/guilds/:guildId/voice-ai/test", asyncRoute(async (req, res) => {
    const guildId = parse(snowflake, req.params.guildId);
    await sessionAndGuild(req, guildId, "config", true);
    const input = parse(testSchema, req.body);
    try {
      noStore(res).json(await (await deps.service()).testAssistant(guildId, input.question, input.voice));
    } catch (error) {
      throw fail(503, error instanceof Error ? error.message : "AI-ul nu a răspuns.");
    }
  }));
}
