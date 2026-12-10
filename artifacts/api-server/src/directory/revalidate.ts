/** Scoate din listă serverele a căror invitație nu mai merge (confirmat de două ori la rând). */
import type { InviteResolver } from "../promo/service";
import { notify, removedNotice } from "./notify";
import type { DirectoryStore } from "./store";

export const DIRECTORY_REVALIDATE_AFTER_MS = 6 * 3_600_000;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

type Store = Pick<DirectoryStore, "dueForRevalidation" | "setInviteStatus" | "removeDead" | "addNotification">;

export async function revalidateDirectory(
  store: Store, invites: InviteResolver,
  options: { limit?: number; pauseMs?: number; confirmMs?: number; send?: typeof notify } = {},
): Promise<{ checked: number; removed: number }> {
  const send = options.send ?? notify;
  const due = await store.dueForRevalidation(options.limit ?? 10, DIRECTORY_REVALIDATE_AFTER_MS);
  let removed = 0;
  for (const [index, item] of due.entries()) {
    if (index > 0 && options.pauseMs) await sleep(options.pauseMs);
    let result = await invites.resolve(item.inviteCode, { fresh: true });
    if (result.status === "invalid") {
      await sleep(options.confirmMs ?? 2_000);
      result = await invites.resolve(item.inviteCode, { fresh: true });
    }
    if (result.status === "invalid") {
      const gone = await store.removeDead(item.id);
      if (gone) {
        removed += 1;
        if (gone.submittedBy) await send(store, removedNotice(gone.submittedBy, gone.name));
      }
    } else if (result.status === "valid") {
      await store.setInviteStatus(item.id, "valid", { memberCount: result.memberCount, onlineCount: result.onlineCount });
    } else {
      // Discord n-a răspuns sau serverul e blocat: nu schimbăm nimic, doar amânăm următoarea verificare.
      await store.setInviteStatus(item.id, "unknown");
    }
  }
  return { checked: due.length, removed };
}
