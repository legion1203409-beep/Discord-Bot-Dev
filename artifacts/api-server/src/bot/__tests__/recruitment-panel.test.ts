import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ load: vi.fn(), save: vi.fn(), draw: vi.fn() }));
vi.mock("../db", async (original) => ({ ...await original<typeof import("../db")>(), loadRecruitmentPanelSetting: mocks.load, saveRecruitmentPanelSetting: mocks.save }));
vi.mock("../cards", async (original) => ({ ...await original<typeof import("../cards")>(), renderCard: mocks.draw }));

import { DEFAULT_INVITE_RECRUITMENT_CONFIG } from "../db";
import { componentIds, panelNodes } from "../panel-view";
import {
  DEFAULT_RECRUITMENT_PANEL, RECRUITMENT_PANEL_BUTTON_ID, RECRUITMENT_STATUS_BUTTON_ID, buildRecruitmentPanel, normalizeRecruitmentPanel, publishRecruitmentPanel, recruitmentStatusView,
} from "../recruitment-panel";
import { RECRUITMENT_COLOR, howMany, recruitmentBlocks, recruitmentReply } from "../recruitment-text";

const rules = { maxAgeDays: 1, maxUses: 2, dailyInviteLimit: 10, verificationHours: 24, rewardPoints: 3, milestones: [{ requiredInvites: 5, roleId: "" }] };
const recruitment = (roleId = ""): typeof DEFAULT_INVITE_RECRUITMENT_CONFIG => ({
  ...DEFAULT_INVITE_RECRUITMENT_CONFIG, enabled: true, milestones: DEFAULT_INVITE_RECRUITMENT_CONFIG.milestones.map((milestone, index) => ({ ...milestone, roleId: index ? "" : roleId })),
}) as typeof DEFAULT_INVITE_RECRUITMENT_CONFIG;
const written = (payload: { components: readonly unknown[] }) => panelNodes(payload.components).map((node) => node.content).filter(Boolean).join("\n");

