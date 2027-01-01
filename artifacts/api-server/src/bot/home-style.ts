/**
 * Decorul caselor de pe Harta Regatului și vizitele. Fiecare membru își alege pe
 * site acoperișul, steagul și lumina; o parte se deschid la niveluri mai mari
 * sau la boost. La casa altcuiva lași o torță sau o floare: ține 7 zile, iar
 * numele celor care au trecut le vede doar stăpânul casei. Fiecare mesaj scris pe
 * server aduce o cărămidă, iar din cărămizi se construiesc lucruri lângă casă.
 */
import type { Guild } from "discord.js";
import { pool } from "@workspace/db";
import { z } from "zod";
import { activityLevelForXp, xpForActivityLevel } from "./activity-ranks-core";
import { ensureActivityRanksTable } from "./activity-ranks";
import { ensureDailyStatsTables } from "./daily-stats";
import { ensureBotStateTable } from "./db";

/** Casa apare pe hartă abia de la nivelul ăsta. */
export const HOME_LEVEL = 20;
export const HOME_XP = xpForActivityLevel(HOME_LEVEL);

type Choice = { id: string; label: string; color: string | null; level: number; boost?: true };
/** Prima din fiecare e cea obișnuită; `color: null` = cum era casa înainte. */
export const HOME_CHOICES = {
  /** Cum arată fiecare: MODELS din status/src/pages/public/map/village.js. Cea clasică se schimbă cu nivelul (cort → castel). */
  model: [
    { id: "clasica", label: "Clasică", color: null, level: 0 },
    { id: "ciuperca", label: "Ciupercă", color: null, level: 0 },
    { id: "nordica", label: "Nordică", color: null, level: 25 },
    { id: "pagoda", label: "Pagodă", color: null, level: 35 },
    { id: "fort", label: "Fort de piatră", color: null, level: 45 },
    { id: "vrajitor", label: "Turn de vrăjitor", color: null, level: 55 },
    { id: "palat", label: "Palat cu cupole", color: null, level: 70 },
    { id: "cristal", label: "Cristal", color: null, level: 0, boost: true },
  ],
  roof: [
    { id: "tema", label: "Ca tema de la /rank", color: null, level: 0 },
    { id: "rubin", label: "Rubin", color: "#a3201c", level: 0 },
    { id: "muschi", label: "Mușchi", color: "#5c7a34", level: 0 },
    { id: "ardezie", label: "Ardezie", color: "#56607c", level: 25 },
    { id: "mare", label: "Mare", color: "#1f7f9c", level: 25 },
    { id: "ametist", label: "Ametist", color: "#7a3fc4", level: 35 },
    { id: "noapte", label: "Miez de noapte", color: "#2b2640", level: 35 },
    { id: "gheata", label: "Gheață", color: "#a9dcf2", level: 50 },
    { id: "aur", label: "Aur", color: "#e2ad2f", level: 70 },
    { id: "trandafir", label: "Trandafir", color: "#ff6fa8", level: 0, boost: true },
  ],
  flag: [
    { id: "fara", label: "Fără steag", color: null, level: 0 },
    { id: "rosu", label: "Roșu", color: "#d23a2c", level: 25 },
    { id: "alb", label: "Alb", color: "#f2ede4", level: 25 },
    { id: "albastru", label: "Albastru", color: "#3f7fe0", level: 35 },
    { id: "verde", label: "Verde", color: "#3fae5a", level: 35 },
    { id: "negru", label: "Negru", color: "#241d2c", level: 50 },
    { id: "aur", label: "Aur", color: "#ffcf3a", level: 0, boost: true },
  ],
  light: [
    { id: "calda", label: "Caldă", color: null, level: 0 },
    { id: "rosie", label: "Jar", color: "#ff4a2a", level: 25 },
    { id: "albastra", label: "Albastră", color: "#4aa8ff", level: 35 },
    { id: "verde", label: "Verde", color: "#5dff8a", level: 50 },
    { id: "mov", label: "Violet", color: "#b478ff", level: 70 },
    { id: "roz", label: "Roz", color: "#ff6fc8", level: 0, boost: true },
  ],
} as const satisfies Record<string, readonly Choice[]>;
export type HomePart = keyof typeof HOME_CHOICES;
export type HomeStyle = Record<HomePart, string>;
export const HOME_PARTS = Object.keys(HOME_CHOICES) as HomePart[];
export const homeStyleSchema = z.object({ /** O pagină deschisă dinainte nu-l trimite. */ model: z.string().max(20).default("clasica"), roof: z.string().max(20), flag: z.string().max(20), light: z.string().max(20) }).strict();

