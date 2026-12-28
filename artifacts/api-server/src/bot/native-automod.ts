import {
  AutoModerationActionType,
  AutoModerationRuleEventType,
  AutoModerationRuleKeywordPresetType,
  AutoModerationRuleTriggerType,
  PermissionFlagsBits,
  type AutoModerationRule,
  type AutoModerationTriggerMetadataOptions,
  type Client,
  type Guild,
} from "discord.js";
import type { ModerationConfig } from "../moderation/config";
import { logger } from "../lib/logger";

const MANAGED_PREFIX = "Regatul Cenușii • AutoMod";
const SPAM_RULE_NAME = `${MANAGED_PREFIX} • spam`;
const MENTION_RULE_NAME = `${MANAGED_PREFIX} • mention spam`;
const KEYWORD_RULE_NAME = `${MANAGED_PREFIX} • cuvinte`;
const PHISHING_RULE_NAME = `${MANAGED_PREFIX} • linkuri false`;
const GRABBER_RULE_NAME = `${MANAGED_PREFIX} • linkuri care fură IP-ul`;
const SCAM_RULE_NAME = `${MANAGED_PREFIX} • înșelătorii`;
const SECRET_RULE_NAME = `${MANAGED_PREFIX} • chei secrete`;
const SLUR_RULE_NAME = `${MANAGED_PREFIX} • insulte grave`;
/** Discord dă 6 reguli cu cuvinte și câte una din celelalte feluri pe server. */
const KEYWORD_RULES_MAX = 6;

/** Ce a prins o regulă pusă de bot, ca restul protecției să afle și să aplice pedeapsa aleasă. */
export function nativeRuleKind(name: string | undefined): "word" | "scam" | null {
  if (name === KEYWORD_RULE_NAME) return "word";
  return name === PHISHING_RULE_NAME || name === GRABBER_RULE_NAME || name === SCAM_RULE_NAME ? "scam" : null;
}

const re = String.raw;
/**
 * Tiparele scutului (expresii Rust, cel mult 260 de caractere fiecare). Prind doar linkuri
 * și chei, nu cuvinte din discuții: „discrod” scris greșit trece, „https://discrod-nitro.com” nu.
 */
export const SHIELD_PATTERNS = {
  phishing: [
    re`(?i)https?://[^\s/]*(?:d[l1]sc[o0]rd|disc[o0]rcl|disc0rd|discrod|dicsord|diiscord|disccord|discordd|discocrd|dis-cord)[^\s/]*\.[a-z]`,
    re`(?i)https?://[^\s/]*disc[o0]rd(?:app)?-?(?:nitro|gifts?|free|promo|claim|airdrop|giveaway|verify|login)[^\s/]*\.[a-z]`,
    re`(?i)https?://[^\s/]*(?:steancommunity|stearncommunity|steamcomunity|steamcomrnunity|steamconmunity|steamcommunlty|steamcommunitiy|steamcommuntiy|steamcommnuity|steamcommunily|steamc0mmunity)`,
    re`(?i)https?://[^\s/]*(?:steampowerd|steampowored|steam-?(?:nitro|gifts?|free|promo|tradeoffer))[^\s/]*\.[a-z]`,
    re`(?i)https?://[^\s/]*(?:robiox|roblpx|rob1ox|roblox-?(?:free|gift|login|promo)|free-?robux)[^\s/]*\.[a-z]`,
    re`(?i)https?://[^\s/]*(?:discord|steamcommunity|steampowered|roblox|epicgames)\.com\.[a-z0-9-]+\.[a-z]`,
  ],
  grabber: [re`(?i)\b(?:grabify\.link|iplogger\.(?:org|com|ru|co|info)|2no\.co|yip\.su|iplis\.ru|02ip\.ru|ezstat\.ru|blasze\.(?:com|tk))\b`],
  scam: [
    re`(?i)\b(?:verify|connect|validate) (?:your )?wallet\b[^\n]{0,160}https?://`,
    re`(?i)\b(?:bitcoin|btc|eth|usdt|crypto) (?:airdrop|giveaway)\b[^\n]{0,160}https?://`,
    re`(?i)\b(?:50|100)\$ (?:from )?(?:steam )?gift\b[^\n]{0,100}https?://`,
    re`(?i)\bnitro (?:for|pentru) (?:free|[136] (?:months?|luni))\b[^\n]{0,120}https?://[^\s/]*\.(?:ru|xyz|top|click|site|online|live|info|shop)\b`,
  ],
  secret: [
    re`\b[MNO][A-Za-z0-9_-]{23,27}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{27,45}\b`,
    re`(?i)https?://(?:[a-z]+\.)?discord(?:app)?\.com/api/(?:v[0-9]+/)?webhooks/[0-9]{17,20}/[a-z0-9_-]{60,}`,
  ],
} as const;

