import { beforeEach, describe, expect, it, vi } from "vitest";
import { ModerationConfigSchema } from "../../moderation/config";

const ALERTS = "888000000000000001";
const CHAT = "888000000000000002";
const config = ModerationConfigSchema.parse({ chatHeat: { enabled: true, channelId: ALERTS } });
vi.mock("../config-cache", () => ({ getConfigCached: vi.fn(async () => config) }));
import { __chatHeat, handleChatHeat, handleChatHeatButton, judgeHeat, messagePoints } from "../chat-heat";

const send = vi.fn(async (_: unknown) => ({}));
const guild = { id: "g", channels: { cache: new Map([[ALERTS, { isTextBased: () => true, send }]]) } };
const message = (author: string, content: string, reply = true) => ({
  guild, guildId: "g", author: { id: author, bot: false }, webhookId: null, content, channelId: CHAT, channel: { parentId: null, rateLimitPerUser: 5 },
  url: `https://discord.com/channels/1/${CHAT}/3`, reference: reply ? { messageId: "1" } : null, mentions: { users: new Map() as never as { some: () => boolean } },
});
const judge = (heat: number) => vi.fn(async () => ({ heat, summary: "Se ceartă pe un joc.", people: ["1", "2"], ai: true }));
const fight = async (deps: object, people = ["1", "2"]) => {
  const out: boolean[] = [];
  for (let i = 0; i < 6; i += 1) {
    const item = message(people[i % people.length]!, "ești un idiot prost");
    item.mentions.users.some = () => false;
    out.push(await handleChatHeat(item as never, deps));
  }
  return out.filter(Boolean).length;
};

beforeEach(() => { __chatHeat().clear(); send.mockClear(); config.chatHeat.ignoredChannelIds = []; });

describe("termometrul chatului", () => {
  it("anunță o singură dată când doi oameni se ceartă", async () => {
    const check = judge(82);
    expect(await fight({ judge: check, now: 1_000 })).toBe(1);
    expect(check).toHaveBeenCalledTimes(1);
    const sent = send.mock.calls[0]![0] as { embeds: Array<{ toJSON(): { description: string } }>; components: Array<{ toJSON(): { components: Array<{ custom_id?: string }> } }> };
    expect(sent.embeds[0]!.toJSON().description).toContain("82°");
    expect(sent.components[0]!.toJSON().components.map((item) => item.custom_id)).toEqual([undefined, `heat_slow_${CHAT}_5`, "heat_ok"]);
  });

  it("tace la glume, la un singur om nervos și pe canalele ignorate", async () => {
    expect(await fight({ judge: judge(20), now: 1_000 })).toBe(0);
    __chatHeat().clear();
    expect(await fight({ judge: judge(99), now: 1_000 }, ["1"])).toBe(0);
    config.chatHeat.ignoredChannelIds = [CHAT];
    expect(await fight({ judge: judge(99), now: 1_000 })).toBe(0);
    expect(send).not.toHaveBeenCalled();
  });

  it("fără AI anunță doar când e clar mult", async () => {
    expect(await fight({ judge: vi.fn(async () => "unavailable" as const), now: 1_000 })).toBe(0);
    expect(messagePoints("salut, ce faceți?", true)).toBe(0);
    expect(messagePoints("DE CE FACI ASTA MEREU", false)).toBe(2);
    expect(messagePoints("mulțumesc, ai fost futurist", true)).toBe(0);
  });

  it("AI-ul nu primește ID-uri, iar răspunsul se întoarce la oamenii potriviți", async () => {
    const create = vi.fn(async (_: { messages: Array<{ content: string }> }) => ({ choices: [{ message: { content: '{"heat":70,"summary":"x","people":["P2","P9"]}' } }] }));
    const items = ["111111", "222222"].map((authorId) => ({ authorId, content: "<@111111> taci", at: 0, directed: true, points: 2 }));
    expect(await judgeHeat(items, { chat: { completions: { create } } } as never)).toMatchObject({ heat: 70, people: ["222222"] });
    expect(create.mock.calls[0]![0].messages[1]!.content).not.toContain("111111");
  });

  it("slowmode-ul îl pornește doar staff-ul și nu coboară unul mai mare", async () => {
    const setRateLimitPerUser = vi.fn(async () => undefined);
    const make = (staff: boolean) => ({
      customId: `heat_slow_${CHAT}_60`, guildId: "g", guild: { channels: { cache: new Map([[CHAT, { setRateLimitPerUser }]]) } }, user: { id: "9" }, member: null,
      memberPermissions: { has: () => staff }, message: { embeds: [{ title: "x" }], components: [{ components: [{ url: "https://discord.com/x" }] }] },
      reply: vi.fn(), deferUpdate: vi.fn(), editReply: vi.fn(async (_: unknown) => undefined), followUp: vi.fn(),
    });
    await handleChatHeatButton(make(false) as never);
    expect(setRateLimitPerUser).not.toHaveBeenCalled();
    const staff = make(true);
    await handleChatHeatButton(staff as never);
    expect(setRateLimitPerUser).toHaveBeenCalledWith(60, expect.any(String));
    expect(JSON.stringify(staff.editReply.mock.calls[0])).toContain(`heat_unslow_${CHAT}_60`);
  });
});
