/**
 * ♻️ Copia de siguranță a serverului și refacerea. Botul pune la loc doar ce
 * alege owner-ul și nu șterge nimic. Mesajele nu se salvează.
 */
import { ChannelType, OverwriteType, PermissionFlagsBits, type Guild, type GuildBasedChannel, type GuildChannelCreateOptions } from "discord.js";
import { logger } from "../lib/logger";
import { diffSnapshots, extendIdMap, remapSnapshot, type SavedChannel, type SavedRole, type Snapshot, type SnapshotDiff } from "./guard-core";
import { isVoiceRoom } from "./voice-rooms";
import { guardState, listQuarantined, loadBackup, saveBackup, setGuardState } from "./guard-store";

const mapKey = (guildId: string) => `guard_ids:${guildId}`;

function channelOf(channel: GuildBasedChannel): SavedChannel | null {
  // Camerele membrilor dispar singure; n-au ce căuta într-o copie.
  if (isVoiceRoom(channel.id)) return null;
  if (channel.isThread() || !("permissionOverwrites" in channel)) return null;
  const raw = channel as unknown as { topic?: string | null; nsfw?: boolean; rateLimitPerUser?: number | null; bitrate?: number; userLimit?: number; rawPosition: number };
  return {
    id: channel.id, name: channel.name, type: channel.type, parentId: channel.parentId ?? null, position: raw.rawPosition,
    topic: raw.topic ?? null, nsfw: raw.nsfw === true, slowmode: raw.rateLimitPerUser ?? 0, bitrate: raw.bitrate ?? null, userLimit: raw.userLimit ?? null,
    overwrites: channel.permissionOverwrites.cache.map((item) => ({ id: item.id, type: item.type, allow: item.allow.bitfield.toString(), deny: item.deny.bitfield.toString() })),
  };
}

export function snapshotOf(guild: Guild): Snapshot {
  return {
    roles: guild.roles.cache.filter((role) => role.id !== guild.id).map((role): SavedRole => ({
      id: role.id, name: role.name,
      colors: { primaryColor: role.colors?.primaryColor ?? role.color, secondaryColor: role.colors?.secondaryColor ?? null, tertiaryColor: role.colors?.tertiaryColor ?? null },
      hoist: role.hoist, mentionable: role.mentionable, permissions: role.permissions.bitfield.toString(), position: role.position, managed: role.managed,
      members: role.managed ? [] : role.members.map((member) => member.id),
    })),
    channels: guild.channels.cache.map(channelOf).filter((item): item is SavedChannel => item !== null),
  };
}

export async function takeBackup(guild: Guild, kind: Parameters<typeof saveBackup>[1]): Promise<string> {
  await guild.members.fetch().catch(() => null);
  return saveBackup(guild.id, kind, snapshotOf(guild));
}

async function currentBackup(guildId: string, backupId: string): Promise<Snapshot | null> {
  const saved = await loadBackup(guildId, backupId);
  return saved ? remapSnapshot(saved, await guardState<Record<string, string>>(mapKey(guildId)) ?? {}) : null;
}

export async function compareBackup(guild: Guild, backupId: string): Promise<SnapshotDiff | null> {
  const saved = await currentBackup(guild.id, backupId);
  return saved ? diffSnapshots(saved, snapshotOf(guild)) : null;
}

export type RestoreJob = { running: boolean; done: number; total: number; step: string; restored: string[]; failures: string[]; finishedAt: string | null };
const jobs = new Map<string, RestoreJob>();
export const restoreJob = (guildId: string): RestoreJob | null => jobs.get(guildId) ?? null;

const why = (error: unknown) => {
  const code = (error as { code?: unknown })?.code;
  if (code === 50013 || code === 50001) return "botul n-are voie (rol prea jos sau permisiune lipsă)";
  if (code === 30005 || code === 30013) return "serverul a ajuns la limita Discord";
  return error instanceof Error ? error.message.slice(0, 120) : "eroare Discord";
};

/** Reface ce s-a ales. Durează; cine o pornește din panou nu așteaptă, ci citește mersul cu restoreJob. */
export async function startRestore(guild: Guild, backupId: string, wanted: { roleIds: readonly string[]; channelIds: readonly string[] }): Promise<void> {
  if (jobs.get(guild.id)?.running) throw new Error("O refacere e deja în lucru. Așteaptă să termine.");
  const job: RestoreJob = { running: true, done: 0, total: 1, step: "Pregătesc", restored: [], failures: [], finishedAt: null };
  jobs.set(guild.id, job);
  try {
    const saved = await currentBackup(guild.id, backupId);
    if (!saved) throw new Error("Copia de siguranță nu mai există.");
    await runRestore(guild, saved, wanted, job)
      .catch((error: unknown) => { logger.error({ error, guildId: guild.id }, "Guard restore failed"); job.failures.push(`Refacerea s-a oprit: ${why(error)}`); })
      .finally(() => { job.running = false; job.finishedAt = new Date().toISOString(); });
  } catch (error) {
    jobs.delete(guild.id);
    throw error;
  }
}

