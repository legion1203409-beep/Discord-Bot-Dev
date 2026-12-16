import { describe, expect, it } from "vitest";
import { filterEntries, formatDuration, overallTone, timeAgo, type BotHealth, type HealthEntry } from "./bot-health-model";

const entry = (level: HealthEntry["level"], id: string): HealthEntry => ({
  id, level, message: id, detail: null, errorName: null, stack: null, guildId: null, count: 1,
  firstAt: "2026-12-15T20:00:00.000Z", lastAt: "2026-12-15T20:00:00.000Z",
});

const health = (patch: Partial<BotHealth> = {}): BotHealth => ({
  now: "2026-12-15T21:00:00.000Z",
  bot: { online: true, tag: "Oracol#0001", readyAt: null, pingMs: 40, guilds: 3 },
  process: { startedAt: "2026-12-15T20:00:00.000Z", uptimeSeconds: 3600, memoryMb: 200, node: "v22" },
  db: { ok: true, ms: 3 },
  oracle: { mode: "full" },
  counts: { lastHour: { warn: 0, error: 0, fatal: 0 }, lastDay: { warn: 0, error: 0, fatal: 0 } },
  entries: [],
  ...patch,
});

describe("starea botului", () => {
  it("scrie durata scurt, pe românește", () => {
    expect(formatDuration(45)).toBe("45 s");
    expect(formatDuration(8_100)).toBe("2 h 15 min");
    expect(formatDuration(3 * 86_400 + 4 * 3_600 + 59)).toBe("3 z 4 h");
    expect(formatDuration(86_400)).toBe("1 z");
  });

  it("spune de cât timp a fost", () => {
    const now = "2026-12-15T21:00:00.000Z";
    expect(timeAgo("2026-12-15T20:59:50.000Z", now)).toBe("chiar acum");
    expect(timeAgo("2026-12-15T20:55:00.000Z", now)).toBe("acum 5 min");
    expect(timeAgo("2026-12-15T18:30:00.000Z", now)).toBe("acum 2 h");
  });

  it("filtrează erorile și avertismentele", () => {
    const list = [entry("warn", "a"), entry("error", "b"), entry("fatal", "c")];
    expect(filterEntries(list, "errors").map((e) => e.id)).toEqual(["b", "c"]);
    expect(filterEntries(list, "warnings").map((e) => e.id)).toEqual(["a"]);
    expect(filterEntries(list, "all")).toHaveLength(3);
  });

  it("alege tonul general", () => {
    expect(overallTone(health())).toBe("good");
    expect(overallTone(health({ bot: { online: false, tag: null, readyAt: null, pingMs: null, guilds: null } }))).toBe("bad");
    expect(overallTone(health({ counts: { lastHour: { warn: 0, error: 2, fatal: 0 }, lastDay: { warn: 0, error: 2, fatal: 0 } } }))).toBe("warn");
  });
});
