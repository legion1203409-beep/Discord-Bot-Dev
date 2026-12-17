/**
 * Asistentul de configurare: AI-ul propune un plan mic (roluri noi, comenzi de
 * staff, roluri de staff, grade în scara staffului), noi îl curățăm aici, iar
 * proprietarul îl aplică cu un buton. Nimic din ce scrie AI-ul nu ajunge direct
 * în configurare sau în Discord: doar ce trece prin normalizePlan.
 */
import { z } from "zod";
import type { ModerationConfig } from "./config";

export const ASSISTANT_COMMANDS = ["warn", "mute", "unmute", "kick", "ban", "nick", "role", "purge", "slowmode", "lock", "unlock"] as const;
export type AssistantCommand = typeof ASSISTANT_COMMANDS[number];

export const COMMAND_TEXT: Record<AssistantCommand, string> = {
  warn: "avertismente", mute: "mute", unmute: "scos mute", kick: "kick", ban: "ban", nick: "schimbat porecla",
  role: "dat/scos roluri", purge: "șters mesaje", slowmode: "slowmode", lock: "blocat canale", unlock: "deblocat canale",
};

const SNOWFLAKE = /^\d{17,20}$/;
const KEY = /^[a-z][a-z0-9_-]{0,39}$/;
const count = (max: number) => z.coerce.number().int().min(0).max(max).catch(0);

/** Ce acceptăm de la AI: îngăduitor la formă, strict la ce păstrăm. */
export const rawPlanSchema = z.object({
  summary: z.string().catch(""),
  newRoles: z.array(z.object({ key: z.string(), name: z.string(), color: z.string().optional().catch(undefined) })).catch([]),
  grants: z.array(z.object({ role: z.string(), commands: z.array(z.string()).catch([]) })).catch([]),
  staffRoles: z.array(z.string()).catch([]),
  ranks: z.array(z.object({
    role: z.string(), name: z.string(), position: z.enum(["bottom", "top"]).catch("top"),
    keepMessages: count(100_000), keepVoiceMinutes: count(10_080), keepActions: count(10_000),
    promoteMessages: count(100_000), promoteVoiceMinutes: count(10_080), promoteActions: count(10_000),
  })).catch([]),
}).passthrough();

export const assistantPlanSchema = z.object({
  summary: z.string().max(400),
  newRoles: z.array(z.object({ key: z.string().regex(KEY), name: z.string().trim().min(1).max(100), color: z.number().int().min(0).max(0xffffff).nullable() })).max(5),
  grants: z.array(z.object({ role: z.string().min(1).max(40), commands: z.array(z.enum(ASSISTANT_COMMANDS)).min(1).max(11) })).max(10),
  staffRoles: z.array(z.string().min(1).max(40)).max(10),
  ranks: z.array(z.object({
    role: z.string().min(1).max(40), name: z.string().trim().min(1).max(60), position: z.enum(["bottom", "top"]),
    keepMessages: z.number().int().min(0).max(100_000), keepVoiceMinutes: z.number().int().min(0).max(10_080), keepActions: z.number().int().min(0).max(10_000),
    promoteMessages: z.number().int().min(0).max(100_000), promoteVoiceMinutes: z.number().int().min(0).max(10_080), promoteActions: z.number().int().min(0).max(10_000),
  })).max(5),
}).strict();
export type AssistantPlan = z.infer<typeof assistantPlanSchema>;

export type GuildRoleInfo = { id: string; name: string; managed?: boolean };
export type AssistantContext = { guildId: string; roles: GuildRoleInfo[] };

const slug = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);

