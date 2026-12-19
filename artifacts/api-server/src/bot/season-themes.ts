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
};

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
    .filter((channel) => THEMABLE.has(channel.type))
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

// ---------- AI-ul ----------

export type ThemePlan = { channels: Array<{ id: string; before: string; after: string }>; guildName: string; announcement: string };

/** Păstrăm doar propunerile care țin textul canalului: AI-ul are voie doar la emoji și decor. */
export function keepsChannelText(before: string, after: string): boolean {
  const letters = (value: string) => value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
  return letters(before) === letters(after) && after.length <= 100 && after.trim().length > 0;
}

export async function generateThemePlan(guild: Guild, season: SeasonId, wish = ""): Promise<ThemePlan> {
  const client = resilientOpenAI();
  if (!client) throw new Error("AI-ul nu e configurat pe server.");
  const channels = themableChannels(guild).slice(0, 120);
  const info = SEASONS[season];
  const response = await client.chat.completions.create({
    model: process.env.ORACLE_AI_MODEL?.trim() || "gpt-5.4-mini",
    max_completion_tokens: 6_000,
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content: [
          `Decorezi un server Discord românesc de ${info.label} (${info.hint}).`,
          "Pentru fiecare canal primit, propui un nume tematic: schimbi DOAR emoji-urile și separatoarele decorative (de ex. „💬・general” → „🎄・general”, „🔊 Voice 1” → „❄️ Voice 1”).",
          "Literele și cifrele din nume rămân EXACT la fel, în aceeași ordine. Nu traduce, nu adăuga cuvinte. Păstrează stilul separatorului folosit pe server.",
          "Variază emoji-urile, potrivite cu rostul canalului. Pentru categorii poți folosi emoji și la început, și la sfârșit.",
          "Propui și un nume de sărbătoare pentru server (numele actual + un emoji sau două, max 100 caractere) și un anunț scurt (3–6 rânduri, cald, cu emoji) pentru membri, în română.",
          'Răspunzi doar JSON: {"channels":[{"id":"...","name":"..."}],"guildName":"...","announcement":"..."}',
        ].join("\n"),
      },
      {
        role: "user",
        content: JSON.stringify({ server: guild.name, wish: wish.slice(0, 300) || undefined, channels: channels.map((c) => ({ id: c.id, name: c.name, kind: c.type === ChannelType.GuildCategory ? "categorie" : c.type === ChannelType.GuildVoice ? "voice" : "text" })) }),
      },
    ],
  }, { timeout: 90_000, maxRetries: 0 });
  const raw = JSON.parse(response.choices[0]?.message.content ?? "{}") as { channels?: Array<{ id?: unknown; name?: unknown }>; guildName?: unknown; announcement?: unknown };
  const byId = new Map(channels.map((channel) => [channel.id, channel.name]));
  const proposed = (raw.channels ?? []).flatMap((item) => {
    const id = String(item.id ?? "");
    const before = byId.get(id);
    const after = String(item.name ?? "").trim();
    return before && after && after !== before && keepsChannelText(before, after) ? [{ id, before, after }] : [];
  });
  const guildName = String(raw.guildName ?? "").trim().slice(0, 100);
  return {
    channels: proposed,
    guildName: guildName.length >= 2 ? guildName : `${guild.name} ${info.emoji}`.slice(0, 100),
    announcement: String(raw.announcement ?? "").trim().slice(0, 2_000),
  };
}

// ---------- aplică și pune la loc ----------

const hexToInt = (hex: string) => Number.parseInt(hex.slice(1), 16);

