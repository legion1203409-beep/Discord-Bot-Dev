/** Notifies owners about expired promotion plans, at most once every 10 minutes. */
import { notify, promotionEndedNotice } from "./notify";
import type { DirectoryStore } from "./store";

let last = 0;

export async function sweepExpired(
  store: Pick<DirectoryStore, "takeExpiredPromotions" | "addNotification">,
  now = Date.now(),
  send: typeof notify = notify,
): Promise<void> {
  if (now - last < 10 * 60_000) return;
  try {
    const expired = await store.takeExpiredPromotions();
    last = now;
    for (const promo of expired) {
      if (promo.submittedBy) {
        await send(store, promotionEndedNotice(promo.submittedBy, promo.serverId, promo.serverName, promo.plan));
      }
    }
  } catch {
    // Do not advance the sweep time after a database error; the next request retries.
  }
}

export const resetSweepForTests = () => {
  last = 0;
};
