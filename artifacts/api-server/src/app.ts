import express, { type ErrorRequestHandler, type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import { logger } from "./lib/logger";
import router from "./routes";
import { botErrorManager, errorUserMessage } from "./bot/error-manager";

const app: Express = express();

app.use(
  pinoHttp({
    logger,
    // Vin în fiecare secundă de la fiecare om de pe hartă; ar umple jurnalul.
    autoLogging: { ignore: (req) => req.url?.split("?")[0] === "/api/moderation/map/walkers" },
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(cors());
// Discord guild emoji images are at most 256 KiB; base64 encoding adds ~33%.
// Keep this deliberately small while allowing that one authenticated payload.
// Anunțurile pot avea o imagine încărcată din panou (până la 8 MB, ~11 MB în base64).
const announcementJson = express.json({ limit: "12mb" });
const defaultJson = express.json({ limit: "400kb" });
app.use((req, res, next) =>
  ((req.method === "POST" || req.method === "PUT") && /^\/api\/moderation\/guilds\/\d{5,25}\/announcements(?:\/\d{5,25})?$/.test(req.path) ? announcementJson : defaultJson)(req, res, next));
app.use(express.urlencoded({ extended: true }));

app.use("/api", router);

const safeBodyError: ErrorRequestHandler = (error: unknown, _req, res, next) => {
  if (
    typeof error === "object" &&
    error !== null &&
    "type" in error &&
    error.type === "entity.too.large"
  ) {
    botErrorManager.report(error, {
      component: "http-api-body-limit",
      severity: "WARNING",
    });
    res.status(413).json({ error: "Request body is too large" });
    return;
  }
  next(error);
};
app.use(safeBodyError);

const centralErrorHandler: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
  if (res.headersSent) {
    res.end();
    return;
  }
  const record = botErrorManager.report(error, { component: "http-api" });
  const rawStatus = error && typeof error === "object" && "status" in error
    ? (error as { status?: unknown }).status
    : error && typeof error === "object" && "statusCode" in error
      ? (error as { statusCode?: unknown }).statusCode
      : undefined;
  const status = typeof rawStatus === "number" && rawStatus >= 400 && rawStatus < 500 ? rawStatus : 500;
  res.status(status).json({
    error: errorUserMessage(record),
    errorId: record.errorId,
  });
};
app.use(centralErrorHandler);

export default app;
