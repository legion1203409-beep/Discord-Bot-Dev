/**
 * Hainele de sezon ale botului: poza lui primește o ramă de sezon, profilul un
 * banner cu insula, iar statusul un text. Se schimbă doar pe Regatul Cenușii
 * (poza și bannerul de pe server, nu cele globale) și doar proprietarul botului
 * le poate porni. După sezon, botul revine singur la cum era.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { ActivityType, type Client, type Guild } from "discord.js";
import { pool } from "@workspace/db";
import { z } from "zod";
import { logger } from "../lib/logger";
import { renderBanner } from "./announcements";
import { ensureBotStateTable } from "./db";
import { MAIN_GUILD_ID } from "./license-core";
import { buildServerPresence } from "./server-info";

export const LOOKS = {
  craciun: { label: "Crăciun", emoji: "🎄", when: "1 decembrie – 7 ianuarie", status: "🎄 Sărbători fericite în regat!" },
  valentine: { label: "Valentine's Day", emoji: "💘", when: "10 – 15 februarie", status: "💘 E săptămâna inimilor" },
  paste: { label: "Paște", emoji: "🐣", when: "Din săptămâna dinaintea Paștelui ortodox până marți după", status: "🐣 Paște cu lumină în regat!" },
  vara: { label: "Vară", emoji: "☀️", when: "1 iunie – 31 august", status: "☀️ Vară în regat" },
  halloween: { label: "Halloween", emoji: "🎃", when: "15 octombrie – 2 noiembrie", status: "🎃 Umblă ceva prin cenușă..." },
} as const;
export type LookId = keyof typeof LOOKS;
export const LOOK_IDS = Object.keys(LOOKS) as LookId[];

/** Paștele ortodox (Meeus), ca ziua din an în calendarul nostru. */
export function orthodoxEaster(year: number): Date {
  const d = (19 * (year % 19) + 15) % 30, e = (2 * (year % 4) + 4 * (year % 7) - d + 34) % 7;
  const month = Math.floor((d + e + 114) / 31), day = ((d + e + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day + 13));
}

/** Sezonul de azi, după ora României. */
export function lookFor(now = new Date()): LookId | null {
  const [year, month, day] = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Bucharest" }).format(now).split("-").map(Number) as [number, number, number];
  const at = month * 100 + day, days = Math.round((Date.UTC(year, month - 1, day) - orthodoxEaster(year).getTime()) / 86_400_000);
  if (at >= 1201 || at <= 107) return "craciun";
  if (at >= 210 && at <= 215) return "valentine";
  if (days >= -7 && days <= 2) return "paste";
  if (at >= 601 && at <= 831) return "vara";
  if (at >= 1015 && at <= 1102) return "halloween";
  return null;
}

export const lookSettingsSchema = z.object({ enabled: z.boolean(), status: z.boolean(), seasons: z.array(z.enum(LOOK_IDS as [LookId, ...LookId[]])).max(LOOK_IDS.length) }).strict();
export type LookSettings = z.infer<typeof lookSettingsSchema>;
type Worn = { season: LookId; face: string | null; at: string; /** Poza și bannerul puse de mână pe server, dacă erau. */ before: { avatar: string | null; banner: string | null } };
type State = LookSettings & { /** Pus de mână; ține până îl scoți. */ pinned: LookId | null; worn: Worn | null };

const FRESH: State = { enabled: false, status: true, seasons: LOOK_IDS, pinned: null, worn: null };
const KEY = `bot_look:${MAIN_GUILD_ID}`;
const isLook = (value: unknown): value is LookId => typeof value === "string" && value in LOOKS;

export async function loadLook(): Promise<State> {
  await ensureBotStateTable();
  const { rows } = await pool.query<{ value: string }>("SELECT value FROM bot_state WHERE key = $1", [KEY]);
  let raw: Partial<State> = {};
  try { raw = JSON.parse(rows[0]?.value ?? "{}") ?? {}; } catch { /* de la zero */ }
  return {
    enabled: raw.enabled === true, status: raw.status !== false, seasons: Array.isArray(raw.seasons) ? raw.seasons.filter(isLook) : FRESH.seasons,
    pinned: isLook(raw.pinned) ? raw.pinned : null, worn: raw.worn && isLook(raw.worn.season) ? raw.worn : null,
  };
}
async function save(state: State): Promise<void> {
  await pool.query("INSERT INTO bot_state (key, value, updated_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()", [KEY, JSON.stringify(state)]);
}

export const wanted = (state: Pick<State, "enabled" | "seasons" | "pinned">, now = new Date()): LookId | null => {
  if (state.pinned) return state.pinned;
  const season = state.enabled ? lookFor(now) : null;
  return season && state.seasons.includes(season) ? season : null;
};

export async function bannerFor(season: LookId): Promise<Buffer> {
  const here = import.meta.dirname, name = `banner-${season}.jpg`;
  return readFile(path.join(here, "announce", "look", name)).catch(() => readFile(path.join(here, "..", "..", "assets", "look", name)));
}

async function download(url: string | null): Promise<Buffer | null> {
  if (!url) return null;
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000) }).catch(() => null);
  if (!response?.ok) return null;
  const image = Buffer.from(await response.arrayBuffer());
  return image.length <= 8_000_000 ? image : null;
}

/** Poza botului (cea de peste tot, nu cea de sezon), cu rama pe ea. */
export async function faceFor(client: Client, season: LookId): Promise<Buffer | null> {
  const avatar = await download(client.user?.displayAvatarURL({ extension: "png", forceStatic: true, size: 1024 }) ?? null);
  return avatar ? renderBanner({ season, avatar: avatar.toString("base64") }, "look.py") : null;
}

