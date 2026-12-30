import { Router, type IRouter } from "express";
import { desc } from "drizzle-orm";
import { db, playersTable } from "@workspace/db";
import { getBotClient, GUILD_ID, isBotOnline } from "../bot/index";
import { fetchDiscordGuildStats, fetchDiscordGuildStatsViaRest } from "./discord-stats";
import { completedStatsDay, getDailyStats, getServerTrends, type ServerTrends } from "../bot/daily-stats";
import { getConfigCached } from "../bot/config-cache";
import { cachedPublicPartners } from "../bot/partner-top";
import { publicMap, type PublicMap } from "../bot/kingdom-map";
import { publicQuests } from "../bot/map-quests";
import { walkerCount } from "../bot/map-walkers";
import { publicTreasure } from "../bot/treasure";
import { cachedHomes } from "../bot/homes";
import { publicRooms } from "../bot/voice-rooms";
import { thanksTop, type ThanksTop } from "../bot/thanks";

const router: IRouter = Router();

router.get("/discord/daily-stats", async (req, res) => {
  const requestedDay = typeof req.query.day === "string" ? req.query.day : completedStatsDay();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(requestedDay)) {
    res.status(400).json({ error: "day must use YYYY-MM-DD" });
    return;
  }

  try {
    const report = await getDailyStats(GUILD_ID, requestedDay);
    const guild = getBotClient()?.guilds.cache.get(GUILD_ID);
    const guildName = guild?.name ?? "Regatul Cenușii";
    res.status(200).json({
      guildName,
      // Totalul de acum (nu doar boost-urile din ziua raportată) și nivelul serverului.
      boostCount: guild?.premiumSubscriptionCount ?? null,
      boostTier: guild ? guild.premiumTier : null,
      timezone: process.env.DISCORD_STATS_TIMEZONE || "Europe/Bucharest",
      report,
    });
  } catch (err) {
    req.log.error({ err, day: requestedDay }, "Failed to fetch daily Discord statistics");
    res.status(503).json({ error: "Daily statistics are not available yet" });
  }
});

/** Public trends for the server page; computed at most every 5 minutes. */
let trendsCache: { at: number; value: ServerTrends & { timezone: string } } | null = null;
router.get("/discord/server-trends", async (req, res) => {
  try {
    if (!trendsCache || Date.now() - trendsCache.at > 5 * 60_000) {
      trendsCache = {
        at: Date.now(),
        value: { ...(await getServerTrends(GUILD_ID)), timezone: process.env.DISCORD_STATS_TIMEZONE || "Europe/Bucharest" },
      };
    }
    res.set("Cache-Control", "public, max-age=120").status(200).json(trendsCache.value);
  } catch (err) {
    req.log.error({ err }, "Failed to compute server trends");
    res.status(503).json({ error: "Statisticile nu sunt disponibile momentan." });
  }
});

/** Topul partenerilor pentru pagina serverului; recalculat cel mult o dată la 5 minute. */
router.get("/discord/partners", async (req, res) => {
  try {
    res.set("Cache-Control", "public, max-age=30").status(200).json(await cachedPublicPartners(GUILD_ID));
  } catch (err) {
    req.log.error({ err }, "Failed to compute the partner top");
    res.status(503).json({ error: "Topul partenerilor nu e disponibil momentan." });
  }
});

/** Cine a ajutat cel mai mult în 30 de zile; recalculat cel mult o dată la 5 minute. */
let thanksCache: { at: number; value: ThanksTop } | null = null;
router.get("/discord/thanks", async (req, res) => {
  try {
    if (!thanksCache || Date.now() - thanksCache.at > 5 * 60_000) {
      const guild = getBotClient()?.guilds.cache.get(GUILD_ID);
      if (!guild) {
        res.status(503).json({ error: "Mulțumirile nu sunt disponibile momentan." });
        return;
      }
      const { thanks } = await getConfigCached(GUILD_ID);
      thanksCache = { at: Date.now(), value: await thanksTop(guild, thanks.enabled) };
    }
    res.set("Cache-Control", "public, max-age=120").status(200).json(thanksCache.value);
  } catch (err) {
    req.log.error({ err }, "Failed to compute the thanks leaderboard");
    res.status(503).json({ error: "Mulțumirile nu sunt disponibile momentan." });
  }
});

