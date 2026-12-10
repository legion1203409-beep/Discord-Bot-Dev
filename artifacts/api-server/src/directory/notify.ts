/**
 * Directory notifications are stored for the Cronica account and also sent
 * privately through Discord when the bot can reach the user.
 */
import { getBotClient } from "../bot/index";
import type { DirectoryStore } from "./store";

export type DmSender = (userId: string, text: string) => Promise<void>;

export const discordDm: DmSender = async (userId, text) => {
  const client = getBotClient();
  if (!client) return;
  const user = await client.users.fetch(userId);
  await user.send({ content: text.slice(0, 1800), allowedMentions: { parse: [] } });
};

export type Notice = {
  userId: string;
  kind: "approved" | "rejected" | "review" | "promotion" | "removed";
  title: string;
  text: string;
  serverId: number | null;
};

export async function notify(
  store: Pick<DirectoryStore, "addNotification">,
  notice: Notice,
  dm: DmSender = discordDm,
): Promise<void> {
  try {
    await store.addNotification(notice);
  } catch {
    // A notification must not fail the action that triggered it.
  }
  try {
    await dm(notice.userId, `**${notice.title}**\n${notice.text}`);
  } catch {
    // The user may have disabled direct messages or the bot may be offline.
  }
}

export const approvedNotice = (userId: string, serverId: number, name: string): Notice => ({
  userId,
  kind: "approved",
  serverId,
  title: "Serverul tău a fost aprobat",
  text: `„${name}” apare acum în Cronica Cenușii.`,
});

export const rejectedNotice = (userId: string, serverId: number, name: string, reason: string | null): Notice => ({
  userId,
  kind: "rejected",
  serverId,
  title: "Serverul tău a fost respins",
  text: `„${name}” nu a fost aprobat.${reason ? ` Motiv: ${reason}` : ""} Îl poți retrimite după ce rezolvi.`,
});

export const reviewNotice = (userId: string, serverId: number, name: string, stars: number): Notice => ({
  userId,
  kind: "review",
  serverId,
  title: "Ai primit o evaluare",
  text: `„${name}” a primit ${stars} ${stars === 1 ? "stea" : "stele"}.`,
});

const PLAN_NAME = { premium: "Premium", featured: "Featured" } as const;

export const promotionNotice = (
  userId: string,
  serverId: number,
  name: string,
  plan: "premium" | "featured",
  endsAt: string,
): Notice => ({
  userId,
  kind: "promotion",
  serverId,
  title: `Promovare ${PLAN_NAME[plan]} activă`,
  text: `„${name}” are planul ${PLAN_NAME[plan]} până pe ${new Date(endsAt).toLocaleDateString("ro-RO", {
    day: "numeric",
    month: "long",
    year: "numeric",
  })}.`,
});

export const promotionEndedNotice = (userId: string, serverId: number, name: string, plan: "premium" | "featured"): Notice => ({
  userId,
  kind: "promotion",
  serverId,
  title: "Promovarea a expirat",
  text: `Planul ${PLAN_NAME[plan]} pentru „${name}” s-a încheiat. Serverul rămâne în listă.`,
});

export const removedNotice = (userId: string, name: string): Notice => ({
  userId,
  kind: "removed",
  serverId: null,
  title: "Listarea ta a fost ascunsă",
  text: `Invitația pentru „${name}” a fost invalidă la două verificări consecutive. Listarea nu mai apare public, dar recenziile și istoricul au fost păstrate. Actualizează invitația și retrimite listarea.`,
});
