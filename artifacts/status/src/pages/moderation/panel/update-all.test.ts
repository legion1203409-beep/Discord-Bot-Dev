import { expect, it } from "vitest";
import { updateSummary } from "./update-all";

it("spune la final câte mesaje s-au actualizat", () => {
  expect(updateSummary(1, 0)).toContain("mesajul e actualizat");
  expect(updateSummary(5, 0)).toContain("toate");
  expect(updateSummary(5, 2)).toContain("3 din 5");
  expect(updateSummary(2, 2)).toContain("Nu s-a actualizat nimic");
});