export type HomeOwner = { level: number; boost: boolean };
const choicesOf = (part: HomePart): readonly Choice[] => HOME_CHOICES[part];
const open = (choice: Choice, owner: HomeOwner) => owner.level >= choice.level && (!choice.boost || owner.boost);

/** Decorul care se vede. Ce nu mai ai voie (ai oprit boostul) cade la cel obișnuit; boosterii au steag de aur din start. */
export function wornStyle(saved: Partial<HomeStyle> | null | undefined, owner: HomeOwner): HomeStyle {
  const pick = (part: HomePart, usual: string) => {
    const choice = choicesOf(part).find((item) => item.id === saved?.[part]);
    return choice && open(choice, owner) ? choice.id : usual;
  };
  return { model: pick("model", "clasica"), roof: pick("roof", "tema"), flag: pick("flag", owner.boost ? "aur" : "fara"), light: pick("light", "calda") };
}
export const styleColors = (style: HomeStyle) => Object.fromEntries((["roof", "flag", "light"] as const).map((part) => [part, choicesOf(part).find((item) => item.id === style[part])?.color ?? null])) as Record<Exclude<HomePart, "model">, string | null>;
/** Ce poate alege membrul, cu motivul pentru cele încuiate. */
export const styleOptions = (owner: HomeOwner) => Object.fromEntries(HOME_PARTS.map((part) => [part, choicesOf(part).map((choice) => ({
  id: choice.id, label: choice.label, color: choice.color, open: open(choice, owner), need: open(choice, owner) ? null : choice.boost ? "boost" : `nivel ${choice.level}`,
}))])) as Record<HomePart, Array<{ id: string; label: string; color: string | null; open: boolean; need: string | null }>>;

const styleKey = (guildId: string, userId: string) => `home_style:${guildId}:${userId}`;
const readStyle = (value: string | undefined): Partial<HomeStyle> | null => { try { return homeStyleSchema.partial().parse(JSON.parse(value ?? "null")); } catch { return null; } };

export async function stylesOf(guildId: string, userIds: string[]): Promise<Map<string, Partial<HomeStyle>>> {
  if (!userIds.length) return new Map();
  const { rows } = await pool.query<{ key: string; value: string }>("SELECT key, value FROM bot_state WHERE key = ANY($1::text[])", [userIds.map((id) => styleKey(guildId, id))]);
  return new Map(rows.flatMap((row) => { const style = readStyle(row.value); return style ? [[row.key.split(":")[2]!, style] as const] : []; }));
}

export class HomeError extends Error { constructor(readonly status: number, message: string) { super(message); } }

export async function saveHomeStyle(guildId: string, userId: string, owner: HomeOwner, input: unknown): Promise<HomeStyle> {
  const parsed = homeStyleSchema.safeParse(input);
  if (!parsed.success) throw new HomeError(400, "Alegerea nu e bună. Reîncarcă pagina.");
  for (const part of HOME_PARTS) {
    const choice = choicesOf(part).find((item) => item.id === parsed.data[part]);
    if (!choice) throw new HomeError(400, "Alegerea nu e bună. Reîncarcă pagina.");
    if (!open(choice, owner)) throw new HomeError(403, choice.boost ? `„${choice.label}” e pentru cei care dau boost.` : `„${choice.label}” se deschide la nivelul ${choice.level}.`);
  }
  await ensureBotStateTable();
  await pool.query("INSERT INTO bot_state (key, value, updated_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()", [styleKey(guildId, userId), JSON.stringify(parsed.data)]);
  return parsed.data;
}

/* ------------------------------------------------------------------ */
/* Construcții                                                          */
/* ------------------------------------------------------------------ */

