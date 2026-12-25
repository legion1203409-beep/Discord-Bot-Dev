/**
 * Teme de sezon.
 *
 * În panou, proprietarul alege sărbătoarea; AI-ul propune nume tematice pentru
 * canale (doar emoji și decor, textul rămâne), un nume de sărbătoare pentru
 * server și un anunț. Omul vede „înainte → după”, bifează ce vrea și apasă
 * Aplică. Botul ține minte cum era totul și pune la loc singur la data de
 * final (sau când apeși „Pune la loc acum”).
 *
 * Botul doar redenumește canale, schimbă culori de roluri și numele serverului.
 * Nu șterge și nu mută nimic. La punerea la loc, un canal pe care cineva l-a
 * redenumit între timp de mână rămâne cum l-a lăsat omul.
 */
import { isVoiceRoom } from "./voice-rooms";
import { ChannelType, PermissionFlagsBits, type Client, type Guild } from "discord.js";
import { pool } from "@workspace/db";
import { z } from "zod";
import { logger } from "../lib/logger";
import { resilientOpenAI } from "../lib/openai-resilient";
import { ensureBotStateTable } from "./db";

export const SEASONS = {
  craciun: { label: "Crăciun", emoji: "🎄", colors: ["#C0392B", "#1E8449", "#F4D03F"], hint: "brăduți, zăpadă, cadouri, steluțe, globuri" },
  revelion: { label: "Revelion", emoji: "🎆", colors: ["#F4D03F", "#AF7AC5", "#5DADE2"], hint: "artificii, șampanie, ceas, confetti" },
  paste: { label: "Paște", emoji: "🐣", colors: ["#F5B7B1", "#ABEBC6", "#F9E79F"], hint: "ouă încondeiate, iepurași, flori, primăvară" },
  halloween: { label: "Halloween", emoji: "🎃", colors: ["#E67E22", "#6C3483", "#1C1C1C"], hint: "dovleci, fantome, lilieci, pânze de păianjen" },
  valentine: { label: "Valentine's Day", emoji: "💘", colors: ["#E74C3C", "#F1948A", "#FADBD8"], hint: "inimioare, trandafiri, scrisori" },
  aniversare: { label: "Ziua serverului", emoji: "🎂", colors: ["#E2B467", "#FF6B3D", "#F6F1EA"], hint: "tort, baloane, confetti, coroană" },
  vara: { label: "Vară", emoji: "☀️", colors: ["#F7DC6F", "#48C9B0", "#EB984E"], hint: "soare, plajă, valuri, înghețată" },
} as const;
export type SeasonId = keyof typeof SEASONS;
export const SEASON_IDS = Object.keys(SEASONS) as SeasonId[];

/** Data de final implicită: după sărbătoare, sau peste o săptămână. */
export function defaultSeasonEnd(season: SeasonId, now = new Date()): string {
  const year = now.getUTCFullYear();
  const at = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d, 10));
  const after = (date: Date) => (date.getTime() > now.getTime() ? date : at(date.getUTCFullYear() + 1, date.getUTCMonth() + 1, date.getUTCDate()));
  const fixed: Partial<Record<SeasonId, Date>> = {
    craciun: now.getUTCMonth() === 0 && now.getUTCDate() < 7 ? at(year, 1, 7) : at(year + 1, 1, 7),
    revelion: now.getUTCMonth() === 0 && now.getUTCDate() < 3 ? at(year, 1, 3) : at(year + 1, 1, 3),
    halloween: after(at(year, 11, 2)),
    valentine: after(at(year, 2, 15)),
    vara: after(at(year, 9, 1)),
  };
  return (fixed[season] ?? new Date(now.getTime() + 7 * 86_400_000)).toISOString();
}

// ---------- ce se salvează ----------

