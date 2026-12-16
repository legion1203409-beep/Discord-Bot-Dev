import pino from "pino";
import { recordLog } from "./error-journal";

const isProduction = process.env.NODE_ENV === "production";

export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  hooks: {
    // Avertismentele și erorile intră și în jurnalul de pe pagina „Starea botului”.
    logMethod(args, method, level) {
      recordLog(level, args);
      return method.apply(this, args);
    },
  },
  redact: [
    "req.headers.authorization",
    "req.headers.cookie",
    "res.headers['set-cookie']",
  ],
  ...(isProduction
    ? {}
    : {
        transport: {
          target: "pino-pretty",
          options: { colorize: true },
        },
      }),
});