/** `message` se arată proprietarului așa cum e. */
export class LookError extends Error { constructor(readonly status: number, message: string) { super(message); } }

const asData = (image: Buffer | null, url: string | null) => (image ? `data:image/${url?.includes(".gif") ? "gif" : "png"};base64,${image.toString("base64")}` : null);

function presence(client: Client, state: State): void {
  const season = state.status ? state.worn?.season : null;
  client.user?.setPresence(season ? { status: "online", activities: [{ name: "Regatul Cenușii", type: ActivityType.Custom, state: LOOKS[season].status }] } : buildServerPresence());
}

let last: { error: string | null; retryAt: number } = { error: null, retryAt: 0 };
let queue: Promise<unknown> = Promise.resolve();
const inTurn = <T>(job: () => Promise<T>): Promise<T> => { const next = queue.then(job); queue = next.catch(() => undefined); return next; };
export const __look = { reset: () => { last = { error: null, retryAt: 0 }; } };

const HALF_HOUR = 30 * 60_000;
/** Îmbracă sau dezbracă botul, dacă e nevoie. */
async function dress(client: Client, guild: Guild, state: State, now: Date, byHand: boolean): Promise<State> {
  const season = wanted(state, now), face = client.user?.avatar ?? null;
  if ((season === (state.worn?.season ?? null)) && (!season || state.worn!.face === face)) { presence(client, state); return state; }
  if (!byHand && last.retryAt > now.getTime()) return state;
  let next: State;
  try {
    if (season) {
      const me = await guild.members.fetchMe({ force: true });
      const avatarUrl = me.avatarURL({ extension: "png", size: 1024 }), bannerUrl = me.bannerURL({ extension: "png", size: 1024 });
      const before = state.worn?.before ?? { avatar: asData(await download(avatarUrl), avatarUrl), banner: asData(await download(bannerUrl), bannerUrl) };
      // Fără copia celor puse de mână nu le acoperim.
      if (!state.worn && ((avatarUrl && !before.avatar) || (bannerUrl && !before.banner))) throw new LookError(502, "N-am putut păstra poza de acum a botului, așa că nu am schimbat nimic.");
      const avatar = await faceFor(client, season);
      if (!avatar) throw new LookError(502, "Poza de sezon nu a putut fi făcută. Mai încearcă peste câteva minute.");
      next = { ...state, worn: { season, face, at: now.toISOString(), before } };
      // Notat dinainte, ca neterminat: dacă botul repornește fix acum, tot știe la ce să se întoarcă și o ia de la capăt.
      const stored = await loadLook();
      await save({ ...next, worn: { ...next.worn!, face: "neterminat" } });
      try { await guild.members.editMe({ avatar, banner: await bannerFor(season), reason: `Haine de sezon: ${LOOKS[season].label}` }); } catch (error) { await save(stored); throw error; }
      await save(next);
    } else {
      const { before } = state.worn!;
      await guild.members.editMe({ avatar: before.avatar, banner: before.banner, reason: "Sezonul s-a terminat" });
      next = { ...state, worn: null };
      await save(next);
    }
  } catch (error) {
    const message = error instanceof LookError ? error.message : (error as { status?: number })?.status === 429 || /too fast|too many/i.test(String((error as Error)?.message)) ? "Discord nu lasă poza schimbată așa des. Mai încearcă peste vreo jumătate de oră." : "Discord nu a acceptat poza sau bannerul. Mai încearcă peste câteva minute.";
    last = { error: message, retryAt: now.getTime() + HALF_HOUR };
    logger.warn({ err: error, season }, "Bot look could not change");
    throw error instanceof LookError ? error : new LookError(502, message);
  }
  last = { error: null, retryAt: 0 };
  presence(client, next);
  logger.info({ season }, "Bot look changed");
  return next;
}

export type LookChange = { settings: LookSettings } | { pinned: LookId | null };
/** Schimbarea din panou se vede imediat pe Discord. Dacă Discord o refuză, setarea rămâne cum era. */
export const changeLook = (client: Client, guild: Guild, change: LookChange, now = new Date()): Promise<State> => inTurn(async () => {
  const old = await loadLook();
  const state: State = "settings" in change ? { ...old, ...change.settings } : { ...old, pinned: change.pinned, ...(change.pinned === null && old.enabled && wanted({ ...old, pinned: null }, now) === old.worn?.season ? { enabled: false } : {}) };
  const done = await dress(client, guild, state, now, true);
  await save(done);
  return done;
});

export async function lookView(now = new Date()) {
  const { worn, ...state } = await loadLook();
  return {
    enabled: state.enabled, status: state.status, seasons: state.seasons, pinned: state.pinned, worn: worn ? { season: worn.season, at: worn.at } : null, today: lookFor(now), error: last.error,
    looks: LOOK_IDS.map((id) => ({ id, ...LOOKS[id] })),
  };
}

export function startBotLook(client: Client): void {
  const tick = () => void inTurn(async () => {
    const guild = client.isReady() ? client.guilds.cache.get(MAIN_GUILD_ID) : null;
    if (guild?.available) await dress(client, guild, await loadLook(), new Date(), false);
  }).catch((err) => logger.debug({ err }, "Bot look tick failed"));
  setInterval(tick, 10 * 60_000).unref?.();
  setTimeout(tick, 45_000).unref?.();
}
