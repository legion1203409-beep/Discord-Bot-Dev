/**
 * Botul se verifică singur: canalele alese în panou mai există, are drepturile
 * de care are nevoie acolo, iar panourile postate mai sunt la locul lor. Când
 * ceva s-a stricat, îi scrie proprietarului în privat, cu butonul „Repară”.
 * Botul își dă doar lui drepturi, doar pe canalul stricat și doar după ce
 * proprietarul apasă butonul.
 */
import { createHash } from "node:crypto";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags, PermissionFlagsBits as P, type ButtonInteraction, type Client, type Guild, type GuildBasedChannel } from "discord.js";
import { pool } from "@workspace/db";
import { logger } from "../lib/logger";
import type { ModerationConfig } from "../moderation/config";
import { GOLD } from "./brand";
import { getConfigCached } from "./config-cache";
import { SUPER_ADMIN_ID } from "./constants";
import { ensureBotStateTable, loadVerificationConfig } from "./db";
import { MAIN_GUILD_ID } from "./license-core";
import { getOracleSettings } from "./oracle-settings";
import { PostedError, postedPlaces, repostMissing } from "./posted-messages";
import { normalizeVerificationConfig } from "./verification";

const PANEL_URL = "https://codelinked.app/moderare";
const EVERY_MS = 10 * 60_000;
const MAX_IN_MESSAGE = 6;

const RIGHTS = [
  [P.ViewChannel, "Vezi canalul"], [P.SendMessages, "Trimite mesaje"], [P.EmbedLinks, "Inserează linkuri"],
  [P.AttachFiles, "Atașează fișiere"], [P.ReadMessageHistory, "Citește istoricul"],
] as const;
const VOICE_RIGHTS = [[P.ViewChannel, "Vezi canalul"], [P.Connect, "Conectare"], [P.MoveMembers, "Mută membri"], [P.ManageChannels, "Gestionează canale"]] as const;
const KEY_OF = new Map<bigint, string>(Object.entries(P).map(([name, bit]) => [bit, name]));

export type Issue = {
  id: string; title: string; href: string;
  /** Ce s-a stricat, pe înțelesul oricui. */
  text: string;
  /** Ce poate face botul singur; null = trebuie omul, iar `text` spune ce. */
  fix: { kind: "rights"; channelId: string; rights: string[] } | { kind: "post"; item: string } | null;
};
type Watched = { title: string; href: string; channelId: string; voice?: true };

const issueId = (key: string) => createHash("sha256").update(key).digest("hex").slice(0, 8);

