/**
 * Pagina „Starea botului” din panou (sub /api/moderation/bot-health): doar pentru
 * proprietarul botului. Dacă botul e online, de când rulează, baza de date și
 * ultimele avertismente și erori, grupate.
 */
import type { RequestHandler, Response, Router } from "express";
import type { Client } from "discord.js";
import type { AuthenticatedRequest } from "./auth";
import { nativeRuleTotal } from "../bot/native-automod";
import { clearJournal, journalCounts, journalEntries, journalStartedAt } from "../lib/error-journal";

export interface BotHealthRouteDeps {
  asyncRoute: (handler: (req: AuthenticatedRequest, res: Response) => Promise<void>) => RequestHandler;
  /** Sesiunea proprietarului botului; aruncă 403 pentru oricine altcineva. */
  ownerSession: (req: AuthenticatedRequest, mutation: boolean) => Promise<{ userId: string }>;
  getClient: () => Client | null;
  /** Durata unui „SELECT 1”, în ms; aruncă dacă baza de date nu răspunde. */
  pingDatabase: () => Promise<number>;
  /** Baza din afara Replit: când s-a făcut ultima copie. null când baza e la Replit. */
  databaseStatus?: () => Promise<{ lastBackup: { at: string; bytes: number } | null } | null>;
  oracleMode: () => { mode: string; reason?: string | null };
}

const HOUR = 60 * 60 * 1_000;

export function registerBotHealthRoutes(router: Router, deps: BotHealthRouteDeps): void {
  const { asyncRoute, ownerSession, getClient, pingDatabase, oracleMode, databaseStatus } = deps;

  router.get("/bot-health", asyncRoute(async (req, res) => {
    await ownerSession(req, false);
    const client = getClient();
    const ready = Boolean(client?.isReady());
    let db: { ok: boolean; ms: number | null } = { ok: false, ms: null };
    try {
      db = { ok: true, ms: Math.round(await pingDatabase()) };
    } catch {
      db = { ok: false, ms: null };
    }
    const outside = databaseStatus ? await databaseStatus().catch(() => null) : null;
    const now = Date.now();
    const memory = process.memoryUsage();
    const ping = ready ? client!.ws.ping : null;
    res.set("Cache-Control", "no-store").json({
      now: new Date(now).toISOString(),
      bot: {
        online: ready,
        tag: ready ? client!.user?.tag ?? null : null,
        readyAt: ready ? client!.readyAt?.toISOString() ?? null : null,
        pingMs: typeof ping === "number" && ping >= 0 ? Math.round(ping) : null,
        guilds: ready ? client!.guilds.cache.size : null,
        autoModRules: ready ? nativeRuleTotal(client!) : null,
      },
      process: {
        startedAt: new Date(journalStartedAt()).toISOString(),
        uptimeSeconds: Math.round(process.uptime()),
        memoryMb: Math.round(memory.rss / 1_048_576),
        node: process.version,
      },
      db: { ...db, outside: Boolean(outside), lastBackupAt: outside?.lastBackup?.at ?? null },
      oracle: oracleMode(),
      counts: { lastHour: journalCounts(now - HOUR), lastDay: journalCounts(now - 24 * HOUR) },
      entries: journalEntries().map(({ key, ...entry }) => ({
        id: key,
        ...entry,
        firstAt: new Date(entry.firstAt).toISOString(),
        lastAt: new Date(entry.lastAt).toISOString(),
      })),
    });
  }));

  router.post("/bot-health/clear", asyncRoute(async (req, res) => {
    await ownerSession(req, true);
    clearJournal();
    res.json({ ok: true });
  }));
}
