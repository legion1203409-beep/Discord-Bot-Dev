import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { activityLevelForXp } from "../activity-ranks-core";
import {
  DAILY_XP_ORIGINAL_CHANNEL_ID,
  DAILY_XP_ORIGINAL_GUILD_ID,
  DEFAULT_DAILY_XP_CONFIG,
  dailyXpReward,
  dailyXpStatus,
  normalizeDailyXpConfig,
  isStreakMilestone,
  streakDaysLabel,
  countWord,
  fireTier,
  isFireTierStart,
  dailyXpWindowStart,
  streakIntensity,
  streakRow,
  type DailyXpConfig,
} from "../daily-xp-core";

const queryMock = vi.hoisted(() => vi.fn());
const connectMock = vi.hoisted(() => vi.fn());
vi.mock("@workspace/db", () => ({ pool: { query: queryMock, connect: connectMock } }));
vi.mock("../db", () => ({ ensureBotStateTable: vi.fn() }));
vi.mock("../../lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));

const { claimDailyXp, dailyStreaksFor, getDailyXpMessages, recordDailyXpMessage, getDailyXpStatus, loadDailyXpConfig, resetDailyXpClaims, saveDailyXpConfig, ensureDailyXpTable, topDailyStreaks } = await import("../daily-xp");
const { awardActivityXp, getActivityMonthlyPlace, getActivityRank } = await import("../activity-ranks");

// Postgres real, izolat într-o schemă aleatoare (ca în activity-ranks-awards.test.ts).
const schema = `test_daily_xp_${randomUUID().replaceAll("-", "")}`;
let realPool: typeof import("@workspace/db").pool;
let schemaCreated = false;
const t0 = new Date("2026-12-01T10:00:00.000Z");
const hours = (h: number) => new Date(t0.getTime() + h * 3_600_000);
const config: DailyXpConfig = { ...DEFAULT_DAILY_XP_CONFIG, enabled: true, channelId: "111111111111111111", messageId: "222222222222222222", messagesRequired: 0 };
const withMessages: DailyXpConfig = { ...config, messagesRequired: 3 };

beforeAll(async () => {
  realPool = (await vi.importActual<typeof import("@workspace/db")>("@workspace/db")).pool;
  await realPool.query(`CREATE SCHEMA "${schema}"`);
  schemaCreated = true;
  await realPool.query(`CREATE TABLE "${schema}".bot_state (key text PRIMARY KEY, value text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())`);
  queryMock.mockImplementation(async (sql: string, values?: unknown[]) => {
    const client = await realPool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`SET LOCAL search_path TO "${schema}"`);
      const result = await client.query(sql, values);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });
  connectMock.mockImplementation(async () => {
    const client = await realPool.connect();
    await client.query(`SET search_path TO "${schema}"`);
    return {
      query: (sql: string, values?: unknown[]) => client.query(sql, values),
      release: () => { void client.query("RESET search_path").finally(() => client.release()); },
    };
  });
  await ensureDailyXpTable();
}, 15_000);

beforeEach(async () => {
  await queryMock("TRUNCATE daily_xp_claims");
  await queryMock("TRUNCATE daily_xp_progress");
  await queryMock("DELETE FROM bot_state");
  await queryMock("TRUNCATE activity_ranks").catch(() => undefined);
});

afterAll(async () => {
  if (schemaCreated) await realPool.query(`DROP SCHEMA "${schema}" CASCADE`);
  if (realPool) await realPool.end();
});

