/**
 * Comoara ascunsă: o dată pe zi, la o oră pe care n-o știe nimeni, apare un
 * cufăr undeva pe Harta Regatului, iar botul dă un indiciu în chat. După o oră
 * vine un indiciu mai clar. Primul membru care îl găsește ia XP și cărămizi.
 * Doar pe Regatul Cenușii.
 */
import { createHmac } from "node:crypto";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, type Client, type Guild, type GuildMember, type GuildTextBasedChannel } from "discord.js";
import { pool } from "@workspace/db";
import { z } from "zod";
import { logger } from "../lib/logger";
import { CRIMSON, GOLD } from "./brand";
import { ensureActivityRanksTable } from "./activity-ranks";
import { avatarOf, canAttach, quickCard, renderCard, type CardFile } from "./cards";
import { getConfigCached } from "./config-cache";
import { ensureBotStateTable } from "./db";
import { HomeError, giveBricks } from "./home-style";
import { chatChannel } from "./homes";
import { MAIN_GUILD_ID } from "./license-core";
import { isGuildLicensed } from "./license-state";
import { localDayAndHour } from "./oracle-settings";

export const TREASURE_XP = 150;
export const TREASURE_BRICKS = 150;
/** Între 12:00 și 21:00, ora României; o altă oră în fiecare zi. */
const FROM_HOUR = 12, TO_HOUR = 21, LAST_HOUR = 23, SECOND_HINT_MS = 3_600_000;
const TIME_ZONE = "Europe/Bucharest";

/** Aceleași id-uri ca în status/src/pages/public/map/treasure.ts. Primul indiciu e o ghicitoare, al doilea spune aproape locul. */
export const TREASURE_SPOTS = {
  "castel-spate": ["Regele nu se uită niciodată înapoi. Păcat.", "Caută în spatele Castelului."],
  "castel-zid": ["Zidurile cele mai groase ascund cele mai bune secrete.", "Caută lângă zidul din dreapta al Castelului."],
  taverna: ["Unde se râde cel mai tare, nimeni nu se uită după casă.", "Caută în spatele Tavernei."],
  piata: ["Un negustor și-a uitat marfa cea mai scumpă.", "Caută la marginea Pieței."],
  galeria: ["În spatele fiecărei poze frumoase e ceva ce nu se vede.", "Caută în spatele Galeriei."],
  arena: ["Cel care a pierdut lupta a lăsat premiul afară.", "Caută lângă zidul Arenei."],
  hanul: ["Un călător obosit și-a lăsat bagajul lângă perete.", "Caută lângă Han."],
  poarta: ["Toți se grăbesc să intre. Nimeni nu se uită în lateral.", "Caută lângă Poartă."],
  turnul: ["Cine vede viitorul n-a văzut ce are la picioare.", "Caută în spatele Turnului Oracolului."],
  sfatul: ["Înțelepții vorbesc mult și păzesc puțin.", "Caută lângă Casa Sfatului."],
  solia: ["Un sol a plecat în grabă și a uitat darul.", "Caută în spatele Soliei."],
  lava: ["E cald aici. Foarte cald. Și sclipește.", "Caută pe malul râului de lavă."],
  podul: ["Treci peste el în fiecare zi, dar te-ai uitat vreodată alături?", "Caută lângă podul de peste lavă."],
  vulcan: ["Doar un nebun ar îngropa aur la poalele focului.", "Caută la poalele vulcanului."],
} as const satisfies Record<string, readonly [string, string]>;
export type TreasureSpot = keyof typeof TREASURE_SPOTS;
const SPOT_IDS = Object.keys(TREASURE_SPOTS) as [TreasureSpot, ...TreasureSpot[]];

const stateSchema = z.object({
  day: z.string(), spot: z.enum(SPOT_IDS), open: z.boolean(), at: z.number(), hinted: z.boolean(),
  /** Cine a găsit-o pe asta și cine a găsit-o pe cea dinainte. */
  winner: z.string().nullable(), before: z.string().nullable(),
});
type State = z.infer<typeof stateSchema>;
const stateKey = (guildId: string) => `treasure:${guildId}`;

async function read(guildId: string): Promise<{ raw: string; state: State } | null> {
  await ensureBotStateTable();
  const { rows } = await pool.query<{ value: string }>("SELECT value FROM bot_state WHERE key = $1", [stateKey(guildId)]);
  if (!rows[0]) return null;
  try { return { raw: rows[0].value, state: stateSchema.parse(JSON.parse(rows[0].value)) }; } catch { return null; }
}
/** Scrie doar dacă nu s-a schimbat nimic între timp. */
async function swap(guildId: string, raw: string, next: State): Promise<boolean> {
  return Boolean((await pool.query("UPDATE bot_state SET value = $2, updated_at = now() WHERE key = $1 AND value = $3", [stateKey(guildId), JSON.stringify(next), raw])).rowCount);
}

