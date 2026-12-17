import { ChannelType, PermissionFlagsBits } from "discord.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_DAILY_XP_CONFIG, type DailyXpConfig } from "../daily-xp-core";

const store = vi.hoisted(() => ({ configs: new Map<string, unknown>() }));
const claimMock = vi.hoisted(() => vi.fn());
vi.mock("../daily-xp", () => ({
  loadDailyXpConfig: vi.fn(async (guildId: string) => ({ ...(store.configs.get(guildId) as DailyXpConfig) })),
  saveDailyXpConfig: vi.fn(async (guildId: string, value: DailyXpConfig) => { store.configs.set(guildId, { ...value }); return { ...value }; }),
  claimDailyXp: claimMock,
  getDailyXpStatus: vi.fn(),
  topDailyStreaks: vi.fn(async () => []),
}));
const rankConfig = vi.hoisted(() => ({ notificationChannelId: "" }));
vi.mock("../activity-ranks", () => ({ getActivityRankConfig: vi.fn(async () => ({ ...rankConfig })) }));
vi.mock("../../lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));

const { announceStreak, checkDailyXpChannel, handleDailyXpButton, publishDailyXpPanel } = await import("../daily-xp-panel");

const GUILD = "100000000000000001";
const CHANNEL = "200000000000000002";
const BOT = "300000000000000003";
const LEVEL = "500000000000000005";

function setup(opts: { channelType?: ChannelType; missing?: bigint[]; noChannel?: boolean } = {}) {
  const messages = new Map<string, { id: string; author: { id: string }; edit: ReturnType<typeof vi.fn> }>();
  let next = 900;
  const send = vi.fn(async (_payload: unknown) => {
    await new Promise((r) => setTimeout(r, 5));
    const id = String(next++).padStart(18, "5");
    const message = { id, author: { id: BOT }, edit: vi.fn(async () => message) };
    messages.set(id, message);
    return message;
  });
  const channel = {
    id: CHANNEL, name: "daily", guildId: GUILD, type: opts.channelType ?? ChannelType.GuildText,
    permissionsFor: () => ({ has: (flag: bigint) => !(opts.missing ?? []).includes(flag) }),
    messages: { fetch: vi.fn(async (id: string) => { const m = messages.get(id); if (!m) throw new Error("Unknown Message"); return m; }) },
    send,
  };
  const guild = {
    members: { me: { id: BOT }, fetchMe: vi.fn() },
    channels: { fetch: vi.fn(async (id: string) => (opts.noChannel ? null : id === CHANNEL ? channel : id === LEVEL ? { ...channel, id: LEVEL, name: "nivel-nou" } : null)) },
  };
  const client = { isReady: () => true, user: { id: BOT }, guilds: { fetch: vi.fn(async () => guild) } };
  return { client: client as never, channel, messages, send };
}

const enabled: DailyXpConfig = { ...DEFAULT_DAILY_XP_CONFIG, enabled: true, channelId: CHANNEL };

beforeEach(() => {
  store.configs.clear();
  store.configs.set(GUILD, { ...enabled });
  claimMock.mockReset();
  rankConfig.notificationChannelId = "";
});

describe("validarea canalului Daily XP", () => {
  it("refuză un canal care nu există", async () => {
    const { client } = setup({ noChannel: true });
    expect(await checkDailyXpChannel(client, GUILD, CHANNEL)).toMatchObject({ ok: false, code: "channel_missing" });
  });

  it("refuză un canal care nu e de text", async () => {
    const { client } = setup({ channelType: ChannelType.GuildVoice });
    expect(await checkDailyXpChannel(client, GUILD, CHANNEL)).toMatchObject({ ok: false, code: "not_text" });
  });

  it("spune exact ce permisiuni îi lipsesc botului", async () => {
    const { client } = setup({ missing: [PermissionFlagsBits.SendMessages, PermissionFlagsBits.AttachFiles] });
    const check = await checkDailyXpChannel(client, GUILD, CHANNEL);
    expect(check).toMatchObject({ ok: false, code: "permissions" });
    expect(!check.ok && check.error).toContain("Send Messages, Attach Files");
  });

  it("nu publică și nu alege alt canal când canalul e invalid", async () => {
    const { client, send } = setup({ missing: [PermissionFlagsBits.ViewChannel] });
    const result = await publishDailyXpPanel(client, GUILD);
    expect(result.ok).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });
});

describe("panoul Daily XP", () => {
  it("creează un singur panou, chiar și la publicări simultane", async () => {
    const { client, send } = setup();
    const results = await Promise.all([publishDailyXpPanel(client, GUILD), publishDailyXpPanel(client, GUILD), publishDailyXpPanel(client, GUILD, { onlyIfMissing: true })]);
    expect(send).toHaveBeenCalledOnce();
    expect(results.map((r) => r.ok && r.action)).toEqual(["created", "edited", "unchanged"]);
  });

  it("recreează panoul după ce a fost șters", async () => {
    const { client, send, messages } = setup();
    const first = await publishDailyXpPanel(client, GUILD);
    const firstId = first.ok ? first.config.messageId : "";
    messages.delete(firstId);
    const again = await publishDailyXpPanel(client, GUILD, { onlyIfMissing: true });
    expect(again).toMatchObject({ ok: true, action: "created" });
    expect(send).toHaveBeenCalledTimes(2);
    expect((store.configs.get(GUILD) as DailyXpConfig).messageId).not.toBe(firstId);
  });

  it("oprit: actualizează panoul existent cu butonul dezactivat, fără să creeze altul", async () => {
    const { client, send, messages } = setup();
    await publishDailyXpPanel(client, GUILD);
    store.configs.set(GUILD, { ...(store.configs.get(GUILD) as DailyXpConfig), enabled: false });
    const result = await publishDailyXpPanel(client, GUILD);
    expect(result).toMatchObject({ ok: true, action: "edited" });
    const [message] = [...messages.values()];
    const payload = message!.edit.mock.calls[0]![0] as { components: Array<{ toJSON(): { components: Array<{ disabled?: boolean }> } }> };
    expect(payload.components[0]!.toJSON().components[0]!.disabled).toBe(true);
    expect(send).toHaveBeenCalledOnce();
  });
});

describe("butonul Claim Reward", () => {
  const interaction = (messageId: string, customId = "daily_xp_claim") => ({
    customId, guildId: GUILD, inGuild: () => true, user: { id: "400000000000000004" }, message: { id: messageId, delete: vi.fn(async () => undefined) },
    reply: vi.fn(), deferReply: vi.fn(), editReply: vi.fn(),
  });

  it("expiră elegant pe un panou vechi", async () => {
    store.configs.set(GUILD, { ...enabled, messageId: "777777777777777777" });
    const i = interaction("666666666666666666");
    await handleDailyXpButton(i as never, { afterAward: vi.fn(), totalXp: vi.fn() });
    expect(i.reply).toHaveBeenCalledWith(expect.objectContaining({ content: expect.stringContaining("vechi") }));
    expect(claimMock).not.toHaveBeenCalled();
  });

  it("butonul personal merge doar pentru membrul lui și dispare după claim", async () => {
    store.configs.set(GUILD, { ...enabled, messageId: "777777777777777777" });
    const other = interaction("555555555555555555", "daily_xp_me:999999999999999999");
    await handleDailyXpButton(other as never, { afterAward: vi.fn(), totalXp: vi.fn() });
    expect(other.reply).toHaveBeenCalledWith(expect.objectContaining({ content: expect.stringContaining("altcuiva") }));
    claimMock.mockResolvedValue({ ok: true, reward: 50, streak: 1, bestStreak: 1, award: { totalXp: 50, previousXp: 0 }, status: { canClaim: false, nextAt: new Date(Date.now() + 86_400_000), streak: 1, nextStreak: 2, nextReward: 60, streakEndsAt: null } });
    const mine = interaction("555555555555555555", "daily_xp_me:400000000000000004");
    await handleDailyXpButton(mine as never, { afterAward: vi.fn(async () => undefined), totalXp: vi.fn() });
    expect(claimMock).toHaveBeenCalledOnce();
    expect(mine.message.delete).toHaveBeenCalledOnce();
  });

  it("fără mesajele necesare spune câte mai trebuie", async () => {
    store.configs.set(GUILD, { ...enabled, messageId: "777777777777777777" });
    claimMock.mockResolvedValue({ ok: false, reason: "messages", messages: 12, status: { canClaim: true, nextAt: null, streak: 3, nextStreak: 4, nextReward: 80, streakEndsAt: new Date(Date.now() + 3_600_000) } });
    const i = interaction("777777777777777777");
    await handleDailyXpButton(i as never, { afterAward: vi.fn(), totalXp: vi.fn(async () => 300) });
    const reply = i.editReply.mock.calls[0]![0] as { embeds: Array<{ toJSON(): { description: string } }> };
    expect(reply.embeds[0]!.toJSON().description).toContain("38 de mesaje");
    expect(reply.embeds[0]!.toJSON().description).toContain("se stinge");
  });

  it("după claim rulează fluxul de nivel și arată succesul", async () => {
    store.configs.set(GUILD, { ...enabled, messageId: "777777777777777777" });
    const award = { totalXp: 130, previousXp: 80 };
    claimMock.mockResolvedValue({ ok: true, reward: 50, streak: 1, bestStreak: 1, award, status: { canClaim: false, nextAt: new Date(Date.now() + 86_400_000), streak: 1, nextStreak: 2, nextReward: 60 } });
    const afterAward = vi.fn(async () => undefined);
    const i = interaction("777777777777777777");
    await handleDailyXpButton(i as never, { afterAward, totalXp: vi.fn() });
    expect(afterAward).toHaveBeenCalledWith(award);
    const reply = i.editReply.mock.calls[0]![0] as { embeds: Array<{ toJSON(): { description: string; image?: { url: string } } }>; files: Array<{ name: string; attachment: Buffer }> };
    const embed = reply.embeds[0]!.toJSON();
    expect(embed.description).toContain("+60 XP");
    // Cardul desenat: un GIF animat atașat și arătat ca imagine.
    expect(reply.files).toHaveLength(1);
    expect(reply.files[0]!.attachment.subarray(0, 3).toString()).toBe("GIF");
    expect(embed.image?.url).toBe("attachment://daily-xp.gif");
  });
});

describe("anunțurile de streak", () => {
  it("anunță în canalul panoului, fără ping", async () => {
    const { client, send } = setup();
    expect(await announceStreak(client, GUILD, enabled, "400000000000000004", "Andrei", 7)).toBe(true);
    const payload = send.mock.calls[0]![0] as { embeds: Array<{ toJSON(): { description: string } }>; allowedMentions: unknown };
    expect(payload.embeds[0]!.toJSON().description).toContain("7 zile la rând");
    expect(payload.embeds[0]!.toJSON().description).toContain("Focul a devenit **auriu**");
    expect(payload.allowedMentions).toEqual({ parse: [], users: [] });
  });

  it("nu trimite nimic dacă botul nu poate scrie în canal", async () => {
    const { client, send } = setup({ missing: [PermissionFlagsBits.SendMessages] });
    expect(await announceStreak(client, GUILD, enabled, "400000000000000004", "Andrei", 7)).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  it("implicit anunță în canalul de nivel nou, ca un level up normal", async () => {
    rankConfig.notificationChannelId = LEVEL;
    const { client } = setup();
    const fetch = (client as unknown as { guilds: { fetch: () => Promise<{ channels: { fetch: ReturnType<typeof vi.fn> } }> } }).guilds.fetch;
    expect(await announceStreak(client, GUILD, enabled, "400000000000000004", "Andrei", 14)).toBe(true);
    const guild = await fetch();
    expect(guild.channels.fetch).toHaveBeenCalledWith(LEVEL);
  });
});
