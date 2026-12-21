/**
 * Regulile alianțelor: botul verifică serverul partener după linkul lui de
 * invitație (membri, online, link permanent, NSFW, server Comunitate) și dacă
 * nu e deja partener. Staff-ul vede ce trece și ce nu, înainte să publice.
 */
import { EmbedBuilder } from "discord.js";
import { pool } from "@workspace/db";
import { logger } from "../lib/logger";

export type AllianceRules = {
  /** Minim membri pe serverul partener (0 = fără regulă). */
  minMembers: number;
  /** Minim membri online (0 = fără regulă). */
  minOnline: number;
  /** Linkul de invitație să nu expire. */
  permanentInvite: boolean;
  /** Serverul să nu fie marcat NSFW / doar pentru adulți. */
  noNsfw: boolean;
  /** Serverul să fie „Server Comunitate” pe Discord. */
  community: boolean;
  /** Să nu fie deja partener (același link sau același nume). */
  notDuplicate: boolean;
};

export const DEFAULT_ALLIANCE_RULES: AllianceRules = {
  minMembers: 50, minOnline: 0, permanentInvite: true, noNsfw: true, community: false, notDuplicate: true,
};

export function normalizeAllianceRules(value: unknown): AllianceRules {
  const raw = value && typeof value === "object" ? value as Partial<AllianceRules> : {};
  const count = (candidate: unknown, fallback: number) =>
    typeof candidate === "number" && Number.isInteger(candidate) && candidate >= 0 && candidate <= 10_000_000 ? candidate : fallback;
  const flag = (candidate: unknown, fallback: boolean) => (typeof candidate === "boolean" ? candidate : fallback);
  return {
    minMembers: count(raw.minMembers, DEFAULT_ALLIANCE_RULES.minMembers),
    minOnline: count(raw.minOnline, DEFAULT_ALLIANCE_RULES.minOnline),
    permanentInvite: flag(raw.permanentInvite, DEFAULT_ALLIANCE_RULES.permanentInvite),
    noNsfw: flag(raw.noNsfw, DEFAULT_ALLIANCE_RULES.noNsfw),
    community: flag(raw.community, DEFAULT_ALLIANCE_RULES.community),
    notDuplicate: flag(raw.notDuplicate, DEFAULT_ALLIANCE_RULES.notDuplicate),
  };
}

export type InviteFacts = {
  valid: boolean;
  code: string | null;
  guildName: string | null;
  members: number | null;
  online: number | null;
  /** null = nu expiră. */
  expiresAt: Date | null;
  /** 0 default, 1 explicit, 2 safe, 3 age restricted. */
  nsfwLevel: number | null;
  features: string[];
};

/** Codul unui link de invitație (discord.gg/X, discord.com/invite/X sau doar X). */
export function inviteCode(invite: string | undefined): string | null {
  const text = (invite ?? "").trim();
  const match = /(?:discord(?:app)?\.(?:gg|com\/invite)\/)?([A-Za-z0-9-]{2,32})\/?$/.exec(text);
  return match ? match[1]! : null;
}

type InviteClient = { fetchInvite?: (code: string, options: { withCounts: boolean }) => Promise<unknown> };

export async function inviteFacts(client: InviteClient, invite: string | undefined): Promise<InviteFacts> {
  const code = inviteCode(invite);
  const empty: InviteFacts = { valid: false, code, guildName: null, members: null, online: null, expiresAt: null, nsfwLevel: null, features: [] };
  if (!code || typeof client.fetchInvite !== "function") return empty;
  try {
    const fetched = await client.fetchInvite(code, { withCounts: true }) as {
      approximateMemberCount?: number | null; approximatePresenceCount?: number | null; expiresAt?: Date | null;
      guild?: { name?: string; nsfwLevel?: number; features?: string[] } | null;
    };
    return {
      valid: true,
      code,
      guildName: fetched.guild?.name ?? null,
      members: typeof fetched.approximateMemberCount === "number" ? fetched.approximateMemberCount : null,
      online: typeof fetched.approximatePresenceCount === "number" ? fetched.approximatePresenceCount : null,
      expiresAt: fetched.expiresAt ?? null,
      nsfwLevel: typeof fetched.guild?.nsfwLevel === "number" ? fetched.guild.nsfwLevel : null,
      features: Array.isArray(fetched.guild?.features) ? fetched.guild!.features!.map(String) : [],
    };
  } catch (error) {
    logger.debug({ err: (error as Error)?.message }, "Alliance invite could not be checked");
    return empty;
  }
}

