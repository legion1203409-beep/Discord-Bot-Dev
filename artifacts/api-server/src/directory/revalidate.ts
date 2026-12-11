/** Ascunde listările doar când expirarea invitației este cunoscută și a trecut. */
import { logger } from "../lib/logger";
import type { InviteResolver } from "../promo/service";
import { notify, removedNotice } from "./notify";
import type { DirectoryStore } from "./store";

export const DIRECTORY_REVALIDATE_AFTER_MS = 6 * 3_600_000;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

type Store = Pick<
  DirectoryStore,
  "dueForRevalidation" | "setInviteStatus" | "hideExpiredInvite" | "addNotification"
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

    if (item.inviteExpiresAt && item.inviteExpiresAt.getTime() <= Date.now()) {
      const hidden = await store.hideExpiredInvite(item.id, item.inviteCode);
      if (hidden) {
        removed += 1;
        if (hidden.submittedBy) await send(store, removedNotice(hidden.submittedBy, hidden.name));
      }
      continue;
    }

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

    if (result.status === "valid") {
      const counts = {
        memberCount: result.memberCount,
        onlineCount: result.onlineCount,
      };
      if (result.expiresAt === undefined) await store.setInviteStatus(item.id, "valid", counts);
      else await store.setInviteStatus(item.id, "valid", counts, result.expiresAt);
    } else if (result.status === "invalid") {
      // Discord nu distinge expirarea de revocare; confirmarea de invaliditate nu dovedește expirarea.
      await store.setInviteStatus(item.id, "unknown", undefined, item.inviteExpiresAt ?? null);
    } else if (result.status === "blocked") {
      await store.setInviteStatus(item.id, "unknown", {
        memberCount: result.memberCount,
        onlineCount: result.onlineCount,
      }, result.expiresAt ?? null);
    } else {
      // Discord nu spune dacă un cod lipsă a expirat sau a fost revocat; fără expirare cunoscută, păstrăm listarea.
      await store.setInviteStatus(item.id, "unknown");
    }
  }

  return { checked: due.length, removed };
}
