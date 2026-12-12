import { describe, expect, it } from "vitest";
import { hasMorePromo, memberLabel, onlineLabel, postedLabel, promoPath, serverHue, serverInitial } from "./promo-model";

describe("promo-model", () => {
  it("scrie numărul de membri sau nimic", () => {
    expect(memberLabel(null)).toBeNull();
    expect(memberLabel(1)).toBe("1 membru");
    expect(memberLabel(12)).toBe("12 membri");
    expect(memberLabel(0)).toBe("0 membri");
    expect(onlineLabel(null)).toBeNull();
    expect(onlineLabel(5)).toMatch(/^5 online$/);
  });

  it("alege inițiala serverului", () => {
    expect(serverInitial("  regatul")).toBe("R");
    expect(serverInitial("🔥 Șoimii")).toBe("Ș");
    expect(serverInitial("123 game")).toBe("1");
    expect(serverInitial("   ")).toBe("?");
    expect(serverInitial("🔥🔥")).toBe("?");
  });

  it("scrie cât de demult a fost postat", () => {
    const now = Date.parse("2026-12-06T12:00:00Z");
    expect(postedLabel("2026-12-06T11:59:40Z", now)).toBe("chiar acum");
    expect(postedLabel("2026-12-06T11:00:00Z", now)).toMatch(/oră|ora/);
    expect(postedLabel("2026-12-03T12:00:00Z", now)).toMatch(/3 zile/);
    expect(postedLabel("2025-11-01T12:00:00Z", now)).toMatch(/an/);
    expect(postedLabel("nu-e-data", now)).toBe("");
    // în viitor (ceasuri diferite) nu iese „peste X”
    expect(postedLabel("2026-12-07T12:00:00Z", now)).toBe("chiar acum");
  });

  it("face linkul și știe dacă mai sunt pagini", () => {
    expect(promoPath(42)).toBe("/promovare/42");
    expect(hasMorePromo(12, 30)).toBe(true);
    expect(hasMorePromo(30, 30)).toBe(false);
  });
});

describe("serverHue", () => {
  it("dă aceeași nuanță pentru același nume și rămâne în paleta caldă", () => {
    expect(serverHue("Taverna")).toBe(serverHue("Taverna"));
    for (const name of ["a", "Cetatea Codului", "Grădina Anime", ""]) {
      expect([8, 18, 28, 38, 345, 330, 280, 265]).toContain(serverHue(name));
    }
  });
});
