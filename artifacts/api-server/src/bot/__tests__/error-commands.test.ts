import { afterEach, describe, expect, it, vi } from "vitest";
import type { ButtonInteraction, ChatInputCommandInteraction } from "discord.js";
import { botErrorManager } from "../error-manager";
import { errorCommands, handleErrorCommand, handleErrorManagerButton } from "../error-commands";

function commandInteraction(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    commandName: "errors",
    guildId: "111111111111111111",
    user: { id: "222222222222222222" },
    memberPermissions: { has: vi.fn(() => true) },
    options: {
      getSubcommand: vi.fn(() => "clear"),
      getBoolean: vi.fn(() => false),
      getInteger: vi.fn(() => null),
      getString: vi.fn(() => null),
    },
    reply: vi.fn(async () => undefined),
    deferReply: vi.fn(async () => undefined),
    editReply: vi.fn(async () => undefined),
    ...overrides,
  } as unknown as ChatInputCommandInteraction;
}

function buttonInteraction(customId: string, overrides: Partial<Record<string, unknown>> = {}) {
  return {
    customId,
    guildId: "111111111111111111",
    user: { id: "222222222222222222" },
    memberPermissions: { has: vi.fn(() => true) },
    reply: vi.fn(async () => undefined),
    update: vi.fn(async () => undefined),
    ...overrides,
  } as unknown as ButtonInteraction;
}

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.ERROR_OWNER_IDS;
});

describe("/errors permission and confirmation flow", () => {
  it("registers the requested administrative subcommands", () => {
    const command = errorCommands[0] as { name: string; options: Array<{ name: string }> };
    expect(command.name).toBe("errors");
    expect(command.options.map((option) => option.name)).toEqual(["latest", "view", "stats", "acknowledge", "clear"]);
  });

  it("rejects users who are neither admins nor configured owners", async () => {
    const interaction = commandInteraction({
      memberPermissions: { has: vi.fn(() => false) },
    });

    await handleErrorCommand(interaction);

    expect(interaction.reply).toHaveBeenCalledWith(expect.objectContaining({
      content: expect.stringContaining("Doar administratorii"),
    }));
    expect(interaction.deferReply).not.toHaveBeenCalled();
  });

  it("requires an explicit button confirmation before clearing the server log", async () => {
    const clearSpy = vi.spyOn(botErrorManager, "clear");
    const interaction = commandInteraction();

    await handleErrorCommand(interaction);
    const payload = vi.mocked(interaction.reply).mock.calls[0]?.[0] as unknown as {
      content: string;
      components: Array<{ toJSON: () => { components: Array<{ custom_id: string; label: string }> } }>;
    };
    const buttons = payload.components[0]?.toJSON().components ?? [];

    expect(payload.content).toContain("elimina definitiv");
    expect(buttons.map((button) => button.label)).toEqual(["Confirmă ștergerea", "Anulează"]);
    expect(clearSpy).not.toHaveBeenCalled();
  });

  it("reserves cross-server clearing for configured owners", async () => {
    const interaction = commandInteraction({
      options: {
        getSubcommand: vi.fn(() => "clear"),
        getBoolean: vi.fn(() => true),
        getInteger: vi.fn(() => null),
        getString: vi.fn(() => null),
      },
    });

    await handleErrorCommand(interaction);

    expect(interaction.reply).toHaveBeenCalledWith(expect.objectContaining({
      content: expect.stringContaining("Doar un owner configurat"),
    }));
  });

  it("does not allow another user to confirm a clear request", async () => {
    const clearSpy = vi.spyOn(botErrorManager, "clear");
    const interaction = buttonInteraction("errors:clear:confirm:222222222222222222:111111111111111111:guild:9999999999999", {
      user: { id: "333333333333333333" },
    });

    await handleErrorManagerButton(interaction);

    expect(interaction.reply).toHaveBeenCalledWith(expect.objectContaining({
      content: expect.stringContaining("persoana care a cerut"),
    }));
    expect(clearSpy).not.toHaveBeenCalled();
  });

  it("clears the requested guild only after an authorized, unexpired confirmation", async () => {
    const clearSpy = vi.spyOn(botErrorManager, "clear").mockResolvedValue(3);
    const expiresAt = Date.now() + 60_000;
    const interaction = buttonInteraction(`errors:clear:confirm:222222222222222222:111111111111111111:guild:${expiresAt}`);

    await handleErrorManagerButton(interaction);

    expect(clearSpy).toHaveBeenCalledWith("111111111111111111");
    expect(interaction.update).toHaveBeenCalledWith(expect.objectContaining({
      content: expect.stringContaining("3"),
      components: [],
    }));
  });

  it("rejects an expired confirmation without clearing", async () => {
    const clearSpy = vi.spyOn(botErrorManager, "clear");
    const interaction = buttonInteraction("errors:clear:confirm:222222222222222222:111111111111111111:guild:1");

    await handleErrorManagerButton(interaction);

    expect(interaction.update).toHaveBeenCalledWith(expect.objectContaining({
      content: expect.stringContaining("a expirat"),
    }));
    expect(clearSpy).not.toHaveBeenCalled();
  });
});
