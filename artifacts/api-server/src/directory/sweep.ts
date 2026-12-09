/** Anunță că a expirat o promovare; rulează cel mult o dată la 10 minute, când cineva cere lista. */
import { notify, promotionEndedNotice } from "./notify";
import type { DirectoryStore } from "./store";

let last = 0;
export async function sweepExpired(store: Pick<DirectoryStore, "takeExpiredPromotions" | "addNotification">, now = Date.now(), send: typeof notify = notify): Promise<void> {
  if (now - last < 10 * 60_000) return;
  last = now;
  try {
    for (const promo of await store.takeExpiredPromotions()) {
      if (promo.submittedBy) await send(store, promotionEndedNotice(promo.submittedBy, promo.serverId, promo.serverName, promo.plan));
    }
  } catch { /* se reia data viitoare */ }
}
export const resetSweepForTests = () => { last = 0; };
