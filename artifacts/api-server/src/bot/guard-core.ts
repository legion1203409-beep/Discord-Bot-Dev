/** Garda Regatului: bucăți pure (ce urmărim, când se trece limita, ce s-a stricat). */
import { AuditLogEvent, PermissionFlagsBits } from "discord.js";

export const GUARD_KINDS = ["channelDelete", "channelCreate", "roleDelete", "ban", "kick", "webhook", "botAdd", "adminGrant"] as const;
export type GuardKind = (typeof GUARD_KINDS)[number];
export type GuardLimits = Record<GuardKind, number>;

export const KIND_LABEL: Record<GuardKind, string> = {
  channelDelete: "canal șters", channelCreate: "canal creat", roleDelete: "rol șters", ban: "ban", kick: "kick",
  webhook: "webhook creat", botAdd: "bot adăugat", adminGrant: "putere de administrare dată",
};

const POWERS = PermissionFlagsBits.Administrator | PermissionFlagsBits.ManageGuild | PermissionFlagsBits.ManageRoles;
export const hasPower = (bits: bigint) => (bits & POWERS) !== 0n;
const bitsOf = (value: unknown): bigint => {
  try { return value === undefined || value === null ? 0n : BigInt(value as string); } catch { return 0n; }
};

export type GuardEvent = { kind: GuardKind; at: number; targetId: string | null; name: string; weight: number };
type AuditEntry = {
  action: AuditLogEvent;
  targetId: string | null;
  target?: unknown;
  changes?: ReadonlyArray<{ key: string; old?: unknown; new?: unknown }>;
  extra?: unknown;
};

const nameOf = (entry: AuditEntry): string => {
  const target = entry.target as { name?: unknown; username?: unknown } | null | undefined;
  const change = entry.changes?.find((item) => item.key === "name");
  const found = [target?.username, target?.name, change?.old, change?.new].find((item) => typeof item === "string" && item);
  return String(found ?? entry.targetId ?? "necunoscut").slice(0, 100);
};

/** Ce fel de acțiune periculoasă e o intrare din jurnalul Discord; null dacă nu ne interesează. */
export function classifyAudit(entry: AuditEntry, roleBits: (roleId: string) => bigint, at = Date.now()): GuardEvent | null {
  const event = (kind: GuardKind, weight = 1, name = nameOf(entry)): GuardEvent => ({ kind, at, targetId: entry.targetId, name, weight });
  const change = (key: string) => entry.changes?.find((item) => item.key === key);
  switch (entry.action) {
    case AuditLogEvent.ChannelDelete: return event("channelDelete");
    case AuditLogEvent.ChannelCreate: return event("channelCreate");
    case AuditLogEvent.RoleDelete: return event("roleDelete");
    case AuditLogEvent.MemberBanAdd: return event("ban");
    case AuditLogEvent.MemberKick: return event("kick");
    case AuditLogEvent.MemberPrune: {
      const removed = Number((entry.extra as { removed?: unknown } | null)?.removed ?? 1);
      return event("kick", Math.max(1, Number.isFinite(removed) ? removed : 1), "curățare de membri");
    }
    case AuditLogEvent.WebhookCreate: return event("webhook");
    case AuditLogEvent.BotAdd: return event("botAdd");
    case AuditLogEvent.RoleCreate: return hasPower(bitsOf(change("permissions")?.new)) ? event("adminGrant") : null;
    case AuditLogEvent.RoleUpdate: {
      const permissions = change("permissions");
      return permissions && hasPower(bitsOf(permissions.new) & ~bitsOf(permissions.old)) ? event("adminGrant") : null;
    }
    case AuditLogEvent.MemberRoleUpdate: {
      const added = change("$add")?.new;
      const roles = Array.isArray(added) ? added as Array<{ id?: string; name?: string }> : [];
      const strong = roles.find((role) => role.id && hasPower(roleBits(role.id)));
      return strong ? event("adminGrant", 1, `${nameOf(entry)} a primit ${strong.name ?? "un rol"}`) : null;
    }
    default: return null;
  }
}

/**
 * Cine a trecut limita. Limita e „maximum”: 3 = a patra acțiune o trece; 0 = nu
 * urmărim. Se prinde și cine amestecă: câte puțin din mai multe, sub fiecare limită.
 */
export function overLimit(events: readonly GuardEvent[], limits: GuardLimits, windowMs: number, now: number): string | null {
  let mixed = 0;
  const parts: string[] = [];
  for (const kind of GUARD_KINDS) {
    const limit = limits[kind];
    if (!limit) continue;
    const total = events.filter((item) => item.kind === kind && now - item.at <= windowMs).reduce((sum, item) => sum + item.weight, 0);
    if (total > limit) return `${KIND_LABEL[kind]} × ${total} (maximum ${limit})`;
    if (total) { mixed += total / (limit + 1); parts.push(`${KIND_LABEL[kind]} × ${total}`); }
  }
  return mixed >= 1.5 ? `mai multe acțiuni deodată: ${parts.join(", ")}` : null;
}