/** Canalele alese în panou, doar pentru ce e pornit. */
export function watchedChannels(guildId: string, c: ModerationConfig): Watched[] {
  const oracle = getOracleSettings(guildId), list: Watched[] = [];
  const add = (on: boolean, title: string, href: string, channelId: string | null | undefined, voice?: true) => { if (on && channelId) list.push({ title, href, channelId, ...(voice ? { voice } : {}) }); };
  add(c.suggestions.enabled, "Sugestii", "/sugestii", c.suggestions.channelId);
  add(c.suggestions.enabled, "Sugestiile la vot", "/sugestii", c.suggestions.postChannelId);
  add(c.suggestions.enabled, "Sugestiile pentru staff", "/sugestii", c.suggestions.staffChannelId);
  add(c.staffRanks.enabled, "Propunerile de grade", "/activitate-staff", c.staffRanks.reportChannelId);
  add(c.staffRanks.enabled, "Anunțurile de grade", "/activitate-staff", c.staffRanks.announceChannelId);
  add(c.achievements.enabled, "Realizări", "/realizari", c.achievements.announceChannelId);
  add(c.guard.enabled, "Garda Regatului", "/garda", c.guard.alertChannelId);
  add(c.chatHeat.enabled, "Termometrul chatului", "/termometru", c.chatHeat.channelId);
  add(c.messageReports.enabled, "Raportări", "/raportari", c.messageReports.channelId);
  add(Boolean(c.memberWatch.channelId), "Alertele de observație", "/raportari", c.memberWatch.channelId);
  add(c.fazan.enabled, "Fazan", "/fazan", c.fazan.channelId);
  add(c.gameInvite.enabled, "Invitația la jocuri", "/lumanarea", c.gameInvite.channelId);
  add(c.lumanare.enabled, "Lumânarea", "/lumanarea", c.lumanare.channelId);
  add(c.voiceRooms.enabled, "Camera ta", "/camere", c.voiceRooms.hubChannelId, true);
  add(c.voiceRooms.enabled, "Panoul „Creează voice”", "/camere", c.voiceRooms.panelChannelId);
  add(true, "Ghidul staff-ului", "/ghid-staff", c.staffGuide.channelId);
  add(c.voiceRooms.enabled, "Caut coechipieri", "/camere", c.voiceRooms.lfgChannelId);
  add(c.appeals.enabled, "Contestații de ban", "/sanctiuni/contestatii", c.appeals.channelId);
  add(c.banEvasion.enabled, "Ocolire ban", "/sanctiuni/ocolire-ban", c.banEvasion.alertChannelId);
  add(c.antiRaid.enabled, "Anti-raid", "/anti-raid", c.antiRaid.alertChannelId);
  add(c.audit.enabled, "Jurnalul de audit", "/jurnale/audit", c.audit.channelId);
  add(c.kingdomMap.enabled, "Harta Regatului", "/harta", c.kingdomMap.homesChannelId);
  if (c.activityLog.enabled) for (const id of new Set(Object.values(c.activityLog.channelIds))) add(true, "Jurnalele de activitate", "/jurnale/activitate", id);
  add(oracle.enabled && oracle.prophecy.daily.enabled, "Profeția zilei", "/oracol/profetii", oracle.prophecy.daily.channelId);
  add(oracle.enabled && oracle.community.dailyQuestion.enabled, "Întrebarea zilei", "/oracol/comunitate", oracle.community.dailyQuestion.channelId);
  return list;
}

