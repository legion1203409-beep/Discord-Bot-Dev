import { describe, expect, it, vi } from "vitest";
import { MessageFlags } from "discord.js";
import {
  handleWebsiteProfileCommand,
  MEMBER_PROFILE_URL,
  websiteProfileCommand,
} from "../website-profile-command";

describe("website profile command", () => {
  it("registers /profil as the website profile link", () => {
    expect(websiteProfileCommand.toJSON()).toMatchObject({
      name: "profil",
      description: "Deschide profilul tău de membru pe site.",
    });
  });

  it("privately replies with a button linking to the member profile", async () => {
    const reply = vi.fn();

    await handleWebsiteProfileCommand({ reply } as never);

    expect(reply).toHaveBeenCalledOnce();
    const [payload] = reply.mock.calls[0]!;
    expect(payload).toMatchObject({
      content: "Profilul tău de membru este disponibil pe site:",
      flags: MessageFlags.Ephemeral,
    });
    expect(payload.components[0].components[0].toJSON()).toMatchObject({
      label: "Deschide profilul pe site",
      url: MEMBER_PROFILE_URL,
    });
  });
});
