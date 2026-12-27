/**
 * Clasamentul public al lunii, pentru codelinked.app/server: cei mai activi
 * membri (XP de activitate luna aceasta), cu nivelul și streak-ul Daily XP.
 * Arată doar numele afișat pe server și avatarul, ca orice clasament din Discord.
 */
import { Router, type IRouter } from "express";
import { getActiveTop } from "../bot/active-top";
import { shiftStatsDay, statsDay } from "../bot/daily-stats";
import { getActivityLeaderboard } from "../bot/activity-ranks";
import { activityLevelForXp, getUtcActivityPeriods } from "../bot/activity-ranks-core";
import { dailyStreaksFor, loadDailyXpConfig } from "../bot/daily-xp";
import { getBotClient, GUILD_ID } from "../bot/index";

export interface PublicLeaderboardEntry {
  place: number;
  name: string;
  avatarUrl: string | null;
  level: number;
  monthlyXp: number;
  streak: number;
}

const TTL_MS = 60_000;
let cache: { at: number; body: { month: string; entries: PublicLeaderboardEntry[] } } | null = null;

const router: IRouter = Router();

router.get("/discord/leaderboard", async (req, res) => {
  if (cache && Date.now() - cache.at < TTL_MS) {
    res.set("Cache-Control", "public, max-age=60").json(cache.body);
    return;
  }
  try {
    const now = new Date();
    const month = getUtcActivityPeriods(now).monthKey;
    const [rows, config] = await Promise.all([getActivityLeaderboard(GUILD_ID, month, 10), loadDailyXpConfig(GUILD_ID)]);
    const ids = rows.map((row) => row.discordId);
    const streaks = await dailyStreaksFor(GUILD_ID, ids, config, now);
    const guild = getBotClient()?.guilds.cache.get(GUILD_ID) ?? null;
    const missing = guild ? ids.filter((id) => !guild.members.cache.has(id)) : [];
    if (guild && missing.length) await guild.members.fetch({ user: missing }).catch(() => null);
    const entries = rows.map((row, i) => {
      const member = guild?.members.cache.get(row.discordId) ?? null;
      return {
        place: i + 1,
        name: member?.displayName ?? "Membru al regatului",
        avatarUrl: member ? member.displayAvatarURL({ extension: "webp", size: 128 }) : null,
        level: activityLevelForXp(row.totalXp),
        monthlyXp: row.monthlyXp,
        streak: streaks.get(row.discordId)?.streak ?? 0,
      };
    });
    cache = { at: Date.now(), body: { month, entries } };
    res.set("Cache-Control", "public, max-age=60").json(cache.body);
  } catch (err) {
    req.log.warn({ err }, "Public leaderboard unavailable");
    res.status(503).json({ error: "Clasamentul nu este disponibil momentan." });
  }
});

export interface PublicWeeklyEntry { place: number; name: string; avatarUrl: string | null; messages: number }
let weekly: { at: number; body: { from: string; to: string; entries: PublicWeeklyEntry[] } } | null = null;

/** Cine a scris cele mai multe mesaje în ultimele 7 zile, inclusiv azi. */
router.get("/discord/leaderboard/week", async (req, res) => {
  try {
    if (!weekly || Date.now() - weekly.at >= TTL_MS) {
      const to = statsDay();
      const from = shiftStatsDay(to, -6);
      const { chat } = await getActiveTop(GUILD_ID, from, to, 20);
      const guild = getBotClient()?.guilds.cache.get(GUILD_ID) ?? null;
      const missing = guild ? chat.map((row) => row.userId).filter((id) => !guild.members.cache.has(id)) : [];
      if (guild && missing.length) await guild.members.fetch({ user: missing }).catch(() => null);
      // Cine a plecat nu mai urcă pe podium.
      const here = chat.flatMap((row) => {
        const member = guild?.members.cache.get(row.userId);
        return member && !member.user.bot ? [{ name: member.displayName, avatarUrl: member.displayAvatarURL({ extension: "webp", size: 128 }), messages: row.messages }] : [];
      });
      weekly = { at: Date.now(), body: { from, to, entries: here.slice(0, 10).map((entry, index) => ({ place: index + 1, ...entry })) } };
    }
    res.set("Cache-Control", "public, max-age=60").json(weekly.body);
  } catch (err) {
    req.log.warn({ err }, "Weekly leaderboard unavailable");
    res.status(503).json({ error: "Clasamentul săptămânii nu este disponibil momentan." });
  }
});

export default router;
