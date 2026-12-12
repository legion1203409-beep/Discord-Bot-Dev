/**
 * AI Voice Assistant — legătura cu canalul vocal (@discordjs/voice).
 * Ascultă DOAR membrii pentru care `canHear` spune da (acordul dat), taie vorbirea
 * în segmente la pauze (sau la 15 s) și le dă mai departe ca PCM; redă răspunsurile
 * vocale (Ogg/Opus) fără ffmpeg. Încearcă singură să se reconecteze câteva secunde,
 * apoi anunță că s-a pierdut legătura.
 */
import { Readable } from "node:stream";
import {
  AudioPlayerStatus, EndBehaviorType, StreamType, VoiceConnectionStatus,
  createAudioPlayer, createAudioResource, entersState, joinVoiceChannel,
  type AudioPlayer, type VoiceConnection,
} from "@discordjs/voice";
import prism from "prism-media";
import type { VoiceBasedChannel } from "discord.js";
import { MAX_SEGMENT_BYTES } from "./voice-ai-audio";

export interface VoiceLink {
  /** PCM 48 kHz stereo s16le, câte un segment de vorbire. */
  onSegment(handler: (userId: string, pcm: Buffer) => void): void;
  onLost(handler: (reason: string) => void): void;
  play(oggOpus: Buffer): Promise<void>;
  isSpeaking(): boolean;
  /** Câți membri vorbesc chiar acum (pentru limita de vorbitori simultani). */
  activeSpeakers(): number;
  destroy(): void;
}

export const MAX_PARALLEL_SPEAKERS = 8;

export async function connectVoice(channel: VoiceBasedChannel, canHear: (userId: string) => boolean): Promise<VoiceLink> {
  const connection: VoiceConnection = joinVoiceChannel({
    channelId: channel.id, guildId: channel.guild.id, adapterCreator: channel.guild.voiceAdapterCreator,
    selfDeaf: false, selfMute: false,
  });
  try {
    await entersState(connection, VoiceConnectionStatus.Ready, 20_000);
  } catch (error) {
    connection.destroy();
    throw error;
  }
  const player: AudioPlayer = createAudioPlayer();
  connection.subscribe(player);
  let segmentHandler: (userId: string, pcm: Buffer) => void = () => undefined;
  let lostHandler: (reason: string) => void = () => undefined;
  const listening = new Set<string>();
  let destroyed = false;

  connection.receiver.speaking.on("start", (userId) => {
    if (destroyed || listening.has(userId) || !canHear(userId) || listening.size >= MAX_PARALLEL_SPEAKERS) return;
    listening.add(userId);
    const opus = connection.receiver.subscribe(userId, { end: { behavior: EndBehaviorType.AfterSilence, duration: 900 } });
    const decoder = new prism.opus.Decoder({ rate: 48_000, channels: 2, frameSize: 960 });
    const chunks: Buffer[] = [];
    let size = 0;
    const flush = () => {
      if (size > 0) segmentHandler(userId, Buffer.concat(chunks, size));
      chunks.length = 0;
      size = 0;
    };
    decoder.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
      size += chunk.length;
      if (size >= MAX_SEGMENT_BYTES) flush();
    });
    const finish = () => {
      if (!listening.delete(userId)) return;
      flush();
    };
    decoder.on("end", finish);
    decoder.on("error", () => { listening.delete(userId); chunks.length = 0; });
    opus.on("error", () => { listening.delete(userId); chunks.length = 0; });
    opus.pipe(decoder);
  });

  connection.on("stateChange", async (_old, next) => {
    if (destroyed) return;
    if (next.status === VoiceConnectionStatus.Disconnected) {
      try {
        // Discord mută sau reconectează botul: are câteva secunde să revină singur.
        await Promise.race([
          entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
          entersState(connection, VoiceConnectionStatus.Connecting, 5_000),
        ]);
      } catch {
        destroyed = true;
        connection.destroy();
        lostHandler("Botul a pierdut legătura cu canalul vocal.");
      }
    } else if (next.status === VoiceConnectionStatus.Destroyed) {
      if (!destroyed) { destroyed = true; lostHandler("Botul a fost scos din canalul vocal."); }
    }
  });

  return {
    onSegment(handler) { segmentHandler = handler; },
    onLost(handler) { lostHandler = handler; },
    async play(oggOpus) {
      const resource = createAudioResource(Readable.from([oggOpus]), { inputType: StreamType.OggOpus });
      player.play(resource);
      await entersState(player, AudioPlayerStatus.Playing, 5_000).catch(() => undefined);
      await entersState(player, AudioPlayerStatus.Idle, 90_000).catch(() => player.stop(true));
    },
    isSpeaking: () => player.state.status === AudioPlayerStatus.Playing,
    activeSpeakers: () => listening.size,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      player.stop(true);
      connection.destroy();
    },
  };
}
