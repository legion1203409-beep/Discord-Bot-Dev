/** Pornește verificarea periodică a invitațiilor publicate în director. */
import type { Client } from "discord.js";
import { logger } from "../lib/logger";
import { createInviteResolver } from "../promo/discord";
import { revalidateDirectory } from "./revalidate";
import { directoryStore } from "./store";

const FIRST_CHECK_MS = 90_000;
const CHECK_EVERY_MS = 10 * 60_000;

let timers: { first: ReturnType<typeof setTimeout>; every: ReturnType<typeof setInterval> } | null = null;
let running = false;

export function stopDirectoryMaintenance(): void {
  if (!timers) return;
  clearTimeout(timers.first);
  clearInterval(timers.every);
  timers = null;
}

export function startDirectoryMaintenance(client: Client): void {
  stopDirectoryMaintenance();

  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const result = await revalidateDirectory(
        directoryStore,
        createInviteResolver(client),
        { limit: 10, pauseMs: 400 },
      );
      if (result.removed) {
        logger.info(result, "Directory: listings hidden after repeated invalid invite checks");
      }
    } catch (error) {
      logger.warn({ error }, "Directory invite maintenance failed");
    } finally {
      running = false;
    }
  };

  timers = {
    first: setTimeout(() => void tick(), FIRST_CHECK_MS),
    every: setInterval(() => void tick(), CHECK_EVERY_MS),
  };
  timers.first.unref?.();
  timers.every.unref?.();
}
