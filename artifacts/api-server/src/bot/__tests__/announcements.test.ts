import { ChannelType, PermissionFlagsBits } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import { buildAnnouncement, sendAnnouncement, type AnnouncementInput } from "../announcements";

const GUILD = "100000000000000001";
const CHANNEL = "200000000000000002";
const ROLE = "300000000000000003";
const base: AnnouncementInput = { channelId: CHANNEL, title: "🔥 Update nou", body: "Daily XP e aici!", color: "#e2b467", imageUrl: "", mention: "" };

function client(opts: { type?: ChannelType; missing?: bigint[]; mentionable?: boolean } = {}) {
  const send = vi.fn(async () => ({ id: "900000000000000009", url: "https://discord.com/channels/x/y/z" }));
  const channel = { id: CHANNEL, name: "anunturi", guildId: GUILD, type: opts.type ?? ChannelType.GuildText, permissionsFor: () => ({ has: (f: bigint) => !(opts.missing ?? []).includes(f) }), send };
  const guild = {
    members: { me: { id: "bot" } },
    channels: { fetch: vi.fn(async (id: string) => (id === CHANNEL ? channel : null)) },
    roles: { fetch: vi.fn(async (id: string) => (id === ROLE ? { id, mentionable: opts.mentionable ?? true } : null)) },
  };
  return { c: { isReady: () => true, guilds: { fetch: vi.fn(async () => guild) } } as never, send };
}

describe("anunțuri din site", () => {
  it("postează embed-ul fără ping implicit", async () => {
    const { c, send } = client();
    expect(await sendAnnouncement(c, GUILD, base)).toMatchObject({ ok: true, messageId: "900000000000000009" });
    const payload = send.mock.calls[0]![0] as ReturnType<typeof buildAnnouncement>;
    expect(payload.content).toBeUndefined();
    expect(payload.allowedMentions).toEqual({ parse: [], roles: [] });
    expect(payload.embeds[0]!.toJSON()).toMatchObject({ title: "🔥 Update nou", description: "Daily XP e aici!" });
  });

  it("dă ping doar rolului ales", async () => {
    const { c, send } = client();
    await sendAnnouncement(c, GUILD, { ...base, mention: ROLE });
    const payload = send.mock.calls[0]![0] as ReturnType<typeof buildAnnouncement>;
    expect(payload.content).toBe(`<@&${ROLE}>`);
    expect(payload.allowedMentions).toEqual({ parse: [], roles: [ROLE] });
  });

  it("refuză @everyone fără permisiunea Mention Everyone", async () => {
    const { c, send } = client({ missing: [PermissionFlagsBits.MentionEveryone] });
    const r = await sendAnnouncement(c, GUILD, { ...base, mention: "everyone" });
    expect(r).toMatchObject({ ok: false, status: 400 });
    expect(!r.ok && r.error).toContain("Mention Everyone");
    expect(send).not.toHaveBeenCalled();
  });

  it("refuză un canal de voce sau fără permisiuni, fără să trimită altundeva", async () => {
    expect(await sendAnnouncement(client({ type: ChannelType.GuildVoice }).c, GUILD, base)).toMatchObject({ ok: false });
    const { c, send } = client({ missing: [PermissionFlagsBits.SendMessages] });
    expect(await sendAnnouncement(c, GUILD, base)).toMatchObject({ ok: false, status: 400 });
    expect(send).not.toHaveBeenCalled();
  });
});
