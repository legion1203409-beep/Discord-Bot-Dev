/**
 * Cardurile animate ale botului: filmele 3D cu membri, tăblița de la Fazan și
 * sugestiile. Desenate de `announce/cards.py`. Un card e doar decor: dacă nu
 * iese (sau botul nu poate atașa fișiere), mesajul pleacă la fel ca înainte.
 */
import { PermissionFlagsBits, type Channel, type Guild, type GuildMember, type User } from "discord.js";
import { logger } from "../lib/logger";

export type CardFile = { attachment: Buffer; name: string };
export type GateLook = "craciun" | "iarna" | "vara";
type PodiumRow = { name: string; value: string; avatar?: Buffer | null };
export type TicketVerdict = "complete" | "accepted" | "solved" | "rejected";
type CardInput =
  | { kind: "podium"; title: string; period: string; rows: PodiumRow[] }
  | { kind: "fazan"; word: string; note: string }
  | { kind: "fazan-win"; name: string; word: string; detail: string; avatar: Buffer | null }
  | { kind: "room"; name: string; owner: string; state: "open" | "locked" | "hidden"; limit: number; avatar: Buffer | null }
  | { kind: "lfg"; game: string; details: string; here: number; total: number; faces: Array<{ name: string; avatar: Buffer | null }> }
  | { kind: "welcome"; name: string; number: number; server: string; inviter: string | null; avatar: Buffer | null }
  | { kind: "leave"; name: string; stayed: string | null; avatar: Buffer | null }
  | { kind: "boost"; name: string; count: number; tier: number; next: number | null; look: GateLook; avatar: Buffer | null }
  | { kind: "boosters"; people: Array<{ name: string; avatar: Buffer | null }>; more: number; look: GateLook }
  /** Cineva din staff a urcat în grad. */
  | { kind: "grade"; name: string; from: string; to: string; avatar: Buffer | null }
  | { kind: "sanction"; type: "warn" | "mute" | "kick" | "ban"; name: string; server: string; duration: string | null; avatar: Buffer | null }
  | { kind: "ticket"; id: number | null; type: string; label: string; name: string; avatar: Buffer | null }
  | { kind: "ticket-done"; id: number; type: string; label: string; name: string; duration: string; stars: number; avatar: Buffer | null }
  | { kind: "ticket-verdict"; id: number | null; type: string; label: string; name: string; verdict: TicketVerdict; avatar: Buffer | null }
  /** Anunțul: crainicii (botul și serverul) sună din trâmbițe și cade steagul cu titlul. */
  | { kind: "news"; title: string; kicker: string; server: string; icon: Buffer | null; bot: Buffer | null }
  /** Sala 3D de sus din tichete, verificare și regulament; `number` = sigiliul capitolului. */
  | { kind: "hall"; scene: string; title: string; number?: string; theme?: object; /** Iconița serverului partener, lângă titlu. */ avatar?: Buffer | null }
  | { kind: "treasure"; hint: string; clear: boolean; xp: number; bricks: number }
  | { kind: "treasure-found"; name: string; xp: number; bricks: number; avatar: Buffer | null }
  | { kind: "home"; name: string; level: number; step: string; avatar: Buffer | null }
  | { kind: "suggestion"; id: number; name: string; status: string; up: number; down: number; avatar: Buffer | null };

const encode = (image: Buffer | null | undefined) => image?.toString("base64") ?? null;

/** Cum arată poarta acum: cu beculețe până pe 7 ianuarie, cu zăpadă până la 1 martie, apoi fără. Luna e cea din România. */
export function gateLook(now = new Date()): GateLook {
  const [month, day] = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Bucharest", month: "numeric", day: "numeric" }).format(now).split("/").map(Number) as [number, number];
  return month === 12 || (month === 1 && day <= 7) ? "craciun" : month < 3 ? "iarna" : "vara";
}

/** Cardurile care au și un film 3D. Se fac unul câte unul: țin procesorul câteva secunde. */
const FILMS: ReadonlySet<CardInput["kind"]> = new Set(["welcome", "leave", "podium", "ticket", "ticket-done", "ticket-verdict", "boost", "boosters", "news", "grade"]);
let filming = false;
const nextFilm: Array<() => void> = [];
/** Null când deja așteaptă doi, de exemplu când intră mulți deodată: atunci rămâne cardul simplu. */
async function inTurn<T>(make: () => Promise<T>): Promise<T | null> {
  if (filming && nextFilm.length >= 2) return null;
  if (filming) await new Promise<void>((resolve) => nextFilm.push(resolve));
  filming = true;
  try {
    return await make();
  } finally {
    const next = nextFilm.shift();
    if (next) next(); else filming = false;
  }
}

