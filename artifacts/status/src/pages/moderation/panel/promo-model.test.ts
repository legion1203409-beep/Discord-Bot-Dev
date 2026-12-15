import { describe, expect, it } from "vitest";
import {
  DEFAULT_PROMO_CONFIG,
  importSummary,
  inviteStatusLabel,
  purgeSummary,
  promoConfigBody,
  promoConfigChanged,
  readsMessagesProblem,
  validSinceDate,
  type PromoImportProgress,
} from "./promo-model";

const progress = (patch: Partial<PromoImportProgress>): PromoImportProgress => ({
  state: "idle",
  startedAt: null,
  finishedAt: null,
  channelId: null,
  channelsDone: 0,
  channelsTotal: 0,
  scanned: 0,
  saved: 0,
  skipped: 0,
  removed: 0,
  stoppedBy: null,
  error: null,
  ...patch,
});

describe("promo panel model", () => {
  it("labels invite statuses", () => {
    expect(inviteStatusLabel("valid").tone).toBe("ok");
    expect(inviteStatusLabel("invalid").tone).toBe("bad");
    expect(inviteStatusLabel("blocked").tone).toBe("bad");
    expect(inviteStatusLabel("unknown").tone).toBe("warn");
  });

  it("explains missing message content access", () => {
    expect(readsMessagesProblem("disabled")).toContain("ORACLE_MESSAGE_CONTENT_ENABLED");
    expect(readsMessagesProblem("portal_toggle_missing")).toContain("Developer Portal");
    expect(readsMessagesProblem("other")).toContain("nu poate citi");
  });

  it("summarizes import progress", () => {
    expect(importSummary(progress({}))).toBe("");
    expect(importSummary(progress({ state: "running", channelsTotal: 2, channelsDone: 1, scanned: 1500, saved: 3 }))).toContain("Canalul 2 din 2");
    expect(importSummary(progress({ state: "running", channelsTotal: 1, scanned: 10, saved: 1 }))).toMatch(/…$/);
    const done = importSummary(progress({ state: "done", scanned: 25000, saved: 40, removed: 2, stoppedBy: "limit" }));
    expect(done).toContain("Gata");
    expect(done).toContain("2 postări șterse");
    expect(done).toContain("limita de mesaje");
    expect(importSummary(progress({ state: "error", error: "Botul nu poate citi canalul." }))).toBe("Botul nu poate citi canalul.");
  });

  it("validates a real date that is not in the future", () => {
    const now = Date.parse("2026-12-06T12:00:00Z");
    expect(validSinceDate("2026-01-15", now)).toBe(true);
    expect(validSinceDate("2026-12-06", now)).toBe(true);
    expect(validSinceDate("2027-01-01", now)).toBe(false);
    expect(validSinceDate("2026-02-31", now)).toBe(false);
    expect(validSinceDate("15.01.2026", now)).toBe(false);
    expect(validSinceDate("", now)).toBe(false);
  });

  it("detects unsaved setting changes", () => {
    expect(promoConfigChanged(DEFAULT_PROMO_CONFIG, { ...DEFAULT_PROMO_CONFIG })).toBe(false);
    expect(promoConfigChanged(DEFAULT_PROMO_CONFIG, { ...DEFAULT_PROMO_CONFIG, enabled: true })).toBe(true);
    expect(promoConfigChanged(DEFAULT_PROMO_CONFIG, { ...DEFAULT_PROMO_CONFIG, channelIds: ["12345"] })).toBe(true);
  });

  it("keeps manually selected sweep channels out of the strict promo settings request", () => {
    const body = promoConfigBody({ ...DEFAULT_PROMO_CONFIG, sweepChannelIds: ["12345"] });
    expect(body).toEqual({
      enabled: false,
      channelIds: [],
      requireInvite: true,
      replyWithSiteLink: true,
    });
    expect(body).not.toHaveProperty("sweepChannelIds");
  });

  it("reports deletions only after confirmation and keeps listing history", () => {
    expect(purgeSummary({
      state: "running", phase: "history", scanned: 120, checked: 0, total: 0, hidden: 0, removed: 0, cannotDelete: 0, failed: 0, currentChannelId: null, lastError: null, finishedAt: null,
    })).toContain("120 mesaje");
    expect(purgeSummary({
      state: "running", phase: "listings", scanned: 120, checked: 3, total: 10, hidden: 0, removed: 0, cannotDelete: 0, failed: 0, currentChannelId: null, lastError: null, finishedAt: null,
    })).toContain("3 din 10");
    expect(purgeSummary({
      state: "done", phase: "done", scanned: 120, checked: 10, total: 10, hidden: 2, removed: 2, cannotDelete: 0, failed: 0, currentChannelId: null, lastError: null, finishedAt: "x",
    })).toContain("istoricul a fost păstrat");
    expect(purgeSummary({
      state: "done", phase: "done", scanned: 0, checked: 0, total: 0, hidden: 0, removed: 0, cannotDelete: 0, failed: 0, currentChannelId: null, lastError: null, finishedAt: "x",
    })).toContain("Nu am găsit");
    expect(purgeSummary({
      state: "error", phase: "done", scanned: 0, checked: 0, total: 0, hidden: 0, removed: 0, cannotDelete: 0, failed: 1, currentChannelId: null, lastError: "Discord nu a răspuns.", finishedAt: "x",
    })).toContain("Verificarea s-a oprit");
  });
});