async function runRestore(guild: Guild, saved: Snapshot, wanted: { roleIds: readonly string[]; channelIds: readonly string[] }, job: RestoreJob): Promise<void> {
  const reason = "Garda Regatului: refacere din copia de siguranță";
  await takeBackup(guild, "înainte de refacere");
  const me = guild.members.me;
  const allowed = me?.permissions.has(PermissionFlagsBits.Administrator) ? ~0n : me?.permissions.bitfield ?? 0n;
  const roles = saved.roles.filter((role) => wanted.roleIds.includes(role.id) && !role.managed);
  // Categoriile întâi: canalele au nevoie de ele.
  const channels = saved.channels.filter((channel) => wanted.channelIds.includes(channel.id))
    .sort((a, b) => Number(b.type === ChannelType.GuildCategory) - Number(a.type === ChannelType.GuildCategory) || a.position - b.position);
  const locked = new Set((await listQuarantined(guild.id)).map((item) => item.userId));
  const returning = roles.filter((role) => !guild.roles.cache.has(role.id)).reduce((sum, role) => sum + role.members.length, 0);
  job.total = Math.max(1, roles.length + channels.length + returning);

  let ids = await guardState<Record<string, string>>(mapKey(guild.id)) ?? {};
  const fresh = new Map<string, string>();
  const now = (id: string) => fresh.get(id) ?? id;
  const remember = async (from: string, to: string) => {
    fresh.set(from, to);
    ids = extendIdMap(ids, from, to);
    await setGuardState(mapKey(guild.id), ids);
  };

  const positions: Array<{ role: string; position: number }> = [];
  const ceiling = Math.max(1, (me?.roles.highest.position ?? 1) - 1);
  for (const role of roles) {
    job.step = `Rolul ${role.name}`;
    try {
      const permissions = BigInt(role.permissions) & allowed;
      const current = guild.roles.cache.get(role.id);
      if (current) {
        await current.edit({ name: role.name, permissions, colors: role.colors as never, hoist: role.hoist, mentionable: role.mentionable, reason });
      } else {
        const options = { name: role.name, permissions, hoist: role.hoist, mentionable: role.mentionable, reason };
        // Culorile duble cer un server cu boost; fără el, rolul revine cu prima culoare.
        const made = await guild.roles.create({ ...options, colors: role.colors as never })
          .catch(() => guild.roles.create({ ...options, colors: { primaryColor: role.colors.primaryColor } }));
        await remember(role.id, made.id);
        positions.push({ role: made.id, position: Math.min(role.position, ceiling) });
      }
      if (permissions !== BigInt(role.permissions)) job.failures.push(`Rolul ${role.name}: fără permisiunile pe care nici botul nu le are`);
      job.restored.push(`@${role.name}`);
    } catch (error) { job.failures.push(`Rolul ${role.name}: ${why(error)}`); }
    job.done += 1;
  }
  if (positions.length) await guild.roles.setPositions(positions).catch((error: unknown) => { job.failures.push(`Ordinea rolurilor: ${why(error)}`); });

  for (const channel of channels) {
    job.step = `Canalul ${channel.name}`;
    const overwrites = channel.overwrites.map((item) => ({ ...item, id: now(item.id) }))
      .filter((item) => (item.type === OverwriteType.Role ? guild.roles.cache.has(item.id) : guild.members.cache.has(item.id)))
      .map((item) => ({ id: item.id, type: item.type, allow: BigInt(item.allow) & allowed, deny: BigInt(item.deny) & allowed }));
    const parent = channel.parentId ? now(channel.parentId) : null;
    const parentId = parent && guild.channels.cache.has(parent) ? parent : null;
    try {
      const current = guild.channels.cache.get(channel.id);
      if (current && !current.isThread()) {
        await (current as unknown as { edit(options: object): Promise<unknown> }).edit({ name: channel.name, parent: parentId, permissionOverwrites: overwrites, reason });
      } else {
        const options = {
          name: channel.name, type: channel.type, permissionOverwrites: overwrites, position: channel.position, reason,
          ...(parentId ? { parent: parentId } : {}), ...(channel.topic ? { topic: channel.topic } : {}), ...(channel.nsfw ? { nsfw: true } : {}),
          ...(channel.slowmode ? { rateLimitPerUser: channel.slowmode } : {}),
          ...(channel.bitrate ? { bitrate: Math.min(channel.bitrate, guild.maximumBitrate) } : {}), ...(channel.userLimit ? { userLimit: channel.userLimit } : {}),
        } as GuildChannelCreateOptions;
        const made = await guild.channels.create(options);
        await remember(channel.id, made.id);
      }
      job.restored.push(`#${channel.name}`);
    } catch (error) { job.failures.push(`Canalul ${channel.name}: ${why(error)}`); }
    job.done += 1;
  }

  // Membrii își primesc rolurile înapoi, afară de cei din carantină.
  for (const role of roles) {
    const newId = fresh.get(role.id);
    if (!newId) continue;
    job.step = `Dau înapoi rolul ${role.name}`;
    let failed = 0;
    for (const userId of role.members) {
      const member = guild.members.cache.get(userId);
      if (member && !locked.has(userId)) await member.roles.add(newId, reason).catch(() => { failed += 1; });
      job.done += 1;
    }
    if (failed) job.failures.push(`Rolul ${role.name}: ${failed} membri nu l-au primit înapoi`);
  }
  job.done = job.total;
  job.step = "Gata";
}