describe("reguli Daily XP", () => {
  it("dă 50 XP de bază și un bonus care crește cu fiecare zi, fără limită", () => {
    expect(dailyXpReward(config, 1)).toBe(50);
    expect(dailyXpReward(config, 2)).toBe(60);
    expect(dailyXpReward(config, 7)).toBe(110);
    expect(dailyXpReward(config, 30)).toBe(340);
    expect(dailyXpReward(config, 365)).toBe(3_690);
  });

  it("poate avea și un plafon, dacă adminul îl setează", () => {
    expect(dailyXpReward({ ...config, streakMaxDays: 7 }, 30)).toBe(110);
    expect(dailyXpReward({ ...config, streakEnabled: false }, 5)).toBe(50);
  });

  it("pune canalul inițial doar pentru serverul original și doar fără setări salvate", () => {
    expect(normalizeDailyXpConfig(undefined, DAILY_XP_ORIGINAL_GUILD_ID).channelId).toBe(DAILY_XP_ORIGINAL_CHANNEL_ID);
    expect(normalizeDailyXpConfig(undefined, "999999999999999999").channelId).toBe("");
    expect(normalizeDailyXpConfig({ channelId: "" }, DAILY_XP_ORIGINAL_GUILD_ID).channelId).toBe("");
  });

  it("limitează valorile invalide", () => {
    const c = normalizeDailyXpConfig({ baseXp: 99_999, cooldownHours: 0, color: "red", channelId: "abc" });
    expect(c).toMatchObject({ baseXp: 1_000, cooldownHours: 1, color: DEFAULT_DAILY_XP_CONFIG.color, channelId: "" });
  });

  it("desenează rândul de streak", () => {
    expect(streakRow(3, 7)).toBe("🔥🔥🔥⬛⬛⬛⬛");
    expect(streakRow(40, 0)).toBe("🔥🔥🔥🔥🔥🔥🔥");
  });

  it("statusul arată streak-ul pierdut ca 0", () => {
    expect(dailyXpStatus(config, { lastClaimAt: t0, streak: 4 }, hours(49))).toMatchObject({ canClaim: true, streak: 0, nextStreak: 1, nextReward: 50 });
    expect(dailyXpStatus(config, { lastClaimAt: t0, streak: 4 }, hours(10))).toMatchObject({ canClaim: false, streak: 4, nextReward: 90 });
  });

  it("anunță doar pragurile mari de streak", () => {
    expect([1, 6, 7, 14, 21, 28, 35, 36, 50, 99, 100, 150, 200].map(isStreakMilestone)).toEqual([false, false, true, true, true, true, true, false, true, false, true, false, true]);
  });

  it("scrie zilele corect în română", () => {
    expect([0, 1, 7, 23, 100, 101].map(streakDaysLabel)).toEqual(["streak pierdut", "1 zi la rând", "7 zile la rând", "23 de zile la rând", "100 de zile la rând", "101 zile la rând"]);
  });

  it("focul crește cu streak-ul", () => {
    expect(streakIntensity(0, 0)).toBe(0);
    expect(streakIntensity(7, 0)).toBeGreaterThan(0.4);
    expect(streakIntensity(35, 0)).toBe(1);
    expect(streakIntensity(1, 0)).toBeLessThan(streakIntensity(7, 0));
    expect(streakIntensity(100, 0)).toBe(1);
  });
});

