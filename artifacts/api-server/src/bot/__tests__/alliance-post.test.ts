import { MessageFlags } from "discord.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { removeInviteFromText } from "../alliance-invite-expiry";
import { allianceCardWithoutInvite, alliancePost, allianceTagOf, editAlliancePost, pingByDefault, type AlliancePostInput } from "../alliance-post";
import { componentIds, panelNodes } from "../panel-view";
import { DEFAULT_TICKET_CONFIG, getTicketConfig, setTicketConfig } from "../ticket-config";
import { handleAllianceTagChoice, handleTicketButton } from "../ticket-ui";

const drawn = vi.hoisted(() => [] as unknown[]);
vi.mock("../cards", async (original) => ({
  ...await original<typeof import("../cards")>(),
  ensureAttach: async () => true, steadyCard: (make: () => unknown) => make(),
  renderCard: async (card: unknown) => { drawn.push(card); return { attachment: Buffer.from("x"), name: "hall.gif" }; },
}));
const saved = vi.hoisted(() => vi.fn(async () => undefined));
const progress = vi.hoisted(() => ({ value: null as unknown }));
vi.mock("../db", async (original) => ({
  ...await original<typeof import("../db")>(), saveTicketConfig: saved,
  loadTicketProgress: async () => structuredClone(progress.value), saveTicketProgress: async (_c: string, _a: string, value: unknown) => { progress.value = structuredClone(value); },
}));

const GUILD = "1382035307607883816", ROLE = "123456789012345678", STAFF = DEFAULT_TICKET_CONFIG.staffReviewRoleId;
const input = (extra: Partial<AlliancePostInput> = {}): AlliancePostInput => ({
  guildId: GUILD, guildName: "Regatul Cenușii", applicantId: "42", applicantName: "Ana", publishedAt: 1_700_000_000_000,
  answers: { server_name: "Umbra Nopții", description: "Jocuri și povești. @everyone", invite: "https://discord.gg/umbra" },
  stats: { totalMembers: 1070, onlineMembers: 109, expiresAt: null, expiryChecked: true, iconUrl: null },
  config: { ...DEFAULT_TICKET_CONFIG, allianceAnnouncementMode: "card" }, ...extra,
});
const posted = (payload: { components?: unknown }) => {
  const components = JSON.parse(JSON.stringify(payload.components).replace("attachment://", "https://cdn.discordapp.com/attachments/1/2/"));
  return { id: "m", content: "", components, flags: { has: (bit: number) => bit === MessageFlags.IsComponentsV2 }, edit: vi.fn(async (_payload: unknown) => ({})), delete: vi.fn(async () => undefined) } as any;
};
beforeEach(() => { drawn.length = 0; saved.mockClear(); });

