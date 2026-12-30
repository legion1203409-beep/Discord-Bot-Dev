/**
 * 🎭 Simularea de atac și 🔑 verificarea puterilor. Simularea doar citește: spune
 * pe cine din staff ar putea opri garda și ce o încurcă. Puterile se iau de pe un
 * rol doar când alege owner-ul, după o copie de siguranță.
 */
import { OverwriteType, PermissionFlagsBits, type Guild } from "discord.js";
import type { ModerationConfig } from "../moderation/config";
import { isGuardOwner, isTrusted, quarantineSetup } from "./guard";
import { takeBackup } from "./guard-backup";

export const POWERS = {
  Administrator: { label: "Administrator", risk: "poate face orice pe server" },
  ManageGuild: { label: "Gestionează serverul", risk: "poate schimba serverul și aduce boți" },
  ManageRoles: { label: "Gestionează rolurile", risk: "poate șterge roluri și da puteri altora" },
  ManageChannels: { label: "Gestionează canalele", risk: "poate șterge canale" },
  ManageWebhooks: { label: "Gestionează webhook-urile", risk: "poate posta în numele oricui" },
  BanMembers: { label: "Interzice membri", risk: "poate bana în serie" },
  KickMembers: { label: "Dă afară membri", risk: "poate da afară în serie" },
  MentionEveryone: { label: "Menționează @everyone", risk: "poate da tag la tot serverul" },
  ModerateMembers: { label: "Dă timeout", risk: "poate da mute direct din Discord, fără dosar la bot" },
  ManageMessages: { label: "Gestionează mesajele", risk: "poate șterge mesajele altora direct din Discord" },
  ManageNicknames: { label: "Gestionează poreclele", risk: "poate schimba porecla altora direct din Discord" },
} as const;
export type Power = keyof typeof POWERS;
export const POWER_KEYS = Object.keys(POWERS) as [Power, ...Power[]];
/** Ce contează la oprirea unui atac; un tag la @everyone sau un mesaj șters nu strică serverul. */
const HARMLESS: readonly Power[] = ["MentionEveryone", "ModerateMembers", "ManageMessages", "ManageNicknames"];
const DESTRUCTIVE = POWER_KEYS.filter((key) => !HARMLESS.includes(key));
/** Ce n-ar trebui să aibă nimeni sub ultimul grad din scară. */
const HEAVY: readonly Power[] = ["Administrator", "ManageGuild", "ManageRoles", "ManageChannels", "ManageWebhooks"];

export function powersIn(bits: bigint, keys: readonly Power[] = POWER_KEYS): Power[] {
  return keys.filter((key) => (bits & PermissionFlagsBits[key]) !== 0n);
}

export type DrillRow = {
  userId: string; name: string; bot: boolean;
  /** stop = îl oprește complet; partial = îi rămâne ceva; no = nu poate; safe = garda nu-l urmărește. */
  verdict: "stop" | "partial" | "no" | "safe"; why: string; powers: string[];
};