/** `after` = îmbunătățirea unei construcții: se poate pune abia după ea și îi ia locul pe hartă. Cum arată fiecare: status/src/pages/public/map/village.js. */
export const BUILDINGS = [
  { id: "gard", label: "Gard de lemn", cost: 200 },
  { id: "gard2", label: "Gard de piatră", cost: 1_500, after: "gard" },
  { id: "gard3", label: "Gard regal, cu poartă de aur", cost: 6_000, after: "gard2" },
  { id: "alee", label: "Alee de piatră", cost: 300 },
  { id: "alee2", label: "Alee cu borduri de flori", cost: 1_800, after: "alee" },
  { id: "alee3", label: "Alee de aur", cost: 7_000, after: "alee2" },
  { id: "stup", label: "Stup de albine", cost: 500 },
  { id: "stup2", label: "Stupină", cost: 2_200, after: "stup" },
  { id: "stup3", label: "Stupi de aur", cost: 6_500, after: "stup2" },
  { id: "gradina", label: "Grădină cu flori", cost: 600 },
  { id: "gradina2", label: "Grădină cu arc de trandafiri", cost: 2_500, after: "gradina" },
  { id: "gradina3", label: "Grădină fermecată", cost: 9_000, after: "gradina2" },
  { id: "cufar", label: "Cufăr încuiat", cost: 700 },
  { id: "cufar2", label: "Cufăr plin cu aur", cost: 3_500, after: "cufar" },
  { id: "cufar3", label: "Comoara dragonului", cost: 12_000, after: "cufar2" },
  { id: "foc", label: "Foc de tabără", cost: 900 },
  { id: "foc2", label: "Foc mare, cu ceaun", cost: 2_800, after: "foc" },
  { id: "foc3", label: "Foc albastru, vrăjit", cost: 8_000, after: "foc2" },
  { id: "animal", label: "Câine de pază", cost: 1_200 },
  { id: "animal2", label: "Lup de gheață", cost: 6_000, after: "animal" },
  { id: "animal3", label: "Pui de dragon", cost: 25_000, after: "animal2" },
  { id: "felinare", label: "Felinare la poartă", cost: 1_500 },
  { id: "felinare2", label: "Felinare de aur, cu ghirlande", cost: 5_000, after: "felinare" },
  { id: "felinare3", label: "Felinare de cristal", cost: 13_000, after: "felinare2" },
  { id: "copac", label: "Cireș înflorit", cost: 2_000 },
  { id: "copac2", label: "Cireș bătrân, cu leagăn", cost: 6_000, after: "copac" },
  { id: "copac3", label: "Copacul luminii", cost: 15_000, after: "copac2" },
  { id: "fantana", label: "Fântână", cost: 3_000 },
  { id: "fantana2", label: "Fântână mare, cu două etaje", cost: 8_000, after: "fantana" },
  { id: "fantana3", label: "Fântână regală, cu dragon", cost: 20_000, after: "fantana2" },
  { id: "iaz", label: "Iaz cu rață", cost: 4_000 },
  { id: "iaz2", label: "Iaz cu pod și nuferi", cost: 9_000, after: "iaz" },
  { id: "iaz3", label: "Iaz cu lebede și lumini", cost: 18_000, after: "iaz2" },
  { id: "fierarie", label: "Fierărie", cost: 5_000 },
  { id: "fierarie2", label: "Fierărie cu horn înalt", cost: 11_000, after: "fierarie" },
  { id: "fierarie3", label: "Fierăria dragonului", cost: 22_000, after: "fierarie2" },
  { id: "turn", label: "Turn de pază", cost: 6_000 },
  { id: "turn2", label: "Turn înalt, cu steag", cost: 14_000, after: "turn" },
  { id: "turn3", label: "Turnul vrăjitorului", cost: 28_000, after: "turn2" },
  { id: "moara", label: "Moară de vânt", cost: 9_000 },
  { id: "moara2", label: "Moară mare, de piatră", cost: 18_000, after: "moara" },
  { id: "moara3", label: "Moara de aur", cost: 32_000, after: "moara2" },
  { id: "balon", label: "Balon cu aer", cost: 10_000 },
  { id: "balon2", label: "Balon regal", cost: 20_000, after: "balon" },
  { id: "balon3", label: "Corabie zburătoare", cost: 40_000, after: "balon2" },
  { id: "statuie", label: "Dragon de aur", cost: 12_000 },
  { id: "statuie2", label: "Dragon uriaș, cu ochi de foc", cost: 30_000, after: "statuie" },
  { id: "statuie3", label: "Dragon legendar", cost: 45_000, after: "statuie2" },
  { id: "portal", label: "Portal magic", cost: 20_000 },
  { id: "portal2", label: "Portal de foc", cost: 35_000, after: "portal" },
  { id: "portal3", label: "Portalul stelelor", cost: 50_000, after: "portal2" },
] as const satisfies ReadonlyArray<{ id: string; label: string; cost: number; after?: string }>;
/** Peste atâtea mesaje într-o zi nu mai vin cărămizi, ca să nu merite spamul. */
export const BRICKS_A_DAY = 200;
const builtKey = (guildId: string, userId: string) => `home_built:${guildId}:${userId}`;
const readBuilt = (value: string | undefined): string[] => {
  try { const list: unknown = JSON.parse(value ?? "[]"); return Array.isArray(list) ? BUILDINGS.filter((item) => list.includes(item.id)).map((item) => item.id) : []; } catch { return []; }
};