export const ThemeApplySchema = z.object({
  season: z.enum(SEASON_IDS as [SeasonId, ...SeasonId[]]),
  endsAt: z.string().datetime(),
  channels: z.array(z.object({ id: z.string().regex(/^\d{5,25}$/), name: z.string().trim().min(1).max(100) })).max(200).default([]),
  guildName: z.string().trim().min(2).max(100).nullable().default(null),
  roles: z.array(z.object({
    id: z.string().regex(/^\d{5,25}$/),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    /** A doua culoare (gradient), pentru serverele cu boost care au culori duble la roluri. */
    color2: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().default(null),
  })).max(25).default([]),
  announce: z.object({ channelId: z.string().regex(/^\d{5,25}$/), text: z.string().trim().min(1).max(2_000) }).nullable().default(null),
}).strict();
export type ThemeApply = z.infer<typeof ThemeApplySchema>;

export type ActiveTheme = {
  season: SeasonId;
  appliedAt: string;
  endsAt: string;
  appliedBy: string;
  channels: Array<{ id: string; before: string; after: string }>;
  roles: Array<{ id: string; before: RoleColorSet | number; after: RoleColorSet | number }>;
  guildName: { before: string; after: string } | null;
  /** Tot ce trebuia schimbat; la punere la loc se repară și ce s-a redenumit fără să fie notat. */
  planned?: Array<{ id: string; before: string; after: string }>;
};

/** Ce face botul acum cu tema (aplică sau pune la loc), ca panoul să arate progresul. */
export type ThemeJob = {
  kind: "apply" | "revert";
  running: boolean;
  total: number;
  done: number;
  changed: number;
  failed: Array<{ name: string; reason: string }>;
  note: string | null;
  startedAt: string;
  finishedAt: string | null;
};
const jobs = new Map<string, ThemeJob>();
export function themeJob(guildId: string): ThemeJob | null {
  return jobs.get(guildId) ?? null;
}

/** De ce a refuzat Discord, în cuvinte simple. */
export function discordReason(error: unknown, what: "canal" | "rol" | "server" = "canal"): string {
  const code = (error as { code?: unknown })?.code;
  const status = (error as { status?: unknown })?.status;
  if (code === 50013) {
    return what === "rol"
      ? "rolul e mai sus decât rolul botului sau botul nu are „Gestionează rolurile”"
      : what === "server" ? "botul nu are „Gestionează serverul”" : "botul nu are „Gestionează canalele” în canalul ăsta";
  }
  if (code === 50001) return "botul nu vede canalul";
  if (code === 10003 || code === 10011) return what === "rol" ? "rolul nu mai există" : "canalul nu mai există";
  if (code === 50035) return "Discord n-a acceptat numele nou";
  if (status === 429 || (error as Error)?.name === "RateLimitError") return "limita Discord: un canal se poate redenumi de 2 ori la 10 minute";
  const message = String((error as Error)?.message ?? error ?? "eroare necunoscută");
  return message.replace(/\s+/g, " ").slice(0, 140);
}

/** Culorile unui rol: una, sau două/trei la serverele cu culori duble (gradient) din boost. */
export type RoleColorSet = { primaryColor: number; secondaryColor: number | null; tertiaryColor: number | null };
const asSet = (value: RoleColorSet | number): RoleColorSet =>
  typeof value === "number" ? { primaryColor: value, secondaryColor: null, tertiaryColor: null } : value;
const sameColors = (a: RoleColorSet, b: RoleColorSet) =>
  a.primaryColor === b.primaryColor && (a.secondaryColor ?? null) === (b.secondaryColor ?? null) && (a.tertiaryColor ?? null) === (b.tertiaryColor ?? null);
function colorsOf(role: { color: number; colors?: { primaryColor: number; secondaryColor: number | null; tertiaryColor: number | null } }): RoleColorSet {
  return role.colors
    ? { primaryColor: role.colors.primaryColor, secondaryColor: role.colors.secondaryColor ?? null, tertiaryColor: role.colors.tertiaryColor ?? null }
    : { primaryColor: role.color, secondaryColor: null, tertiaryColor: null };
}
/** Serverul are culori duble la roluri (vine cu boost). */
export function supportsRoleGradients(guild: Guild): boolean {
  return guild.features.includes("ENHANCED_ROLE_COLORS" as never);
}
const hex = (value: number | null) => (value === null ? null : `#${value.toString(16).padStart(6, "0")}`);

