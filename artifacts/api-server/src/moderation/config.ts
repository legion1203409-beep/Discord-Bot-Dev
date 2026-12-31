import { z } from "zod";
import { ACTIVITY_LOG_TEMPLATE_KEYS, type ActivityLogTextTemplate } from "./activity-log-template-definitions";

/** Anunțurile staffului. Textul vechi, dacă nu l-a schimbat nimeni, devine cel nou. */
const OLD_PROMOTE_MESSAGE = "🎉 {membru} a urcat la **{grad}**! Felicitări pentru activitate.";
const OLD_DEMOTE_MESSAGE = "{membru} a trecut de la **{gradVechi}** la **{grad}**, pentru că n-a îndeplinit cerințele săptămânii.";
export const PROMOTE_MESSAGE = "👑 **Regatul are un nou {grad}!**\n\n{membru}, munca ta n-a trecut neobservată. De azi lași în urmă gradul de **{gradVechi}** și porți rangul de **{grad}**.\n\nFelicitări și mult spor! 🔥";
export const DEMOTE_MESSAGE = "📜 **Schimbare în staff**\n\n{membru} trece de la **{gradVechi}** la **{grad}**, fiindcă activitatea din ultima săptămână a fost sub cerințe.\n\nÎți mulțumim pentru ce ai făcut până acum. Drumul înapoi rămâne deschis! 🔥";

// Keep this boundary structurally simple: the config schema is inferred by
// many large schemas and routes throughout the bot.
const activityLogTemplatesSchema: z.ZodType<
  Record<string, ActivityLogTextTemplate>,
  Record<string, { title?: string; description?: string }>
> = z.record(z.string().refine((key) => ACTIVITY_LOG_TEMPLATE_KEYS.includes(key as typeof ACTIVITY_LOG_TEMPLATE_KEYS[number]), "Unknown activity log template"), z.object({
  title: z.string().max(256).default(""),
  description: z.string().max(2_000).default(""),
}).strict());

const snowflake = z.string().regex(/^\d{5,25}$/, "Expected a Discord snowflake");
const idList = z.array(snowflake).max(100);
const textList = z.array(z.string().trim().min(1).max(200)).max(500);
const action = z.enum(["none", "warn", "mute", "kick", "ban", "delete"]);
const severity = z.enum(["soft", "normal", "hard"]);
const aiSensitivity = z.enum(["low", "medium", "high"]);
const aiCategory = z.enum([
  "toxicity", "profanity", "attacks", "bullying", "intelligentSpam", "trolling",
  "scams", "threats", "deceptiveLinks",
]);
const safeHttpsUrl = z.string().url().refine((value) => {
  const url = new URL(value);
  const host = url.hostname.toLowerCase();
  const privateIpv4 = /^(10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);
  return url.protocol === "https:" && host !== "localhost" && host !== "::1" && !privateIpv4;
}, "URL must use public HTTPS");
const sanctionDmAction = z.enum(["warn", "mute", "kick", "ban"]);
export const DEFAULT_SANCTION_DM_APPEAL_TEXT =
  "Dacă vrei să contești, deschide pe {guild} un tichet de contestație și scrie ID-ul cazului de mai sus.";
export const DEFAULT_SANCTION_DM_REMOVED_APPEAL_TEXT =
  "Dacă vrei să contești, scrie-i unui administrator al serverului {guild} și dă-i ID-ul cazului de mai sus.";
const safeGifUrl = safeHttpsUrl.refine((value) => new URL(value).pathname.toLowerCase().endsWith(".gif"), "Animation URL must point to a GIF");

export const EvidenceItemSchema = z.object({
  messageId: snowflake.optional(),
  channelId: snowflake.optional(),
  kind: z.string().trim().min(1).max(64).optional(),
  url: safeHttpsUrl.optional(),
  description: z.string().trim().min(1).max(1_000).optional(),
}).strict().refine((value) => value.messageId || value.channelId || value.url || value.description, {
  message: "Evidence must contain a message, channel, URL, or description",
});
export const EvidenceSchema = z.array(EvidenceItemSchema).max(25);

// A timeout lasts from one minute to Discord's 28-day maximum.
const muteMinutes = z.number().int().min(1).max(40_320);

export const RuleSchema = z.object({
  enabled: z.boolean().default(false),
  action: action.default("none"),
  deleteMessage: z.boolean().optional(),
  // Extra reactions the panel can tick next to `action`. Older configurations
  // do not have them, so they stay optional and mean "off" / "default" when absent.
  warnMember: z.boolean().optional(),
  alertStaff: z.boolean().optional(),
  muteMinutes: muteMinutes.optional(),
  severity: severity.default("normal"),
  // A zero threshold silently sanctions every event (or creates a zero-length
  // rate window), so thresholds are always positive integers.
  thresholds: z.record(z.string(), z.number().int().finite().min(1).max(100_000)).default({}),
});

const LinkBlockRuleSchema = RuleSchema.extend({
  // An empty list preserves the legacy behavior: scan all channels.
  channelIds: idList.default([]),
});

// Chemările pe alt server, și fără link. Pornită, șterge, avertizează și anunță staff-ul.
const PromoRuleSchema = RuleSchema.extend({
  action: action.default("warn"),
  deleteMessage: z.boolean().default(true),
  alertStaff: z.boolean().default(true),
  /** Canale sau categorii unde reclama e permisă. */
  allowedChannelIds: idList.default([]),
});