export async function buildingsOf(guildId: string, userIds: string[]): Promise<Map<string, string[]>> {
  if (!userIds.length) return new Map();
  const { rows } = await pool.query<{ key: string; value: string }>("SELECT key, value FROM bot_state WHERE key = ANY($1::text[])", [userIds.map((id) => builtKey(guildId, id))]);
  return new Map(rows.map((row) => [row.key.split(":")[2]!, readBuilt(row.value)]));
}

/** Câte cărămizi a strâns omul din toate mesajele lui și câte a pus deja. */
export async function bricksOf(guildId: string, userId: string): Promise<{ earned: number; left: number; built: string[] }> {
  await Promise.all([ensureDailyStatsTables(), ensureBotStateTable()]);
  const [{ rows }, given, built] = await Promise.all([
    pool.query<{ earned: number }>("SELECT COALESCE(SUM(LEAST(message_count, $3)), 0)::int AS earned FROM discord_daily_users WHERE guild_id = $1 AND user_id = $2", [guildId, userId, BRICKS_A_DAY]),
    pool.query<{ value: string }>("SELECT value FROM bot_state WHERE key = $1", [giftKey(guildId, userId)]),
    buildingsOf(guildId, [userId]).then((all) => all.get(userId) ?? []),
  ]);
  const earned = (rows[0]?.earned ?? 0) + (Number(given.rows[0]?.value) || 0), spent = BUILDINGS.reduce((sum, item) => sum + (built.includes(item.id) ? item.cost : 0), 0);
  return { earned, left: Math.max(0, earned - spent), built };
}

/** Cărămizi primite în dar (comoara), pe lângă cele din mesaje. */
const giftKey = (guildId: string, userId: string) => `home_bricks:${guildId}:${userId}`;
export async function giveBricks(guildId: string, userId: string, amount: number): Promise<void> {
  await ensureBotStateTable();
  await pool.query(
    "INSERT INTO bot_state (key, value, updated_at) VALUES ($1, $2::int::text, now()) ON CONFLICT (key) DO UPDATE SET value = (bot_state.value::int + $2::int)::text, updated_at = now()",
    [giftKey(guildId, userId), amount],
  );
}

export async function buildAtHome(guildId: string, userId: string, id: unknown): Promise<void> {
  const item = BUILDINGS.find((building) => building.id === id);
  if (!item) throw new HomeError(400, "Construcția asta nu există. Reîncarcă pagina.");
  await ensureBotStateTable();
  const { left, built } = await bricksOf(guildId, userId);
  if (built.includes(item.id)) throw new HomeError(409, "O ai deja construită.");
  if ("after" in item && !built.includes(item.after)) throw new HomeError(403, `Întâi construiește: ${BUILDINGS.find((building) => building.id === item.after)!.label}.`);
  if (left < item.cost) throw new HomeError(403, `Îți mai trebuie ${item.cost - left} cărămizi. Fiecare mesaj aduce una.`);
  // Se scrie doar dacă nimic nu s-a schimbat între timp: două apăsări deodată nu cheltuie aceleași cărămizi de două ori.
  const before = (await pool.query<{ value: string }>("SELECT value FROM bot_state WHERE key = $1", [builtKey(guildId, userId)])).rows[0]?.value ?? null;
  const same = JSON.stringify(readBuilt(before ?? undefined)) === JSON.stringify(built);
  const saved = same ? await pool.query(
    "INSERT INTO bot_state (key, value, updated_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now() WHERE bot_state.value = $3",
    [builtKey(guildId, userId), JSON.stringify([...built, item.id]), before ?? ""],
  ) : null;
  if (!saved?.rowCount) throw new HomeError(409, "Se construia deja ceva. Mai apasă o dată.");
}

/* ------------------------------------------------------------------ */
/* Vizite                                                               */
/* ------------------------------------------------------------------ */

export const GIFTS = ["torta", "floare"] as const;
export type Gift = (typeof GIFTS)[number];
export type GiftCount = Record<Gift, number>;
/** Atâtea case poate vizita un om într-o zi. */
export const VISITS_A_DAY = 25;
const visitPrefix = (guildId: string) => `home_visit:${guildId}:`;
const like = (prefix: string) => `${prefix.replaceAll("_", "\\_")}%`;