/** Pe site, <#…> și <@&…> nu se transformă singure în nume. */
export const readable = (guild: Guild, text: string): string => text.replace(/<#(\d+)>/g, (_all, id: string) => `#${guild.channels.cache.get(id)?.name ?? "canal șters"}`).replace(/<@&(\d+)>/g, (_all, id: string) => `@${guild.roles.cache.get(id)?.name ?? "rol șters"}`);

const codeOf = (error: unknown) => (error as { code?: unknown } | null)?.code;
/** null = nu mai există; „unknown” = Discord n-a răspuns, deci nu spunem nimic. */
async function channelOf(guild: Guild, id: string): Promise<GuildBasedChannel | null | "unknown"> {
  const cached = guild.channels.cache.get(id);
  if (cached) return cached;
  try { return await guild.channels.fetch(id); } catch (error) { return codeOf(error) === 10003 ? null : "unknown"; }
}

export async function findIssues(guild: Guild): Promise<Issue[]> {
  const me = guild.members.me ?? await guild.members.fetchMe();
  const config = await getConfigCached(guild.id);
  const [posts, verification] = await Promise.all([postedPlaces(guild, true), loadVerificationConfig(guild.id).then(normalizeVerificationConfig).catch(() => null)]);
  const issues = new Map<string, Issue>();
  const add = (key: string, issue: Omit<Issue, "id">) => { const id = issueId(key); if (!issues.has(id)) issues.set(id, { id, ...issue }); };

  const places = [...watchedChannels(guild.id, config), ...posts.map(({ title, href, channelId }): Watched => ({ title, href, channelId }))];
  const lost = new Set<string>();
  for (const place of places) {
    if (lost.has(place.channelId)) continue;
    const channel = await channelOf(guild, place.channelId);
    if (channel === "unknown") continue;
    if (!channel) {
      lost.add(place.channelId);
      add(`gone:${place.channelId}`, { title: place.title, href: place.href, text: "Canalul a fost șters. Alege altul din panou.", fix: null });
      continue;
    }
    const has = channel.permissionsFor(me);
    const missing = (place.voice ? VOICE_RIGHTS : RIGHTS).filter(([bit]) => !has.has(bit));
    if (!missing.length) continue;
    lost.add(place.channelId);
    const names = missing.map(([, name]) => `„${name}”`).join(", ");
    // Discord nu lasă un bot să-și dea ce nu are nici pe server.
    const global = missing.filter(([bit]) => !me.permissions.has(bit)).map(([, name]) => `„${name}”`);
    const can = !global.length && me.permissions.has(P.ManageRoles) && has.has(P.ManageRoles);
    add(`rights:${place.channelId}`, {
      title: place.title, href: place.href,
      text: `Pe <#${place.channelId}> îmi lipsește ${names}.${can ? "" : global.length ? ` Dă-i rolului meu ${global.join(", ")} din setările serverului.` : " Nu mi le pot da singur acolo: adaugă-le din setările canalului."}`,
      fix: can ? { kind: "rights", channelId: place.channelId, rights: missing.map(([bit]) => KEY_OF.get(bit)!) } : null,
    });
  }

  for (const post of posts) {
    if (!post.messageId || lost.has(post.channelId)) continue;
    const channel = await channelOf(guild, post.channelId);
    if (channel === "unknown" || !channel?.isTextBased()) continue;
    try { await channel.messages.fetch({ message: post.messageId, force: true }); } catch (error) {
      if (codeOf(error) === 10008) add(`post:${post.id}:${post.messageId}`, { title: post.title, href: post.href, text: `Nu mai găsesc mesajul pe <#${post.channelId}>. Îl pot posta din nou.`, fix: { kind: "post", item: post.id } });
    }
  }

  // Rolurile pe care le dă: le poate da doar dacă stau sub rolul lui.
  const roles: Array<[string, string, string]> = [
    ...(verification?.enabled ? [verification.roleId, ...verification.extraRoleIds ?? []].map((id): [string, string, string] => ["Verificare", "/verificare", id]) : []),
    ...(config.staffRanks.enabled ? config.staffRanks.ranks.map((rank): [string, string, string] => ["Gradele staff-ului", "/activitate-staff", rank.roleId]) : []),
    ...(config.achievements.enabled ? Object.values(config.achievements.roles).map((id): [string, string, string] => ["Realizări", "/realizari", id]) : []),
  ];
  for (const [title, href, id] of roles) {
    if (!id) continue;
    const role = guild.roles.cache.get(id);
    if (!role) add(`role-gone:${id}`, { title, href, text: "Un rol pe care îl dau a fost șters. Alege altul din panou.", fix: null });
    else if (role.position >= me.roles.highest.position) add(`role-high:${id}`, { title, href, text: `Nu pot da rolul <@&${id}>: e deasupra rolului meu. Trage rolul meu mai sus, în Setări server → Roluri.`, fix: null });
    else if (!me.permissions.has(P.ManageRoles)) add("role-right", { title, href, text: "Nu pot da roluri: îmi lipsește „Gestionează roluri”.", fix: null });
  }
  return [...issues.values()];
}

/* ------------------------------------------------------------------ */
/* Repararea                                                            */
/* ------------------------------------------------------------------ */

export type Repaired = { id: string; title: string; ok: boolean; note: string };
const working = new Set<string>();

/** Repară doar ce e stricat și acum, dintre cele cerute. */
export async function repair(client: Client, guild: Guild, ids: readonly string[]): Promise<Repaired[]> {
  if (working.has(guild.id)) throw new PostedError(409, "Repar deja. Așteaptă câteva secunde.");
  working.add(guild.id);
  try {
    const done: Repaired[] = [], posted = new Set<string>();
    for (const issue of (await findIssues(guild)).filter((item) => ids.includes(item.id))) {
      const say = (ok: boolean, note: string) => done.push({ id: issue.id, title: issue.title, ok, note });
      if (!issue.fix) { say(false, issue.text); continue; }
      try {
        if (issue.fix.kind === "rights") {
          const channel = await channelOf(guild, issue.fix.channelId);
          if (!channel || channel === "unknown" || !("permissionOverwrites" in channel)) throw new Error("channel without overwrites");
          await channel.permissionOverwrites.edit(client.user!.id, Object.fromEntries(issue.fix.rights.map((name) => [name, true])), { reason: "Repară: botul își ia înapoi drepturile, la cererea proprietarului" });
          say(true, "Mi-am luat drepturile înapoi.");
        } else {
          if (!posted.has(issue.fix.item)) await repostMissing(client, guild, issue.fix.item);
          posted.add(issue.fix.item);
          say(true, "L-am postat din nou.");
        }
      } catch (error) {
        logger.warn({ err: error, guildId: guild.id, issue: issue.id }, "Self repair failed");
        say(false, issue.fix.kind === "rights" ? "Discord nu m-a lăsat. Adaugă drepturile din setările canalului." : "Discord nu m-a lăsat să postez. Publică-l din pagina lui.");
      }
    }
    return done;
  } finally { working.delete(guild.id); }
}

/* ------------------------------------------------------------------ */
/* Ce i-a spus deja                                                     */
/* ------------------------------------------------------------------ */

type Memory = { enabled: boolean; told: string[]; ignored: string[]; checkedAt: number | null };
const keyOf = (guildId: string) => `self_check:${guildId}`;
export async function loadMemory(guildId: string): Promise<Memory> {
  await ensureBotStateTable();
  const { rows } = await pool.query<{ value: string }>("SELECT value FROM bot_state WHERE key = $1", [keyOf(guildId)]);
  let raw: Partial<Memory> = {};
  try { raw = JSON.parse(rows[0]?.value ?? "{}") ?? {}; } catch { /* de la zero */ }
  const list = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string").slice(-200) : []);
  return { enabled: raw.enabled !== false, told: list(raw.told), ignored: list(raw.ignored), checkedAt: typeof raw.checkedAt === "number" ? raw.checkedAt : null };
}
let queue: Promise<unknown> = Promise.resolve();
/** Pe rând, ca verificarea și butoanele să nu se calce. */
export function changeMemory(guildId: string, change: (old: Memory) => Memory): Promise<Memory> {
  const next = queue.then(async () => {
    const value = change(await loadMemory(guildId));
    await pool.query("INSERT INTO bot_state (key, value, updated_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()", [keyOf(guildId), JSON.stringify(value)]);
    return value;
  });
  queue = next.catch(() => undefined);
  return next;
}

export function issueMessage(guild: Guild, issues: readonly Issue[]) {
  const shown = issues.slice(0, MAX_IN_MESSAGE), fixable = shown.filter((issue) => issue.fix), ids = shown.map((issue) => issue.id).join(",");
  const embed = new EmbedBuilder().setColor(GOLD).setTitle(shown.length === 1 ? "🔧 Ceva s-a stricat" : `🔧 S-au stricat ${issues.length} lucruri`)
    .setDescription(`Pe **${guild.name}**.${fixable.length ? " Apasă **Repară** și mă ocup eu de ce are 🔧." : " Aici am nevoie de tine."}`)
    .addFields(shown.map((issue) => ({ name: `${issue.fix ? "🔧" : "✋"} ${issue.title}`, value: issue.text.slice(0, 1_000) })));
  if (issues.length > shown.length) embed.setFooter({ text: `Încă ${issues.length - shown.length} în panou, la „Starea botului”.` });
  return {
    embeds: [embed],
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(
      ...(fixable.length ? [new ButtonBuilder().setCustomId(`selffix_go_${ids}`).setLabel("Repară").setEmoji("🔧").setStyle(ButtonStyle.Success)] : []),
      new ButtonBuilder().setCustomId(`selffix_skip_${ids}`).setLabel("Lasă așa").setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel("Deschide panoul").setURL(`${PANEL_URL}${shown.length === 1 ? shown[0]!.href : "/stare-bot"}`),
    )],
    allowedMentions: { parse: [] as never[] },
  };
}