type RuleThresholdDefault = { key: string; value: number; aliases?: string[] };
function ruleSchemaWithThresholdDefaults(...defaults: RuleThresholdDefault[]) {
  return RuleSchema.extend({
    thresholds: z.record(z.string(), z.number().int().finite().min(1).max(100_000)).default({}).transform((saved) => {
      const thresholds = { ...saved };
      for (const { key, value, aliases = [] } of defaults) {
        // Older configurations may use a compatibility alias. Do not add a
        // preferred key in that case: it would take precedence and override
        // the operator's saved threshold.
        if (![key, ...aliases].some((candidate) => saved[candidate] !== undefined)) {
          thresholds[key] = value;
        }
      }
      return thresholds;
    }),
  });
}

type ThresholdBound = readonly [minimum: number, maximum: number];
function validateRuleThresholds(
  rule: { thresholds: Record<string, number> },
  path: Array<string | number>,
  allowed: Record<string, ThresholdBound>,
  ctx: z.RefinementCtx,
): void {
  for (const [key, value] of Object.entries(rule.thresholds)) {
    const bounds = allowed[key];
    if (!bounds) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [...path, "thresholds", key], message: `Unsupported threshold for this rule: ${key}` });
    } else if (value < bounds[0] || value > bounds[1]) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [...path, "thresholds", key], message: `Threshold must be between ${bounds[0]} and ${bounds[1]}` });
    }
  }
}

const commandName = z.enum([
  "warn", "mute", "kick", "ban", "unmute", "purge", "slowmode", "lock",
  "unlock", "nick", "role",
]);

export const ActivityLogCategorySchema = z.enum([
  "messages", "members", "channels", "roles", "voice", "moderation", "security", "invites",
]);
export type ActivityLogCategory = z.infer<typeof ActivityLogCategorySchema>;

const activityLogCategories = z.object({
  messages: z.boolean().default(true),
  members: z.boolean().default(true),
  channels: z.boolean().default(true),
  roles: z.boolean().default(true),
  voice: z.boolean().default(true),
  moderation: z.boolean().default(true),
  security: z.boolean().default(true),
  invites: z.boolean().default(true),
}).prefault({});