/** `guildId` aduce tema serverului; fără el, culorile obișnuite. */
export async function renderCard(input: CardInput, guildId?: string | null): Promise<CardFile | null> {
  const data = input.kind === "podium" ? { ...input, rows: input.rows.map((row) => ({ ...row, avatar: encode(row.avatar) })) }
    : input.kind === "boosters" ? { ...input, people: input.people.map((person) => ({ ...person, avatar: encode(person.avatar) })) }
    : input.kind === "lfg" ? { ...input, faces: input.faces.map((face) => ({ ...face, avatar: encode(face.avatar) })) }
    : input.kind === "news" ? { ...input, icon: encode(input.icon), bot: encode(input.bot) }
    : "avatar" in input ? { ...input, avatar: encode(input.avatar) } : input;
  const { renderBanner } = await import("./announcements");
  const draw = (card: object) => renderBanner(card, "cards.py", guildId).catch((err: unknown) => { logger.warn({ err, kind: input.kind }, "Card render failed"); return null; });
  const film = FILMS.has(input.kind), simple = { ...data, simple: true };
  let image = film ? await inTurn(() => draw(data)) : await draw(input.kind === "hall" ? data : simple);
  // Filmul n-a ieșit sau e aglomerație: cardul simplu. Anunțul și gradul îl au pe al lor, în announcements.ts.
  if (!image && film && input.kind !== "news" && input.kind !== "grade") image = await draw(simple);
  return image ? { attachment: image, name: `${input.kind}.gif` } : null;
}

let quick = 0;
/** Card pentru un mesaj care nu poate aștepta: la aglomerație sau dacă întârzie, mesajul pleacă fără el. */
export async function quickCard(make: () => Promise<CardFile | null>, ms = 2_500): Promise<CardFile | null> {
  if (quick >= 3) return null;
  quick++;
  const made = make().catch(() => null).finally(() => { quick--; });
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), ms); });
  return Promise.race([made, late]).finally(() => clearTimeout(timer));
}

const turns = new Map<string, number>();
/**
 * Mesajul a plecat deja, iar poza intră în el când e gata, ca omul să nu aștepte după ea.
 * `key` = dacă între timp s-a cerut alta pentru același lucru, rămâne doar cea nouă; `replace` = ia locul celei vechi.
 */
export function addCard(
  message: unknown, make: () => Promise<CardFile | null>, { key = "", replace = false }: { key?: string; replace?: boolean } = {},
): void {
  const target = message as { edit?: (options: { files: CardFile[]; attachments?: never[] }) => Promise<unknown> } | null | undefined;
  if (typeof target?.edit !== "function") return;
  const turn = (turns.get(key) ?? 0) + 1;
  if (key) turns.set(key, turn);
  void make().then((card) => {
    if (card && (!key || turns.get(key) === turn)) return target.edit!({ files: [card], ...(replace ? { attachments: [] } : {}) });
    return null;
  }).catch((err: unknown) => logger.debug({ err }, "The card could not be added to its message"))
    .finally(() => { if (key && turns.get(key) === turn) turns.delete(key); });
}

let line: Promise<unknown> = Promise.resolve();
const wait = (ms: number) => new Promise((resolve) => { setTimeout(resolve, ms).unref?.(); });
/** Card care trebuie să iasă (pozele panourilor): stau la rând, unul câte unul, și se mai încearcă de două ori. */
export function steadyCard(make: () => Promise<CardFile | null>, pauses: readonly number[] = [1_500, 5_000]): Promise<CardFile | null> {
  const run = async () => {
    for (let attempt = 0; ; attempt++) {
      const card = await make().catch(() => null);
      if (card || attempt >= pauses.length) return card;
      await wait(pauses[attempt]!);
    }
  };
  const mine = line.then(run);
  line = mine.catch(() => undefined);
  return mine;
}

/** Fără dreptul de a atașa fișiere, Discord ar refuza tot mesajul. */
export function canAttach(channel: Channel | { guild?: Guild } | null | undefined): boolean {
  if (!channel || !("permissionsFor" in channel) || !("guild" in channel)) return false;
  const me = channel.guild.members?.me;
  return Boolean(me && channel.permissionsFor(me)?.has(PermissionFlagsBits.AttachFiles));
}

/** Pentru canalele cu panouri: dacă îi lipsește doar dreptul de a atașa, botul și-l dă în canalul acela. */
export async function ensureAttach(channel: Channel | { guild?: Guild } | null | undefined): Promise<boolean> {
  if (canAttach(channel)) return true;
  const target = channel as { guild?: Guild; permissionOverwrites?: { edit?: (id: string, allow: { AttachFiles: true }, options: { reason: string }) => Promise<unknown> } } | null | undefined;
  const id = target?.guild?.members?.me?.id;
  if (!id || !target?.permissionOverwrites?.edit) return false;
  return target.permissionOverwrites.edit(id, { AttachFiles: true }, { reason: "Poza de pe panoul botului" }).then(() => true, () => false);
}

export async function avatarOf(who: GuildMember | User | null | undefined): Promise<Buffer | null> {
  const { smallImage } = await import("./staff-ranks");
  return smallImage(who?.displayAvatarURL?.({ extension: "png", forceStatic: true, size: 256 }));
}

/** Podiumul cu primii 3; null când topul e gol. */
export async function memberPodium(guild: Guild, title: string, period: string, rows: Array<{ userId: string | null; name?: string | null; value: string }>): Promise<CardFile | null> {
  if (!rows.length) return null;
  const top = await Promise.all(rows.slice(0, 3).map(async (row) => {
    const member = row.userId ? guild.members.cache.get(row.userId) ?? await guild.members.fetch(row.userId).catch(() => null) : null;
    return { name: member?.displayName ?? row.name ?? "Fost membru", value: row.value, avatar: await avatarOf(member) };
  }));
  return renderCard({ kind: "podium", title, period, rows: top }, guild.id);
}
