/**
 * Imaginea de la /rank: fiecare membru își alege peisajul, iar bara de nivel
 * se încarcă în culorile lui. Trei teme sunt doar pentru cei care dau boost.
 */
import { spawn } from "node:child_process";
import path from "node:path";
import { ActionRowBuilder, AttachmentBuilder, EmbedBuilder, MessageFlags, StringSelectMenuBuilder, type GuildMember, type StringSelectMenuInteraction, type User } from "discord.js";
import { pool } from "@workspace/db";
import { logger } from "../lib/logger";
import { getActivityMonthlyPlace, getActivityRank } from "./activity-ranks";
import { ACTIVITY_MAX_LEVEL, getActivityLevelProgress, getUtcActivityPeriods } from "./activity-ranks-core";
import { avatarOf } from "./cards";
import { ensureBotStateTable } from "./db";

export const RANK_THEMES = [
  { id: "cenusa", label: "Cenușă", emoji: "🔥", description: "Cetatea în flăcări, cu scântei", color: 0xffbe5c, booster: false },
  { id: "gheata", label: "Gheață", emoji: "❄️", description: "Munți înghețați și auroră", color: 0x74c8ff, booster: false },
  { id: "noapte", label: "Noapte", emoji: "🌙", description: "Lună, stele și dealuri violet", color: 0xb694ff, booster: false },
  { id: "padure", label: "Pădure", emoji: "🌲", description: "Brazi și licurici", color: 0x9ade6a, booster: false },
  { id: "ocean", label: "Ocean", emoji: "🌊", description: "Raze de lumină sub apă", color: 0x5fe0d0, booster: false },
  { id: "craciun", label: "Crăciun", emoji: "🎄", description: "Brazi ninși și fulgi", color: 0xe04a4a, booster: false },
  { id: "galaxie", label: "Galaxie", emoji: "🪐", description: "Planetă și nebuloase", color: 0xe060d0, booster: true },
  { id: "aur", label: "Aur", emoji: "👑", description: "Castelul de aur în raze", color: 0xffd76a, booster: true },
  { id: "neon", label: "Neon", emoji: "🌆", description: "Soare retro și grilă luminoasă", color: 0xff4fc0, booster: true },
] as const;
export type RankTheme = (typeof RANK_THEMES)[number];
const DEFAULT = RANK_THEMES[0];
const find = (id: string | undefined) => RANK_THEMES.find((theme) => theme.id === id);
const keyOf = (guildId: string, userId: string) => `rank_theme:${guildId}:${userId}`;

/** Tema aleasă; una de boost cade la cea obișnuită când omul nu mai dă boost, dar alegerea lui rămâne ținută minte. */
export async function rankThemeOf(guildId: string, userId: string, booster: boolean): Promise<RankTheme> {
  try {
    const { rows } = await pool.query<{ value: string }>("SELECT value FROM bot_state WHERE key = $1", [keyOf(guildId, userId)]);
    const theme = find(rows?.[0]?.value);
    return theme && (!theme.booster || booster) ? theme : DEFAULT;
  } catch { return DEFAULT; }
}

async function saveRankTheme(guildId: string, userId: string, id: string): Promise<void> {
  await ensureBotStateTable();
  await pool.query(
    "INSERT INTO bot_state (key, value, updated_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()",
    [keyOf(guildId, userId), id],
  );
}

export type RankImageInput = {
  scene: string; name: string; level: number; next: number | null; progress: number; xp_text: string; total: string; place: string; left: string; avatar: string | null; booster: boolean;
};

const MAX_BYTES = 6_000_000;
let running = 0;
const waiting: Array<() => void> = [];

/** Cel mult două imagini deodată, restul așteaptă; la aglomerație mare rămâne textul. */
export async function renderRankImage(input: RankImageInput): Promise<Buffer | null> {
  if (running >= 2) {
    if (waiting.length >= 6) return null;
    await new Promise<void>((resolve) => waiting.push(resolve));
  } else running++;
  try {
    return await new Promise<Buffer | null>((resolve) => {
      const child = spawn("python3", ["-I", path.join(import.meta.dirname, "announce", "rank.py")], { stdio: ["pipe", "pipe", "pipe"] });
      const out: Buffer[] = [];
      let bytes = 0;
      let problem = "";
      const timer = setTimeout(() => child.kill("SIGKILL"), 20_000);
      child.stdout.on("data", (chunk: Buffer) => { bytes += chunk.length; if (bytes <= MAX_BYTES) out.push(chunk); });
      child.stderr.on("data", (chunk: Buffer) => { if (problem.length < 500) problem += chunk.toString("utf8"); });
      child.on("error", (err) => { clearTimeout(timer); logger.warn({ err }, "Rank image failed"); resolve(null); });
      child.on("close", (code) => {
        clearTimeout(timer);
        const good = code === 0 && bytes > 0 && bytes <= MAX_BYTES;
        if (!good) logger.warn({ code, bytes, problem: problem.slice(-400) }, "Rank image failed");
        resolve(good ? Buffer.concat(out) : null);
      });
      child.stdin.on("error", () => undefined);
      child.stdin.end(JSON.stringify(input));
    });
  } finally {
    const next = waiting.shift();
    if (next) next(); else running--;
  }
}