/** Ora și locul zilei; pornesc dintr-o cheie secretă, ca să nu le poată socoti nimeni dinainte. */
export function planFor(guildId: string, day: string, avoid?: TreasureSpot): { minute: number; spot: TreasureSpot } {
  const hash = createHmac("sha256", process.env.SESSION_SECRET ?? "comoara").update(`treasure:${guildId}:${day}`).digest();
  const spots = SPOT_IDS.filter((id) => id !== avoid);
  return { minute: FROM_HOUR * 60 + hash.readUInt32BE(0) % ((TO_HOUR - FROM_HOUR) * 60), spot: spots[hash.readUInt32BE(4) % spots.length]! };
}

const isOn = (map: { enabled: boolean; treasure: boolean }) => map.enabled && map.treasure;
const hintOf = (state: State) => TREASURE_SPOTS[state.spot][state.hinted ? 1 : 0];
const searchRow = () => new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setURL("https://codelinked.app/harta").setLabel("Caută pe hartă").setEmoji("🗺️"));

/** Mesajul cu poză; dacă poza nu iese, indiciul rămâne scris. */
async function sayHint(channel: GuildTextBasedChannel, state: State): Promise<void> {
  const hint = hintOf(state), card = canAttach(channel) ? await renderCard({ kind: "treasure", hint, clear: state.hinted, xp: TREASURE_XP, bricks: TREASURE_BRICKS }, channel.guildId) : null;
  const embed = new EmbedBuilder().setColor(GOLD).setTitle(state.hinted ? "🗝️ Comoara e încă ascunsă" : "🗝️ O comoară s-a ascuns pe hartă!")
    .setDescription(`### „${hint}”\n${state.hinted ? "Indiciul ăsta e mai clar. Grăbește-te, n-a găsit-o nimeni." : "Primul care găsește cufărul și apasă pe el ia premiul."}`)
    .addFields({ name: "🎁 Premiul", value: `**${TREASURE_XP}** XP\n**${TREASURE_BRICKS}** de cărămizi`, inline: true }, { name: "🔎 Cum cauți", value: "Învârte harta\nși apropie-te, e mic", inline: true }, { name: "⏳ Până când", value: "La miezul nopții,\nora României", inline: true });
  await channel.send({ embeds: [card ? embed.setImage(`attachment://${card.name}`) : embed], files: card ? [card] : [], components: [searchRow()], allowedMentions: { parse: [] } });
}

/** Pornește comoara zilei când îi vine ora, dă al doilea indiciu și o închide la miezul nopții. */
export async function tickTreasure(guild: Guild, now = new Date()): Promise<"opened" | "hinted" | "closed" | null> {
  const { kingdomMap, permissions } = await getConfigCached(guild.id);
  const { day, hour } = localDayAndHour(now, TIME_ZONE), minute = hour * 60 + now.getUTCMinutes();
  const known = await read(guild.id);
  if (known?.state.open && (known.state.day !== day || !isOn(kingdomMap))) {
    await swap(guild.id, known.raw, { ...known.state, open: false });
    return "closed";
  }
  if (!isOn(kingdomMap)) return null;
  const channel = chatChannel(guild, kingdomMap, permissions.staffRoleIds);
  if (known?.state.day === day) {
    if (!known.state.open || known.state.hinted || now.getTime() - known.state.at < SECOND_HINT_MS) return null;
    const next = { ...known.state, hinted: true };
    if (!(await swap(guild.id, known.raw, next))) return null;
    if (channel) await sayHint(channel, next);
    return "hinted";
  }
  const plan = planFor(guild.id, day, known?.state.spot);
  if (minute < plan.minute || hour >= LAST_HOUR) return null;
  if (!channel) { logger.warn({ guildId: guild.id }, "Treasure not hidden: no chat channel the bot can write in"); return null; }
  const state: State = { day, spot: plan.spot, open: true, at: now.getTime(), hinted: false, winner: null, before: known?.state.winner ?? null };
  // Întâi se scrie, apoi se anunță: o repornire nu ascunde două comori în aceeași zi.
  const saved = known ? await swap(guild.id, known.raw, state)
    : Boolean((await pool.query("INSERT INTO bot_state (key, value, updated_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()", [stateKey(guild.id), JSON.stringify(state)])).rowCount);
  if (!saved) return null;
  await sayHint(channel, state);
  return "opened";
}