describe("cardul alianței", () => {
  it("are sala cu numele partenerului, membrii, reprezentantul și butonul de intrare", async () => {
    const { card, payload } = await alliancePost(input(), {}, `<@&${ROLE}>`);
    expect(card).toBe(true);
    expect(drawn[0]).toMatchObject({ kind: "hall", scene: "partnership", title: "Umbra Nopții" });
    const nodes = panelNodes((payload as any).components), text = nodes.map((node) => node.content ?? "").join("\n");
    expect((payload as any).components[0]).toEqual({ type: 10, content: `<@&${ROLE}>` });
    expect(text).toMatch(/Umbra Nopții[\s\S]*Regatul Cenușii[\s\S]*Jocuri și povești[\s\S]*1\.070[\s\S]*109[\s\S]*<@42>/);
    expect(text).not.toContain("@everyone");
    expect(nodes.filter((node) => node.url && node.type === 2).map((node) => node.url)).toEqual(["https://discord.gg/umbra", "https://codelinked.app/promovare"]);
  });

  it("ține textul scris de server, iar o descriere prea lungă pleacă întreagă pe embed-uri", async () => {
    const own = await alliancePost(input({ config: { ...input().config, allianceAnnouncementTemplate: "Pact cu {server_name}!" } }), {}, null);
    expect(JSON.stringify(own.payload)).toContain("Pact cu Umbra Nopții!");
    expect(JSON.stringify(own.payload)).not.toContain("Un regat nou");
    const long = await alliancePost(input({ answers: { ...input().answers, description: "poveste ".repeat(490) } }), {}, null);
    expect(long.card).toBe(false);
    expect(JSON.stringify(long.payload).split("poveste").length).toBe(491);
  });

  it("la actualizare tag-ul rămâne; un card nu mai poate fi text, deci e înlocuit", async () => {
    const message = posted((await alliancePost(input(), {}, "@here")).payload), send = vi.fn(async (_payload: unknown) => ({ id: "nou" }));
    expect(allianceTagOf(message)).toBe("@here");
    expect(await editAlliancePost(message, { send } as any, input())).toBe("m");
    expect(message.edit.mock.calls[0]![0]).toMatchObject({ content: null, allowedMentions: { parse: [] }, components: [{ content: "@here" }, {}] });
    expect(await editAlliancePost(message, { send } as any, input({ config: { ...DEFAULT_TICKET_CONFIG } }))).toBe("nou");
    expect(message.delete).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![0]).toMatchObject({ content: expect.stringContaining("@here"), allowedMentions: { parse: [] } });
  });

  it("când invitația expiră, dispare doar butonul de intrare", async () => {
    const message = posted((await alliancePost(input({ answers: { ...input().answers, description: "Hai: https://discord.gg/umbra" } }), {}, null)).payload);
    const next = JSON.stringify(allianceCardWithoutInvite(message, (text) => removeInviteFromText(text, "https://discord.gg/umbra", "umbra"), "umbra"));
    expect(next).not.toContain("discord.gg/umbra");
    expect(next).toContain("codelinked.app/promovare");
    expect(next).toContain("attachment://hall.gif");
  });

  it("sub 200 de membri nu dă tag singur", () => {
    expect([pingByDefault(ROLE, 199), pingByDefault(ROLE, 200), pingByDefault(ROLE, null), pingByDefault("", 900)]).toEqual([false, true, true, false]);
  });
});

describe("tag-ul ales din Discord", () => {
  const press = (customId: string, manage = true, values?: string[]) => {
    const review = { id: "review", components: [], attachments: [{ name: "hall.gif" }], edit: vi.fn(async (_payload: unknown) => ({})) };
    const item = {
      customId, values, guildId: GUILD, channelId: "tag-ticket", user: { id: "7" }, member: { roles: [STAFF] }, memberPermissions: { has: () => manage },
      isRoleSelectMenu: () => Boolean(values), message: review, channel: { messages: { fetch: async () => review } }, client: {},
      reply: vi.fn(async (_payload: any) => undefined), deferUpdate: vi.fn(async () => undefined), editReply: vi.fn(async (_payload: any) => undefined),
    };
    return { item: item as any, review };
  };
  beforeEach(() => {
    setTicketConfig(GUILD, { ...DEFAULT_TICKET_CONFIG, allianceAnnouncementMode: "card" });
    progress.value = { currentStep: 8, panelMessageId: "p", responseMessageId: "review", status: "completed", alliancePing: false, answers: { ...input().answers } };
  });

  it("butonul deschide lista, iar rolul ales se salvează și apare în tichet", async () => {
    const open = press("ticket_alliance_tag_42");
    await handleTicketButton(open.item);
    expect(componentIds(open.item.reply.mock.calls[0][0].components.map((row: any) => row.toJSON()))).toEqual(["ticket_alliance_tagrole_42", "ticket_alliance_tagset_here_42", "ticket_alliance_tagset_everyone_42", "ticket_alliance_tagset_none_42"]);
    const pick = press("ticket_alliance_tagrole_42", true, [ROLE]);
    await handleAllianceTagChoice(pick.item);
    expect(saved).toHaveBeenCalledWith(GUILD, expect.objectContaining({ allianceMention: ROLE }));
    expect(getTicketConfig(GUILD).allianceMention).toBe(ROLE);
    expect(JSON.stringify(pick.review.edit.mock.calls[0]![0])).toContain("🔔 Tag la publicare");
    const none = press("ticket_alliance_tagset_none_42");
    await handleTicketButton(none.item);
    expect(getTicketConfig(GUILD).allianceMention).toBe("");
  });

  it("cine nu poate gestiona serverul nu schimbă tag-ul", async () => {
    for (const id of ["ticket_alliance_tag_42", "ticket_alliance_tagset_everyone_42"]) {
      const { item } = press(id, false);
      await handleTicketButton(item);
      expect(item.reply.mock.calls[0][0].content).toContain("gestiona serverul");
    }
    expect(saved).not.toHaveBeenCalled();
  });
});
