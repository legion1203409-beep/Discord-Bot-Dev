import { describe, expect, it } from "vitest";
import { importSummary, inviteStatusLabel, promoConfigChanged, readsMessagesProblem, validSinceDate, DEFAULT_PROMO_CONFIG, type PromoImportProgress } from "./promo-model";

const progress = (patch: Partial<PromoImportProgress>): PromoImportProgress => ({
  state: "idle", startedAt: null, finishedAt: null, channelId: null, channelsDone: 0, channelsTotal: 0,
  scanned: 0, saved: 0, skipped: 0, removed: 0, stoppedBy: null, error: null, ...patch,
});

describe("promo panel model", () => {
  it("spune starea invitației", () => {
    expect(inviteStatusLabel("valid").tone).toBe("ok");
    expect(inviteStatusLabel("invalid").tone).toBe("bad");
    expect(inviteStatusLabel("blocked").tone).toBe("bad");
    expect(inviteStatusLabel("unknown").tone).toBe("warn");
  });

  it("explică de ce nu se citește textul", () => {
    expect(readsMessagesProblem("disabled")).toContain("ORACLE_MESSAGE_CONTENT_ENABLED");
    expect(readsMessagesProblem("portal_toggle_missing")).toContain("Developer Portal");
    expect(readsMessagesProblem("altceva")).toContain("nu poate citi");
  });

  it("scrie progresul importului", () => {
    expect(importSummary(progress({}))).toBe("");
    expect(importSummary(progress({ state: "running", channelsTotal: 2, channelsDone: 1, scanned: 1500, saved: 3 }))).toContain("Canalul 2 din 2");
    expect(importSummary(progress({ state: "running", channelsTotal: 1, scanned: 10, saved: 1 }))).toMatch(/…$/);
    const done = importSummary(progress({ state: "done", scanned: 25000, saved: 40, removed: 2, stoppedBy: "limit" }));
    expect(done).toContain("Gata");
    expect(done).toContain("2 postări șterse");
    expect(done).toContain("limita de mesaje");
    expect(importSummary(progress({ state: "error", error: "Botul nu poate citi canalul." }))).toBe("Botul nu poate citi canalul.");
  });

  it("validează data de început", () => {
    const now = Date.parse("2026-12-06T12:00:00Z");
    expect(validSinceDate("2026-01-15", now)).toBe(true);
    expect(validSinceDate("2026-12-06", now)).toBe(true);
    expect(validSinceDate("2027-01-01", now)).toBe(false);
    expect(validSinceDate("2026-02-31", now)).toBe(false);
    expect(validSinceDate("15.01.2026", now)).toBe(false);
    expect(validSinceDate("", now)).toBe(false);
  });

  it("vede dacă setările s-au schimbat", () => {
    expect(promoConfigChanged(DEFAULT_PROMO_CONFIG, { ...DEFAULT_PROMO_CONFIG })).toBe(false);
    expect(promoConfigChanged(DEFAULT_PROMO_CONFIG, { ...DEFAULT_PROMO_CONFIG, enabled: true })).toBe(true);
    expect(promoConfigChanged(DEFAULT_PROMO_CONFIG, { ...DEFAULT_PROMO_CONFIG, channelIds: ["12345"] })).toBe(true);
  });
});

import { purgeSummary } from "./promo-model";
describe("curățenia invitațiilor moarte", () => {
  it("spune ce s-a întâmplat", () => {
    expect(purgeSummary({ state: "running", checked: 3, total: 10, removed: 0, cannotDelete: 0, finishedAt: null })).toContain("3 din 10");
    expect(purgeSummary({ state: "done", checked: 10, total: 10, removed: 2, cannotDelete: 1, finishedAt: "x" })).toContain("2 mesaje");
    expect(purgeSummary({ state: "done", checked: 10, total: 10, removed: 2, cannotDelete: 1, finishedAt: "x" })).toContain("Manage Messages");
    expect(purgeSummary({ state: "done", checked: 4, total: 4, removed: 0, cannotDelete: 0, finishedAt: "x" })).toContain("nicio invitație moartă");
    expect(purgeSummary({ state: "running", phase: "history", scanned: 120, checked: 0, total: 0, removed: 4, cannotDelete: 0, finishedAt: null })).toContain("120 citite, 4 șterse");
  });
});
