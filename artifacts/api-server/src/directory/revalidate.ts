/** Ascunde listările cu invitații confirmate invalide de două ori consecutiv. */
import { logger } from "../lib/logger";
import type { InviteResolver } from "../promo/service";
import { notify, removedNotice } from "./notify";
import type { DirectoryStore } from "./store";

export const DIRECTORY_REVALIDATE_AFTER_MS = 6 * 3_600_000;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

type Store = Pick<
  DirectoryStore,
  "dueForRevalidation" | "setInviteStatus" | "hideDeadInvite" | "addNotification"
>;

export async function revalidateDirectory(
  store: Store,
  invites: InviteResolver,
  options: { limit?: number; pauseMs?: number; confirmMs?: number; send?: typeof notify } = {},
): Promise<{ checked: number; removed: number }> {
  const send = options.send ?? notify;
  const due = await store.dueForRevalidation(options.limit ?? 10, DIRECTORY_REVALIDATE_AFTER_MS);
  let removed = 0;

  for (const [index, item] of due.entries()) {
    if (index > 0 && options.pauseMs) await sleep(options.pauseMs);

    let result;
    try {
      result = await invites.resolve(item.inviteCode, { fresh: true });
      if (result.status === "invalid") {
        await sleep(options.confirmMs ?? 2_000);
        result = await invites.resolve(item.inviteCode, { fresh: true });
      }
    } catch (error) {
      logger.warn({ error, listingId: item.id }, "Directory invite revalidation failed; listing kept");
      await store.setInviteStatus(item.id, "unknown");
      continue;
    }

    if (result.status === "invalid") {
      const hidden = await store.hideDeadInvite(item.id, item.inviteCode);
      if (hidden) {
        removed += 1;
        if (hidden.submittedBy) await send(store, removedNotice(hidden.submittedBy, hidden.name));
      }
    } else if (result.status === "valid") {
      await store.setInviteStatus(item.id, "valid", {
        memberCount: result.memberCount,
        onlineCount: result.onlineCount,
      });
    } else {
      // Discord nu a confirmat că invitația este invalidă; păstrăm listarea.
      await store.setInviteStatus(item.id, "unknown");
    }
  }

  return { checked: due.length, removed };
}
