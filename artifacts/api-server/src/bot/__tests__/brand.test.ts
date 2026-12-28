import { describe, expect, it } from "vitest";
import { BRAND_HEX, brandColor } from "../brand";

describe("culorile regatului", () => {
  it("culoarea standard veche devine roșul nou, iar una aleasă de om rămâne", () => {
    expect(brandColor("#E2B467")).toBe(BRAND_HEX);
    expect(brandColor("#123456")).toBe("#123456");
  });
});
