/**
 * Staff-ul acum, pe pagina publică (codelinked.app/server): aceleași categorii și
 * statusuri ca panoul Staff Hall din Discord. Doar numele afișat, avatarul, rolul și
 * statusul — fără id-uri. Se poate opri din site (Staff Hall → „Și pe pagina publică”).
 */
import { Router, type IRouter } from "express";
import { GUILD_ID } from "../bot/index";
import { staffBoard } from "../bot/staff-board";

const TTL_MS = 30_000;
let cache: { at: number; body: unknown } | null = null;

const router: IRouter = Router();

router.get("/discord/staff", async (req, res) => {
  if (cache && Date.now() - cache.at < TTL_MS) {
    res.set("Cache-Control", "public, max-age=30").json(cache.body);
    return;
  }
  try {
    const view = await staffBoard.publicView(GUILD_ID);
    const body = view
      ? {
          visible: true,
          title: view.title,
          availability: view.availability,
          totals: view.totals,
          categories: view.categories.map((category) => ({
            name: category.name, icon: category.icon, color: category.color, online: category.online,
            members: category.members.map(({ name, avatarUrl, status, role, line, detail }) => ({ name, avatarUrl, status, role, line, detail })),
          })),
          updatedAt: new Date().toISOString(),
        }
      : { visible: false };
    cache = { at: Date.now(), body };
    res.set("Cache-Control", "public, max-age=30").json(body);
  } catch (err) {
    req.log.warn({ err }, "Public staff list unavailable");
    res.status(503).json({ error: "Lista staff-ului nu este disponibilă momentan." });
  }
});

export default router;