const fmt = (value: number) => value.toLocaleString("ro-RO");

export function rankThemeMenu(userId: string, current: string) {
  return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(new StringSelectMenuBuilder()
    .setCustomId(`ranktheme_${userId}`).setPlaceholder("🎨 Schimbă tema cardului")
    .addOptions(RANK_THEMES.map((theme) => ({
      label: theme.booster ? `${theme.label} · doar boosteri` : theme.label, value: theme.id, description: theme.description, emoji: theme.emoji, default: theme.id === current,
    }))));
}

/** Mesajul întreg de la /rank. Meniul apare doar pe cardul propriu. */
export async function rankMessage(guildId: string, user: User, member: GuildMember | null, own: boolean) {
  const [record, month] = await Promise.all([getActivityRank(guildId, user.id), getActivityMonthlyPlace(guildId, user.id, getUtcActivityPeriods(new Date()).monthKey)]);
  const progress = getActivityLevelProgress(record.totalXp);
  const max = progress.level === ACTIVITY_MAX_LEVEL;
  const booster = Boolean(member?.premiumSince);
  const theme = await rankThemeOf(guildId, user.id, booster);
  const name = (member?.displayName ?? user.globalName ?? user.username).replace(/[\r\n\t]+/g, " ").slice(0, 80);
  const share = max || progress.requiredXp <= 0 ? 1 : Math.min(1, progress.progressXp / progress.requiredXp);
  const image = await renderRankImage({
    scene: theme.id, name, level: progress.level, next: max ? null : progress.level + 1, progress: share, booster,
    xp_text: max ? "Nivel maxim" : `${fmt(progress.progressXp)} / ${fmt(progress.requiredXp)} XP`, total: fmt(record.totalXp),
    place: month.place ? `#${month.place}` : "", left: max ? "" : `${fmt(Math.max(0, progress.requiredXp - progress.progressXp))} XP`,
    avatar: (await avatarOf(member ?? user))?.toString("base64") ?? null,
  });
  const embed = new EmbedBuilder().setColor(theme.color);
  if (image) embed.setImage("attachment://rank.gif");
  else {
    const filled = Math.floor(share * 10);
    embed.setTitle(`✨ ${name} · Nivel ${progress.level}`).setThumbnail(user.displayAvatarURL({ size: 256 }))
      .setDescription(`${"▰".repeat(filled)}${"▱".repeat(10 - filled)} ${Math.floor(share * 100)}%\n${max ? "Nivel maxim atins." : `**${fmt(progress.progressXp)} / ${fmt(progress.requiredXp)} XP** până la nivelul ${progress.level + 1}`}\n**${fmt(record.totalXp)} XP** în total${month.place ? ` · locul **#${month.place}** luna asta` : ""}`);
  }
  return {
    level: progress.level,
    payload: { embeds: [embed], files: image ? [new AttachmentBuilder(image, { name: "rank.gif", description: `${name}, nivel ${progress.level}` })] : [], components: own ? [rankThemeMenu(user.id, theme.id)] : [], allowedMentions: { parse: [] as never[] } },
  };
}

export async function handleRankThemeSelect(interaction: StringSelectMenuInteraction): Promise<boolean> {
  const owner = interaction.customId.match(/^ranktheme_(\d{5,25})$/)?.[1];
  if (!owner || !interaction.guild) return false;
  if (owner !== interaction.user.id) {
    await interaction.reply({ content: "🎨 Ăsta e cardul altcuiva. Scrie `/rank` ca să-l alegi pe al tău.", flags: MessageFlags.Ephemeral });
    return true;
  }
  const theme = find(interaction.values[0]);
  const member = await interaction.guild.members.fetch(owner).catch(() => null);
  if (!theme || (theme.booster && !member?.premiumSince)) {
    await interaction.reply({ content: theme ? `💎 Tema **${theme.label}** e pentru cei care dau boost serverului.` : "Tema asta nu mai există.", flags: MessageFlags.Ephemeral });
    return true;
  }
  await interaction.deferUpdate();
  await saveRankTheme(interaction.guild.id, owner, theme.id);
  const { payload } = await rankMessage(interaction.guild.id, interaction.user, member, true);
  await interaction.editReply({ ...payload, attachments: [] });
  return true;
}