describe("revendicarea Daily XP în PostgreSQL", () => {
  it("claim valid: dă XP în rangul de activitate", async () => {
    const result = await claimDailyXp("guild-a", "member-a", config, t0);
    expect(result).toMatchObject({ ok: true, reward: 50, streak: 1, award: { totalXp: 50, previousXp: 0 } });
    expect(await getActivityRank("guild-a", "member-a")).toEqual({ totalXp: 50 });
    const row = (await queryMock("SELECT daily_xp, monthly_xp, daily_chat_xp, daily_voice_xp FROM activity_ranks")).rows[0];
    expect(row).toEqual({ daily_xp: 50, monthly_xp: 50, daily_chat_xp: 0, daily_voice_xp: 0 });
  });

  it("claim dublu: a doua oară în aceeași perioadă nu dă nimic", async () => {
    await claimDailyXp("guild-a", "member-a", config, t0);
    const again = await claimDailyXp("guild-a", "member-a", config, hours(1));
    expect(again).toMatchObject({ ok: false, reason: "cooldown", status: { canClaim: false } });
    expect(again.status.nextAt?.toISOString()).toBe(hours(24).toISOString());
    expect((await getActivityRank("guild-a", "member-a")).totalXp).toBe(50);
  });

  it("două click-uri simultane dau XP o singură dată", async () => {
    const results = await Promise.all(Array.from({ length: 5 }, () => claimDailyXp("guild-a", "member-a", config, t0)));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect((await getActivityRank("guild-a", "member-a")).totalXp).toBe(50);
  });

  it("cooldown: nu merge la 23 h, merge la 24 h", async () => {
    await claimDailyXp("guild-a", "member-a", config, t0);
    expect((await claimDailyXp("guild-a", "member-a", config, hours(23.9))).ok).toBe(false);
    expect((await claimDailyXp("guild-a", "member-a", config, hours(24))).ok).toBe(true);
  });

  it("streak continuat: revendicat a doua zi crește streak-ul și bonusul", async () => {
    await claimDailyXp("guild-a", "member-a", config, t0);
    const second = await claimDailyXp("guild-a", "member-a", config, hours(30));
    expect(second).toMatchObject({ ok: true, streak: 2, reward: 60 });
    const third = await claimDailyXp("guild-a", "member-a", config, hours(55));
    expect(third).toMatchObject({ ok: true, streak: 3, reward: 70, award: { totalXp: 180 } });
  });

  it("streak pierdut: după mai mult de două perioade revine la 1, dar recordul rămâne", async () => {
    await claimDailyXp("guild-a", "member-a", config, t0);
    await claimDailyXp("guild-a", "member-a", config, hours(25));
    const late = await claimDailyXp("guild-a", "member-a", config, hours(25 + 49));
    expect(late).toMatchObject({ ok: true, streak: 1, reward: 50, bestStreak: 2 });
  });

  it("servere diferite: revendicări și setări independente", async () => {
    expect((await claimDailyXp("guild-a", "member-a", config, t0)).ok).toBe(true);
    expect((await claimDailyXp("guild-b", "member-a", config, t0)).ok).toBe(true);
    expect((await getActivityRank("guild-b", "member-a")).totalXp).toBe(50);

    await saveDailyXpConfig("guild-a", { ...config, baseXp: 80 });
    await saveDailyXpConfig("guild-b", { ...config, baseXp: 20, channelId: "333333333333333333" });
    expect(await loadDailyXpConfig("guild-a")).toMatchObject({ baseXp: 80, channelId: config.channelId });
    expect(await loadDailyXpConfig("guild-b")).toMatchObject({ baseXp: 20, channelId: "333333333333333333" });
  });

  it("level-up după Daily XP: XP-ul trece pragul de nivel", async () => {
    for (let i = 0; i < 8; i++) await awardActivityXp("guild-a", "member-a", "event", hours(-48 + i));
    const result = await claimDailyXp("guild-a", "member-a", config, t0);
    if (!result.ok) throw new Error("claim refuzat");
    expect(result.award).toEqual({ totalXp: 130, previousXp: 80 });
    expect(activityLevelForXp(result.award.previousXp)).toBe(1);
    expect(activityLevelForXp(result.award.totalXp)).toBe(2);
  });

  it("resetarea de admin permite o nouă revendicare, doar pentru membrul ales", async () => {
    await claimDailyXp("guild-a", "member-a", config, t0);
    await claimDailyXp("guild-a", "member-b", config, t0);
    expect(await resetDailyXpClaims("guild-a", "member-a")).toBe(1);
    expect((await claimDailyXp("guild-a", "member-a", config, hours(1))).ok).toBe(true);
    expect((await claimDailyXp("guild-a", "member-b", config, hours(1))).ok).toBe(false);
    expect((await getDailyXpStatus("guild-a", "member-b", config, hours(1))).canClaim).toBe(false);
  });

  it("topul streak-urilor arată doar streak-urile active, cele mai lungi primele", async () => {
    await claimDailyXp("guild-a", "a", config, t0);
    await claimDailyXp("guild-a", "a", config, hours(25));
    await claimDailyXp("guild-a", "b", config, hours(25));
    await claimDailyXp("guild-a", "old", config, hours(-100));
    const top = await topDailyStreaks("guild-a", config, hours(26));
    expect(top.map((r) => [r.discordId, r.streak])).toEqual([["a", 2], ["b", 1]]);
    const map = await dailyStreaksFor("guild-a", ["a", "old", "nobody"], config, hours(26));
    expect(map.get("a")?.streak).toBe(2);
    expect(map.get("old")?.streak).toBe(0);
    expect(map.has("nobody")).toBe(false);
  });

  it("locul lunar în clasamentul de activitate", async () => {
    await claimDailyXp("guild-a", "a", config, t0);
    await claimDailyXp("guild-a", "b", { ...config, baseXp: 90 }, t0);
    const month = "2026-12";
    expect(await getActivityMonthlyPlace("guild-a", "b", month)).toEqual({ monthlyXp: 90, place: 1 });
    expect(await getActivityMonthlyPlace("guild-a", "a", month)).toEqual({ monthlyXp: 50, place: 2 });
    expect(await getActivityMonthlyPlace("guild-a", "nobody", month)).toEqual({ monthlyXp: 0, place: null });
  });

  it("cu condiția de mesaje: blocat până la al N-lea mesaj, iar butonul apare o singură dată", async () => {
    const at = (s: number) => new Date(t0.getTime() + s * 1000);
    expect(await claimDailyXp("guild-a", "m", withMessages, at(0))).toMatchObject({ ok: false, reason: "messages", messages: 0 });
    expect(await recordDailyXpMessage("guild-a", "m", withMessages, at(1))).toEqual({ messages: 1, reached: false });
    // spam rapid: un mesaj la sub 3 secunde nu se numără
    expect(await recordDailyXpMessage("guild-a", "m", withMessages, at(2))).toEqual({ messages: 1, reached: false });
    await recordDailyXpMessage("guild-a", "m", withMessages, at(5));
    expect(await recordDailyXpMessage("guild-a", "m", withMessages, at(9))).toEqual({ messages: 3, reached: true });
    expect(await recordDailyXpMessage("guild-a", "m", withMessages, at(13))).toEqual({ messages: 4, reached: false });
    expect(await claimDailyXp("guild-a", "m", withMessages, at(20))).toMatchObject({ ok: true, reward: 50 });
  });

  it("după claim, mesajele nu se numără până se redeschide recompensa, apoi fereastra nouă pornește de la 0", async () => {
    for (let i = 0; i < 3; i++) await recordDailyXpMessage("guild-a", "m", withMessages, hours(-1 + i * 0.01));
    await claimDailyXp("guild-a", "m", withMessages, t0);
    expect(await recordDailyXpMessage("guild-a", "m", withMessages, hours(2))).toBeNull();
    expect(await getDailyXpMessages("guild-a", "m", withMessages, hours(2))).toBeNull();
    expect(await recordDailyXpMessage("guild-a", "m", withMessages, hours(25))).toEqual({ messages: 1, reached: false });
  });

  it("fără 50 de mesaje în cele 24 h, focul se stinge", async () => {
    for (let i = 0; i < 3; i++) await recordDailyXpMessage("guild-a", "m", withMessages, hours(-1 + i * 0.01));
    await claimDailyXp("guild-a", "m", withMessages, t0);
    // în fereastra următoare (24–48 h) scrie doar 2 mesaje: nu poate revendica
    await recordDailyXpMessage("guild-a", "m", withMessages, hours(30));
    await recordDailyXpMessage("guild-a", "m", withMessages, hours(31));
    expect((await claimDailyXp("guild-a", "m", withMessages, hours(40))).ok).toBe(false);
    // după 48 h: fereastră nouă, mesajele de dinainte nu mai contează, streak-ul s-a pierdut
    for (let i = 0; i < 3; i++) await recordDailyXpMessage("guild-a", "m", withMessages, hours(50 + i * 0.01));
    expect(await claimDailyXp("guild-a", "m", withMessages, hours(51))).toMatchObject({ ok: true, streak: 1, reward: 50 });
  });
});

