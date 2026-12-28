/**
 * AI Voice Assistant — consent-based sessions for Discord voice channels.
 * Audio stays in memory; only opted-in members are transcribed.
 */
import { CRIMSON } from "./brand";
import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, MessageFlags, PermissionFlagsBits,
  type ButtonInteraction, type Client, type Guild, type GuildMember, type GuildTextBasedChannel, type Message,
} from "discord.js";
import { logger } from "../lib/logger";
import { serializeBotOperation } from "./operation-lock";
import { downmixTo16kMono, judgeSegment, toWav } from "./voice-ai-audio";
import {
  ReplyGate, buildAnswerMessages, buildSummaryMessages, detectWake, durationLabel, fold, maskSensitive, parseSummary,
  retentionCutoff, speakable, type SessionSummary, type TranscriptLine, type VoiceAiSettings,
} from "./voice-ai-core";
import type { VoiceLink } from "./voice-ai-link";
import { createOpenAiVoice, type VoiceAi } from "./voice-ai-openai";
import { voiceAiStore, type VoiceAiStore } from "./voice-ai-store";

export type VoiceResult = { ok: true; message: string; sessionId?: number } | { ok: false; error: string };
export type VoiceAiDeps = {
  store: VoiceAiStore; ai: VoiceAi;
  connect: (channel: import("discord.js").VoiceBasedChannel, canHear: (userId: string) => boolean) => Promise<VoiceLink>;
  now: () => Date; liveFlushMs: number;
};
type Live = {
  id: number; guildId: string; voiceChannelId: string; statusChannelId: string; startedBy: string; startedAt: Date;
  state: "joined" | "listening" | "paused"; consent: Map<string, string>; lines: TranscriptLine[];
  failures: number; transcriptErrors: number; droppedSpeakers: number; noise: Map<string, number>;
  recentByUser: Map<string, Array<{ text: string; at: number }>>; link: VoiceLink; gate: ReplyGate;
  info: Message | null; livePending: Array<{ userId: string; content: string }>; timers: Array<ReturnType<typeof setTimeout>>;
  inFlight: number; acceptCompleted: boolean; previousNick: string | null;
};
export const CONSENT_YES = "voiceai:consent:yes";
export const CONSENT_NO = "voiceai:consent:no";
export const STOP_BUTTON = "voiceai:stop";
const MAX_IN_FLIGHT = 3;

