/** Rolurile primite când staff-ul apasă „Acceptă aplicația”; se aleg din panou, la Aplicații staff. */
import { PermissionFlagsBits, type Guild, type GuildMember, type Role } from "discord.js";
import { logger } from "../lib/logger";

export const MAX_ACCEPT_ROLES = 10;
/** Cu astea, cine e acceptat ar putea schimba tot serverul: se dau doar de mână. */
const tooStrong = (): ReadonlyArray<readonly [bigint, string]> => [
  [PermissionFlagsBits.Administrator, "Administrator"], [PermissionFlagsBits.ManageGuild, "Manage Server"], [PermissionFlagsBits.ManageRoles, "Manage Roles"],
  [PermissionFlagsBits.ManageChannels, "Manage Channels"], [PermissionFlagsBits.ManageWebhooks, "Manage Webhooks"],
];

export const normalizeAcceptRoles = (value: unknown): string[] =>
  [...new Set(Array.isArray(value) ? value.filter((id): id is string => typeof id === "string" && /^\d{5,25}$/.test(id)) : [])].slice(0, MAX_ACCEPT_ROLES);

/** De ce nu poate fi dat rolul; null = e bun. */
export function acceptRoleProblem(role: Role | null, guild: Guild, me: GuildMember): string | null {
  if (!role) return "Rolul nu mai există.";
  if (role.managed || role.id === guild.id) return "Rolul aparține unui bot sau serverului.";
  if (!me.permissions.has(PermissionFlagsBits.ManageRoles)) return "Botului îi lipsește permisiunea Manage Roles.";
  if (role.comparePositionTo(me.roles.highest) >= 0) return "E deasupra rolului botului.";
  const strong = tooStrong().find(([flag]) => role.permissions.has(flag));
  return strong ? `Are permisiunea ${strong[1]}, prea mare ca să fie dată automat.` : null;
}

/** Dă rolurile pe rând; unul care nu merge nu le oprește pe celelalte. */
export async function giveAcceptRoles(guild: Guild, userId: string, roleIds: readonly string[], actorId: string): Promise<{ given: string[]; failed: string[] }> {
  const given: string[] = [], failed: string[] = [];
  if (!roleIds.length) return { given, failed };
  const me = guild.members.me ?? await guild.members.fetchMe();
  const member = await guild.members.fetch({ user: userId, force: true }).catch(() => null);
  if (!member) return { given, failed: ["Membrul nu mai e pe server."] };
  for (const id of roleIds) {
    const role = await guild.roles.fetch(id).catch(() => null), problem = acceptRoleProblem(role, guild, me);
    if (problem) { failed.push(`${role ? `@${role.name}` : id}: ${problem}`); continue; }
    try {
      if (!member.roles.cache.has(id)) await member.roles.add(role!, `Aplicație de staff acceptată de ${actorId}`);
      given.push(id);
    } catch (err) {
      logger.warn({ err, guildId: guild.id, roleId: id }, "Accepted staff role could not be given");
      failed.push(`@${role!.name}: Discord nu a lăsat botul să-l dea.`);
    }
  }
  return { given, failed };
}
