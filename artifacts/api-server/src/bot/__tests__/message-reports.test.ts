import { pool } from "@workspace/db";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ModerationConfigSchema } from "../../moderation/config";

const G = "660000000000000001", STAFF = "660000000000000002", CHAT = "660000000000000003", MSG = "660000000000000004", BAD = "660000000000000005", ANA = "660000000000000006", DAN = "660000000000000007", MOD = "660000000000000008";
const config = ModerationConfigSchema.parse({ messageReports: { enabled: true, channelId: STAFF, pingRoleId: "660000000000000009" } });
const act = vi.hoisted(() => vi.fn(async (_input: any) => ({ summary: "ok" })));
vi.mock("../config-cache", () => ({ getConfigCached: vi.fn(async () => config) }));
vi.mock("../moderation/engine", () => ({ executeModerationAction: act }));
vi.mock("../../moderation/store", () => ({ moderationStore: { listCases: vi.fn(async () => [{ actionType: "warn", reason: "spam", createdAt: new Date(), status: "closed", actorId: null }]), writeAudit: vi.fn(async () => undefined) } }));
import { __reports, handleReportButton, handleReportCommand, handleReportModal, loadReport } from "../message-reports";

const alertEdit = vi.fn(async (_payload: any) => undefined);
const send = vi.fn(async (_payload: any) => ({ id: "660000000000000010", channelId: STAFF }));
const remove = vi.fn(async () => undefined);
const dm = vi.fn(async () => undefined);
const alertEmbed = () => send.mock.calls[0]![0].embeds[0].toJSON();
const staffChannel = { isTextBased: () => true, send, messages: { fetch: async () => ({ embeds: [alertEmbed()], edit: alertEdit }) } };
const chat = { id: CHAT, isTextBased: () => true, messages: { delete: remove } };
const user = (id: string) => ({ id, username: id, displayAvatarURL: () => "https://cdn.discordapp.com/a.png", send: dm });
const byId = async (id: string) => (id === STAFF ? staffChannel : chat);
const guild = {
  id: G, name: "Regat", client: { users: { fetch: async (id: string) => user(id) } }, channels: { cache: new Map<string, unknown>([[STAFF, staffChannel], [CHAT, chat]]), fetch: byId },
  members: { fetch: async (id: string) => ({ user: user(id), displayName: "Rău", joinedTimestamp: 1_000 }) },
};
const base = (id: string, staff = false) => ({
  guild, guildId: G, user: { id }, member: { roles: [], permissionsIn: () => ({ has: () => staff }) }, memberPermissions: { has: () => staff },
  reply: vi.fn(async (_p: any) => undefined), deferReply: vi.fn(), editReply: vi.fn(async (_p: any) => undefined), deferUpdate: vi.fn(), followUp: vi.fn(async (_p: any) => undefined), showModal: vi.fn(async (_m: any) => undefined),
});
const target = { id: MSG, channelId: CHAT, url: `https://discord.com/channels/${G}/${CHAT}/${MSG}`, content: "taci prostule", webhookId: null, author: { id: BAD, bot: false }, attachments: new Map() };
const click = async (id: string, message: object = target) => { const i = { ...base(id), targetMessage: message }; await handleReportCommand(i as never); return i; };
const submit = async (id: string, reason = "mă jignește") => { const i = { ...base(id), customId: `report_send_${MSG}`, fields: { getTextInputValue: () => reason } }; await handleReportModal(i as never); return i; };
const press = async (action: string, id = MOD, staff = true) => { const i = { ...base(id, staff), customId: `report_${action}_${MSG}`, message: { embeds: [alertEmbed()] } }; await handleReportButton(i as never); return i; };
const decide = async (type: string, values: Record<string, string>, id = MOD) => { const i = { ...base(id, true), customId: `report_do_${type}_${MSG}`, isFromMessage: () => true, message: { embeds: [alertEmbed()] }, fields: { getTextInputValue: (key: string) => values[key]! } }; await handleReportModal(i as never); return i; };

const clean = () => pool.query("DELETE FROM bot_state WHERE key LIKE $1", [`msgreport:${G}:%`]).catch(() => undefined);
beforeEach(async () => { await clean(); vi.clearAllMocks(); __reports.drafts.clear(); __reports.recent.clear(); config.messageReports.enabled = true; });
afterAll(clean);

