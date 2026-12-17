/**
 * Pagina „Coduri de activare” din panou (sub /api/moderation/license): doar pentru
 * proprietarul botului. Lista codurilor și pe ce server e fiecare, coduri noi,
 * ștergerea unui cod și scoaterea botului de pe orice server.
 */
import type { RequestHandler, Response, Router } from "express";
import type { Client } from "discord.js";
import { z } from "zod";
import type { AuthenticatedRequest } from "./auth";
import { createLicenseCode, deleteLicenseCode, listLicenseCodes, MAIN_GUILD_ID } from "../bot/license";
import { isGuildLicensed, licenseCodeOf } from "../bot/license-state";
import { normalizeLicenseCode } from "../bot/license-core";

export interface LicenseRouteDeps {
  asyncRoute: (handler: (req: AuthenticatedRequest, res: Response) => Promise<void>) => RequestHandler;
  parse: <T extends z.ZodTypeAny>(schema: T, value: unknown) => z.infer<T>;
  snowflake: z.ZodType<string>;
  /** Sesiunea proprietarului botului; aruncă 403 pentru oricine altcineva. */
  ownerSession: (req: AuthenticatedRequest, mutation: boolean) => Promise<{ userId: string }>;
  getClient: () => Client | null;
  fail: (status: number, message: string) => Error;
}

const createBody = z.object({ note: z.string().trim().max(120).default("") }).strict();

export function registerLicenseRoutes(router: Router, deps: LicenseRouteDeps): void {
  const { asyncRoute, parse, snowflake, ownerSession, getClient, fail } = deps;
  const noStore = (res: Response) => res.set("Cache-Control", "no-store");

  router.get("/license", asyncRoute(async (req, res) => {
    await ownerSession(req, false);
    const client = getClient();
    const codes = await listLicenseCodes();
    const guilds = client?.isReady()
      ? [...client.guilds.cache.values()].map((guild) => ({
          id: guild.id,
          name: guild.name,
          icon: guild.iconURL({ size: 64 }) ?? null,
          memberCount: guild.memberCount ?? null,
          main: guild.id === MAIN_GUILD_ID,
          active: isGuildLicensed(guild.id),
          code: licenseCodeOf(guild.id),
          joinedAt: guild.joinedAt?.toISOString() ?? null,
        })).sort((a, b) => Number(b.main) - Number(a.main) || Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, "ro"))
      : null;
    noStore(res).json({ codes, guilds, botOnline: Boolean(client?.isReady()) });
  }));

  router.post("/license/codes", asyncRoute(async (req, res) => {
    const session = await ownerSession(req, true);
    const body = parse(createBody, req.body ?? {});
    noStore(res).status(201).json({ code: await createLicenseCode(session.userId, body.note) });
  }));

  router.delete("/license/codes/:code", asyncRoute(async (req, res) => {
    await ownerSession(req, true);
    const code = normalizeLicenseCode(String(req.params.code ?? ""));
    if (!code) throw fail(400, "Codul nu are forma bună.");
    const result = await deleteLicenseCode(code);
    if (!result.deleted) throw fail(404, "Codul nu mai există.");
    noStore(res).json(result);
  }));

  router.post("/license/guilds/:guildId/leave", asyncRoute(async (req, res) => {
    await ownerSession(req, true);
    const guildId = parse(snowflake, req.params.guildId);
    if (guildId === MAIN_GUILD_ID) throw fail(400, "Botul nu iese de pe serverul principal de aici.");
    const client = getClient();
    if (!client?.isReady()) throw fail(503, "Botul Discord nu este conectat.");
    const guild = client.guilds.cache.get(guildId) ?? await client.guilds.fetch(guildId).catch(() => null);
    if (!guild) throw fail(404, "Botul nu mai este pe acest server.");
    const name = guild.name;
    try {
      await guild.leave();
    } catch {
      throw fail(502, "Discord nu a confirmat ieșirea botului de pe acest server.");
    }
    noStore(res).json({ left: true, guildId, guildName: name });
  }));
}
