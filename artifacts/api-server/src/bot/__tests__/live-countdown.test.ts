import { describe, expect, it } from "vitest";
import {
  liveCountdownMessage,
  parseLiveCountdownTarget,
} from "../live-countdown";

describe("live countdown", () => {
  it("converts Bucharest time to a Discord timestamp and relative countdown", () => {
    const now = Date.parse("2026-01-01T00:00:00.000Z");
    const target = parseLiveCountdownTarget("2026-06-15", "21:30", now);

    expect(target).toBe(Date.parse("2026-06-15T18:30:00.000Z"));
    expect(liveCountdownMessage(target!)).toContain(
      `<t:${Math.floor(target! / 1000)}:R>`,
    );
  });

  it("rejects invalid formats, impossible dates, past dates, and distant dates", () => {
    const now = Date.parse("2026-06-15T00:00:00.000Z");
    expect(parseLiveCountdownTarget("15-06-2026", "21:30", now)).toBeNull();
    expect(parseLiveCountdownTarget("2026-02-30", "21:30", now)).toBeNull();
    expect(parseLiveCountdownTarget("2026-06-14", "21:30", now)).toBeNull();
    expect(parseLiveCountdownTarget("2027-07-01", "21:30", now)).toBeNull();
    expect(parseLiveCountdownTarget("2026-06-16", "25:00", now)).toBeNull();
  });

  it("rejects a local time that does not exist during the spring DST change", () => {
    const now = Date.parse("2026-01-01T00:00:00.000Z");
    expect(parseLiveCountdownTarget("2026-03-29", "03:30", now)).toBeNull();
  });
});