describe("raportarea mesajelor", () => {
  it("nu merge când e oprită, pe mesajul tău sau pe al unui bot", async () => {
    expect((await click(BAD)).showModal).not.toHaveBeenCalled();
    expect((await click(ANA, { ...target, author: { id: "1", bot: true } })).showModal).not.toHaveBeenCalled();
    config.messageReports.enabled = false;
    expect((await click(ANA)).reply.mock.calls[0]![0].content).toContain("nu e pornită");
  });

  it("trimite un singur anunț, chiar dacă raportează doi oameni", async () => {
    await click(ANA); await click(DAN);
    const first = await submit(ANA);
    expect(first.editReply.mock.calls[0]![0]).toContain("Mulțumim");
    const payload = send.mock.calls[0]![0];
    expect(payload.allowedMentions).toEqual({ parse: [], roles: ["660000000000000009"] });
    expect(JSON.stringify(alertEmbed())).toContain("taci prostule");
    expect(JSON.stringify(alertEmbed())).toContain("1 avertisment");
    await submit(DAN, "înjură");
    expect(send).toHaveBeenCalledTimes(1);
    expect(alertEdit.mock.calls[0]![0].embeds[0].toJSON().fields[0].name).toContain("2 membri");
    await click(DAN); await submit(DAN);
    expect((await loadReport(G, MSG))?.reporters).toHaveLength(2);
  });

  it("nu lasă raportul blocat când canalul staff-ului nu merge", async () => {
    send.mockRejectedValueOnce(new Error("Missing Access"));
    await click(ANA);
    expect((await submit(ANA)).editReply.mock.calls[0]![0]).toContain("nu a ajuns");
    expect(await loadReport(G, MSG)).toBeNull();
  });

  it("butoanele sunt doar pentru staff, iar cel raportat nu-și rezolvă raportul", async () => {
    await click(ANA); await submit(ANA);
    expect((await press("ok", ANA, false)).reply.mock.calls[0]![0].content).toContain("doar pentru staff");
    expect((await press("ok", BAD)).reply.mock.calls[0]![0].content).toContain("despre tine");
    expect((await loadReport(G, MSG))?.status).toBe("open");
  });

  it("dă mute o singură dată și anunță cine a raportat, fără să-i spună sancțiunea", async () => {
    await click(ANA); await submit(ANA);
    expect((await decide("mute", { minutes: "abc", reason: "jigniri" })).reply).toHaveBeenCalled();
    expect(act).not.toHaveBeenCalled();
    const [a, b] = await Promise.all([decide("mute", { minutes: "30", reason: "jigniri" }), decide("warn", { reason: "jigniri" }, "660000000000000011")]);
    expect(act).toHaveBeenCalledTimes(1);
    expect(a.followUp.mock.calls.length + b.followUp.mock.calls.length).toBe(1);
    expect(act.mock.calls[0]![0]).toMatchObject({ targetId: BAD, evidence: [{ messageId: MSG }] });
    expect(JSON.stringify(act.mock.calls[0]![0])).not.toContain(ANA);
    expect((await loadReport(G, MSG))?.status).toBe("done");
    expect(dm).toHaveBeenCalledTimes(1);
  });

  it("dacă sancțiunea e refuzată, raportul rămâne deschis", async () => {
    await click(ANA); await submit(ANA);
    act.mockRejectedValueOnce(new Error("Membrul are rol mai mare."));
    expect((await decide("warn", { reason: "jigniri" })).followUp.mock.calls[0]![0].content).toContain("rol mai mare");
    expect((await loadReport(G, MSG))?.status).toBe("open");
  });

  it("șterge mesajul, iar raportul rămâne de rezolvat", async () => {
    await click(ANA); await submit(ANA);
    remove.mockRejectedValueOnce(Object.assign(new Error("Unknown Message"), { code: 10008 }));
    const i = await press("del");
    const ids = i.editReply.mock.calls[0]![0].components[0].toJSON().components.map((item: any) => item.custom_id);
    expect(ids).toEqual([`report_warn_${MSG}`, `report_mute_${MSG}`, `report_ok_${MSG}`]);
    expect((await loadReport(G, MSG))).toMatchObject({ status: "open", deleted: true });
    expect((await press("ok")).editReply.mock.calls[0]![0].components).toEqual([]);
  });
});
