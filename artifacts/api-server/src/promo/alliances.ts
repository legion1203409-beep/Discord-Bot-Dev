import { pool } from "@workspace/db";
import { loadTicketConfig } from "../bot/db";
import { normalizeTicketConfig } from "../bot/ticket-config";
import { discordMessageUrl, extractInviteCodes, inviteUrl, cleanPromoText } from "./parse";

export interface PublicAllianceListing {
  id: string;
  name: string;
  description: string;
  inviteUrl: string | null;
  discordUrl: string;
  postedAt: string;
}

export interface PublicAlliancePage {
  items: PublicAllianceListing[];
  total: number;
}

export interface PublicAllianceSource {
  list(guildId: string, search?: string): Promise<PublicAlliancePage>;
}

type StateRow = {
  key: string;
  value: string;
  updated_at: Date | string;
};

type AllianceProgress = {
  status?: string;
  alliancePosted?: boolean;
  alliancePublicMessageId?: string;
  alliancePublicChannelId?: string;
  allianceInviteExpiresAt?: string | null;
  allianceInviteRemoved?: boolean;
  answers?: Record<string, unknown>;
};

function stringValue(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function postedAtFromMessageId(messageId: string, fallback: Date | string): string {
  if (/^\d{17,20}$/.test(messageId)) {
    try {
      const timestamp = Number((BigInt(messageId) >> 22n) + 1_420_070_400_000n);
      if (Number.isFinite(timestamp)) return new Date(timestamp).toISOString();
    } catch {
      // Use the persisted update timestamp for malformed legacy IDs.
    }
  }
  const parsed = new Date(fallback);
  return Number.isNaN(parsed.getTime()) ? new Date(0).toISOString() : parsed.toISOString();
}

export function projectPublishedAlliance(row: StateRow, guildId: string): PublicAllianceListing | null {
  let progress: AllianceProgress;
  try {
    progress = JSON.parse(row.value) as AllianceProgress;
  } catch {
    return null;
  }
  const messageId = stringValue(progress.alliancePublicMessageId, 30);
  const channelId = stringValue(progress.alliancePublicChannelId, 30);
  const answers = progress.answers && typeof progress.answers === "object" ? progress.answers : {};
  const name = stringValue(answers.server_name, 200) || "Comunitate parteneră";
  const description = cleanPromoText(stringValue(answers.description, 2_000), 1_200);
  const inviteCode = extractInviteCodes(stringValue(answers.invite, 500))[0];
  if (!messageId || !channelId) return null;

  return {
    id: `alliance-${messageId}`,
    name,
    description,
    inviteUrl: inviteCode ? inviteUrl(inviteCode) : null,
    discordUrl: discordMessageUrl(guildId, channelId, messageId),
    postedAt: postedAtFromMessageId(messageId, row.updated_at),
  };
}

export const publicAllianceSource: PublicAllianceSource = {
  async list(guildId, rawSearch) {
    const config = normalizeTicketConfig(await loadTicketConfig(guildId));
    if (config.allianceOwnerGuildId !== guildId || !config.alliancePublicChannelId) {
      return { items: [], total: 0 };
    }

    const search = rawSearch?.trim() || null;
    const where = `
      key LIKE 'ticket_progress:%'
      AND value::jsonb->>'status' = 'completed'
      AND value::jsonb->>'alliancePosted' = 'true'
      AND value::jsonb->>'alliancePublicChannelId' = $1
      AND NULLIF(value::jsonb->>'alliancePublicMessageId', '') IS NOT NULL
      AND COALESCE(value::jsonb->>'allianceInviteRemoved', 'false') <> 'true'
      AND (
        NULLIF(value::jsonb->>'allianceInviteExpiresAt', '') IS NULL
        OR (value::jsonb->>'allianceInviteExpiresAt')::timestamptz > now()
      )
      AND (
        $2::text IS NULL
        OR position(lower($2) in lower(concat_ws(
          ' ',
          value::jsonb#>>'{answers,server_name}',
          value::jsonb#>>'{answers,description}'
        ))) > 0
      )`;
    const [page, count] = await Promise.all([
      pool.query<StateRow>(
        `SELECT key, value, updated_at FROM bot_state WHERE ${where}
         ORDER BY updated_at DESC, key DESC LIMIT 100`,
        [config.alliancePublicChannelId, search],
      ),
      pool.query<{ total: string }>(
        `SELECT count(*) AS total FROM bot_state WHERE ${where}`,
        [config.alliancePublicChannelId, search],
      ),
    ]);
    return {
      items: page.rows
        .map((row) => projectPublishedAlliance(row, guildId))
        .filter((item): item is PublicAllianceListing => item !== null),
      total: Number(count.rows[0]?.total ?? 0),
    };
  },
};