export function drill(guild: Guild, settings: ModerationConfig["guard"], ready: boolean): DrillRow[] {
  const rows: DrillRow[] = [];
  const me = guild.members.me;
  const everyone = guild.roles.everyone.permissions.bitfield;
  for (const member of guild.members.cache.values()) {
    if (member.id === me?.id) continue;
    const roles = [...member.roles.cache.values()].filter((role) => role.id !== guild.id);
    const all = roles.reduce((bits, role) => bits | role.permissions.bitfield, everyone);
    const powers = powersIn(all, DESTRUCTIVE);
    if (!powers.length) continue;
    const base = { userId: member.id, name: member.displayName, bot: member.user.bot, powers: powers.map((key) => POWERS[key].label) };
    if (isGuardOwner(guild, member.id)) { rows.push({ ...base, verdict: "safe", why: "Owner. Garda nu-l atinge niciodată." }); continue; }
    if (isTrusted(guild, settings, member.id)) { rows.push({ ...base, verdict: "safe", why: "Om de încredere: garda nu-l urmărește. Dacă i se fură contul, nu-l oprește nimeni." }); continue; }
    if (member.user.bot) {
      if (!settings.actOnBots) rows.push({ ...base, verdict: "no", why: "Bot: garda doar te anunță. Pornește „Oprește și boții” ca să-l poată scoate." });
      else rows.push(member.kickable ? { ...base, verdict: "stop", why: "Bot: ar fi scos de pe server." } : { ...base, verdict: "no", why: "Bot cu rolul peste al meu: nu-l pot scoate." });
      continue;
    }
    const stuck = roles.filter((role) => (role.managed || !role.editable) && powersIn(role.permissions.bitfield, DESTRUCTIVE).length);
    const left = stuck.reduce((bits, role) => bits | role.permissions.bitfield, everyone);
    const remaining = powersIn(left, DESTRUCTIVE);
    const open = [...guild.channels.cache.values()].filter((channel) => {
      if (channel.isThread() || !("permissionOverwrites" in channel)) return false;
      const own = channel.permissionOverwrites.cache.get(member.id);
      return own?.type === OverwriteType.Member && powersIn(own.allow.bitfield, HEAVY).length > 0;
    });
    const notes: string[] = [];
    if (stuck.length) notes.push(`nu-i pot lua ${stuck.map((role) => `@${role.name}`).join(", ")} (${stuck.some((role) => !role.managed) ? "rol peste al meu" : "rol legat de Discord"})`);
    if (powersIn(everyone, DESTRUCTIVE).length) notes.push("@everyone are puteri periculoase, deci îi rămân");
    if (open.length) notes.push(`are puteri date direct pe ${open.slice(0, 3).map((channel) => `#${channel.name}`).join(", ")}${open.length > 3 ? ` și încă ${open.length - 3}` : ""}`);
    if (settings.mode === "alert") notes.push("garda e pe „Doar mă anunță”, deci așteaptă butonul tău");
    if (!notes.length) {
      rows.push({ ...base, verdict: "stop", why: ready ? "I-aș lua toate rolurile și ar rămâne doar în carantină." : "I-aș lua toate rolurile, dar camera de carantină nu e pregătită, deci ar primi timeout." });
      continue;
    }
    const nothingTaken = remaining.length === powers.length;
    rows.push({ ...base, verdict: nothingTaken ? "no" : "partial", why: `${notes.join("; ")}.`.replace(/^./, (letter) => letter.toUpperCase()) });
  }
  const order = { no: 0, partial: 1, safe: 2, stop: 3 };
  return rows.sort((a, b) => order[a.verdict] - order[b.verdict] || a.name.localeCompare(b.name, "ro"));
}

export type PowerRow = { roleId: string; name: string; members: number; editable: boolean; powers: Array<{ key: Power; label: string; risk: string; tooMuch: boolean }>; note: string };

export function rolePowers(guild: Guild, config: Pick<ModerationConfig, "guard" | "staffRanks">): PowerRow[] {
  const ranks = config.staffRanks.ranks;
  const rows: PowerRow[] = [];
  for (const role of [...guild.roles.cache.values()].sort((a, b) => b.position - a.position)) {
    if (role.managed) continue;
    const isEveryone = role.id === guild.id;
    const powers = powersIn(role.permissions.bitfield);
    if (!powers.length) continue;
    const members = isEveryone ? guild.memberCount : role.members.filter((member) => !isGuardOwner(guild, member.id)).size;
    const rank = ranks.findIndex((item) => item.roleId === role.id);
    const lowRank = rank >= 0 && rank < ranks.length - 1;
    const bots = isEveryone ? [] : [...role.members.values()].filter((member) => member.user?.bot);
    const tooMuch = (key: Power) => isEveryone || (lowRank && HEAVY.includes(key)) || (key === "Administrator" && members > 3);
    rows.push({
      roleId: role.id, name: role.name, members, editable: role.editable,
      powers: powers.map((key) => ({ key, ...POWERS[key], tooMuch: tooMuch(key) })),
      note: isEveryone ? "Le are tot serverul!" : !role.editable ? "Rol peste al botului: îl schimbi tu, din Discord."
        : bots.length ? `Îl are și un bot (${bots.slice(0, 3).map((member) => member.displayName).join(", ")}). Dacă îi iei puterile, s-ar putea să nu mai meargă.`
        : lowRank ? `Grad de staff sub ${ranks[ranks.length - 1]!.name}.` : !members ? "Nu-l are nimeni acum." : "",
    });
  }
  const flagged = (row: PowerRow) => Number(row.powers.some((power) => power.tooMuch));
  return rows.sort((a, b) => flagged(b) - flagged(a));
}

export async function guardAudit(guild: Guild, config: Pick<ModerationConfig, "guard" | "staffRanks">) {
  await guild.members.fetch();
  const ready = Boolean(await quarantineSetup(guild));
  return { drill: drill(guild, config.guard, ready), roles: rolePowers(guild, config) };
}

/** Ia puterile alese de pe un rol. Întâi copia: „Pune la loc” le poate da înapoi. */
export async function removePowers(guild: Guild, roleId: string, powers: readonly Power[], by: string): Promise<{ name: string; removed: string[] }> {
  const role = guild.roles.cache.get(roleId);
  if (!role) throw new Error("Rolul nu mai există.");
  if (role.managed) throw new Error("Rolul e al unui bot; se schimbă doar din Discord.");
  if (!role.editable) throw new Error("Rolul e peste al botului. Urcă rolul botului sau schimbă-l tu, din Discord.");
  const present = powers.filter((key) => (role.permissions.bitfield & PermissionFlagsBits[key]) !== 0n);
  if (!present.length) throw new Error("Rolul nu mai are puterile alese. Verifică din nou.");
  await takeBackup(guild, "manual");
  const next = present.reduce((bits, key) => bits & ~PermissionFlagsBits[key], role.permissions.bitfield);
  await role.setPermissions(next, `Verificarea puterilor, hotărât de ${by}`);
  return { name: role.name, removed: present.map((key) => POWERS[key].label) };
}