export const ModerationConfigSchema = z.object({
  // Global protection switch. Module settings remain stored while the
  // category is disabled so an operator can turn protection back on without
  // rebuilding every rule.
  protection: z.object({
    enabled: z.boolean().default(true),
    /** Scutul Discord: reguli AutoMod puse de bot care blochează linkurile false, cheile scăpate și înșelătoriile înainte să apară. */
    shield: z.boolean().default(true),
  }).prefault({}),
  // 1. AutoMod
  autoMod: z.object({
    enabled: z.boolean().default(false),
    logChannelId: snowflake.nullable().default(null),
    scamFilter: z.object({
      enabled: z.boolean().default(false),
      action: z.enum(["delete", "mute", "kick"]).default("delete"),
      // The message is always deleted; these add to it.
      warnMember: z.boolean().optional(),
      alertStaff: z.boolean().optional(),
      muteMinutes: muteMinutes.optional(),
      // Anti-scam checks run only while the parent filter is enabled.
      blockPhishingLinks: z.boolean().default(true),
      trustedLinkHosts: textList.default([]),
      blockDangerousFiles: z.boolean().default(true),
      crossChannelFlood: z.object({
        enabled: z.boolean().default(true),
        channels: z.number().int().min(2).max(10).default(3),
        windowSeconds: z.number().int().min(10).max(600).default(60),
      }).prefault({}),
    }).prefault({}),
    scamPhrases: textList.default([]),
    wordFilter: RuleSchema.prefault({}),
    linkBlock: LinkBlockRuleSchema.prefault({}),
    promoFilter: PromoRuleSchema.prefault({}),
    emojiLimit: ruleSchemaWithThresholdDefaults({ key: "emoji", value: 10, aliases: ["limit", "max"] }).prefault({}),
    capsLimit: ruleSchemaWithThresholdDefaults({ key: "capsPercent", value: 75, aliases: ["percent", "limit"] }).prefault({}),
    repeatBlock: ruleSchemaWithThresholdDefaults({ key: "repeat", value: 8, aliases: ["limit", "max"] }).prefault({}),
    forbiddenWords: textList.default([]),
    forbiddenLinks: textList.default([]),
    forbiddenLinkCategories: z.object({
      discordInvite: z.boolean().default(false),
      social: z.boolean().default(false),
      video: z.boolean().default(false),
      shortener: z.boolean().default(false),
      all: z.boolean().default(false),
    }).strict().prefault({}),
  }).prefault({}),
  // 2. Anti-raid
  antiRaid: z.object({
    enabled: z.boolean().default(false),
    joinsPerMinute: z.number().int().min(1).max(10_000).default(10),
    accountAgeDays: z.number().int().min(0).max(3650).default(7),
    lockdown: z.boolean().default(false),
    alertChannelId: snowflake.nullable().default(null),
    rule: ruleSchemaWithThresholdDefaults(
      { key: "joins", value: 10, aliases: ["limit"] },
      { key: "windowSeconds", value: 60, aliases: ["window"] },
    ).prefault({}),
  }).prefault({}),
  // 3. Anti-spam
  antiSpam: z.object({
    enabled: z.boolean().default(false),
    message: ruleSchemaWithThresholdDefaults(
      { key: "messages", value: 5, aliases: ["limit", "max"] },
      { key: "windowMs", value: 5, aliases: ["window", "seconds"] },
    ).prefault({}),
    edit: ruleSchemaWithThresholdDefaults(
      { key: "limit", value: 5, aliases: ["edits", "max"] },
      { key: "windowMs", value: 10, aliases: ["window", "seconds"] },
    ).prefault({}),
    delete: ruleSchemaWithThresholdDefaults(
      { key: "limit", value: 5, aliases: ["deletes", "max"] },
      { key: "windowMs", value: 10, aliases: ["window", "seconds"] },
    ).prefault({}),
    mention: ruleSchemaWithThresholdDefaults({ key: "mentions", value: 5, aliases: ["limit", "max"] }).prefault({}),
    emoji: ruleSchemaWithThresholdDefaults({ key: "emoji", value: 10, aliases: ["limit", "max"] }).prefault({}),
    logChannelId: snowflake.nullable().default(null),
  }).prefault({}),
  // 4. Anti-flood
  antiFlood: z.object({
    enabled: z.boolean().default(false),
    logChannelId: snowflake.nullable().default(null),
    longMessage: ruleSchemaWithThresholdDefaults({ key: "length", value: 1_500, aliases: ["maxLength", "limit"] }).prefault({}),
    character: ruleSchemaWithThresholdDefaults({ key: "run", value: 16, aliases: ["limit", "max"] }).prefault({}),
    caps: ruleSchemaWithThresholdDefaults({ key: "capsPercent", value: 75, aliases: ["percent", "limit"] }).prefault({}),
    symbol: ruleSchemaWithThresholdDefaults({ key: "run", value: 16, aliases: ["limit", "max"] }).prefault({}),
  }).prefault({}),
  // 5. Manual staff tools and independent command grants
  manualTools: z.object({
    enabled: z.boolean().default(false),
    commandGrants: z.partialRecord(commandName, idList).default({}),
    logActions: z.boolean().default(false),
    // Commands the owner switched off for everyone. Older configurations have
    // none, so every command keeps working exactly as before.
    disabledCommands: z.array(commandName).max(11).default([]),
  }).prefault({}),
  // 6. Cases
  cases: z.object({
    enabled: z.boolean().default(false),
    allowStaffClose: z.boolean().default(true),
    allowStaffNotes: z.boolean().default(true),
    allowStaffExport: z.boolean().default(false),
    retentionDays: z.number().int().min(1).max(3650).default(365),
  }).prefault({}),
  // Gradele staffului: scara de roluri și cât trebuie să fie activ fiecare pe săptămână.
  // Botul doar propune urcări și coborâri; le aprobă cineva cu drepturi de administrare.
  staffRanks: z.object({
    enabled: z.boolean().default(false),
    /** Unde trimite botul propunerile de luni, cu butoane. Gol = doar pe site. */
    reportChannelId: snowflake.nullable().default(null),
    /** „any”: ajunge o singură cerință îndeplinită; „all”: le cere pe toate. */
    mode: z.enum(["any", "all"]).default("any"),
    /** După aprobare, botul anunță aici schimbarea și îi dă tag membrului. Gol = fără anunț. */
    announceChannelId: snowflake.nullable().default(null),
    /** Imaginea făcută automat (avatar, siglă, gradul nou) sub anunț. */
    announceImage: z.boolean().default(true),
    promoteMessage: z.string().trim().max(1500).overwrite((text) => (text === OLD_PROMOTE_MESSAGE ? PROMOTE_MESSAGE : text)).default(PROMOTE_MESSAGE),
    demoteMessage: z.string().trim().max(1500).overwrite((text) => (text === OLD_DEMOTE_MESSAGE ? DEMOTE_MESSAGE : text)).default(DEMOTE_MESSAGE),
    /** De la cel mai mic grad la cel mai mare. */
    ranks: z.array(z.object({
      id: z.string().trim().regex(/^[a-z0-9_-]{1,40}$/),
      name: z.string().trim().min(1).max(60),
      roleId: snowflake,
      /** Ca să-și păstreze gradul, pe 7 zile. 0 = nu se cere. */
      keepMessages: z.number().int().min(0).max(100_000).default(0),
      keepVoiceMinutes: z.number().int().min(0).max(10_080).default(0),
      keepActions: z.number().int().min(0).max(10_000).default(0),
      /** Ca să urce la gradul următor, pe 7 zile. Toate 0 = nu urcă singur. */
      promoteMessages: z.number().int().min(0).max(100_000).default(0),
      promoteVoiceMinutes: z.number().int().min(0).max(10_080).default(0),
      promoteActions: z.number().int().min(0).max(10_000).default(0),
      /** Mulțumiri primite cu /multumesc, în aceleași 7 zile. */
      promoteThanks: z.number().int().min(0).max(1_000).default(0),
    })).max(10).default([])
      .refine((ranks) => new Set(ranks.map((rank) => rank.id)).size === ranks.length, "Fiecare grad are un ID unic")
      .refine((ranks) => new Set(ranks.map((rank) => rank.roleId)).size === ranks.length, "Fiecare grad are rolul lui"),
  }).prefault({}),
  // Realizări: ce câștigă membrii și ce rol primesc pentru fiecare.
  achievements: z.object({
    enabled: z.boolean().default(false),
    /** Unde anunță botul realizările noi; gol = fără anunț. */
    announceChannelId: snowflake.nullable().default(null),
    /** Îi scrie și în privat membrului. */
    dmMember: z.boolean().default(false),
    /** Realizare → poza ei, în loc de insigna desenată (link https sau imagine încărcată pe site). */
    images: z.record(z.string(), z.string().trim().max(2_000).regex(
      /^(https:\/\/\S+|\/api\/storage\/objects\/[a-zA-Z0-9/_-]+)$/,
      "Poza trebuie să fie un link https sau o imagine încărcată pe site",
    )).default({}),
    /** Realizare → rolul primit. Cheia e ID-ul realizării. */
    roles: z.record(z.string(), snowflake).default({}),
  }).prefault({}),
  // Cutia cu sugestii: membrii propun idei cu /sugestie, ceilalți votează, staffului decide.
  suggestions: z.object({
    enabled: z.boolean().default(false),
    /** Canalul unde botul pune sugestiile (îl poate crea botul din panou). */
    channelId: snowflake.nullable().default(null),
    /** Unde apar sugestiile la vot (canal text sau forum); gol = în canalul cu butonul. */
    postChannelId: snowflake.nullable().default(null),
    /** Unde ajung sugestiile populare, pentru staff; gol = nicăieri. */
    staffChannelId: snowflake.nullable().default(null),
    /** De la câte voturi (👍 minus 👎) sugestia ajunge la staff. */
    threshold: z.number().int().min(1).max(1_000).default(10),
    /** Fiecare sugestie primește un fir de discuție. */
    threads: z.boolean().default(true),
    /** Câte minute trebuie să aștepte un membru între două sugestii. */
    cooldownMinutes: z.number().int().min(0).max(1_440).default(10),
    /** Mesajul cu butonul: titlul și textul (null = cele ale botului) și poza (goală = animația). */
    title: z.string().trim().max(200).nullable().default(null),
    text: z.string().trim().max(2_000).nullable().default(null),
    imageUrl: z.string().trim().max(2_000).regex(/^(|https:\/\/\S+|\/api\/storage\/objects\/[a-zA-Z0-9/_-]+)$/, "Poza trebuie să fie un link https sau o imagine încărcată pe site").default(""),
  }).prefault({}),
  // Garda Regatului: oprește pe cineva din staff care strică serverul. O schimbă doar owner-ul.
  guard: z.object({
    enabled: z.boolean().default(false),
    /** quarantine = îi ia rolurile imediat; alert = doar anunță. */
    mode: z.enum(["quarantine", "alert"]).default("quarantine"),
    /** Oprește și alți boți (îi scoate); altfel doar anunță. */
    actOnBots: z.boolean().default(false),
    alertChannelId: snowflake.nullable().default(null),
    trustedUserIds: z.array(snowflake).max(20).default([]),
    windowSeconds: z.number().int().min(10).max(600).default(60),
    /** Câte sunt permise în fereastra de timp; 0 = nu urmărește. */
    limits: z.object({
      channelDelete: z.number().int().min(0).max(100).default(3),
      channelCreate: z.number().int().min(0).max(100).default(10),
      roleDelete: z.number().int().min(0).max(100).default(2),
      ban: z.number().int().min(0).max(100).default(5),
      kick: z.number().int().min(0).max(100).default(5),
      webhook: z.number().int().min(0).max(100).default(3),
      botAdd: z.number().int().min(0).max(100).default(1),
      adminGrant: z.number().int().min(0).max(100).default(2),
    }).prefault({}),
    backups: z.boolean().default(true),
    twoPerson: z.object({
      enabled: z.boolean().default(false),
      actions: z.array(z.enum(["ban", "kick"])).max(2).default(["ban"]),
    }).prefault({}),
  }).prefault({}),
  // Termometrul chatului: anunță staff-ul când se încinge o ceartă. Nu sancționează.
  chatHeat: z.object({
    enabled: z.boolean().default(false),
    /** Canalul staff-ului unde vin anunțurile. */
    channelId: snowflake.nullable().default(null),
    pingRoleId: snowflake.nullable().default(null),
    sensitivity: z.enum(["low", "normal", "high"]).default("normal"),
    /** Canale sau categorii pe care nu le urmărește. */
    ignoredChannelIds: z.array(snowflake).max(100).default([]),
  }).prefault({}),
  // Harta Regatului de pe site (codelinked.app/harta), doar pentru serverul principal.
  kingdomMap: z.object({
    enabled: z.boolean().default(true),
    /** Insulele cu casele membrilor. */
    homes: z.boolean().default(true),
    /** Comoara ascunsă, o dată pe zi. */
    treasure: z.boolean().default(true),
    /** Premii pentru scânteile zilei și zborul pe dragon; oprit, jocurile rămân, dar fără premii. */
    quests: z.boolean().default(true),
    /** Cei care se plimbă pe hartă se văd între ei, live. */
    walkers: z.boolean().default(true),
    /** Unde scrie botul despre case și comoară; null = chatul general (canalul Tavernei). */
    homesChannelId: snowflake.nullable().default(null),
    /** Locul → canalul lui; „auto” îl potrivește după nume, „none” lasă locul stins. */
    places: z.partialRecord(z.enum(["castel", "taverna", "piata", "galeria", "arena", "hanul", "poarta", "turnul", "sfatul", "solia"]), z.union([snowflake, z.enum(["auto", "none"])])).default({}),
  }).prefault({}),
  // „Raportează” din click dreapta pe un mesaj.
  messageReports: z.object({
    enabled: z.boolean().default(false),
    /** Canalul staff-ului unde ajung rapoartele. */
    channelId: snowflake.nullable().default(null),
    pingRoleId: snowflake.nullable().default(null),
  }).prefault({}),
  // Membrii ținuți sub observație de staff.
  memberWatch: z.object({
    /** Unde vin alertele; null = canalul raportărilor. */
    channelId: snowflake.nullable().default(null),
  }).prefault({}),
  // Răspunsuri cu AI la întrebările despre server, doar pe canalele alese.
  serverAnswers: z.object({
    enabled: z.boolean().default(false),
    channelIds: z.array(snowflake).max(50).default([]),
    /** Ce știe staff-ul și nu scrie în regulament. */
    notes: z.string().max(6_000).default(""),
    /** Unde îi trimite pe membri când nu știe; null = tace. */
    helpChannelId: snowflake.nullable().default(null),
  }).prefault({}),
  // Camera ta: intri pe un canal și botul îți face camera ta vocală.
  voiceRooms: z.object({
    enabled: z.boolean().default(false),
    /** Canalul vocal „Fă-ți camera”. Camerele apar în aceeași categorie. */
    hubChannelId: snowflake.nullable().default(null),
    /** Unde apar anunțurile „Caut coechipieri”. */
    lfgChannelId: snowflake.nullable().default(null),
    lfgRoleId: snowflake.nullable().default(null),
    /** Limita camerelor noi; 0 = fără limită. */
    defaultLimit: z.number().int().min(0).max(99).default(0),
    maxRooms: z.number().int().min(1).max(45).default(25),
    cooldownSeconds: z.number().int().min(0).max(600).default(30),
    /** Categoria în care apar camerele; gol = lângă canalul „Fă-ți camera” sau lângă panou. */
    categoryId: snowflake.nullable().default(null),
    /** Panoul cu butonul „Creează voice”; textele goale (null) sunt cele ale botului, iar poza goală e animația. */
    panelChannelId: snowflake.nullable().default(null),
    panelTitle: z.string().trim().min(1).max(200).nullable().default(null),
    panelText: z.string().trim().min(1).max(2_000).nullable().default(null),
    panelButton: z.string().trim().min(1).max(40).nullable().default(null),
    panelImageUrl: z.string().trim().max(2_000).regex(/^(|https:\/\/\S+|\/api\/storage\/objects\/[a-zA-Z0-9/_-]+)$/, "Poza trebuie să fie un link https sau o imagine încărcată pe site").default(""),
  }).prefault({}),
  // Ghidul staff-ului: ce poate fiecare grad din Staff Hall. Comenzile vin singure din drepturile de mai sus.
  staffGuide: z.object({
    channelId: snowflake.nullable().default(null),
    title: z.string().trim().min(1).max(200).nullable().default(null),
    text: z.string().trim().min(1).max(1_000).nullable().default(null),
    /** Ce face fiecare grad, după id-ul categoriei din Staff Hall. */
    duties: z.record(z.string().regex(/^[a-z0-9-]{1,24}$/), z.string().trim().max(200)).default({}),
    /** Cum se ajunge la un grad, scris de owner; fără text, botul îl scrie din Activitatea staff-ului. */
    climb: z.record(z.string().regex(/^[a-z0-9-]{1,24}$/), z.string().trim().max(200)).default({}),
    tips: z.string().trim().max(700).nullable().default(null),
    imageUrl: z.string().trim().max(2_000).regex(/^(|https:\/\/\S+|\/api\/storage\/objects\/[a-zA-Z0-9/_-]+)$/, "Poza trebuie să fie un link https sau o imagine încărcată pe site").default(""),
  }).prefault({}),
  // Mulțumiri: /multumesc dă un punct de respect celui care a ajutat.
  thanks: z.object({
    enabled: z.boolean().default(true),
    perDay: z.number().int().min(1).max(20).default(3),
    /** După câte ore îi poți mulțumi din nou aceluiași om. */
    samePersonHours: z.number().int().min(1).max(720).default(24),
    xp: z.number().int().min(0).max(500).default(10),
  }).prefault({}),
  // Fazan pe chat: botul pornește din când în când jocul, verifică singur cuvintele.
  fazan: z.object({
    enabled: z.boolean().default(false),
    channelId: snowflake.nullable().default(null),
    /** Botul pornește singur jocul când e lume pe chat. */
    autoStart: z.boolean().default(true),
    maxPerDay: z.number().int().min(0).max(10).default(2),
    /** Între ce ore poate porni singur (ora României); sfârșitul nu e inclus. */
    startHour: z.number().int().min(0).max(23).default(12),
    endHour: z.number().int().min(0).max(23).default(23),
    /** Câte secunde fără cuvânt bun până se închide runda. */
    closeSeconds: z.number().int().min(20).max(600).default(60),
    xpWinner: z.number().int().min(0).max(1_000).default(50),
    xpPerWord: z.number().int().min(0).max(100).default(3),
    /** AI-ul verifică dacă e un cuvânt românesc adevărat. */
    aiCheck: z.boolean().default(true),
  }).prefault({}),
  // Lumânarea: tot canalul ghicește un cuvânt, literă cu literă, până nu se topește lumânarea.
  lumanare: z.object({
    enabled: z.boolean().default(false),
    channelId: snowflake.nullable().default(null),
    /** Botul pornește singur jocul când e lume pe canal. */
    autoStart: z.boolean().default(true),
    maxPerDay: z.number().int().min(0).max(10).default(3),
    /** Între ce ore poate porni singur (ora României); sfârșitul nu e inclus. */
    startHour: z.number().int().min(0).max(23).default(12),
    endHour: z.number().int().min(0).max(23).default(23),
    /** Câte secunde fără nicio încercare până se stinge singură. */
    idleSeconds: z.number().int().min(60).max(1_800).default(300),
    xpWinner: z.number().int().min(0).max(1_000).default(40),
    /** Pentru fiecare dintre ceilalți care au găsit măcar o literă. */
    xpHelper: z.number().int().min(0).max(500).default(10),
    /** La câte jocuri pe zi poate lua XP un membru. */
    xpGamesPerDay: z.number().int().min(1).max(100).default(10),
    /** Cuvintele serverului: „cuvânt” sau „cuvânt | indiciu”. */
    words: z.array(z.string().trim().min(1).max(100)).max(200).default([]),
  }).prefault({}),
  // „Hai la joacă!”: din când în când, un mesaj în chatul mare cu butoane spre canalele de joc.
  gameInvite: z.object({
    enabled: z.boolean().default(false),
    /** Jocurile se pot juca și în chatul acesta: pornesc când scrie cineva „fazan” sau „lumânarea”. */
    playInChat: z.boolean().default(false),
    channelId: snowflake.nullable().default(null),
    maxPerDay: z.number().int().min(1).max(10).default(3),
    /** Între ce ore (ora României); sfârșitul nu e inclus. */
    startHour: z.number().int().min(0).max(23).default(12),
    endHour: z.number().int().min(0).max(23).default(23),
  }).prefault({}),
  // 7. Audit
  audit: z.object({
    enabled: z.boolean().default(false),
    detailLevel: z.enum(["minimal", "standard", "verbose"]).default("standard"),
    channelId: snowflake.nullable().default(null),
  }).prefault({}),
  // Automatic server activity logs are independent from the existing
  // moderation-audit switch. Destinations are guild-scoped with this config.
  activityLog: z.object({
    enabled: z.boolean().default(false),
    categories: activityLogCategories,
    // Retained for compatibility with saved configurations. Channel access is
    // now managed directly in Discord after provisioning.
    roleIds: idList.default([]),
    categoryId: snowflake.nullable().default(null),
    channelIds: z.object({
      messages: snowflake.nullable().default(null),
      members: snowflake.nullable().default(null),
      channels: snowflake.nullable().default(null),
      roles: snowflake.nullable().default(null),
      voice: snowflake.nullable().default(null),
      moderation: snowflake.nullable().default(null),
      security: snowflake.nullable().default(null),
      // Until configured separately, invitations use the members log channel.
      invites: snowflake.nullable().default(null),
    }).prefault({}),
    memberJoinTitleTemplate: z.string().max(256).default(""),
    memberJoinDescriptionTemplate: z.string().max(2_000).default(""),
    memberLeaveTitleTemplate: z.string().max(256).default(""),
    memberLeaveDescriptionTemplate: z.string().max(2_000).default(""),
    templates: activityLogTemplatesSchema.default({}),
  }).prefault({}).superRefine((activityLog, ctx) => {
    if (activityLog.enabled && !Object.values(activityLog.categories).some(Boolean)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["categories"],
        message: "Selectează cel puțin o categorie pentru jurnalul Discord.",
      });
    }
  }),
  // 8. Roles
  roles: z.object({
    sanctionableRoleIds: idList.default([]),
    protectedRoleIds: idList.default([]),
    ignoredAutoModRoleIds: idList.default([]),
    specialPermissionRoleIds: idList.default([]),
    /** Roluri care nu contează la protecție: când sunt date/scoase sau pomenite nu se numără. */
    uncountedRoleIds: idList.default([]),
  }).prefault({}),
  // 9. Channels
  channels: z.object({
    ignoredChannelIds: idList.default([]),
    protectedChannelIds: idList.default([]),
    autoSlowmodeChannelIds: idList.default([]),
    strictChannelIds: idList.default([]),
    softChannelIds: idList.default([]),
  }).prefault({}),
  // 10. Time profiles
  timeProfiles: z.object({
    timezone: z.string().trim().min(1).max(64).refine((timezone) => {
      try { Intl.DateTimeFormat(undefined, { timeZone: timezone }); return true; } catch { return false; }
    }, "Timezone must be a valid IANA timezone").default("UTC"),
    strictNight: z.object({ enabled: z.boolean().default(false), startHour: z.number().int().min(0).max(23).default(22), endHour: z.number().int().min(0).max(23).default(7) }).prefault({}),
    softDay: z.object({ enabled: z.boolean().default(false), startHour: z.number().int().min(0).max(23).default(8), endHour: z.number().int().min(0).max(23).default(21) }).prefault({}),
    weekend: z.object({ enabled: z.boolean().default(false), severity: severity.default("normal") }).prefault({}),
    majorEvent: z.object({ enabled: z.boolean().default(false), severity: severity.default("hard") }).prefault({}),
  }).prefault({}),
  // 11. Suspicious behaviour
  suspiciousBehavior: z.object({
    enabled: z.boolean().default(false),
    sensitivity: z.enum(["low", "medium", "high"]).default("medium"),
    action: action.default("none"),
    // Module-wide defaults for every rule below that does not choose its own.
    warnMember: z.boolean().optional(),
    alertStaff: z.boolean().optional(),
    muteMinutes: muteMinutes.optional(),
    alertChannelId: snowflake.nullable().default(null),
    nicknameChanges: ruleSchemaWithThresholdDefaults({ key: "limit", value: 5, aliases: ["changes"] }).prefault({}),
    roleChanges: ruleSchemaWithThresholdDefaults({ key: "limit", value: 5, aliases: ["changes"] }).prefault({}),
    massEdits: ruleSchemaWithThresholdDefaults({ key: "limit", value: 5, aliases: ["changes"] }).prefault({}),
    massDeletes: ruleSchemaWithThresholdDefaults({ key: "limit", value: 5, aliases: ["changes"] }).prefault({}),
    joinLeaveFlood: ruleSchemaWithThresholdDefaults({ key: "limit", value: 10, aliases: ["changes"] }).prefault({}),
    unusualActivity: ruleSchemaWithThresholdDefaults({ key: "limit", value: 5, aliases: ["changes"] }).prefault({}),
  }).prefault({}),
  // 12. AI moderation
  ai: z.object({
    enabled: z.boolean().default(false),
    sensitivity: aiSensitivity.default("medium"),
    tone: z.enum(["serious", "calm", "strict"]).default("calm"),
    action: action.default("none"),
    deleteMessage: z.boolean().optional(),
    // Extra ticks of the general AI reaction; optional, so older guilds keep
    // exactly what they had.
    warnMember: z.boolean().optional(),
    alertStaff: z.boolean().optional(),
    muteMinutes: muteMinutes.optional(),
    logChannelId: snowflake.nullable().default(null),
    excludedChannelIds: idList.default([]),
    excludedRoleIds: idList.default([]),
    // Missing overrides inherit the general AI settings on existing guilds.
    categorySettings: z.partialRecord(aiCategory, z.object({
      sensitivity: aiSensitivity.optional(),
      action: action.optional(),
      deleteMessage: z.boolean().optional(),
      warnMember: z.boolean().optional(),
      alertStaff: z.boolean().optional(),
      muteMinutes: muteMinutes.optional(),
    }).strict()).default({}),
    categories: z.object({
      toxicity: z.boolean().default(false),
      profanity: z.boolean().default(false),
      attacks: z.boolean().default(false),
      bullying: z.boolean().default(false),
      intelligentSpam: z.boolean().default(false),
      trolling: z.boolean().default(false),
      scams: z.boolean().default(false),
      threats: z.boolean().default(false),
      deceptiveLinks: z.boolean().default(false),
    }).prefault({}),
  }).prefault({}),
  // 13. Multi-server isolation
  multiServer: z.object({
    enabled: z.boolean().default(false),
    // Guild scoping is a privacy invariant, not an operator-selectable mode.
    isolatedData: z.literal(true).default(true),
  }).prefault({}),
  // 14. Escalation levels
  escalation: z.object({
    enabled: z.boolean().default(false),
    resetAfterDays: z.number().int().min(1).max(3650).default(30),
    levels: z.array(z.object({
      level: z.number().int().min(1).max(4),
      violations: z.number().int().min(1).max(10_000),
      action,
      // How long a mute at this step lasts. Without it, the mute length of the
      // rule that caught the member applies, as it always did.
      muteMinutes: muteMinutes.optional(),
    })).min(1).max(4).default([
      { level: 1, violations: 1, action: "warn" },
      { level: 2, violations: 2, action: "mute" },
      { level: 3, violations: 3, action: "kick" },
      { level: 4, violations: 4, action: "ban" },
    ]),
  }).prefault({}),
  // 15. Embed builder / visual moderation
  embeds: z.object({
    enabled: z.boolean().default(false),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#5865F2"),
    iconUrl: safeHttpsUrl.nullable().default(null),
    titleTemplate: z.string().max(200).default("Moderation action"),
    descriptionTemplate: z.string().max(2_000).default("{action}: {reason}"),
    style: z.enum(["plain", "compact", "detailed"]).default("plain"),
    animations: z.boolean().default(false),
    animationUrl: safeGifUrl.nullable().default(null),
  }).prefault({}).refine((embed) => !embed.animations || Boolean(embed.animationUrl), {
    message: "An HTTPS GIF animationUrl is required when animations are enabled",
    path: ["animationUrl"],
  }),
  // Discord moderation is slash-command based. Prefix is intentionally
  // read-only rather than storing a non-functional custom prefix.
  bot: z.object({ prefix: z.literal("/").default("/") }).prefault({}),
  permissions: z.object({
    staffRoleIds: idList.default([]),
    allowManageGuild: z.boolean().default(true),
    // Legacy persisted field. Settings and audit access now always follows
    // Discord Administrator permissions, independently of a per-guild toggle.
    allowAdminsSettings: z.boolean().default(false),
  }).prefault({}),
  // A private message to a sanctioned member: what happened, the case ID and
  // how to appeal. Off by default; the bot never wrote to members in private
  // before. Anti-raid sanctions never send one.
  sanctionDm: z.object({
    enabled: z.boolean().default(false),
    actions: z.array(sanctionDmAction).max(4).default(["warn", "mute", "kick", "ban"])
      .refine((actions) => new Set(actions).size === actions.length, "Each sanction may appear once"),
    /** Also for the sanctions the bot gives on its own (AutoMod, anti-spam, the AI judge). */
    automatic: z.boolean().default(true),
    showReason: z.boolean().default(true),
    showModerator: z.boolean().default(false),
    /** Cardul animat cu sancțiunea, deasupra detaliilor. */
    showCard: z.boolean().default(true),
    /** How to appeal while still on the server (warning, timeout). */
    appealText: z.string().trim().max(1_000).default(DEFAULT_SANCTION_DM_APPEAL_TEXT),
    /** How to appeal after a kick or a ban, when the server's tickets are out of reach. */
    removedAppealText: z.string().trim().max(1_000).default(DEFAULT_SANCTION_DM_REMOVED_APPEAL_TEXT),
    /** A link button under the message, e.g. an appeal form or an appeal server. */
    appealUrl: safeHttpsUrl.nullable().default(null),
  }).prefault({}),
  // Ban appeals on the website: a banned member signs in with Discord on the
  // site and writes why the ban should go; staff decide in a Discord channel.
  appeals: z.object({
    enabled: z.boolean().default(false),
    /** Where the bot posts each appeal, with the buttons to accept, reject or ask. */
    channelId: snowflake.nullable().default(null),
    /** Accepting an appeal lifts the ban. */
    unbanOnAccept: z.boolean().default(true),
    /** Days after a rejection before the same ban can be appealed again. */
    cooldownDays: z.number().int().min(1).max(365).default(30),
    /** The private message after an accepted appeal; {guild} is the server's name. */
    dmOnAccept: z.boolean().default(true),
    acceptedTitle: z.string().trim().min(1).max(200).default("✅ Contestația ta a fost acceptată"),
    acceptedMessage: z.string().trim().min(1).max(1_500).default("Banul de pe **{guild}** a fost scos. Te poți întoarce oricând."),
    acceptedButton: z.string().trim().min(1).max(80).default("Intră în regat"),
    /** The server's invite for the message and the appeal page; without one the bot makes a single-use invite. */
    inviteUrl: safeHttpsUrl.nullable().default(null),
  }).prefault({}),
  /** New accounts that look like someone banned recently (bot/moderation/ban-evasion.ts). Staff decides. */
  banEvasion: z.object({
    enabled: z.boolean().default(false),
    alertChannelId: snowflake.nullable().default(null),
    /** How long after a ban a look-alike account is still flagged. */
    watchDays: z.number().int().min(1).max(365).default(30),
    /** Only accounts younger than this are compared (an old account is rarely a new evasion). */
    maxAccountAgeDays: z.number().int().min(1).max(3650).default(30),
    matchName: z.boolean().default(true),
    matchAvatar: z.boolean().default(true),
  }).prefault({}),
}).superRefine((config, ctx) => {
  validateRuleThresholds(config.autoMod.wordFilter, ["autoMod", "wordFilter"], { matches: [1, 100] }, ctx);
  validateRuleThresholds(config.autoMod.linkBlock, ["autoMod", "linkBlock"], { matches: [1, 100] }, ctx);
  validateRuleThresholds(config.autoMod.promoFilter, ["autoMod", "promoFilter"], {}, ctx);
  validateRuleThresholds(config.autoMod.emojiLimit, ["autoMod", "emojiLimit"], { emoji: [1, 200], limit: [1, 200], max: [1, 200] }, ctx);
  validateRuleThresholds(config.autoMod.capsLimit, ["autoMod", "capsLimit"], { capsPercent: [1, 100], percent: [1, 100], limit: [1, 100] }, ctx);
  validateRuleThresholds(config.autoMod.repeatBlock, ["autoMod", "repeatBlock"], {
    repeat: [2, 200], limit: [2, 200], max: [2, 200],
    messages: [2, 100], count: [2, 100],
    windowMs: [1, 3_600], window: [1, 3_600], seconds: [1, 3_600],
  }, ctx);
  validateRuleThresholds(config.antiRaid.rule, ["antiRaid", "rule"], { joins: [1, 10_000], limit: [1, 10_000], windowSeconds: [1, 3_600] }, ctx);
  validateRuleThresholds(config.antiSpam.message, ["antiSpam", "message"], { messages: [1, 1_000], limit: [1, 1_000], max: [1, 1_000], windowMs: [1, 3_600], window: [1, 3_600], seconds: [1, 3_600] }, ctx);
  validateRuleThresholds(config.antiSpam.edit, ["antiSpam", "edit"], { edits: [1, 1_000], limit: [1, 1_000], max: [1, 1_000], windowMs: [1, 3_600], window: [1, 3_600], seconds: [1, 3_600] }, ctx);
  validateRuleThresholds(config.antiSpam.delete, ["antiSpam", "delete"], { deletes: [1, 1_000], limit: [1, 1_000], max: [1, 1_000], windowMs: [1, 3_600], window: [1, 3_600], seconds: [1, 3_600] }, ctx);
  validateRuleThresholds(config.antiSpam.mention, ["antiSpam", "mention"], { mentions: [1, 100], limit: [1, 100], max: [1, 100] }, ctx);
  validateRuleThresholds(config.antiSpam.emoji, ["antiSpam", "emoji"], { emoji: [1, 200], limit: [1, 200], max: [1, 200] }, ctx);
  validateRuleThresholds(config.antiFlood.longMessage, ["antiFlood", "longMessage"], { length: [1, 10_000], maxLength: [1, 10_000], limit: [1, 10_000] }, ctx);
  validateRuleThresholds(config.antiFlood.character, ["antiFlood", "character"], { run: [2, 2_000], limit: [2, 2_000], max: [2, 2_000] }, ctx);
  validateRuleThresholds(config.antiFlood.caps, ["antiFlood", "caps"], { capsPercent: [1, 100], percent: [1, 100], limit: [1, 100] }, ctx);
  validateRuleThresholds(config.antiFlood.symbol, ["antiFlood", "symbol"], { run: [2, 2_000], limit: [2, 2_000], max: [2, 2_000] }, ctx);
  for (const key of ["nicknameChanges", "roleChanges", "massEdits", "massDeletes", "joinLeaveFlood", "unusualActivity"] as const) {
    validateRuleThresholds(config.suspiciousBehavior[key], ["suspiciousBehavior", key], { changes: [1, 1_000], limit: [1, 1_000] }, ctx);
  }
});

export type ModerationConfig = z.infer<typeof ModerationConfigSchema>;
export type ModerationAction = z.infer<typeof action>;
export type ModerationCommand = z.infer<typeof commandName>;

export const defaultModerationConfig: ModerationConfig = ModerationConfigSchema.parse({});

export function parseModerationConfig(value: unknown): ModerationConfig {
  return ModerationConfigSchema.parse(value);
}