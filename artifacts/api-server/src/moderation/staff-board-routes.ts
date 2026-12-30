/**
 * Staff Hall în panou (sub /api/moderation/guilds/:guildId/staff-board):
 * setările, previzualizarea, publicarea, actualizarea, recrearea și oprirea panoului.
 * Aceleași reguli de acces ca restul setărilor: ownerul serverului sau un administrator.
 */
import type { RequestHandler, Response, Router } from "express";
import { z } from "zod";
import type { AuthenticatedRequest } from "./auth";
import { STAFF_BOARD_LIMITS, normalizeStaffBoardConfig } from "../bot/staff-board-core";
import { staffBoard as defaultBoard, type StaffBoard, type StaffBoardResult } from "../bot/staff-board";

export interface StaffBoardRouteDeps {
  /** După salvare: ce mai depinde de gradele de aici. */
  onSaved?: (guildId: string) => void;
  asyncRoute: (handler: (req: AuthenticatedRequest, res: Response) => Promise<void>) => RequestHandler;
  parse: <T extends z.ZodTypeAny>(schema: T, value: unknown) => z.infer<T>;
  snowflake: z.ZodType<string>;
  sessionAndGuild: (req: AuthenticatedRequest, guildId: string, purpose: "operations" | "config" | "audit", csrf?: boolean) => Promise<{ userId: string }>;
  audit: (entry: { guildId: string; actorId: string; eventType: string; targetType: string; targetId: string; detail: Record<string, unknown> }) => Promise<unknown>;
  fail: (status: number, message: string) => Error;
  board?: StaffBoard;
}

const L = STAFF_BOARD_LIMITS;
const snowflakeRe = /^\d{17,20}$/;
const categorySchema = z.object({
  id: z.string().trim().min(1).max(24).regex(/^[a-z0-9-]+$/i),
  name: z.string().trim().min(1, "Fiecare categorie are nevoie de un nume.").max(L.categoryName),
  icon: z.string().trim().min(1).max(L.icon),
  color: z.string().regex(/^#[0-9a-f]{6}$/i, "Culoarea trebuie să fie de forma #RRGGBB."),
  roleIds: z.array(z.string().regex(snowflakeRe)).max(L.rolesPerCategory),
  hidden: z.boolean(),
}).strict();
const configSchema = z.object({
  enabled: z.boolean(),
  channelId: z.string().regex(snowflakeRe).or(z.literal("")),
  title: z.string().trim().min(1, "Titlul nu poate fi gol.").max(L.title),
  subtitle: z.string().trim().max(L.subtitle),
  categories: z.array(categorySchema).min(1, "Păstrează cel puțin o categorie.").max(L.categories),
  showAvatars: z.boolean(),
  showActivity: z.boolean(),
  showLastSeen: z.boolean(),
  showOfflineTime: z.boolean(),
  showOnSite: z.boolean().optional(),
  refreshSeconds: z.number().int().min(L.refreshMin).max(L.refreshMax),
}).strict();
const actionSchema = z.object({ mode: z.enum(["publish", "refresh", "recreate"]) }).strict();

export function registerStaffBoardRoutes(router: Router, deps: StaffBoardRouteDeps): void {
  const { asyncRoute, parse, snowflake, sessionAndGuild, audit, fail } = deps;
  const board = deps.board ?? defaultBoard;
  const noStore = (res: Response) => res.set("Cache-Control", "no-store");
  const statusFor = (result: Extract<StaffBoardResult, { ok: false }>) => (result.code === "bot_offline" ? 503 : 400);

  router.get("/guilds/:guildId/staff-board", asyncRoute(async (req, res) => {
    const guildId = parse(snowflake, req.params.guildId);
    await sessionAndGuild(req, guildId, "config");
    noStore(res).json(await board.info(guildId));
  }));

  router.get("/guilds/:guildId/staff-board/preview", asyncRoute(async (req, res) => {
    const guildId = parse(snowflake, req.params.guildId);
    await sessionAndGuild(req, guildId, "config");
    noStore(res).json({ preview: await board.preview(guildId) });
  }));

  router.post("/guilds/:guildId/staff-board/preview", asyncRoute(async (req, res) => {
    const guildId = parse(snowflake, req.params.guildId);
    await sessionAndGuild(req, guildId, "config", true);
    const draft = parse(configSchema, req.body);
    const current = await board.getConfig(guildId);
    noStore(res).json({ preview: await board.preview(guildId, normalizeStaffBoardConfig({ ...current, ...draft })) });
  }));

  router.put("/guilds/:guildId/staff-board", asyncRoute(async (req, res) => {
    const guildId = parse(snowflake, req.params.guildId);
    const session = await sessionAndGuild(req, guildId, "config", true);
    const input = parse(configSchema, req.body);
    const ids = new Set(input.categories.map((c) => c.id.toLowerCase()));
    if (ids.size !== input.categories.length) throw fail(400, "Două categorii au același identificator.");
    const current = await board.getConfig(guildId);
    const saved = await board.configure(guildId, normalizeStaffBoardConfig({ ...current, ...input }));
    // Panoul deja publicat se reface pe loc; unul nou se publică din buton.
    const updated = saved.enabled && saved.messageId ? await board.publish(guildId) : null;
    await audit({ guildId, actorId: session.userId, eventType: "staff_board.saved", targetType: "guild", targetId: guildId, detail: { enabled: saved.enabled, channelId: saved.channelId } }).catch(() => undefined);
    // Ghidul staff-ului are aceleași grade.
    deps.onSaved?.(guildId);
    noStore(res).json({ ...(await board.info(guildId)), panelUpdate: updated && !updated.ok ? updated.error : null });
  }));

  router.post("/guilds/:guildId/staff-board/action", asyncRoute(async (req, res) => {
    const guildId = parse(snowflake, req.params.guildId);
    const session = await sessionAndGuild(req, guildId, "config", true);
    const { mode } = parse(actionSchema, req.body ?? {});
    const result = mode === "refresh" ? await board.update(guildId, { force: true }) : await board.publish(guildId, mode);
    if (!result.ok) throw fail(statusFor(result), result.error);
    await audit({ guildId, actorId: session.userId, eventType: `staff_board.${mode}`, targetType: "guild", targetId: guildId, detail: { action: result.action } }).catch(() => undefined);
    noStore(res).json({ ...(await board.info(guildId)), action: result.action });
  }));

  router.post("/guilds/:guildId/staff-board/disable", asyncRoute(async (req, res) => {
    const guildId = parse(snowflake, req.params.guildId);
    const session = await sessionAndGuild(req, guildId, "config", true);
    const result = await board.disable(guildId);
    await audit({ guildId, actorId: session.userId, eventType: "staff_board.disabled", targetType: "guild", targetId: guildId, detail: {} }).catch(() => undefined);
    noStore(res).json({ ...(await board.info(guildId)), action: result.ok ? result.action : "failed" });
  }));
}