const seenOnce = new Map<string, Set<string>>();
export const __selfCheck = { seenOnce };

/** O problemă e anunțată abia când o vede a doua oară la rând, și o singură dată. */
export async function checkOnce(guild: Guild, now = Date.now()): Promise<number> {
  const memory = await loadMemory(guild.id);
  if (!memory.enabled) return 0;
  const issues = await findIssues(guild), ids = new Set(issues.map((issue) => issue.id)), before = seenOnce.get(guild.id) ?? new Set();
  seenOnce.set(guild.id, ids);
  const fresh = issues.filter((issue) => before.has(issue.id) && !memory.told.includes(issue.id) && !memory.ignored.includes(issue.id));
  let sent: string[] = [];
  if (fresh.length) {
    try {
      const owner = await guild.client.users.fetch(SUPER_ADMIN_ID);
      await owner.send(issueMessage(guild, fresh));
      sent = fresh.map((issue) => issue.id);
    } catch (error) {
      // Mesajele private închise: rămâne în panou, la „Starea botului”.
      if (codeOf(error) === 50007) sent = fresh.map((issue) => issue.id);
      logger.warn({ err: error, guildId: guild.id }, "Self check message could not be sent");
    }
  }
  // Ce s-a reparat se uită, ca să fie anunțat iar dacă se strică din nou.
  await changeMemory(guild.id, (old) => ({ ...old, checkedAt: now, told: [...new Set([...old.told.filter((id) => ids.has(id)), ...sent])], ignored: old.ignored.filter((id) => ids.has(id)) }));
  return sent.length;
}

