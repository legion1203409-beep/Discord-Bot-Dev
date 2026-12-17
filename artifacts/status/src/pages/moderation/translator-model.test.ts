import { describe, expect, it, vi } from "vitest";
import { requestManualTranslation } from "./translator-model";

describe("manual translator page request", () => {
  it("returns the API translation for the page to display", async () => {
    const request = vi.fn().mockResolvedValue({
      data: { translatedText: "Bună ziua." },
    });

    await expect(
      requestManualTranslation(request, "guild-1", "Hello.", "Romanian"),
    ).resolves.toEqual({ translatedText: "Bună ziua.", errorMessage: null });

    expect(request).toHaveBeenCalledWith("/guilds/guild-1/translate", {
      method: "POST",
      body: JSON.stringify({ text: "Hello.", targetLanguage: "Romanian" }),
    });
  });

  it("returns API errors for the page to display", async () => {
    const request = vi.fn().mockRejectedValue(new Error("Serviciul de traducere este indisponibil."));

    await expect(
      requestManualTranslation(request, "guild-1", "Hello.", "Romanian"),
    ).resolves.toEqual({
      translatedText: null,
      errorMessage: "Serviciul de traducere este indisponibil.",
    });
  });

  it("uses a readable message for non-Error failures", async () => {
    const request = vi.fn().mockRejectedValue("unexpected failure");

    await expect(
      requestManualTranslation(request, "guild-1", "Hello.", "Romanian"),
    ).resolves.toEqual({
      translatedText: null,
      errorMessage: "Traducerea nu a reușit. Încearcă din nou.",
    });
  });
});