describe("panoul de recrutare", () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.draw.mockResolvedValue({ attachment: Buffer.from("x"), name: "hall.gif" }); });

  it("curăță ce trimite site-ul și schimbă singur doar textele din start", () => {
    expect(normalizeRecruitmentPanel(null)).toEqual(DEFAULT_RECRUITMENT_PANEL);
    const panel = normalizeRecruitmentPanel({ channelId: " 123456789 ", title: "  Invită  ", buttonLabel: "", color: "red", imageUrl: "http://x", messageId: "abc" });
    expect(panel).toMatchObject({ channelId: "123456789", title: "Invită", buttonLabel: DEFAULT_RECRUITMENT_PANEL.buttonLabel, color: DEFAULT_RECRUITMENT_PANEL.color, imageUrl: "", messageId: "" });
    expect(normalizeRecruitmentPanel({ title: "🔗 Adu-ți prietenii în regat", description: "Textul meu" })).toMatchObject({ title: DEFAULT_RECRUITMENT_PANEL.title, description: "Textul meu" });
  });

  it("scrie regulile adevărate, cu numerele spuse corect", () => {
    expect([1, 2, 19, 20, 100, 101].map((value) => howMany(value, "un punct", "puncte"))).toEqual(["un punct", "2 puncte", "19 puncte", "20 de puncte", "100 de puncte", "101 puncte"]);
    const text = recruitmentBlocks(rules).join("\n");
    for (const part of ["**3 puncte** pentru fiecare care se verifică în **24 de ore**", "Ține **o zi**", "**2 prieteni**", "**10 linkuri pe zi**"]) expect(text).toContain(part);
    expect(text).not.toContain("🏅");
    expect(recruitmentBlocks({ ...rules, dailyInviteLimit: 1, milestones: [{ requiredInvites: 5, roleId: "555" }] }).join("\n")).toMatch(/\*\*unul pe zi\*\*[\s\S]*\*\*5 prieteni\*\* ➜ <@&555>/);
    const reply = recruitmentReply(rules, "https://discord.gg/abc", "<t:1:R>");
    expect(reply.body).toContain("### https://discord.gg/abc\n");
    expect(reply.blocks[0]).toContain("Expiră <t:1:R>");
  });

  it("are sala, cele două butoane și culoarea sălii, dar poza și culoarea serverului au întâietate", () => {
    const payload = buildRecruitmentPanel(DEFAULT_RECRUITMENT_PANEL, recruitment("555555555"), { hall: "attachment://hall.gif" });
    expect(componentIds(payload.components)).toEqual([RECRUITMENT_PANEL_BUTTON_ID, RECRUITMENT_STATUS_BUTTON_ID]);
    expect(payload.components[0]!.accent_color).toBe(Number.parseInt(RECRUITMENT_COLOR.slice(1), 16));
    expect(written(payload)).toMatch(/## 🏰 Adu-ți prietenii în regat[\s\S]*<@&555555555>/);
    expect(JSON.stringify(payload)).toContain("attachment://hall.gif");
    const own = buildRecruitmentPanel({ ...DEFAULT_RECRUITMENT_PANEL, imageUrl: "https://x.test/a.png", color: "#123456" }, recruitment(), { hall: "attachment://hall.gif" });
    expect(own.components[0]!.accent_color).toBe(0x123456);
    expect(JSON.stringify(own)).not.toContain("hall.gif");
  });

  it("„Cum stau?” spune locul, ce mai lipsește și topul, fără să strice textul cu nume ciudate", () => {
    const viewer = { displayName: "Ana", createdInviteCount: 2, verifiedInviteCount: 3, points: 9, invitees: ["a", "**b**", "c", "d", "e", "f"].map((displayName) => ({ displayName, verifiedAt: "" })) };
    const leaderboard = [{ rank: 1, displayName: "[Vlad](https://x)", verifiedInviteCount: 21, points: 63 }, { rank: 2, displayName: "Ana", verifiedInviteCount: 3, points: 9 }];
    const text = written(recruitmentStatusView({ viewer, leaderboard }, recruitment("555555555")));
    expect(text).toContain("Ai adus **3 prieteni** și ai **9 puncte**. Ești pe **locul 2** în regat!");
    expect(text).toContain("Mai ai **2 prieteni** până la <@&555555555>");
    expect(text).toContain("a, b, c, d, e și încă 1");
    expect(text).toContain("🥇 **Vladhttps://x** · 21 de prieteni · 63 de puncte");
    expect(written(recruitmentStatusView({ viewer: { ...viewer, verifiedInviteCount: 0, points: 0, invitees: [] }, leaderboard: [] }, recruitment()))).toContain("Încă nu ai adus pe nimeni");
  });

  it("un panou vechi trece pe forma nouă în același mesaj; fără poză merge doar cu text", async () => {
    mocks.load.mockResolvedValue({ ...DEFAULT_RECRUITMENT_PANEL, channelId: "123456789", messageId: "987654321" });
    const old = { id: "987654321", author: { id: "bot" }, edit: vi.fn(async (_payload: unknown) => old) } as { id: string; author: { id: string }; edit: ReturnType<typeof vi.fn> };
    const channel = { id: "123456789", isTextBased: () => true, isDMBased: () => false, permissionsFor: () => ({ has: () => true }), messages: { fetch: async () => old }, send: vi.fn(), guild: {} as unknown };
    const guild = { members: { me: { id: "bot" } }, channels: { fetch: async () => channel } };
    channel.guild = guild;
    const client = { user: { id: "bot" }, guilds: { fetch: async () => guild } } as never;
    expect(await publishRecruitmentPanel(client, "g1", recruitment())).toMatchObject({ ok: true, edited: true });
    expect(old.edit.mock.calls[0]![0]).toMatchObject({ content: null, embeds: [], attachments: [], files: [{ name: "hall.gif" }] });
    expect(channel.send).not.toHaveBeenCalled();
    mocks.draw.mockResolvedValue(null);
    await publishRecruitmentPanel(client, "g1", recruitment());
    expect(old.edit.mock.calls[1]![0]).toMatchObject({ files: [] });
    expect(JSON.stringify(old.edit.mock.calls[1]![0])).not.toContain("attachment://");
  }, 15_000);
});
