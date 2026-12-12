import { describe, expect, it } from "vitest";

const { newBoostsFrom } = await import("../daily-stats");

describe("boost-urile noi din totalul serverului", () => {
  it("numără fiecare boost, inclusiv al doilea de la același membru", () => {
    expect(newBoostsFrom(12, 13)).toBe(1);
    expect(newBoostsFrom(12, 14)).toBe(2);
  });

  it("nu numără boost-urile retrase sau valorile lipsă", () => {
    expect(newBoostsFrom(14, 12)).toBe(0);
    expect(newBoostsFrom(null, 5)).toBe(0);
    expect(newBoostsFrom(5, undefined)).toBe(0);
  });
});