/** Câte reguli are botul pe fiecare server; insigna „Uses AutoMod” cere 100 în total. */
const ruleCounts = new Map<string, number>();
export function nativeRuleTotal(client: Client): number {
  return [...ruleCounts].reduce((sum, [guildId, count]) => sum + (client.guilds.cache.has(guildId) ? count : 0), 0);
}

type NativeRule = {
  name: string;
  on: boolean;
  triggerType: AutoModerationRuleTriggerType;
  meta?: AutoModerationTriggerMetadataOptions;
  /** Ce îi spune Discord celui căruia i-a blocat mesajul. */
  tell?: string;
};

async function hasManageGuild(guild: Guild): Promise<boolean> {
  const me = guild.members.me ?? await guild.members.fetchMe().catch(() => null);
  return Boolean(me?.permissions.has(PermissionFlagsBits.ManageGuild));
}

/** Toate regulile botului, în ordinea importanței: dacă nu mai e loc pe server, ultimele rămân pe dinafară. */
export function desiredRules(config: ModerationConfig): NativeRule[] {
  const on = config.protection.enabled;
  // Doar pe serverele care și-au pornit singure moderarea: nu punem reguli peste cine nu a cerut.
  const shield = on && config.protection.shield && (config.autoMod.enabled || config.antiSpam.enabled), spam = on && config.antiSpam.enabled;
  const scam = config.autoMod.scamFilter, Trigger = AutoModerationRuleTriggerType;
  const words = on && config.autoMod.enabled && config.autoMod.wordFilter.enabled
    ? [...new Set(config.autoMod.forbiddenWords.map((word) => word.trim()).filter((word) => word.length > 0 && word.length <= 60))].slice(0, 1000)
    : [];
  const allowList = [...new Set(scam.trustedLinkHosts
    .map((host) => host.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, ""))
    .filter((host) => host && host.length <= 58).map((host) => `*${host}*`))].slice(0, 100);
  return [
    { name: SPAM_RULE_NAME, on: spam, triggerType: Trigger.Spam },
    { name: MENTION_RULE_NAME, on: spam, triggerType: Trigger.MentionSpam, meta: { mentionTotalLimit: 5 } },
    { name: KEYWORD_RULE_NAME, on: words.length > 0, triggerType: Trigger.Keyword, meta: { keywordFilter: words } },
    { name: PHISHING_RULE_NAME, on: shield && scam.blockPhishingLinks !== false, triggerType: Trigger.Keyword, meta: { regexPatterns: [...SHIELD_PATTERNS.phishing], allowList }, tell: "Linkul imită un site cunoscut. Dacă nu l-ai trimis tu, schimbă-ți parola de Discord." },
    { name: SECRET_RULE_NAME, on: shield, triggerType: Trigger.Keyword, meta: { regexPatterns: [...SHIELD_PATTERNS.secret] }, tell: "Mesajul are o cheie secretă de Discord. Nu o da nimănui și schimb-o." },
    { name: GRABBER_RULE_NAME, on: shield, triggerType: Trigger.Keyword, meta: { regexPatterns: [...SHIELD_PATTERNS.grabber], allowList }, tell: "Linkul adună adresa IP a celor care îl deschid." },
    { name: SCAM_RULE_NAME, on: shield, triggerType: Trigger.Keyword, meta: { regexPatterns: [...SHIELD_PATTERNS.scam], allowList }, tell: "Mesajul seamănă cu o înșelătorie, așa că nu a fost trimis." },
    { name: SLUR_RULE_NAME, on: shield, triggerType: Trigger.KeywordPreset, meta: { presets: [AutoModerationRuleKeywordPresetType.Slurs] }, tell: "Mesajul conține o insultă gravă." },
  ];
}

const sameList = (a: readonly unknown[] = [], b: readonly unknown[] = []) => a.length === b.length && a.every((item) => b.includes(item));

