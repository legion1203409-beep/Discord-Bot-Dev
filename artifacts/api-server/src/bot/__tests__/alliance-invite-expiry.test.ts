import { describe, expect, it } from "vitest";
import { removeInviteFromText } from "../alliance-invite-expiry";

describe("redactează invitația expirată din anunțul de parteneriat", () => {
  it("înlocuiește linkurile markdown și simple, păstrând restul anunțului", () => {
    const result = removeInviteFromText(
      "Descoperă serverul: [Intră aici](https://discord.gg/partener123) · discord.gg/partener123 · instagram.com/server",
      "https://discord.gg/partener123",
      "partener123",
    );

    expect(result).toBe("Descoperă serverul: Intră aici (invitație expirată) · invitație expirată · instagram.com/server");
  });

  it("nu schimbă invitațiile altor servere din același anunț", () => {
    const result = removeInviteFromText(
      "Prima: https://discord.gg/partener123; alta: https://discord.gg/altserver",
      "https://discord.gg/partener123",
      "partener123",
    );

    expect(result).toContain("invitație expirată");
    expect(result).toContain("https://discord.gg/altserver");
  });
});
