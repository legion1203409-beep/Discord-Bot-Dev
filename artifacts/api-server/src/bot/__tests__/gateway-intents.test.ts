import { describe, expect, it } from "vitest";
import { GatewayIntentBits } from "discord.js";
import { buildBotGatewayIntents } from "../gateway-intents";

describe("Discord gateway intents", () => {
  it("requests only GuildMembers for join and leave logs", () => {
    const result = buildBotGatewayIntents({
      privilegedGatewayEnabled: false,
      guildMembersEnabled: true,
      messageContentEnabled: false,
      previouslyFellBack: false,
    });

    expect(result.requestsPrivilegedIntents).toBe(true);
    expect(result.intents).toContain(GatewayIntentBits.GuildMembers);
    expect(result.intents).not.toContain(GatewayIntentBits.GuildPresences);
    expect(result.intents).not.toContain(GatewayIntentBits.MessageContent);
  });

  it("keeps privileged intents off by default", () => {
    const result = buildBotGatewayIntents({
      privilegedGatewayEnabled: false,
      guildMembersEnabled: false,
      messageContentEnabled: false,
      previouslyFellBack: false,
    });

    expect(result.requestsPrivilegedIntents).toBe(false);
    expect(result.intents).not.toContain(GatewayIntentBits.GuildMembers);
    expect(result.intents).not.toContain(GatewayIntentBits.GuildPresences);
    expect(result.intents).not.toContain(GatewayIntentBits.MessageContent);
  });

  it("preserves the existing all-privileged-intents option", () => {
    const result = buildBotGatewayIntents({
      privilegedGatewayEnabled: true,
      guildMembersEnabled: false,
      messageContentEnabled: true,
      previouslyFellBack: false,
    });

    expect(result.intents).toContain(GatewayIntentBits.GuildMembers);
    expect(result.intents).toContain(GatewayIntentBits.GuildPresences);
    expect(result.intents).toContain(GatewayIntentBits.MessageContent);
  });

  it("stops requesting privileged intents after a rejected-intent fallback", () => {
    const result = buildBotGatewayIntents({
      privilegedGatewayEnabled: true,
      guildMembersEnabled: true,
      messageContentEnabled: true,
      previouslyFellBack: true,
    });

    expect(result.requestsPrivilegedIntents).toBe(false);
    expect(result.intents).not.toContain(GatewayIntentBits.GuildMembers);
    expect(result.intents).not.toContain(GatewayIntentBits.GuildPresences);
    expect(result.intents).not.toContain(GatewayIntentBits.MessageContent);
  });
});