/** Darurile din ultimele 7 zile, pe case. Un rând pentru fiecare om și casă, deci numărul e chiar câți oameni au trecut. */
export async function giftsOf(guildId: string): Promise<Map<string, GiftCount>> {
  const { rows } = await pool.query<{ owner: string; gift: string; n: number }>(
    "SELECT split_part(key, ':', 3) AS owner, value AS gift, count(*)::int AS n FROM bot_state WHERE key LIKE $1 AND updated_at > now() - interval '7 days' GROUP BY 1, 2", [like(visitPrefix(guildId))],
  );
  const out = new Map<string, GiftCount>();
  for (const { owner, gift, n } of rows) {
    if (!GIFTS.includes(gift as Gift)) continue;
    const count = out.get(owner) ?? { torta: 0, floare: 0 };
    count[gift as Gift] += n;
    out.set(owner, count);
  }
  return out;
}

export async function leaveGift(guildId: string, visitorId: string, ownerId: string, gift: unknown): Promise<void> {
  if (!GIFTS.includes(gift as Gift)) throw new HomeError(400, "Poți lăsa o torță sau o floare.");
  if (visitorId === ownerId) throw new HomeError(400, "Asta e casa ta. Lasă un dar la vecini.");
  await ensureBotStateTable();
  const { rows } = await pool.query<{ n: number }>("SELECT count(*)::int AS n FROM bot_state WHERE key LIKE $1 AND updated_at > now() - interval '1 day'", [`${like(visitPrefix(guildId))}:${visitorId}`]);
  if ((rows[0]?.n ?? 0) >= VISITS_A_DAY) throw new HomeError(429, "Ai trecut pe la destule case azi. Mai treci mâine.");
  // O dată pe zi la aceeași casă; condiția e în scriere, ca două apăsări deodată să nu treacă amândouă.
  const saved = await pool.query(
    `INSERT INTO bot_state (key, value, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now() WHERE bot_state.updated_at < now() - interval '1 day'`,
    [`${visitPrefix(guildId)}${ownerId}:${visitorId}`, gift],
  );
  if (!saved.rowCount) throw new HomeError(409, "Ai trecut deja azi pe aici. Poți lăsa alt dar mâine.");
}

export type Visit = { name: string; gift: Gift; at: number };
/** Cine a trecut pe la casa ta în ultimele 7 zile, cei mai noi întâi. */
export async function visitsTo(guild: Guild, ownerId: string): Promise<Visit[]> {
  const { rows } = await pool.query<{ visitor: string; gift: Gift; at: Date }>(
    "SELECT split_part(key, ':', 4) AS visitor, value AS gift, updated_at AS at FROM bot_state WHERE key LIKE $1 AND updated_at > now() - interval '7 days' ORDER BY updated_at DESC LIMIT 20", [like(`${visitPrefix(guild.id)}${ownerId}:`)],
  );
  const missing = rows.map((row) => row.visitor).filter((id) => !guild.members.cache.has(id));
  const fetched = missing.length ? await guild.members.fetch({ user: missing }).catch(() => null) : null;
  return rows.map(({ visitor, gift, at }) => ({ name: ((guild.members.cache.get(visitor) ?? fetched?.get(visitor))?.displayName ?? "Fost membru").replace(/\s+/g, " ").trim().slice(0, 32), gift, at: new Date(at).getTime() }));
}
/** Casele la care ai lăsat ceva azi. */
export async function visitedToday(guildId: string, visitorId: string): Promise<string[]> {
  const { rows } = await pool.query<{ owner: string }>("SELECT split_part(key, ':', 3) AS owner FROM bot_state WHERE key LIKE $1 AND updated_at > now() - interval '1 day'", [`${like(visitPrefix(guildId))}:${visitorId}`]);
  return rows.map((row) => row.owner);
}

/** Casa unui om, din baza de date: nivelul lui și dacă și-a ascuns-o. */
export async function homeOwner(guild: Guild, userId: string): Promise<(HomeOwner & { hidden: boolean }) | null> {
  await Promise.all([ensureActivityRanksTable(), ensureBotStateTable()]);
  const member = guild.members.cache.get(userId) ?? await guild.members.fetch(userId).catch(() => null);
  if (!member) return null;
  const { rows } = await pool.query<{ total_xp: number; hidden: boolean }>(
    "SELECT total_xp, EXISTS (SELECT 1 FROM bot_state WHERE key = 'home_hidden:' || $1 || ':' || $2) AS hidden FROM activity_ranks WHERE guild_id = $1 AND discord_id = $2 AND total_xp >= $3", [guild.id, userId, HOME_XP],
  );
  return rows[0] ? { level: activityLevelForXp(rows[0].total_xp), boost: Boolean(member.premiumSince), hidden: rows[0].hidden } : null;
}