const normalizeName = (value: string | null | undefined) =>
  (value ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");

/** E deja partener? Același cod de invitație sau același nume ca o alianță publicată. */
export async function isAlreadyPartner(code: string | null, names: Array<string | null | undefined>, exceptKey?: string): Promise<boolean> {
  const wanted = new Set(names.map(normalizeName).filter((name) => name.length >= 3));
  if (!code && !wanted.size) return false;
  try {
    const { rows } = await pool.query<{ key: string; invite: string | null; name: string | null }>(
      `SELECT key, value::jsonb->'answers'->>'invite' AS invite, value::jsonb->'answers'->>'server_name' AS name
       FROM bot_state
       WHERE key LIKE 'ticket_progress:%' AND value::jsonb->>'alliancePosted' = 'true'`,
    );
    return rows.some((row) => row.key !== exceptKey
      && ((code && inviteCode(row.invite ?? "")?.toLowerCase() === code.toLowerCase()) || wanted.has(normalizeName(row.name))));
  } catch {
    return false;
  }
}

export type RuleResult = { ok: boolean | null; text: string };

const fmt = (value: number) => new Intl.NumberFormat("ro-RO").format(value);

export function evaluateAllianceRules(rules: AllianceRules, facts: InviteFacts, duplicate: boolean): RuleResult[] {
  const results: RuleResult[] = [];
  results.push(facts.valid
    ? { ok: true, text: `Linkul de invitație merge${facts.guildName ? ` (**${facts.guildName}**)` : ""}` }
    : { ok: false, text: facts.code ? "Linkul de invitație nu merge (expirat, greșit sau serverul l-a șters)" : "Nu a trimis un link de invitație bun" });
  if (rules.permanentInvite && facts.valid) {
    results.push(facts.expiresAt
      ? { ok: false, text: `Linkul expiră <t:${Math.floor(facts.expiresAt.getTime() / 1000)}:R>; cere-le unul permanent` }
      : { ok: true, text: "Linkul e permanent" });
  }
  if (rules.minMembers > 0) {
    results.push(facts.members === null
      ? { ok: null, text: `Nu am putut număra membrii (minim ${fmt(rules.minMembers)})` }
      : { ok: facts.members >= rules.minMembers, text: `${fmt(facts.members)} membri (minim ${fmt(rules.minMembers)})` });
  }
  if (rules.minOnline > 0) {
    results.push(facts.online === null
      ? { ok: null, text: `Nu am putut număra membrii online (minim ${fmt(rules.minOnline)})` }
      : { ok: facts.online >= rules.minOnline, text: `${fmt(facts.online)} online acum (minim ${fmt(rules.minOnline)})` });
  }
  if (rules.noNsfw) {
    results.push(facts.nsfwLevel === null
      ? { ok: null, text: "Nu am putut vedea dacă serverul e NSFW" }
      : facts.nsfwLevel === 1 || facts.nsfwLevel === 3
        ? { ok: false, text: "Serverul e marcat NSFW / doar pentru adulți" }
        : { ok: true, text: "Serverul nu e NSFW" });
  }
  if (rules.community) {
    results.push(!facts.valid
      ? { ok: null, text: "Nu am putut vedea dacă e Server Comunitate" }
      : facts.features.includes("COMMUNITY")
        ? { ok: true, text: "E Server Comunitate" }
        : { ok: false, text: "Nu e Server Comunitate" });
  }
  if (rules.notDuplicate) {
    results.push(duplicate ? { ok: false, text: "Pare deja partener (același link sau același nume)" } : { ok: true, text: "Nu e deja partener" });
  }
  return results;
}

export function allianceRulesEmbed(results: RuleResult[]): EmbedBuilder {
  const failed = results.filter((item) => item.ok === false).length;
  const unknown = results.filter((item) => item.ok === null).length;
  const verdict = failed
    ? `❌ **Nu trece ${failed} ${failed === 1 ? "regulă" : "reguli"}.** Staff-ul decide dacă publică totuși.`
    : unknown ? "⚠️ **Trece ce am putut verifica.** Unele lucruri nu s-au putut vedea." : "✅ **Trece toate regulile.**";
  return new EmbedBuilder()
    .setColor(failed ? 0xed4245 : unknown ? 0xfaa61a : 0x3ba55d)
    .setTitle("📋 Regulile alianței")
    .setDescription([verdict, "", ...results.map((item) => `${item.ok === true ? "✅" : item.ok === false ? "❌" : "⚠️"} ${item.text}`)].join("\n").slice(0, 3_000))
    .setFooter({ text: "Verificat acum, după linkul de invitație" });
}

/** Tot lanțul: faptele din invitație, verificarea de dublură și embed-ul. */
export async function checkAllianceRules(
  client: InviteClient,
  rules: AllianceRules,
  answers: Record<string, string>,
  progressKey?: string,
): Promise<{ results: RuleResult[]; embed: EmbedBuilder }> {
  const facts = await inviteFacts(client, answers.invite);
  const duplicate = rules.notDuplicate ? await isAlreadyPartner(facts.code, [answers.server_name, facts.guildName], progressKey) : false;
  const results = evaluateAllianceRules(rules, facts, duplicate);
  return { results, embed: allianceRulesEmbed(results) };
}
