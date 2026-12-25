/**
 * Setările serverului, ținute minte câteva secunde: pentru lucrurile care
 * rulează la fiecare mesaj (fazan, dragon), ca să nu citim baza la fiecare.
 */
import type { ModerationConfig } from "../moderation/config";
import { getConfig } from "./moderation/engine";

const cache = new Map<string, { at: number; config: ModerationConfig }>();
const TTL_MS = 30_000;

export async function getConfigCached(guildId: string): Promise<ModerationConfig> {
  const hit = cache.get(guildId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.config;
  const config = await getConfig(guildId);
  cache.set(guildId, { at: Date.now(), config });
  return config;
}

/** După o salvare din panou: data viitoare citim din nou. */
export function forgetCachedConfig(guildId: string): void {
  cache.delete(guildId);
}