describe("culoarea focului", () => {
  it("se schimbă la fiecare 7 zile, iar de la 35 rămâne legendar", () => {
    expect([1, 6, 7, 13, 14, 20, 21, 27, 28, 34, 35, 365].map((d) => fireTier(d).name)).toEqual([
      "portocaliu", "portocaliu", "auriu", "auriu", "albastru", "albastru", "violet", "violet", "smarald", "smarald", "legendar", "legendar",
    ]);
    expect([7, 14, 21, 28, 35].every(isFireTierStart)).toBe(true);
    expect(isFireTierStart(42)).toBe(false);
    expect(isFireTierStart(8)).toBe(false);
  });
});

describe("fereastra de mesaje", () => {
  it("pornește când recompensa se redeschide și se mută din 24 în 24 h", () => {
    expect(dailyXpWindowStart(t0, 24, hours(10))).toBeNull();
    expect(dailyXpWindowStart(t0, 24, hours(30))?.toISOString()).toBe(hours(24).toISOString());
    expect(dailyXpWindowStart(t0, 24, hours(50))?.toISOString()).toBe(hours(48).toISOString());
  });

  it("scrie numărul de mesaje corect", () => {
    expect([1, 7, 19, 20, 50, 100, 101].map((n) => countWord(n, "mesaj", "mesaje"))).toEqual(["1 mesaj", "7 mesaje", "19 mesaje", "20 de mesaje", "50 de mesaje", "100 de mesaje", "101 mesaje"]);
  });
});