export function createVoiceAi(partial: Partial<VoiceAiDeps> = {}) {
  const deps: VoiceAiDeps = {
    store: voiceAiStore, ai: createOpenAiVoice(),
    connect: async (channel, canHear) => (await import("./voice-ai-link")).connectVoice(channel, canHear),
    now: () => new Date(), liveFlushMs: 20_000, ...partial,
  };
  const sessions = new Map<string, Live>(), settingsCache = new Map<string, VoiceAiSettings>();
  let client: Client | null = null;
  let retentionTimer: ReturnType<typeof setInterval> | null = null;

  async function settingsOf(guildId: string): Promise<VoiceAiSettings> {
    const cached = settingsCache.get(guildId);
    if (cached) return cached;
    const loaded = await deps.store.loadSettings(guildId);
    settingsCache.set(guildId, loaded); return loaded;
  }
  async function reload(guildId: string): Promise<VoiceAiSettings> { settingsCache.delete(guildId); return settingsOf(guildId); }
  async function saveSettings(guildId: string, next: VoiceAiSettings): Promise<VoiceAiSettings> {
    const saved = await deps.store.saveSettings(guildId, next); settingsCache.set(guildId, saved); return saved;
  }
  async function textChannel(guild: Guild, channelId: string): Promise<GuildTextBasedChannel | null> {
    if (!channelId) return null;
    const channel = await guild.channels.fetch(channelId).catch(() => null);
    return channel && channel.isTextBased() && !channel.isDMBased() ? channel as GuildTextBasedChannel : null;
  }
  function missingPerms(guild: Guild, channel: { permissionsFor: (m: GuildMember) => { has: (f: bigint) => boolean } | null }, flags: Array<[bigint, string]>): string[] {
    const perms = guild.members.me ? channel.permissionsFor(guild.members.me) : null;
    return flags.filter(([flag]) => !perms?.has(flag)).map(([, name]) => name);
  }
  async function send(guild: Guild, channelId: string, payload: Parameters<GuildTextBasedChannel["send"]>[0]): Promise<Message | null> {
    const channel = await textChannel(guild, channelId);
    if (!channel) return null;
    return channel.send(payload).catch((error) => { logger.warn({ error, guildId: guild.id, channelId }, "Voice AI message failed"); return null; });
  }
  function infoPayload(live: Live, settings: VoiceAiSettings) {
    const listening = live.state === "listening";
    const embed = new EmbedBuilder().setColor(listening ? 0xe5484d : live.state === "paused" ? 0xf0b232 : CRIMSON)
      .setTitle(listening ? "🔴 Oracolul ascultă și transcrie" : live.state === "paused" ? "⏸️ Transcrierea e pe pauză" : "🎙️ Oracolul a intrat în canalul vocal")
      .setDescription([
        `Sesiunea **#${live.id}** în <#${live.voiceChannelId}>.`,
        listening ? "Transcriu **doar** pe cine a apăsat „Sunt de acord”. Ceilalți nu sunt ascultați deloc." : "Nu ascult încă. Încep doar după `/voiceai start`, și doar pe cine își dă acordul.",
        settings.voiceReplies ? "Spune **„Oracole, …”** și întrebarea, ca să-ți răspund pe voce." : "",
        "Audio nu se salvează: fiecare bucată se transcrie și se șterge imediat. Rezumatul ajunge doar la staff.",
        settings.keepTranscripts ? `Transcrierea se păstrează ${settings.retentionDays} zile, doar pentru staff.` : "Transcrierea nu se păstrează după sesiune.",
        `De acord până acum: **${live.consent.size}**. Îți poți retrage oricând acordul. Detalii: \`/voiceai privacy\`.`,
      ].filter(Boolean).join("\n")).setFooter({ text: "Oracolul nu dă sancțiuni. Orice problemă semnalată e doar o recomandare pentru staff." });
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(CONSENT_YES).setStyle(ButtonStyle.Success).setLabel("Sunt de acord").setEmoji("✅"),
      new ButtonBuilder().setCustomId(CONSENT_NO).setStyle(ButtonStyle.Secondary).setLabel("Nu / retrag acordul").setEmoji("✋"),
      new ButtonBuilder().setCustomId(STOP_BUTTON).setStyle(ButtonStyle.Danger).setLabel("Oprește").setEmoji("⏹️"),
    );
    return { embeds: [embed], components: [row] };
  }
  async function refreshInfo(live: Live): Promise<void> {
    const guild = client?.guilds.cache.get(live.guildId);
    if (!guild) return;
    const payload = infoPayload(live, await settingsOf(live.guildId));
    if (live.info) {
      const edited = await live.info.edit(payload).catch(() => null);
      if (edited) { live.info = edited; return; }
    }
    live.info = await send(guild, live.statusChannelId, payload);
  }
  async function markListening(live: Live, on: boolean): Promise<void> {
    const me = client?.guilds.cache.get(live.guildId)?.members.me;
    if (!me) return;
    if (on) {
      live.previousNick = me.nickname;
      const base = (me.nickname ?? me.user.username).replace(/^🔴\s*/, "");
      await me.setNickname(`🔴 ${base} (transcrie)`.slice(0, 32)).catch(() => undefined);
    } else await me.setNickname(live.previousNick).catch(() => undefined);
  }

  function join(guild: Guild, actorId: string, voiceChannelId: string): Promise<VoiceResult> {
    return serializeBotOperation(`voiceai:${guild.id}`, async (): Promise<VoiceResult> => {
      const settings = await settingsOf(guild.id);
      if (!settings.enabled) return { ok: false, error: "AI Voice Assistant e oprit pe acest server. Pornește-l din site." };
      if (sessions.has(guild.id)) return { ok: false, error: `Există deja o sesiune pornită (#${sessions.get(guild.id)!.id}). Oprește-o cu \`/voiceai leave\` înainte de alta.` };
      if (!settings.summaryChannelId) return { ok: false, error: "Alege întâi canalul privat pentru rezumate, în site." };
      if (settings.voiceChannelIds.length && !settings.voiceChannelIds.includes(voiceChannelId)) return { ok: false, error: "Botul nu are voie în acest canal vocal. Canalele permise se aleg în site." };
      const channel = await guild.channels.fetch(voiceChannelId).catch(() => null);
      if (!channel || !channel.isVoiceBased()) return { ok: false, error: "Canalul vocal nu există sau nu e un canal vocal." };
      const missing = missingPerms(guild, channel as never, [[PermissionFlagsBits.ViewChannel, "View Channel"], [PermissionFlagsBits.Connect, "Connect"], [PermissionFlagsBits.Speak, "Speak"]]);
      if (missing.length) return { ok: false, error: `Botului îi lipsesc în <#${voiceChannelId}>: ${missing.join(", ")}.` };
      const statusChannelId = settings.statusChannelId || voiceChannelId;
      const status = await guild.channels.fetch(statusChannelId).catch(() => null);
      if (!status?.isTextBased()) return { ok: false, error: "Canalul de status nu există. Alege-l din nou în site." };
      const statusMissing = missingPerms(guild, status as never, [[PermissionFlagsBits.ViewChannel, "View Channel"], [PermissionFlagsBits.SendMessages, "Send Messages"], [PermissionFlagsBits.EmbedLinks, "Embed Links"]]);
      if (statusMissing.length) return { ok: false, error: `Botului îi lipsesc în <#${statusChannelId}>: ${statusMissing.join(", ")}.` };
      const summaryChannel = await textChannel(guild, settings.summaryChannelId);
      if (!summaryChannel) return { ok: false, error: "Canalul de rezumate nu există sau nu este text." };
      if (summaryChannel.permissionsFor(guild.roles.everyone)?.has(PermissionFlagsBits.ViewChannel)) {
        return { ok: false, error: "Canalul de rezumate este vizibil pentru toată lumea. Alege un canal privat pentru staff." };
      }
      const summaryMissing = missingPerms(guild, summaryChannel, [[PermissionFlagsBits.ViewChannel, "View Channel"], [PermissionFlagsBits.SendMessages, "Send Messages"], [PermissionFlagsBits.EmbedLinks, "Embed Links"]]);
      if (summaryMissing.length) return { ok: false, error: `Botului îi lipsesc în canalul de rezumate: ${summaryMissing.join(", ")}.` };
      if (settings.liveTranscript) {
        const transcriptChannel = await textChannel(guild, settings.transcriptChannelId);
        if (!transcriptChannel) return { ok: false, error: "Canalul de transcrieri nu există sau nu este text." };
        if (transcriptChannel.permissionsFor(guild.roles.everyone)?.has(PermissionFlagsBits.ViewChannel)) {
          return { ok: false, error: "Canalul de transcrieri este vizibil pentru toată lumea. Alege un canal privat pentru staff." };
        }
        const transcriptMissing = missingPerms(guild, transcriptChannel, [[PermissionFlagsBits.ViewChannel, "View Channel"], [PermissionFlagsBits.SendMessages, "Send Messages"]]);
        if (transcriptMissing.length) return { ok: false, error: `Botului îi lipsesc în canalul de transcrieri: ${transcriptMissing.join(", ")}.` };
      }
      const id = await deps.store.createSession({ guildId: guild.id, voiceChannelId, textChannelId: statusChannelId, startedBy: actorId });
      let link: VoiceLink;
      try {
        link = await deps.connect(channel, (userId) => {
          const live = sessions.get(guild.id);
          return Boolean(live && live.state === "listening" && live.consent.has(userId));
        });
      } catch (error) {
        logger.warn({ error, guildId: guild.id }, "Voice AI join failed");
        await deps.store.setSessionState(id, "ended", "Nu s-a putut conecta la canalul vocal");
        return { ok: false, error: "Nu m-am putut conecta la canalul vocal. Încearcă din nou." };
      }
      const live: Live = {
        id, guildId: guild.id, voiceChannelId, statusChannelId, startedBy: actorId, startedAt: deps.now(), state: "joined",
        consent: new Map(), lines: [], failures: 0, transcriptErrors: 0, droppedSpeakers: 0, noise: new Map(), recentByUser: new Map(),
        link, gate: new ReplyGate(), info: null, livePending: [], timers: [], inFlight: 0, acceptCompleted: true, previousNick: null,
      };
      sessions.set(guild.id, live);
      link.onSegment((userId, pcm) => void handleSegment(live, userId, pcm).catch((error) => logger.warn({ error }, "Voice AI segment failed")));
      link.onLost((reason) => void end(guild.id, reason, { leave: true }).catch(() => undefined));
      const maxTimer = setTimeout(() => void end(guild.id, `Durata maximă (${settings.maxSessionMinutes} min) a fost atinsă.`, { leave: true }), settings.maxSessionMinutes * 60_000);
      maxTimer.unref?.(); live.timers.push(maxTimer);
      await refreshInfo(live);
      return { ok: true, message: `Am intrat în <#${voiceChannelId}> (sesiunea #${id}). Membrii își dau acordul din mesaj, apoi pornești cu \`/voiceai start\`.`, sessionId: id };
    });
  }
  function start(guildId: string): Promise<VoiceResult> {
    return serializeBotOperation(`voiceai:${guildId}`, async (): Promise<VoiceResult> => {
      const live = sessions.get(guildId);
      if (!live) return { ok: false, error: "Botul nu e într-un canal vocal. Folosește întâi `/voiceai join`." };
      const settings = await settingsOf(guildId);
      if (!settings.transcription) return { ok: false, error: "Transcrierea e oprită din setări." };
      if (!deps.ai.available()) return { ok: false, error: "AI-ul nu este configurat prin integrarea OpenAI Replit sau OPENAI_API_KEY." };
      if (live.state === "listening") return { ok: true, message: "Transcrierea e deja pornită." };
      live.state = "listening"; live.acceptCompleted = true; live.failures = 0;
      await deps.store.setSessionState(live.id, "listening");
      if (settings.liveTranscript && settings.transcriptChannelId) {
        const timer = setInterval(() => void flushLive(live), deps.liveFlushMs);
        timer.unref?.(); live.timers.push(timer as unknown as ReturnType<typeof setTimeout>);
      }
      await markListening(live, true); await refreshInfo(live);
      return { ok: true, message: `Transcrierea a pornit. Ascult doar pe cei ${live.consent.size} care și-au dat acordul.` };
    });
  }
  function end(guildId: string, reason: string, options: { leave: boolean }): Promise<VoiceResult> {
    return serializeBotOperation(`voiceai:${guildId}`, async (): Promise<VoiceResult> => {
      const live = sessions.get(guildId);
      if (!live) return { ok: false, error: "Nu e nicio sesiune pornită." };
      const wasListening = live.state === "listening" || live.state === "paused";
      live.state = "joined"; await markListening(live, false);
      for (let i = 0; i < 40 && live.inFlight > 0; i += 1) await new Promise((r) => setTimeout(r, 250));
      live.acceptCompleted = false;
      await flushLive(live);
      const report = wasListening || live.lines.length ? await finishReport(live, reason) : null;
      if (options.leave) {
        for (const timer of live.timers) clearTimeout(timer);
        live.link.destroy(); sessions.delete(guildId); await deps.store.setSessionState(live.id, "ended", reason);
        if (live.info) await live.info.edit({ components: [] }).catch(() => undefined);
        const guild = client?.guilds.cache.get(guildId);
        if (guild) await send(guild, live.statusChannelId, { content: `👋 Oracolul a ieșit din <#${live.voiceChannelId}>. ${reason}` });
      } else {
        await deps.store.setSessionState(live.id, "joined"); live.lines = []; await refreshInfo(live);
      }
      return { ok: true, message: report ? `Sesiunea #${live.id}: rezumatul a fost trimis staff-ului.` : `Sesiunea #${live.id} s-a încheiat. ${reason}`, sessionId: live.id };
    });
  }

  async function handleSegment(live: Live, userId: string, pcm: Buffer): Promise<void> {
    if (live.state !== "listening" || !live.consent.has(userId)) { pcm.fill(0); return; }
    const settings = await settingsOf(live.guildId);
    const samples = downmixTo16kMono(pcm); pcm.fill(0);
    const verdict = judgeSegment(samples);
    if (!verdict.send) {
      if (verdict.reason === "noise" && settings.noiseDetection) await countNoise(live, userId);
      samples.fill(0); return;
    }
    if (live.inFlight >= MAX_IN_FLIGHT) { live.droppedSpeakers += 1; samples.fill(0); return; }
    live.inFlight += 1;
    const wav = toWav(samples); samples.fill(0);
    let text = "", confidence: number | null = null;
    try {
      ({ text, confidence } = await deps.ai.transcribe(wav, settings.language)); live.failures = 0;
    } catch (error) {
      live.transcriptErrors += 1; live.failures += 1;
      logger.warn({ error, guildId: live.guildId }, "Voice AI transcription failed");
      if (live.failures >= 3) await pauseForAi(live);
      return;
    } finally { wav.fill(0); live.inFlight -= 1; }
    // Consent may be withdrawn while transcription is in flight; never store or use that result.
    if (!live.acceptCompleted || !live.consent.has(userId)) return;
    text = maskSensitive(text).trim();
    if (!text || text.length < 2) return;
    const displayName = live.consent.get(userId) ?? "Membru";
    const line: TranscriptLine = { at: deps.now(), userId, displayName, text, confidence };
    live.lines.push(line);
    if (settings.keepTranscripts) await deps.store.addTranscript(live.id, live.guildId, line).catch(() => undefined);
    if (settings.liveTranscript && settings.transcriptChannelId) {
      live.livePending.push({ userId, content: `\`${line.at.toISOString().slice(11, 19)}\` **${displayName}**: ${text}${confidence !== null ? ` *(${Math.round(confidence * 100)}%)*` : ""}` });
    }
    await checkRepetition(live, userId, text);
    const wake = detectWake(text, settings.wakeWords);
    if (wake.called && settings.voiceReplies) await reply(live, userId, displayName, wake.question);
  }
  async function reply(live: Live, userId: string, displayName: string, question: string): Promise<void> {
    if (!question) return;
    if (!live.gate.take(userId, +deps.now()).ok) return;
    const guild = client?.guilds.cache.get(live.guildId);
    let audio: Buffer | null = null;
    try {
      const settings = await settingsOf(live.guildId);
      const commands = [...(client?.application?.commands.cache.values() ?? [])].map((c) => ({ name: c.name, description: c.description }));
      const answer = await deps.ai.answerWithAudio(buildAnswerMessages({
        settings, guildName: guild?.name ?? "server", commands, recent: live.lines, askerName: displayName, question,
      }), settings.voice, "opus");
      const text = speakable(answer.text);
      if (!text) return;
      audio = answer.audio;
      if (guild) await send(guild, live.statusChannelId, { content: `🔮 **Oracolul** către **${displayName}**: ${text}`, allowedMentions: { parse: [] } });
      await live.link.play(audio);
    } catch (error) { logger.warn({ error, guildId: live.guildId }, "Voice AI reply failed"); }
    finally { audio?.fill(0); live.gate.release(userId, +deps.now()); }
  }
  async function pauseForAi(live: Live): Promise<void> {
    if (live.state !== "listening") return;
    live.state = "paused"; await deps.store.setSessionState(live.id, "paused", "AI indisponibil");
    await markListening(live, false); await refreshInfo(live);
    const guild = client?.guilds.cache.get(live.guildId), settings = await settingsOf(live.guildId);
    if (guild) await send(guild, settings.summaryChannelId, { content: `⚠️ Sesiunea vocală #${live.id}: transcrierea a eșuat de 3 ori la rând. Am pus-o pe pauză; botul rămâne în canal. Reia cu \`/voiceai start\` sau ieși cu \`/voiceai leave\`.` });
  }
  async function checkRepetition(live: Live, userId: string, text: string): Promise<void> {
    const now = +deps.now(), key = fold(text).replace(/[^a-z0-9 ]/g, "").trim();
    if (key.length < 4) return;
    const recent = (live.recentByUser.get(userId) ?? []).filter((item) => now - item.at < 60_000);
    recent.push({ text: key, at: now }); live.recentByUser.set(userId, recent);
    if (recent.filter((item) => item.text === key).length === 3) {
      await deps.store.addIncident({ sessionId: live.id, guildId: live.guildId, kind: "spam vocal", severity: "scăzută", userIds: [userId], detail: "Același mesaj repetat de 3 ori într-un minut.", at: deps.now() }).catch(() => undefined);
    }
  }
  async function countNoise(live: Live, userId: string): Promise<void> {
    const count = (live.noise.get(userId) ?? 0) + 1; live.noise.set(userId, count);
    if (count === 5) await deps.store.addIncident({ sessionId: live.id, guildId: live.guildId, kind: "microfon deschis", severity: "scăzută", userIds: [userId], detail: "Zgomot constant fără vorbire, de mai multe ori.", at: deps.now() }).catch(() => undefined);
  }
  async function flushLive(live: Live): Promise<void> {
    if (!live.livePending.length) return;
    const guild = client?.guilds.cache.get(live.guildId), settings = await settingsOf(live.guildId);
    const lines = live.livePending.splice(0).map((line) => line.content);
    if (!guild || !settings.transcriptChannelId) return;
    let chunk = `🎙️ **Sesiunea #${live.id}**\n`;
    for (const line of lines) {
      if (chunk.length + line.length > 1900) {
        await send(guild, settings.transcriptChannelId, { content: chunk, allowedMentions: { parse: [] } }); chunk = "";
      }
      chunk += `${line}\n`;
    }
    if (chunk.trim()) await send(guild, settings.transcriptChannelId, { content: chunk, allowedMentions: { parse: [] } });
  }
  async function summarize(live: Live): Promise<SessionSummary & { failed: boolean }> {
    const guild = client?.guilds.cache.get(live.guildId);
    if (!live.lines.length) return { ...parseSummary("{}"), overview: "Nu s-a transcris nimic în această sesiune.", failed: false };
    try {
      const notes = (await deps.store.loadNotes(live.id)).map((n) => ({ author: n.authorName, text: n.text }));
      const raw = await deps.ai.summarize(buildSummaryMessages(live.lines, notes, guild?.name ?? "server"));
      return { ...parseSummary(raw), failed: false };
    } catch (error) {
      logger.warn({ error, guildId: live.guildId }, "Voice AI summary failed");
      return { ...parseSummary("{}"), overview: "Rezumatul AI nu a putut fi generat. Transcrierea e în canalul privat dacă a fost pornită.", failed: true };
    }
  }
  async function finishReport(live: Live, reason: string): Promise<string | null> {
    const guild = client?.guilds.cache.get(live.guildId), settings = await settingsOf(live.guildId);
    const summary = await summarize(live), participants = [...new Set(live.lines.map((l) => l.userId))];
    const durationMs = +deps.now() - +live.startedAt;
    await deps.store.saveSummary(live.id, live.guildId, { ...summary, durationMs, participants, transcriptErrors: live.transcriptErrors }).catch(() => undefined);
    if (!settings.keepTranscripts) await deps.store.deleteTranscript(live.id).catch(() => undefined);
    const notes = await deps.store.loadNotes(live.id).catch(() => []), incidents = await deps.store.loadIncidents(live.id).catch(() => []);
    const list = (items: string[]) => items.length ? items.map((item) => `• ${item}`).join("\n").slice(0, 1000) : "—";
    const embed = new EmbedBuilder().setColor(summary.conflictLevel === "ridicat" ? 0xe5484d : summary.conflictLevel === "mediu" ? 0xf0b232 : CRIMSON)
      .setTitle(`🎙️ Rezumat Voice Session #${live.id}`)
      .setDescription([summary.overview, `\n**Durată:** ${durationLabel(durationMs)} · **Participanți:** ${participants.length} · <#${live.voiceChannelId}>`, `*${reason}*`].filter(Boolean).join("\n").slice(0, 3800))
      .addFields(
        { name: "Subiecte", value: list(summary.topics) }, { name: "Decizii", value: list(summary.decisions) },
        { name: "Probleme posibile", value: list(summary.problems) }, { name: "Acțiuni recomandate", value: list(summary.actions.map((a) => `**${a.who}** — ${a.what}`)) },
      );
    if (summary.quotes.length) embed.addFields({ name: "Citate", value: list(summary.quotes.map((q) => `„${q.text}” — ${q.who}`)) });
    if (participants.length) embed.addFields({ name: "Participanți", value: participants.slice(0, 25).map((id) => `<@${id}>`).join(" ").slice(0, 1000) });
    if (notes.length) embed.addFields({ name: "Notițele staff-ului", value: list(notes.map((n) => `\`${n.at.toISOString().slice(11, 16)}\` **${n.authorName}**: ${n.text}`)) });
    if (incidents.length) embed.addFields({ name: "⚠️ Semnale (posibile, de verificat)", value: list(incidents.map((i) => `${i.kind} · severitate ${i.severity} · ${i.userIds.map((u) => `<@${u}>`).join(", ")} — recomandare: verificare de către staff`)) });
    embed.addFields({ name: "Nivel de conflict (estimare)", value: summary.conflictLevel, inline: true },
      { name: "Erori de transcriere", value: `${live.transcriptErrors} segmente nereușite${live.droppedSpeakers ? ` · ${live.droppedSpeakers} pierdute (prea mulți vorbitori)` : ""}`, inline: true })
      .setFooter({ text: "Generat de AI: sunt recomandări, nu decizii. Nicio sancțiune automată." });
    if (guild) await send(guild, settings.summaryChannelId, { embeds: [embed], allowedMentions: { parse: [] } });
    return summary.overview;
  }

  async function consent(guildId: string, userId: string, displayName: string, yes: boolean): Promise<VoiceResult> {
    const live = sessions.get(guildId);
    if (!live) return { ok: false, error: "Nu e nicio sesiune vocală pornită." };
    if (yes) live.consent.set(userId, displayName);
    else {
      live.consent.delete(userId);
      live.lines = live.lines.filter((line) => line.userId !== userId);
      live.livePending = live.livePending.filter((line) => line.userId !== userId);
      await deps.store.deleteUserTranscript(live.id, userId).catch((error) => logger.warn({ error, guildId }, "Voice AI consent withdrawal cleanup failed"));
    }
    await deps.store.addConsent(live.id, guildId, userId, displayName, yes).catch(() => undefined);
    await refreshInfo(live);
    return { ok: true, message: yes ? "Mulțumesc. Te transcriu doar cât e pornită sesiunea; poți retrage acordul oricând." : "Nu te mai ascult. Replicile tale au fost scoase din sesiune și din transcrierile salvate; mesajele deja trimise în Discord rămân până le șterge staff-ul." };
  }
  async function note(guildId: string, author: { id: string; name: string }, channelId: string, text: string): Promise<VoiceResult> {
    const live = sessions.get(guildId);
    if (!live) return { ok: false, error: "Notițele se pot adăuga doar într-o sesiune pornită." };
    const saved = await deps.store.addNote({ sessionId: live.id, guildId, channelId, authorId: author.id, authorName: author.name, text: maskSensitive(text), at: deps.now() });
    return { ok: true, message: `📝 Notiță salvată la sesiunea #${live.id} (${saved.at.toISOString().slice(11, 16)} UTC). O vede doar staff-ul, în raport.` };
  }
  function status(guildId: string) {
    const live = sessions.get(guildId);
    if (!live) return null;
    return { id: live.id, state: live.state, voiceChannelId: live.voiceChannelId, startedAt: live.startedAt.toISOString(), consented: live.consent.size, lines: live.lines.length, transcriptErrors: live.transcriptErrors };
  }
  async function interim(guildId: string): Promise<SessionSummary | null> { const live = sessions.get(guildId); return live ? summarize(live) : null; }
  async function testAssistant(guildId: string, question: string, withVoice: boolean): Promise<{ answer: string; audioBase64: string | null }> {
    if (!deps.ai.available()) throw new Error("AI-ul nu este configurat prin integrarea OpenAI Replit sau OPENAI_API_KEY.");
    const settings = await settingsOf(guildId), guild = client?.guilds.cache.get(guildId);
    const commands = [...(client?.application?.commands.cache.values() ?? [])].map((c) => ({ name: c.name, description: c.description }));
    const messages = buildAnswerMessages({ settings, guildName: guild?.name ?? "server", commands, recent: [], askerName: "Administratorul", question });
    if (withVoice) {
      const result = await deps.ai.answerWithAudio(messages, settings.voice, "mp3");
      return { answer: speakable(result.text), audioBase64: result.audio.toString("base64") };
    }
    return { answer: speakable(await deps.ai.answer(messages)), audioBase64: null };
  }
  async function deleteSession(guildId: string, sessionId: number): Promise<VoiceResult> {
    if (sessions.get(guildId)?.id === sessionId) return { ok: false, error: "Sesiunea e încă pornită. Oprește-o întâi." };
    return (await deps.store.deleteSession(guildId, sessionId)) ? { ok: true, message: `Sesiunea #${sessionId} a fost ștearsă, cu tot ce ținea de ea.` } : { ok: false, error: `Sesiunea #${sessionId} nu există pe acest server.` };
  }
  async function forgetUser(guildId: string, userId: string): Promise<VoiceResult> {
    const live = sessions.get(guildId);
    if (live) {
      live.consent.delete(userId); live.lines = live.lines.filter((line) => line.userId !== userId);
      live.livePending = live.livePending.filter((line) => line.userId !== userId);
      await refreshInfo(live);
    }
    const removed = await deps.store.forgetUser(guildId, userId);
    return { ok: true, message: `Am șters ${removed} replici și rezumatele asociate din baza de date. Mesajele deja trimise în Discord nu pot fi șterse automat; cere staff-ului să le elimine din canalele de transcrieri și rezumate.` };
  }
  async function startup(nextClient: Client): Promise<void> {
    client = nextClient;
    const closed = await deps.store.closeInterrupted("Botul a repornit în timpul sesiunii.").catch(() => 0);
    if (closed) logger.info({ closed }, "Voice AI sessions closed after restart");
    if (retentionTimer) clearInterval(retentionTimer);
    const purge = async () => {
      for (const guildId of await deps.store.guildsWithSettings().catch(() => [])) {
        const settings = await deps.store.loadSettings(guildId).catch(() => null);
        if (settings) await deps.store.purgeExpired(guildId, retentionCutoff(settings.retentionDays, deps.now())).catch(() => 0);
      }
    };
    void purge(); retentionTimer = setInterval(() => void purge(), 3_600_000); retentionTimer.unref?.();
  }
  async function handleButton(interaction: ButtonInteraction, isManager: () => Promise<boolean>): Promise<void> {
    if (!interaction.inGuild()) return;
    if (interaction.customId === STOP_BUTTON) {
      if (!(await isManager())) {
        await interaction.reply({ content: "Doar staff-ul autorizat poate opri sesiunea. Tu poți retrage oricând acordul cu „Nu / retrag acordul”.", flags: MessageFlags.Ephemeral }); return;
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const result = await end(interaction.guildId, `Oprită de ${interaction.user.username}.`, { leave: true });
      await interaction.editReply({ content: result.ok ? result.message : result.error }); return;
    }
    const member = interaction.member as GuildMember | null;
    const result = await consent(interaction.guildId, interaction.user.id, member?.displayName ?? interaction.user.username, interaction.customId === CONSENT_YES);
    await interaction.reply({ content: result.ok ? result.message : result.error, flags: MessageFlags.Ephemeral });
  }
  return {
    settingsOf, saveSettings, reload, join, start, end, consent, note, status, interim, testAssistant, deleteSession, forgetUser, startup, handleButton,
    attach(nextClient: Client) { client = nextClient; },
    handleSegment: (guildId: string, userId: string, pcm: Buffer) => {
      const live = sessions.get(guildId); return live ? handleSegment(live, userId, pcm) : Promise.resolve();
    },
  };
}
export type VoiceAiService = ReturnType<typeof createVoiceAi>;
export const voiceAi = createVoiceAi();
export const isVoiceTextChannel = (type: ChannelType) => type === ChannelType.GuildText || type === ChannelType.GuildVoice || type === ChannelType.GuildAnnouncement;