export function startSelfCheck(client: Client): void {
  const tick = () => {
    const guild = client.isReady() ? client.guilds.cache.get(MAIN_GUILD_ID) : null;
    if (guild?.available) void checkOnce(guild).catch((err) => logger.warn({ err, guildId: guild.id }, "Self check failed"));
  };
  setInterval(tick, EVERY_MS).unref?.();
  setTimeout(tick, 3 * 60_000).unref?.();
}

export async function handleSelfFixButton(interaction: ButtonInteraction): Promise<boolean> {
  const match = interaction.customId.match(/^selffix_(go|skip)_([0-9a-f,]{8,80})$/);
  if (!match) return false;
  const guild = interaction.client.guilds.cache.get(MAIN_GUILD_ID);
  if (interaction.user.id !== SUPER_ADMIN_ID || !guild) {
    await interaction.reply({ content: "🔒 Butonul e doar pentru proprietarul botului.", flags: MessageFlags.Ephemeral });
    return true;
  }
  const ids = match[2]!.split(",");
  await interaction.deferUpdate();
  if (match[1] === "skip") {
    await changeMemory(guild.id, (old) => ({ ...old, ignored: [...new Set([...old.ignored, ...ids])] }));
    await interaction.editReply({ embeds: [EmbedBuilder.from(interaction.message.embeds[0]!).setColor(0x6b6f76).setFooter({ text: "Le-am lăsat așa. Nu te mai anunț de ele." })], components: [] });
    return true;
  }
  let done: Repaired[];
  try { done = await repair(interaction.client, guild, ids); } catch (error) {
    logger.warn({ err: error, guildId: guild.id }, "Self repair could not run");
    await interaction.followUp({ content: "❌ N-am putut verifica acum. Mai apasă o dată peste un minut.", flags: MessageFlags.Ephemeral });
    return true;
  }
  const good = done.every((item) => item.ok);
  await interaction.editReply({
    embeds: [new EmbedBuilder().setColor(good ? 0x2f8f5b : GOLD).setTitle(!done.length ? "✅ Era deja în regulă" : good ? "✅ Reparat" : "🔧 Am reparat ce am putut")
      .setDescription(done.map((item) => `${item.ok ? "✅" : "✋"} **${item.title}**: ${item.note}`).join("\n").slice(0, 4_000) || "Între timp s-a rezolvat singur.")],
    components: good ? [] : [new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel("Deschide panoul").setURL(`${PANEL_URL}/stare-bot`))],
  });
  return true;
}