/** Camerele vocale deschise acum. Citite din memorie, deci fără cache pe server. */
router.get("/discord/rooms", async (req, res) => {
  try {
    const { voiceRooms } = await getConfigCached(GUILD_ID);
    const guild = getBotClient()?.guilds.cache.get(GUILD_ID);
    const door = voiceRooms.panelChannelId ?? voiceRooms.hubChannelId;
    const enabled = Boolean(voiceRooms.enabled && door && guild);
    res.set("Cache-Control", "public, max-age=10").status(200).json({
      enabled, hubUrl: enabled ? `https://discord.com/channels/${GUILD_ID}/${door}` : null, rooms: enabled ? publicRooms(guild!) : [],
    });
  } catch (err) {
    req.log.error({ err }, "Failed to read the open voice rooms");
    res.status(503).json({ error: "Camerele nu sunt disponibile momentan." });
  }
});

/** Casele membrilor de pe hartă, fără ID-uri de Discord. */
router.get("/discord/homes", async (req, res) => {
  const guild = getBotClient()?.guilds.cache.get(GUILD_ID);
  if (!guild) {
    res.status(503).json({ error: "Casele nu sunt disponibile momentan." });
    return;
  }
  try {
    res.set("Cache-Control", "public, max-age=60").status(200).json({ homes: await cachedHomes(guild) });
  } catch (err) {
    req.log.error({ err }, "Failed to build the homes list");
    res.status(503).json({ error: "Casele nu sunt disponibile momentan." });
  }
});

/** Harta Regatului: doar cifre și nume de canale; oricâți vizitatori ar fi, se socotește o dată la 4 secunde. */
let mapCache: { at: number; value: Promise<PublicMap & { treasure: Awaited<ReturnType<typeof publicTreasure>>; quests: Awaited<ReturnType<typeof publicQuests>>; walkers: number | null }> } | null = null;
router.get("/discord/map", async (req, res) => {
  const guild = getBotClient()?.guilds.cache.get(GUILD_ID);
  if (!guild) {
    res.status(503).json({ error: "Harta nu e disponibilă momentan." });
    return;
  }
  try {
    if (!mapCache || Date.now() - mapCache.at > 4_000) mapCache = { at: Date.now(), value: getConfigCached(GUILD_ID).then(async (config) => {
      const [map, treasure, quests] = await Promise.all([publicMap(guild, config), publicTreasure(GUILD_ID).catch(() => null), publicQuests(GUILD_ID).catch(() => null)]);
      return { ...map, treasure: map.enabled && config.kingdomMap.treasure ? treasure : null, quests: map.enabled && config.kingdomMap.quests ? quests : null, walkers: map.enabled && config.kingdomMap.walkers ? walkerCount() : null };
    }) };
    res.set("Cache-Control", "public, max-age=4").status(200).json(await mapCache.value);
  } catch (err) {
    mapCache = null;
    req.log.error({ err }, "Failed to build the kingdom map");
    res.status(503).json({ error: "Harta nu e disponibilă momentan." });
  }
});

router.get("/discord/stats", async (req, res) => {
  const client = getBotClient();

  // Fetch most recently registered player from DB (reliable, no privileged intents needed)
  let lastJoined: string | null = null;
  try {
    const [newest] = await db
      .select({ username: playersTable.username })
      .from(playersTable)
      .orderBy(desc(playersTable.createdAt))
      .limit(1);
    lastJoined = newest?.username ?? null;
  } catch {
    // DB unavailable — lastJoined stays null
  }

  if (!client || !isBotOnline()) {
    // Development intentionally does not open a Discord Gateway session, so
    // use the REST count endpoint for the landing-page preview instead.
    try {
      const { onlineCount, totalMembers } = await fetchDiscordGuildStatsViaRest(
        process.env.DISCORD_TOKEN,
        GUILD_ID,
      );
      res.status(200).json({
        live: true,
        onlineCount,
        totalMembers,
        lastJoined,
      });
      return;
    } catch (err) {
      req.log.debug({ err }, "Discord gateway offline and REST stats unavailable");
    }

    res.status(200).json({
      live: false,
      onlineCount: null,
      totalMembers: null,
      lastJoined,
    });
    return;
  }

  try {
    const { onlineCount, totalMembers } = await fetchDiscordGuildStats(client, GUILD_ID);

    res.status(200).json({
      live: true,
      onlineCount,
      totalMembers,
      lastJoined,
    });
  } catch (err) {
    req.log.warn({ err }, "Failed to fetch Discord guild stats");
    res.status(200).json({
      live: false,
      onlineCount: null,
      totalMembers: null,
      lastJoined,
    });
  }
});

export default router;