export async function applyTheme(guild: Guild, input: ThemeApply, userId: string): Promise<{ theme: ActiveTheme; failed: string[] }> {
  if (await loadActiveTheme(guild.id)) throw new Error("O temă e deja aplicată. Pune-o la loc înainte să aplici alta.");
  const me = guild.members.me;
  if (!me?.permissions.has(PermissionFlagsBits.ManageChannels)) throw new Error("Botul are nevoie de „Gestionează canalele”.");
  const theme: ActiveTheme = {
    season: input.season, appliedAt: new Date().toISOString(), endsAt: input.endsAt, appliedBy: userId,
    channels: [], roles: [], guildName: null,
  };
  const failed: string[] = [];
  // Salvăm înainte de fiecare schimbare, ca o eroare la jumătate să poată fi pusă la loc.
  for (const item of input.channels) {
    const channel = guild.channels.cache.get(item.id);
    if (!channel || !("setName" in channel) || channel.name === item.name) continue;
    const before = channel.name;
    try {
      await channel.setName(item.name, "Temă de sezon");
      theme.channels.push({ id: channel.id, before, after: item.name });
      await saveActiveTheme(guild.id, theme);
    } catch {
      failed.push(`#${before}`);
    }
  }
  if (input.roles.length && me.permissions.has(PermissionFlagsBits.ManageRoles)) {
    for (const item of input.roles) {
      const role = guild.roles.cache.get(item.id);
      if (!role || role.managed || role.position >= me.roles.highest.position) { failed.push(`@${role?.name ?? item.id}`); continue; }
      try {
        const before = colorsOf(role);
        const gradient = supportsRoleGradients(guild);
        const after: RoleColorSet = {
          primaryColor: hexToInt(item.color),
          secondaryColor: gradient && item.color2 ? hexToInt(item.color2) : null,
          tertiaryColor: null,
        };
        await role.edit({ colors: gradient ? after : { primaryColor: after.primaryColor }, reason: "Temă de sezon" });
        theme.roles.push({ id: role.id, before, after });
        await saveActiveTheme(guild.id, theme);
      } catch {
        failed.push(`@${role.name}`);
      }
    }
  }
  if (input.guildName && input.guildName !== guild.name) {
    if (me.permissions.has(PermissionFlagsBits.ManageGuild)) {
      const before = guild.name;
      try {
        await guild.setName(input.guildName, "Temă de sezon");
        theme.guildName = { before, after: input.guildName };
      } catch {
        failed.push("numele serverului");
      }
    } else failed.push("numele serverului (botul nu are „Gestionează serverul”)");
  }
  await saveActiveTheme(guild.id, theme);
  if (input.announce) {
    const channel = guild.channels.cache.get(input.announce.channelId);
    if (channel?.isTextBased() && "send" in channel) {
      await channel.send({ content: input.announce.text, allowedMentions: { parse: [] } }).catch(() => failed.push("anunțul"));
    }
  }
  return { theme, failed };
}

export async function revertTheme(guild: Guild): Promise<{ restored: number; skipped: string[] }> {
  const theme = await loadActiveTheme(guild.id);
  if (!theme) return { restored: 0, skipped: [] };
  let restored = 0;
  const skipped: string[] = [];
  for (const item of theme.channels) {
    const channel = guild.channels.cache.get(item.id);
    if (!channel || !("setName" in channel)) continue;
    if (channel.name !== item.after) { skipped.push(`#${channel.name}`); continue; } // redenumit de mână între timp
    try { await channel.setName(item.before, "Tema de sezon s-a terminat"); restored += 1; } catch { skipped.push(`#${channel.name}`); }
  }
  for (const item of theme.roles) {
    const role = guild.roles.cache.get(item.id);
    if (!role) continue;
    const now = colorsOf(role);
    const after = asSet(item.after);
    const changedByHand = typeof item.after === "number" ? now.primaryColor !== after.primaryColor : !sameColors(now, after);
    if (changedByHand) { skipped.push(`@${role.name}`); continue; }
    const before = asSet(item.before);
    try {
      await role.edit({ colors: supportsRoleGradients(guild) ? before : { primaryColor: before.primaryColor }, reason: "Tema de sezon s-a terminat" });
      restored += 1;
    } catch { skipped.push(`@${role.name}`); }
  }
  if (theme.guildName && guild.name === theme.guildName.after) {
    try { await guild.setName(theme.guildName.before, "Tema de sezon s-a terminat"); restored += 1; } catch { skipped.push("numele serverului"); }
  }
  await saveActiveTheme(guild.id, null);
  return { restored, skipped };
}

/** Din 10 în 10 minute: temele care au ajuns la data de final se pun la loc singure. */
export function startSeasonThemeScheduler(client: Client): void {
  const tick = async () => {
    for (const guild of client.guilds.cache.values()) {
      const theme = await loadActiveTheme(guild.id).catch(() => null);
      if (!theme || Date.parse(theme.endsAt) > Date.now()) continue;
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