const key = (guildId: string) => `${guildId}:season_theme`;

export async function loadActiveTheme(guildId: string): Promise<ActiveTheme | null> {
  await ensureBotStateTable();
  const { rows } = await pool.query<{ value: string }>("SELECT value FROM bot_state WHERE key = $1", [key(guildId)]);
  if (!rows[0]) return null;
  try { return JSON.parse(rows[0].value) as ActiveTheme; } catch { return null; }
}

async function saveActiveTheme(guildId: string, theme: ActiveTheme | null): Promise<void> {
  await ensureBotStateTable();
  if (!theme) {
    await pool.query("DELETE FROM bot_state WHERE key = $1", [key(guildId)]);
    return;
  }
  await pool.query(
    `INSERT INTO bot_state (key, value, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [key(guildId), JSON.stringify(theme)],
  );
}

// ---------- ce poate atinge botul ----------

const THEMABLE = new Set<number>([ChannelType.GuildText, ChannelType.GuildVoice, ChannelType.GuildCategory, ChannelType.GuildAnnouncement, ChannelType.GuildForum, ChannelType.GuildStageVoice]);

export function themableChannels(guild: Guild) {
  return [...guild.channels.cache.values()]
    .filter((channel) => THEMABLE.has(channel.type) && !isVoiceRoom(channel.id))
    .sort((a, b) => ("rawPosition" in a ? a.rawPosition : 0) - ("rawPosition" in b ? b.rawPosition : 0))
    .map((channel) => ({ id: channel.id, name: channel.name, type: channel.type, parentId: channel.parentId ?? null }));
}

export function themableRoles(guild: Guild) {
  const top = guild.members.me?.roles.highest.position ?? 0;
  return [...guild.roles.cache.values()]
    .filter((role) => role.id !== guild.id && !role.managed && role.position < top)
    .sort((a, b) => b.position - a.position)
    .map((role) => {
      const colors = colorsOf(role);
      return { id: role.id, name: role.name, color: role.hexColor, color2: hex(colors.secondaryColor) };
    });
}

// ---------- numele noi ----------

/** Emoji-urile fiecărei sărbători: din ele alege AI-ul (și rezerva, fără AI). */
export const SEASON_EMOJIS: Record<SeasonId, string[]> = {
  craciun: ["🎄", "🎅", "🤶", "❄️", "⛄", "☃️", "🎁", "🔔", "⭐", "🌟", "🕯️", "🦌", "🍪", "🧦", "🎀", "🛷", "🍬", "🥛", "🧣", "🎶"],
  revelion: ["🎆", "🎇", "🥂", "🍾", "🎉", "🎊", "✨", "🕛", "🪩", "🌟", "🎶", "🎈"],
  paste: ["🐣", "🐰", "🥚", "🌷", "🌸", "🐥", "🌼", "🧺", "🕊️", "🌿", "🍞", "🔔"],
  halloween: ["🎃", "👻", "🦇", "🕷️", "🕸️", "💀", "🧙", "🍬", "🌕", "🧛", "⚰️", "🔮"],
  valentine: ["💘", "💖", "💌", "🌹", "💝", "💕", "🍫", "💐", "💞", "🧸", "💗", "🎀"],
  aniversare: ["🎂", "🎈", "🎉", "🎊", "🎁", "👑", "🥳", "🍰", "✨", "🎆", "🏆", "🎶"],
  vara: ["☀️", "🌊", "🏖️", "🍉", "🍦", "🌴", "🕶️", "🐚", "⛱️", "🍹", "🌺", "🏄"],
};

/** Fără AI: emoji după rostul canalului (cuvinte din nume). */
const KEYWORDS: Array<[RegExp, number]> = [
  [/anun|news|update|noutat/i, 7], [/regul|rules|info/i, 8], [/general|chat|discut|vorb/i, 0],
  [/bun.?venit|welcome|intr/i, 6], [/gam|joc|play/i, 6], [/muzic|music|karaoke/i, 19], [/poz|foto|art|media|meme/i, 14],
  [/voice|vocal|voce|talk|lounge/i, 3], [/staff|admin|mod/i, 10], [/tichet|ticket|suport|support|ajutor/i, 16],
  [/bot|comenz|command/i, 12], [/event|eveniment|concurs|giveaway/i, 5], [/log|jurnal|audit/i, 11],
];
export function fallbackEmoji(season: SeasonId, name: string, index: number): string {
  const pool = SEASON_EMOJIS[season];
  const hit = KEYWORDS.find(([pattern]) => pattern.test(name));
  return pool[(hit ? hit[1] : index) % pool.length]!;
}

const segmenter = new Intl.Segmenter("ro", { granularity: "grapheme" });
const isEmoji = (grapheme: string) => /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(grapheme);

/** Separatorul cel mai folosit pe server între emoji și nume (de ex. „・”, „┃”, „-”). */
export function commonSeparator(names: string[]): string {
  const counts = new Map<string, number>();
  for (const name of names) {
    const graphemes = [...segmenter.segment(name)].map((part) => part.segment);
    let index = 0;
    while (index < graphemes.length && isEmoji(graphemes[index]!)) index += 1;
    if (!index) continue;
    let separator = "";
    while (index < graphemes.length && !/[\p{L}\p{N}]/u.test(graphemes[index]!) && !isEmoji(graphemes[index]!)) separator += graphemes[index++]!;
    if (separator) counts.set(separator, (counts.get(separator) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "・";
}

/**
 * Același nume, cu emoji de sezon: emoji-urile care există se înlocuiesc
 * (primul cu cel ales), iar un nume fără emoji primește unul în față.
 * Literele, cifrele și separatoarele rămân exact cum erau.
 */
export function decorateName(name: string, emoji: string, extra: string[], separator: string, voiceLike: boolean): string {
  const graphemes = [...segmenter.segment(name)].map((part) => part.segment);
  let used = 0;
  const out = graphemes.map((grapheme) => {
    if (!isEmoji(grapheme) || /^[\u0023\u002a\u0030-\u0039]/.test(grapheme)) return grapheme;
    const next = used === 0 ? emoji : extra[(used - 1) % Math.max(1, extra.length)] ?? emoji;
    used += 1;
    return next;
  }).join("");
  if (used) return out.slice(0, 100);
  return `${emoji}${voiceLike ? " " : separator}${name}`.slice(0, 100);
}

export type ThemePlan = { channels: Array<{ id: string; before: string; after: string }>; guildName: string; announcement: string };

/** Păstrăm doar propunerile care țin textul canalului: se schimbă doar emoji și decor. */
export function keepsChannelText(before: string, after: string): boolean {
  const letters = (value: string) => value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
  return letters(before) === letters(after) && after.length <= 100 && after.trim().length > 0;
}

/**
 * Propunerea pentru TOATE canalele: AI-ul alege doar emoji-ul potrivit fiecărui
 * canal (din setul sărbătorii), iar numele îl construim noi, ca textul să rămână
 * neatins. Unde AI-ul tace sau greșește, alegem după cuvintele din nume.
 */
export async function generateThemePlan(guild: Guild, season: SeasonId, wish = ""): Promise<ThemePlan> {
  const channels = themableChannels(guild).slice(0, 250);
  const info = SEASONS[season];
  const pool = SEASON_EMOJIS[season];
  const separator = commonSeparator(channels.filter((channel) => channel.type === ChannelType.GuildText).map((channel) => channel.name));
  let picks: Record<string, string> = {};
  let guildName = "";
  let announcement = "";
  const client = resilientOpenAI();
  if (client) {
    try {
      const response = await client.chat.completions.create({
        model: process.env.ORACLE_AI_MODEL?.trim() || "gpt-5.4-mini",
        max_completion_tokens: 8_000,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: [
              `Decorezi un server Discord românesc de ${info.label} (${info.hint}).`,
              `Pentru FIECARE canal primit (toate, fără excepție) alegi UN emoji de ${info.label} din lista: ${pool.join(" ")}.`,
              "Alege după rostul canalului (anunțuri → 🔔, muzică → 🎶, voice → ❄️ etc.) și variază: canalele apropiate să nu aibă toate același emoji.",
              "Propui și un nume de sărbătoare pentru server (numele actual + 1–2 emoji din listă, max 100 caractere) și un anunț scurt (3–6 rânduri, cald, cu emoji) pentru membri, în română.",
              'Răspunzi doar JSON: {"emoji":{"<id>":"<emoji>", ...},"guildName":"...","announcement":"..."}',
            ].join("\n"),
          },
          {
            role: "user",
            content: JSON.stringify({
              server: guild.name, wish: wish.slice(0, 300) || undefined,
              channels: channels.map((c) => ({ id: c.id, name: c.name, kind: c.type === ChannelType.GuildCategory ? "categorie" : c.type === ChannelType.GuildVoice || c.type === ChannelType.GuildStageVoice ? "voice" : "text" })),
            }),
          },
        ],
      }, { timeout: 90_000, maxRetries: 0 });
      const raw = JSON.parse(response.choices[0]?.message.content ?? "{}") as { emoji?: Record<string, unknown>; guildName?: unknown; announcement?: unknown };
      picks = Object.fromEntries(Object.entries(raw.emoji ?? {}).filter(([, value]) => typeof value === "string" && pool.includes(value)) as Array<[string, string]>);
      guildName = String(raw.guildName ?? "").trim().slice(0, 100);
      announcement = String(raw.announcement ?? "").trim().slice(0, 2_000);
    } catch (error) {
      logger.warn({ err: (error as Error)?.message, guildId: guild.id }, "Season theme AI failed; using the emoji set alone");
    }
  }
  const proposed = channels.flatMap((channel, index) => {
    const emoji = picks[channel.id] ?? fallbackEmoji(season, channel.name, index);
    const extra = pool.filter((item) => item !== emoji);
    const voiceLike = channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement && channel.type !== ChannelType.GuildForum;
    const after = decorateName(channel.name, emoji, extra.slice(index % extra.length).concat(extra), separator, voiceLike);
    return after !== channel.name && keepsChannelText(channel.name, after) ? [{ id: channel.id, before: channel.name, after }] : [];
  });
  return {
    channels: proposed,
    guildName: guildName.length >= 2 && keepsChannelText(guild.name, guildName) ? guildName : `${guild.name} ${info.emoji}`.slice(0, 100),
    announcement: announcement || `${info.emoji} Regatul s-a pregătit de ${info.label}! Canalele s-au îmbrăcat de sărbătoare. Vă dorim zile frumoase și cât mai multă voie bună pe server! ${pool.slice(0, 3).join("")}`,
  };
}

// ---------- aplică și pune la loc ----------

const hexToInt = (hex: string) => Number.parseInt(hex.slice(1), 16);

/** Pornește aplicarea în fundal; panoul urmărește progresul cu themeJob. */
/**
 * Pornește aplicarea în fundal; panoul urmărește progresul cu themeJob.
 * Dacă tema e deja aplicată (poate doar pe jumătate), o completează: schimbă
 * doar ce nu e schimbat încă și păstrează numele de dinainte pentru punerea la loc.
 */
export async function startApplyTheme(guild: Guild, input: ThemeApply, userId: string): Promise<ThemeJob> {
  if (jobs.get(guild.id)?.running) throw new Error("Botul lucrează deja la temă. Așteaptă să termine.");
  const existing = await loadActiveTheme(guild.id);
  if (existing && existing.season !== input.season) {
    throw new Error(`E aplicată tema de ${SEASONS[existing.season]?.label ?? existing.season}. Pune-o la loc înainte să aplici alta.`);
  }
  const me = guild.members.me;
  if (!me?.permissions.has(PermissionFlagsBits.ManageChannels)) throw new Error("Botul are nevoie de „Gestionează canalele”.");
  const theme: ActiveTheme = existing
    ? { ...existing, endsAt: input.endsAt, planned: [...(existing.planned ?? [])] }
    : { season: input.season, appliedAt: new Date().toISOString(), endsAt: input.endsAt, appliedBy: userId, channels: [], roles: [], guildName: null, planned: [] };
  const done = new Set(theme.channels.map((item) => item.id));
  // Numele „de dinainte” rămâne cel de la prima aplicare, nu numele tematic de acum.
  const originalBefore = new Map((theme.planned ?? []).map((item) => [item.id, item.before]));
  const todo = input.channels.flatMap((item) => {
    if (done.has(item.id)) return [];
    const channel = guild.channels.cache.get(item.id);
    if (!channel || channel.name === item.name) return [];
    return [{ id: channel.id, before: originalBefore.get(channel.id) ?? channel.name, after: item.name }];
  });
  const plannedById = new Map((theme.planned ?? []).map((item) => [item.id, item]));
  for (const item of todo) plannedById.set(item.id, item);
  theme.planned = [...plannedById.values()];
  const doneRoles = new Set(theme.roles.map((item) => item.id));
  const roles = input.roles.filter((item) => !doneRoles.has(item.id));
  const guildName = theme.guildName ? null : input.guildName;
  await saveActiveTheme(guild.id, theme);
  const job: ThemeJob = {
    kind: "apply", running: true, total: todo.length + roles.length + (guildName ? 1 : 0),
    done: 0, changed: 0, failed: [], note: null, startedAt: new Date().toISOString(), finishedAt: null,
  };
  jobs.set(guild.id, job);
  void runApply(guild, { ...input, roles, guildName }, theme, todo, job).catch((error) => {
    logger.error({ err: error, guildId: guild.id }, "Season theme apply crashed");
    job.note = `S-a oprit: ${discordReason(error)}`;
  }).finally(() => {
    job.running = false;
    job.finishedAt = new Date().toISOString();
  });
  return job;
}

/** „Încearcă din nou”: tot ce era plănuit și n-a fost schimbat încă. */
export async function startRetryTheme(guild: Guild, userId: string): Promise<ThemeJob> {
  const theme = await loadActiveTheme(guild.id);
  if (!theme) throw new Error("Nu e nicio temă aplicată.");
  const done = new Set(theme.channels.map((item) => item.id));
  const channels = (theme.planned ?? []).filter((item) => !done.has(item.id)).map((item) => ({ id: item.id, name: item.after }));
  return startApplyTheme(guild, { season: theme.season, endsAt: theme.endsAt, channels, roles: [], guildName: null, announce: null }, userId);
}

/** Urmărește limitele Discord cât lucrează botul, ca panoul să spună de ce durează. */
function watchRateLimits(guild: Guild, job: ThemeJob): () => void {
  const listener = (info: { timeToReset?: number; retryAfter?: number; route?: string }) => {
    const ms = info.retryAfter ?? info.timeToReset ?? 0;
    if (ms > 2_000) job.note = `Discord cere o pauză de ${Math.ceil(ms / 1_000)} s; botul așteaptă și continuă singur.`;
  };
  guild.client.rest.on("rateLimited", listener as never);
  return () => guild.client.rest.off("rateLimited", listener as never);
}

async function runApply(guild: Guild, input: ThemeApply, theme: ActiveTheme, todo: Array<{ id: string; before: string; after: string }>, job: ThemeJob): Promise<void> {
  const me = guild.members.me!;
  const stop = watchRateLimits(guild, job);
  const persist = () => saveActiveTheme(guild.id, theme).catch((error) => logger.warn({ err: error, guildId: guild.id }, "Season theme state could not be saved"));
  try {
    for (const item of todo) {
      const channel = guild.channels.cache.get(item.id);
      job.done += 1;
      if (!channel || !("setName" in channel)) { job.failed.push({ name: item.before, reason: "canalul nu mai există" }); continue; }
      const rights = channel.permissionsFor(me);
      if (!rights?.has(PermissionFlagsBits.ViewChannel)) { job.failed.push({ name: item.before, reason: "botul nu vede canalul" }); continue; }
      if (!rights.has(PermissionFlagsBits.ManageChannels)) { job.failed.push({ name: item.before, reason: "botul nu are „Gestionează canalele” în canalul ăsta" }); continue; }
      try {
        await channel.setName(item.after, "Temă de sezon");
      } catch (error) {
        logger.warn({ err: error, guildId: guild.id, channelId: item.id }, "Season theme rename failed");
        job.failed.push({ name: item.before, reason: discordReason(error) });
        continue;
      }
      theme.channels.push(item);
      job.changed += 1;
      job.note = null;
      await persist();
    }
    for (const item of input.roles) {
      job.done += 1;
      const role = guild.roles.cache.get(item.id);
      if (!role) { job.failed.push({ name: `@${item.id}`, reason: "rolul nu mai există" }); continue; }
      if (!me.permissions.has(PermissionFlagsBits.ManageRoles)) { job.failed.push({ name: `@${role.name}`, reason: "botul nu are „Gestionează rolurile”" }); continue; }
      if (role.managed || role.position >= me.roles.highest.position) { job.failed.push({ name: `@${role.name}`, reason: "rolul e mai sus decât rolul botului" }); continue; }
      const before = colorsOf(role);
      const gradient = supportsRoleGradients(guild);
      const after: RoleColorSet = {
        primaryColor: hexToInt(item.color),
        secondaryColor: gradient && item.color2 ? hexToInt(item.color2) : null,
        tertiaryColor: null,
      };
      try {
        await role.edit({ colors: gradient ? after : { primaryColor: after.primaryColor }, reason: "Temă de sezon" });
      } catch (error) {
        job.failed.push({ name: `@${role.name}`, reason: discordReason(error, "rol") });
        continue;
      }
      theme.roles.push({ id: role.id, before, after });
      job.changed += 1;
      await persist();
    }
    if (input.guildName && input.guildName !== guild.name) {
      job.done += 1;
      const before = guild.name;
      try {
        await guild.setName(input.guildName, "Temă de sezon");
        theme.guildName = { before, after: input.guildName };
        job.changed += 1;
        await persist();
      } catch (error) {
        job.failed.push({ name: "numele serverului", reason: discordReason(error, "server") });
      }
    }
    if (input.announce) {
      const channel = guild.channels.cache.get(input.announce.channelId);
      if (channel?.isTextBased() && "send" in channel) {
        await channel.send({ content: input.announce.text, allowedMentions: { parse: [] } })
          .catch((error) => job.failed.push({ name: "anunțul", reason: discordReason(error) }));
      }
    }
    // Nimic schimbat: nu rămâne o temă „aplicată” goală.
    if (!theme.channels.length && !theme.roles.length && !theme.guildName) await saveActiveTheme(guild.id, null);
  } finally {
    stop();
  }
}

/** Pornește punerea la loc în fundal. */
export async function startRevertTheme(guild: Guild): Promise<ThemeJob> {
  if (jobs.get(guild.id)?.running) throw new Error("Botul lucrează deja la temă. Așteaptă să termine.");
  const theme = await loadActiveTheme(guild.id);
  const job: ThemeJob = {
    kind: "revert", running: true, total: 0, done: 0, changed: 0, failed: [], note: null,
    startedAt: new Date().toISOString(), finishedAt: null,
  };
  jobs.set(guild.id, job);
  if (!theme) {
    job.running = false;
    job.finishedAt = new Date().toISOString();
    return job;
  }
  void revertTheme(guild, job).catch((error) => {
    logger.error({ err: error, guildId: guild.id }, "Season theme revert crashed");
    job.note = `S-a oprit: ${discordReason(error)}`;
  }).finally(() => {
    job.running = false;
    job.finishedAt = new Date().toISOString();
  });
  return job;
}

export async function revertTheme(guild: Guild, job?: ThemeJob): Promise<{ restored: number; skipped: string[] }> {
  const theme = await loadActiveTheme(guild.id);
  if (!theme) return { restored: 0, skipped: [] };
  const stop = job ? watchRateLimits(guild, job) : () => undefined;
  // Tot ce a fost notat, plus ce era plănuit (o redenumire reușită care n-a apucat să fie notată).
  const byId = new Map<string, { id: string; before: string; after: string }>();
  for (const item of [...(theme.planned ?? []), ...theme.channels]) byId.set(item.id, item);
  const channels = [...byId.values()];
  if (job) job.total = channels.length + theme.roles.length + (theme.guildName ? 1 : 0);
  let restored = 0;
  const skipped: string[] = [];
  const skip = (name: string, reason: string) => {
    skipped.push(name);
    job?.failed.push({ name, reason });
  };
  try {
    for (const item of channels) {
      if (job) job.done += 1;
      const channel = guild.channels.cache.get(item.id);
      if (!channel || !("setName" in channel)) continue;
      if (channel.name === item.before) continue; // n-a fost schimbat
      if (channel.name !== item.after) { skip(`#${channel.name}`, "a fost redenumit de mână între timp; îl las așa"); continue; }
      try {
        await channel.setName(item.before, "Tema de sezon s-a terminat");
        restored += 1;
        if (job) job.changed += 1;
      } catch (error) {
        skip(`#${channel.name}`, discordReason(error));
      }
    }
    for (const item of theme.roles) {
      if (job) job.done += 1;
      const role = guild.roles.cache.get(item.id);
      if (!role) continue;
      const now = colorsOf(role);
      const after = asSet(item.after);
      const changedByHand = typeof item.after === "number" ? now.primaryColor !== after.primaryColor : !sameColors(now, after);
      if (changedByHand) { skip(`@${role.name}`, "culoarea a fost schimbată de mână între timp; o las așa"); continue; }
      const before = asSet(item.before);
      try {
        await role.edit({ colors: supportsRoleGradients(guild) ? before : { primaryColor: before.primaryColor }, reason: "Tema de sezon s-a terminat" });
        restored += 1;
        if (job) job.changed += 1;
      } catch (error) {
        skip(`@${role.name}`, discordReason(error, "rol"));
      }
    }
    if (theme.guildName) {
      if (job) job.done += 1;
      if (guild.name === theme.guildName.after) {
        try {
          await guild.setName(theme.guildName.before, "Tema de sezon s-a terminat");
          restored += 1;
          if (job) job.changed += 1;
        } catch (error) {
          skip("numele serverului", discordReason(error, "server"));
        }
      }
    }
  } finally {
    stop();
  }
  await saveActiveTheme(guild.id, null);
  return { restored, skipped };
}

/** Din 10 în 10 minute: temele care au ajuns la data de final se pun la loc singure. */
export function startSeasonThemeScheduler(client: Client): void {
  const tick = async () => {
    for (const guild of client.guilds.cache.values()) {
      const theme = await loadActiveTheme(guild.id).catch(() => null);
      if (!theme || Date.parse(theme.endsAt) > Date.now() || jobs.get(guild.id)?.running) continue;
      const result = await revertTheme(guild).catch((error) => {
        logger.warn({ err: error, guildId: guild.id }, "Season theme revert failed");
        return null;
      });
      if (result) logger.info({ guildId: guild.id, ...result }, "Season theme reverted at its end date");
    }
  };
  setInterval(() => void tick(), 10 * 60_000).unref?.();
  setTimeout(() => void tick(), 60_000).unref?.();
}