/**
 * Keeps a small, useful set of native Discord AutoMod rules in place.
 *
 * This deliberately does not delete or rewrite rules created by a server
 * administrator. The managed rules are safe to identify by their exact names.
 */
export async function syncNativeAutoMod(
  client: Client,
  guildId: string,
  config: ModerationConfig,
): Promise<"synced" | "missing_permission" | "conflict"> {
  const guild = client.guilds.cache.get(guildId) ?? await client.guilds.fetch(guildId);
  if (!await hasManageGuild(guild)) {
    logger.warn({ guildId }, "Native AutoMod skipped — bot lacks Manage Server");
    return "missing_permission";
  }

  const manager = guild.autoModerationRules, rules = await manager.fetch();
  const mine = (rule: AutoModerationRule) => rule.creatorId === client.user?.id;
  const used = new Map<AutoModerationRuleTriggerType, number>();
  const take = (type: AutoModerationRuleTriggerType, by: number) => used.set(type, (used.get(type) ?? 0) + by);
  for (const rule of rules.values()) take(rule.triggerType, 1);
  let count = rules.filter(mine).size;
  const wanted = desiredRules(config), find = (name: string) => rules.find((rule) => rule.name === name);

  // Întâi se scot cele oprite, ca să facă loc.
  for (const rule of wanted.filter((item) => !item.on)) {
    const existing = find(rule.name);
    if (!existing) continue;
    await manager.delete(existing, "Protecția de aici e oprită din panou");
    take(rule.triggerType, -1);
    if (mine(existing)) count -= 1;
  }

  // Rolurile și canalele scutite în panou sunt scutite și aici; ce a adăugat un admin din Discord rămâne.
  const freeRoles = [...config.roles.ignoredAutoModRoleIds, ...config.roles.protectedRoleIds].filter((id) => guild.roles.cache.has(id));
  const freeChannels = [...config.channels.ignoredChannelIds, ...config.channels.protectedChannelIds].filter((id) => guild.channels.cache.has(id));
  const skipped: string[] = [];
  for (const rule of wanted.filter((item) => item.on)) {
    const existing = find(rule.name), max = rule.triggerType === AutoModerationRuleTriggerType.Keyword ? KEYWORD_RULES_MAX : 1;
    // Never overwrite an administrator's rule just to install a managed one;
    // the in-process moderation engine still handles the configured rules.
    if (!existing && (used.get(rule.triggerType) ?? 0) >= max) { skipped.push(rule.name); continue; }
    const hadRoles = [...(existing?.exemptRoles.keys() ?? [])], hadChannels = [...(existing?.exemptChannels.keys() ?? [])];
    const exemptRoles = [...new Set([...hadRoles, ...freeRoles])].slice(0, 20), exemptChannels = [...new Set([...hadChannels, ...freeChannels])].slice(0, 50);
    const old = existing?.triggerMetadata, meta = rule.meta ?? {};
    if (existing?.enabled && old && sameList(old.keywordFilter, meta.keywordFilter) && sameList(old.regexPatterns, meta.regexPatterns) && sameList(old.allowList, meta.allowList)
      && (old.mentionTotalLimit ?? null) === (meta.mentionTotalLimit ?? null) && sameList(hadRoles, exemptRoles) && sameList(hadChannels, exemptChannels)) continue;
    const options = {
      name: rule.name, eventType: AutoModerationRuleEventType.MessageSend, triggerType: rule.triggerType, triggerMetadata: rule.meta,
      actions: [{ type: AutoModerationActionType.BlockMessage, ...(rule.tell ? { metadata: { customMessage: rule.tell } } : {}) }],
      enabled: true, exemptRoles, exemptChannels, reason: "Protecția Oracolului, din panou",
    };
    try {
      if (existing) await manager.edit(existing, options);
      else {
        await manager.create(options);
        take(rule.triggerType, 1);
        count += 1;
      }
    } catch (err) {
      // O regulă refuzată de Discord nu le oprește pe celelalte.
      skipped.push(rule.name);
      logger.warn({ err, guildId, rule: rule.name }, "Native AutoMod rule could not be saved");
    }
  }
  ruleCounts.set(guildId, count);
  logger.info({ guildId, nativeRules: count, skipped }, skipped.length ? "Native Discord AutoMod partially synchronized" : "Native Discord AutoMod synchronized");
  return skipped.length ? "conflict" : "synced";
}
