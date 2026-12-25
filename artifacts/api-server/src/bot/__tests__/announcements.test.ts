import { ChannelType, PermissionFlagsBits } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import { buildAnnouncement, sendAnnouncement, splitSections, type AnnouncementInput } from "../announcements";

const GUILD = "100000000000000001";
const CHANNEL = "200000000000000002";
const ROLE = "300000000000000003";
const base: AnnouncementInput = { channelId: CHANNEL, title: "🔥 Update nou", body: "Daily XP e aici!", color: "#e2b467", imageUrl: "", mention: "", design: false };

function client(opts: { type?: ChannelType; missing?: bigint[]; mentionable?: boolean } = {}) {
  const send = vi.fn(async (_payload: unknown) => ({ id: "900000000000000009", url: "https://discord.com/channels/x/y/z" }));
  const channel = { id: CHANNEL, name: "anunturi", guildId: GUILD, type: opts.type ?? ChannelType.GuildText, permissionsFor: () => ({ has: (f: bigint) => !(opts.missing ?? []).includes(f) }), send };
  const guild = {
    name: "Regatul Cenușii", iconURL: () => null,
    members: { me: { id: "bot" } },
    channels: { fetch: vi.fn(async (id: string) => (id === CHANNEL ? channel : null)) },
    roles: { fetch: vi.fn(async (id: string) => (id === ROLE ? { id, mentionable: opts.mentionable ?? true } : null)) },
  };
  return { c: { isReady: () => true, user: { username: "Oracolul Cenușii", displayAvatarURL: () => null }, guilds: { fetch: vi.fn(async () => guild) } } as never, send };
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

describe("designul automat", () => {
  const body = "**Ce e nou în regat:**\n\n**🎁 Daily XP**\nScrie 50 de mesaje.\n\n**🃏 /card**\nCardul tău animat.\n\nSpor la strâns!";

  it("transformă titlurile îngroșate în secțiuni", () => {
    expect(splitSections(body)).toEqual({
      intro: "**Ce e nou în regat:**",
      sections: [
        { name: "🎁 Daily XP", value: "Scrie 50 de mesaje." },
        { name: "🃏 /card", value: "Cardul tău animat." },
        { name: "\u200b", value: "Spor la strâns!" },
      ],
    });
    expect(splitSections("Doar un text simplu.")).toBeNull();
  });

  it("pune bannerul animat deasupra, secțiunile, antetul și subsolul", async () => {
    const { c, send } = client();
    await sendAnnouncement(c, GUILD, { ...base, body, design: true });
    const payload = send.mock.calls[0]![0] as { files: Array<{ name: string; attachment: Buffer }>; embeds: Array<{ toJSON(): Record<string, unknown> }> };
    expect(payload.files).toHaveLength(1);
    expect(payload.files[0]!.attachment.subarray(0, 3).toString()).toBe("GIF");
    const embed = payload.embeds[0]!.toJSON() as { title?: string; fields: unknown[]; author: { name: string }; footer: { text: string } };
    expect(embed.title).toBeUndefined();
    expect(embed.fields).toHaveLength(3);
    expect(embed.author.name).toBe("Oracolul Cenușii");
    expect(embed.footer.text).toContain("Regatul Cenușii");
  });
});

describe("cardul de grad", () => {
  it("se desenează cu și fără poze, iar o poză stricată nu-l oprește", async () => {
    const { renderRankCard } = await import("../announcements");
    const base = { name: "𝓣𝓸𝔁𝓲𝓬 🖤", username: "toxic", from: "Helper", to: "Moderator" };
    for (const card of [
      await renderRankCard({ ...base, kind: "promote", avatar: null, icon: null }),
      await renderRankCard({ ...base, kind: "demote", avatar: Buffer.from("nu e poză"), icon: null }),
    ]) expect(card?.subarray(0, 6).toString("latin1")).toBe("GIF89a");
  }, 30_000);
});