/** Ce vede oricine pe hartă: că există o comoară și indiciul, fără loc. */
export async function publicTreasure(guildId: string): Promise<{ id: string; hint: string } | null> {
  if (guildId !== MAIN_GUILD_ID) return null;
  const known = await read(guildId);
  return known?.state.open && known.state.day === localDayAndHour(new Date(), TIME_ZONE).day ? { id: `${known.state.day}:${known.state.hinted ? 2 : 1}`, hint: hintOf(known.state) } : null;
}
/** Locul îl primesc doar membrii conectați. */
export async function treasureFor(guild: Guild): Promise<{ spot: TreasureSpot | null }> {
  const known = await read(guild.id);
  return { spot: known?.state.open ? known.state.spot : null };
}

type Award = (guildId: string, userId: string, amount: number, member: GuildMember | null) => Promise<void>;
let award: Award = async () => undefined;
/** Pus de bot la pornire: XP-ul merge în XP-ul de activitate. */
export function setTreasureXp(next: Award): void { award = next; }
/** XP-ul câștigat pe site, la comoară și la jocurile de pe hartă. */
export const giveSiteXp: Award = (...prize) => award(...prize);

export async function claimTreasure(guild: Guild, userId: string, spot: unknown): Promise<{ xp: number; bricks: number }> {
  const { kingdomMap, permissions } = await getConfigCached(guild.id);
  if (!isOn(kingdomMap)) throw new HomeError(403, "Comoara e oprită pentru moment.");
  await ensureActivityRanksTable();
  const { rowCount } = await pool.query("SELECT 1 FROM activity_ranks WHERE guild_id = $1 AND discord_id = $2 AND total_xp > 0", [guild.id, userId]);
  if (!rowCount) throw new HomeError(403, "Scrie întâi ceva pe server, apoi vino după comoară.");
  let won = false;
  // De două ori, fiindcă al doilea indiciu poate schimba rândul chiar atunci.
  for (let turn = 0; turn < 2 && !won; turn++) {
    const known = await read(guild.id);
    if (!known?.state.open) throw new HomeError(409, "Cineva a fost mai rapid. Mâine apare alta.");
    if (known.state.spot !== spot) throw new HomeError(400, "Aici nu e nicio comoară.");
    if (known.state.before === userId) throw new HomeError(403, "Ai găsit-o și pe cea dinainte. Pe asta las-o altcuiva.");
    won = await swap(guild.id, known.raw, { ...known.state, open: false, winner: userId });
  }
  if (!won) throw new HomeError(409, "Cineva a fost mai rapid. Mâine apare alta.");
  await giveBricks(guild.id, userId, TREASURE_BRICKS);
  const member = guild.members.cache.get(userId) ?? await guild.members.fetch(userId).catch(() => null);
  await award(guild.id, userId, TREASURE_XP, member).catch((err: unknown) => logger.warn({ err, guildId: guild.id, userId }, "Treasure XP could not be given"));
  // Site-ul nu așteaptă poza: câștigătorul își vede premiul imediat.
  void announceWinner(guild, chatChannel(guild, kingdomMap, permissions.staffRoleIds), userId, member).catch((err: unknown) => logger.warn({ err, guildId: guild.id }, "Treasure winner could not be announced"));
  return { xp: TREASURE_XP, bricks: TREASURE_BRICKS };
}

async function announceWinner(guild: Guild, channel: GuildTextBasedChannel | null, userId: string, member: GuildMember | null): Promise<void> {
  if (!channel) return;
  const card: CardFile | null = member && canAttach(channel) ? await quickCard(async () => renderCard({ kind: "treasure-found", name: member.displayName, xp: TREASURE_XP, bricks: TREASURE_BRICKS, avatar: await avatarOf(member) }, guild.id), 12_000) : null;
  const embed = new EmbedBuilder().setColor(CRIMSON).setTitle("🎉 Comoara a fost găsită!")
    .setDescription(`### <@${userId}> a ajuns primul la cufăr\nMâine se ascunde alta, la altă oră și în alt loc.`)
    .addFields({ name: "🎁 A luat", value: `**${TREASURE_XP}** XP și **${TREASURE_BRICKS}** de cărămizi` });
  await channel.send({ embeds: [card ? embed.setImage(`attachment://${card.name}`) : embed], files: card ? [card] : [], allowedMentions: { parse: [] } });
}

let timer: ReturnType<typeof setInterval> | null = null;
export function stopTreasure(): void { if (timer) clearInterval(timer); timer = null; }
export function startTreasure(client: Client): void {
  if (timer) return;
  let busy = false;
  timer = setInterval(() => {
    const guild = client.guilds.cache.get(MAIN_GUILD_ID);
    if (busy || !guild || !isGuildLicensed(guild.id)) return;
    busy = true;
    void tickTreasure(guild).catch((err: unknown) => logger.warn({ err }, "Treasure check failed")).finally(() => { busy = false; });
  }, 60_000);
  timer.unref?.();
}
