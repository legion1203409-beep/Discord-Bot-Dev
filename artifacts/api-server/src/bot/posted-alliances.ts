/** Anunțurile alianțelor deja publicate: unde sunt și cum primesc textul de acum din panou. */
import type { Client, Guild } from "discord.js";
import { pool } from "@workspace/db";
import { z } from "zod";
import { logger } from "../lib/logger";
import { ensureBotStateTable } from "./db";
import { getTicketConfig } from "./ticket-config";
import { allianceAnnouncementMessage, allianceAnnouncementText, fetchAllianceInviteStats } from "./ticket-ui";

const stateSchema = z.object({
  answers: z.record(z.string(), z.string()), applicantUsername: z.string().nullish(),
  alliancePublicMessageId: z.string().min(1), alliancePublicChannelId: z.string().min(1), allianceInviteRemoved: z.boolean().nullish(),
});
type Posted = { key: string; applicantId: string; state: z.infer<typeof stateSchema> };

/** Fără cele cu invitația expirată: acolo botul a scos deja linkul și nu trebuie pus la loc. */
export async function postedAlliances(guild: Guild): Promise<Posted[]> {
  await ensureBotStateTable();
  const { rows } = await pool.query<{ key: string; value: string }>("SELECT key, value FROM bot_state WHERE key LIKE 'ticket_progress:%' AND value LIKE '%alliancePublicMessageId%' ORDER BY key");
  return rows.flatMap(({ key, value }) => {
    let raw: unknown;
    try { raw = JSON.parse(value); } catch { return []; }
    const state = stateSchema.safeParse(raw), applicantId = key.split(":")[2] ?? "";
    return state.success && !state.data.allianceInviteRemoved && guild.channels.cache.has(state.data.alliancePublicChannelId) ? [{ key, applicantId, state: state.data }] : [];
  });
}

/** Câteva pe rând, ca răspunsul să vină repede; `next` spune de unde continuă. */
export async function updateAlliances(client: Client, guild: Guild, after: string, size = 6): Promise<{ next: string | null; failed: number }> {
  const all = (await postedAlliances(guild)).filter(({ key }) => key > after), batch = all.slice(0, size), config = getTicketConfig(guild.id);
  let failed = 0;
  for (const { applicantId, state } of batch) {
    try {
      const channel = await guild.channels.fetch(state.alliancePublicChannelId);
      if (!channel?.isTextBased()) continue;
      const message = await channel.messages.fetch(state.alliancePublicMessageId);
      const stats = await fetchAllianceInviteStats(client, state.answers.invite);
      const next = allianceAnnouncementMessage(allianceAnnouncementText(state.answers, state.applicantUsername ?? "Reprezentant", applicantId, config.allianceAnnouncementTemplate, stats, message.createdTimestamp), config);
      // Tag-ul de la publicare rămâne; o editare nu mai trimite notificări.
      const tag = /^(@everyone|@here|<@&\d+>)(?=\n|$)/.exec(message.content)?.[1], text = "content" in next ? next.content ?? "" : "";
      await message.edit({ embeds: [], ...next, content: [tag, text].filter(Boolean).join("\n").slice(0, 2_000), allowedMentions: { parse: [] } });
    } catch (error) {
      // Un anunț șters de mână nu mai e de actualizat.
      if ((error as { code?: unknown }).code === 10008) continue;
      failed++;
      logger.warn({ err: error, guildId: guild.id, messageId: state.alliancePublicMessageId }, "Posted alliance could not be updated");
    }
  }
  return { next: all.length > batch.length ? batch.at(-1)!.key : null, failed };
}