function parseColor(value?: string): number | null {
  const match = value?.trim().match(/^#?([0-9a-f]{6})$/i);
  return match ? parseInt(match[1]!, 16) : null;
}

/**
 * Curăță planul: păstrează doar referințe la roluri noi din plan sau la roluri
 * reale ale serverului (nu @everyone, nu roluri de boți), comenzi cunoscute,
 * fără dubluri. Un rol nou cu numele unui rol existent devine rolul existent.
 */
export function normalizePlan(raw: unknown, ctx: AssistantContext): AssistantPlan {
  const plan = rawPlanSchema.parse(raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {});
  const usable = ctx.roles.filter((role) => role.id !== ctx.guildId && !role.managed);
  const byId = new Map(usable.map((role) => [role.id, role]));
  const byName = new Map(usable.map((role) => [role.name.trim().toLowerCase(), role.id]));

  const newRoles: AssistantPlan["newRoles"] = [];
  const alias = new Map<string, string>();
  for (const item of plan.newRoles) {
    const name = item.name.trim().slice(0, 100);
    if (!name || name.toLowerCase() === "@everyone") continue;
    const key = KEY.test(item.key) ? item.key : slug(item.key) || slug(name);
    if (!key || !KEY.test(key)) continue;
    const existing = byName.get(name.toLowerCase());
    if (existing) { alias.set(key, existing); continue; }
    if (newRoles.some((role) => role.key === key) || newRoles.length >= 5) continue;
    newRoles.push({ key, name, color: parseColor(item.color) });
  }
  const resolve = (ref: string): string | null => {
    const value = ref.trim();
    if (alias.has(value)) return alias.get(value)!;
    if (newRoles.some((role) => role.key === value)) return value;
    if (SNOWFLAKE.test(value)) return byId.has(value) ? value : null;
    return byName.get(value.toLowerCase()) ?? null;
  };

  const grants = new Map<string, Set<AssistantCommand>>();
  for (const grant of plan.grants) {
    const role = resolve(grant.role);
    if (!role) continue;
    const commands = grant.commands.filter((name): name is AssistantCommand => (ASSISTANT_COMMANDS as readonly string[]).includes(name));
    if (!commands.length) continue;
    const set = grants.get(role) ?? new Set();
    commands.forEach((name) => set.add(name));
    grants.set(role, set);
  }
  const staffRoles = [...new Set(plan.staffRoles.map(resolve).filter((role): role is string => Boolean(role)))];
  const ranks: AssistantPlan["ranks"] = [];
  for (const rank of plan.ranks) {
    const role = resolve(rank.role);
    const name = rank.name.trim().slice(0, 60);
    if (!role || !name || ranks.some((item) => item.role === role) || ranks.length >= 5) continue;
    ranks.push({ ...rank, role, name });
  }
  return {
    summary: plan.summary.trim().slice(0, 400),
    newRoles: newRoles.filter((role) => [...grants.keys(), ...staffRoles, ...ranks.map((rank) => rank.role)].includes(role.key)),
    grants: [...grants].slice(0, 10).map(([role, commands]) => ({ role, commands: ASSISTANT_COMMANDS.filter((name) => commands.has(name)) })),
    staffRoles: staffRoles.slice(0, 10),
    ranks,
  };
}

export const planIsEmpty = (plan: AssistantPlan) => !plan.grants.length && !plan.staffRoles.length && !plan.ranks.length;

/** Verifică un plan trimis înapoi de site înainte de aplicare. */
export function checkPlan(plan: AssistantPlan, ctx: AssistantContext): string | null {
  const keys = new Set(plan.newRoles.map((role) => role.key));
  const ids = new Set(ctx.roles.filter((role) => role.id !== ctx.guildId && !role.managed).map((role) => role.id));
  const refs = [...plan.grants.map((grant) => grant.role), ...plan.staffRoles, ...plan.ranks.map((rank) => rank.role)];
  const bad = refs.find((ref) => !keys.has(ref) && !ids.has(ref));
  if (bad) return "Planul se referă la un rol care nu mai există. Fă un plan nou.";
  if (planIsEmpty(plan)) return "Planul e gol.";
  return null;
}

function rankId(name: string, taken: Set<string>) {
  const base = slug(name) || "grad";
  let id = base;
  for (let n = 2; taken.has(id); n += 1) id = `${base.slice(0, 36)}-${n}`;
  taken.add(id);
  return id;
}

/** Aplică planul pe configurare, cu rolurile noi deja create (cheie → ID). */
export function applyPlanToConfig(config: ModerationConfig, plan: AssistantPlan, created: Record<string, string>) {
  const id = (ref: string) => created[ref] ?? ref;
  const notes: string[] = [];
  const next: ModerationConfig = structuredClone(config);

  if (plan.grants.length) {
    next.manualTools.enabled = true;
    for (const grant of plan.grants) {
      for (const command of grant.commands) {
        const list = next.manualTools.commandGrants[command] ?? [];
        if (!list.includes(id(grant.role))) next.manualTools.commandGrants[command] = [...list, id(grant.role)].slice(0, 100);
      }
    }
    const turnedOn = next.manualTools.disabledCommands.filter((name) => plan.grants.some((grant) => (grant.commands as string[]).includes(name)));
    if (turnedOn.length) {
      next.manualTools.disabledCommands = next.manualTools.disabledCommands.filter((name) => !turnedOn.includes(name));
      notes.push(`Am repornit comenzile oprite: ${turnedOn.map((name) => `/${name}`).join(", ")}.`);
    }
  }
  for (const ref of plan.staffRoles) {
    if (!next.permissions.staffRoleIds.includes(id(ref))) next.permissions.staffRoleIds = [...next.permissions.staffRoleIds, id(ref)].slice(0, 100);
  }
  if (plan.ranks.length) {
    const ranks = [...next.staffRanks.ranks];
    const taken = new Set(ranks.map((rank) => rank.id));
    for (const rank of plan.ranks) {
      if (ranks.some((item) => item.roleId === id(rank.role))) { notes.push(`${rank.name} era deja în scara de grade.`); continue; }
      if (ranks.length >= 10) { notes.push("Scara de grade are deja 10 grade; n-am mai adăugat."); break; }
      const { role, position, name, ...limits } = rank;
      const entry = { id: rankId(name, taken), name, roleId: id(role), ...limits };
      if (position === "bottom") ranks.unshift(entry); else ranks.push(entry);
    }
    next.staffRanks.ranks = ranks;
  }
  return { config: next, notes };
}

/** Planul pe înțelesul omului, pas cu pas. */
export function planLines(plan: AssistantPlan, ctx: AssistantContext): string[] {
  const roleName = (ref: string) => plan.newRoles.find((role) => role.key === ref)?.name
    ?? ctx.roles.find((role) => role.id === ref)?.name ?? ref;
  const voice = (minutes: number) => (minutes >= 60 && minutes % 60 === 0 ? `${minutes / 60} h` : `${minutes} min`);
  const needs = (m: number, v: number, a: number) => [m && `${m} mesaje`, v && `${voice(v)} pe voice`, a && `${a} acțiuni`].filter(Boolean).join(" / ") || "fără cerințe";
  return [
    ...plan.newRoles.map((role) => `Creez rolul nou „${role.name}” (fără permisiuni Discord).`),
    ...plan.grants.map((grant) => `„${roleName(grant.role)}” poate folosi: ${grant.commands.map((name) => `/${name}`).join(", ")}.`),
    ...plan.staffRoles.map((ref) => `„${roleName(ref)}” intră la rolurile de staff.`),
    ...plan.ranks.map((rank) => `Grad nou „${rank.name}” ${rank.position === "bottom" ? "la baza scării" : "în vârful scării"}: își ține gradul cu ${needs(rank.keepMessages, rank.keepVoiceMinutes, rank.keepActions)}; urcă cu ${needs(rank.promoteMessages, rank.promoteVoiceMinutes, rank.promoteActions)}.`),
  ];
}
