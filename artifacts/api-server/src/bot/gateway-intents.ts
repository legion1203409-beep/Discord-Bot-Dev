import { GatewayIntentBits } from "discord.js";

export type BotGatewayIntentOptions = {
  privilegedGatewayEnabled: boolean;
  guildMembersEnabled: boolean;
  messageContentEnabled: boolean;
  previouslyFellBack: boolean;
};

export function buildBotGatewayIntents(options: BotGatewayIntentOptions): {
  intents: GatewayIntentBits[];
  requestsPrivilegedIntents: boolean;
} {
  const intents = [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.AutoModerationExecution,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildInvites,
    GatewayIntentBits.GuildModeration,
    GatewayIntentBits.GuildExpressions,
  ];

  const requestsPrivilegedIntents = !options.previouslyFellBack && (
    options.privilegedGatewayEnabled || options.guildMembersEnabled || options.messageContentEnabled
  );

  if (requestsPrivilegedIntents) {
    if (options.privilegedGatewayEnabled) {
      intents.push(GatewayIntentBits.GuildPresences, GatewayIntentBits.GuildMembers);
    } else if (options.guildMembersEnabled) {
      // Join/leave events only need Server Members; do not request Presence too.
      intents.push(GatewayIntentBits.GuildMembers);
    }
    if (options.messageContentEnabled) intents.push(GatewayIntentBits.MessageContent);
  }

  return { intents, requestsPrivilegedIntents };
}
