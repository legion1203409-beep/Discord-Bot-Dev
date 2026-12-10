/** Pornește verificarea periodică a invitațiilor din director. Nu oprește niciodată botul dacă ceva nu merge. */
import type { Client } from "discord.js";
import { logger } from "../lib/logger";
import { createInviteResolver } from "../promo/discord";
import { revalidateDirectory } from "./revalidate";
import { directoryStore } from "./store";

let timers: { first: ReturnType<typeof setTimeout>; every: ReturnType<typeof setInterval> } | null = null;
let running = false;

export function stopDirectoryMaintenance(): void {
  if (!timers) return;
  clearTimeout(timers.first);
  clearInterval(timers.every);
  timers = null;
}

export async function startDirectoryMaintenance(client: Client): Promise<void> {
  stopDirectoryMaintenance();
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const result = await revalidateDirectory(directoryStore, createInviteResolver(client), { limit: 10, pauseMs: 400 });
      if (result.removed) logger.info(result, "Directory: servers with dead invites removed");
    } catch (error) {
      logger.warn({ error }, "Directory invite check failed");
    } finally {
      running = false;
    }
  };
  timers = { first: setTimeout(() => void tick(), 90_000), every: setInterval(() => void tick(), 10 * 60_000) };
  timers.first.unref?.();
  timers.every.unref?.();
}