/* ---------------- Copia de siguranță ---------------- */

export type SavedOverwrite = { id: string; type: number; allow: string; deny: string };
export type SavedRole = {
  id: string; name: string; colors: { primaryColor: number; secondaryColor: number | null; tertiaryColor: number | null };
  hoist: boolean; mentionable: boolean; permissions: string; position: number; managed: boolean; members: string[];
};
export type SavedChannel = {
  id: string; name: string; type: number; parentId: string | null; position: number; topic: string | null; nsfw: boolean;
  slowmode: number; bitrate: number | null; userLimit: number | null; overwrites: SavedOverwrite[];
};
export type Snapshot = { roles: SavedRole[]; channels: SavedChannel[] };
export type DiffItem = { id: string; name: string; type?: number; what: string[] };
export type SnapshotDiff = { missingRoles: DiffItem[]; missingChannels: DiffItem[]; changedRoles: DiffItem[]; changedChannels: DiffItem[]; newRoles: DiffItem[]; newChannels: DiffItem[] };

const overwriteKey = (list: readonly SavedOverwrite[]) => list
  .filter((item) => item.allow !== "0" || item.deny !== "0").map((item) => `${item.id}:${item.allow}:${item.deny}`).sort().join("|");

export function diffSnapshots(saved: Snapshot, now: Snapshot): SnapshotDiff {
  const roles = new Map(now.roles.map((role) => [role.id, role]));
  const channels = new Map(now.channels.map((channel) => [channel.id, channel]));
  const out: SnapshotDiff = { missingRoles: [], missingChannels: [], changedRoles: [], changedChannels: [], newRoles: [], newChannels: [] };
  for (const role of saved.roles) {
    const current = roles.get(role.id);
    if (!current) {
      // Rolurile boților nu se pot reface: apar singure când botul e adus înapoi.
      if (!role.managed) out.missingRoles.push({ id: role.id, name: role.name, what: role.members.length ? [`${role.members.length} membri îl aveau`] : [] });
      continue;
    }
    const what: string[] = [];
    if (current.name !== role.name) what.push(`nume: ${current.name}`);
    if (current.permissions !== role.permissions) what.push("permisiuni");
    if (JSON.stringify(current.colors) !== JSON.stringify(role.colors)) what.push("culoare");
    if (what.length && !role.managed) out.changedRoles.push({ id: role.id, name: role.name, what });
  }
  for (const channel of saved.channels) {
    const current = channels.get(channel.id);
    if (!current) { out.missingChannels.push({ id: channel.id, name: channel.name, type: channel.type, what: [] }); continue; }
    const what: string[] = [];
    if (current.name !== channel.name) what.push(`nume: ${current.name}`);
    if (current.parentId !== channel.parentId) what.push("categorie");
    if (overwriteKey(current.overwrites) !== overwriteKey(channel.overwrites)) what.push("permisiuni");
    if (what.length) out.changedChannels.push({ id: channel.id, name: channel.name, type: channel.type, what });
  }
  const savedRoles = new Set(saved.roles.map((role) => role.id));
  const savedChannels = new Set(saved.channels.map((channel) => channel.id));
  out.newRoles = now.roles.filter((role) => !savedRoles.has(role.id)).map(({ id, name }) => ({ id, name, what: [] }));
  out.newChannels = now.channels.filter((channel) => !savedChannels.has(channel.id)).map(({ id, name, type }) => ({ id, name, type, what: [] }));
  return out;
}

/** Ce am refăcut are ID nou; copia veche trebuie citită cu ID-urile de acum. */
export function remapSnapshot(snapshot: Snapshot, ids: Readonly<Record<string, string>>): Snapshot {
  const now = (id: string) => ids[id] ?? id;
  return {
    roles: snapshot.roles.map((role) => ({ ...role, id: now(role.id) })),
    channels: snapshot.channels.map((channel) => ({
      ...channel, id: now(channel.id), parentId: channel.parentId ? now(channel.parentId) : null,
      overwrites: channel.overwrites.map((item) => ({ ...item, id: now(item.id) })),
    })),
  };
}

/** Adaugă o refacere în hartă, și pentru ce fusese deja refăcut o dată. */
export function extendIdMap(ids: Record<string, string>, from: string, to: string): Record<string, string> {
  const next: Record<string, string> = { [from]: to };
  for (const [key, value] of Object.entries(ids)) next[key] = value === from ? to : value;
  next[from] = to;
  return next;
}
