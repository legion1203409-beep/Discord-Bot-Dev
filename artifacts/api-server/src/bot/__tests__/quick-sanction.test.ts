import { pool } from "@workspace/db";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ModerationConfigSchema } from "../../moderation/config";
import { NO_PENALTIES, type RulePenalties } from "../rulebook";

const G = "670000000000000001", STAFF = "670000000000000002", CHAT = "670000000000000003", MSG = "670000000000000004", BAD = "670000000000000005", MOD = "670000000000000008", MOD2 = "670000000000000009";
const config = ModerationConfigSchema.parse({ messageReports: { enabled: true, channelId: STAFF } });
const act = vi.hoisted(() => vi.fn(async (_input: any): Promise<any> => ({ summary: "Aplicat.", caseId: "c1" })));
const refuse = vi.hoisted(() => vi.fn(async (_g: string, _u: string, _kind: string): Promise<string | null> => null));
const cases = vi.hoisted(() => ({ list: [] as any[] }));
const book = vi.hoisted(() => ({ value: null as any }));
vi.mock("../config-cache", () => ({ getConfigCached: async () => config }));
vi.mock("../moderation/engine", () => ({ executeModerationAction: act, manualRefusal: refuse }));
vi.mock("../../lib/openai-resilient", () => ({ resilientOpenAI: () => null }));
vi.mock("../../moderation/store", () => ({ moderationStore: { listCases: async () => cases.list } }));
vi.mock("../rulebook", async (original) => ({ ...await original<object>(), loadRulebook: async () => book.value }));
import { __sanction, countOffenses, guessRule, handleSanctionCommand, handleSanctionInteraction, minutesOf, penaltyFor, stepNumber } from "../quick-sanction";

const steps: RulePenalties = { enabled: true, note: "", steps: [{ when: "Prima abatere", action: "warn", detail: "" }, { when: "A doua abatere", action: "mute", detail: "12 ore" }, { when: "A treia abatere", action: "ban", detail: "definitiv" }] };
const send = vi.fn(async (_p: any) => undefined), remove = vi.fn(async () => undefined);
const staffChannel = { id: STAFF, isTextBased: () => true, send }, chat = { id: CHAT, isTextBased: () => true, messages: { delete: remove } };
const yes = { has: () => true };
const guild: any = { id: G, channels: { cache: new Map<string, any>([[CHAT, chat], [STAFF, staffChannel]]), fetch: async (id: string) => (id === STAFF ? staffChannel : chat) }, members: { me: { permissionsIn: () => yes }, fetch: async (id: string) => ({ id, displayName: "Rău", user: { id, bot: false } }) } };
const base = (id: string, staff = true): any => ({
  id: `9${Math.random()}`, guild, guildId: G, user: { id }, member: { roles: [], permissionsIn: () => ({ has: () => staff }) }, memberPermissions: { has: () => staff },
  isButton: () => false, isStringSelectMenu: () => false, isModalSubmit: () => false, isFromMessage: () => true,
  reply: vi.fn(), deferReply: vi.fn(), editReply: vi.fn(), deferUpdate: vi.fn(), followUp: vi.fn(), update: vi.fn(), showModal: vi.fn(),
});
const target = { id: MSG, channelId: CHAT, url: "https://discord.com/channels/1/2/3", content: "ești un prost", webhookId: null, author: { id: BAD, bot: false }, attachments: new Map() };
const click = async (id = MOD, staff = true, message: object = target) => { const i = { ...base(id, staff), targetMessage: message }; await handleSanctionCommand(i); return i; };
const select = async (kind: string, value: string, id = MOD) => { const i = { ...base(id), customId: `sanct_${kind}_${MSG}`, isStringSelectMenu: () => true, values: [value] }; await handleSanctionInteraction(i); return i; };
const press = async (kind: string, id = MOD, staff = true) => { const i = { ...base(id, staff), customId: `sanct_${kind}_${MSG}`, isButton: () => true }; await handleSanctionInteraction(i); return i; };
const json = (payload: any) => JSON.stringify([payload.embeds.map((e: any) => e.toJSON()), payload.components.map((row: any) => row.toJSON())]);
const clean = () => pool.query("DELETE FROM bot_state WHERE key LIKE 'sanctioned:67%'").catch(() => undefined);
beforeEach(async () => { await clean(); vi.clearAllMocks(); refuse.mockImplementation(async () => null); __sanction.drafts.clear(); cases.list = []; book.value = { penalties: steps, chapters: [{ title: "Respect", rules: ["Fără **jigniri**.", "Fără amenințări."], sanction: "" }] }; });
afterAll(clean);
const past = (type: string, hours: number, extra = {}) => ({ actionType: type, createdAt: new Date(Date.now() - hours * 3_600_000), metadata: { outcome: "applied" }, status: "open", reason: "x", actorId: null, ...extra });

describe("pedeapsa din regulament", () => {
  it("citește duratele și treptele scrise de om", () => {
    expect(["12 ore", "o oră", "o zi", "două săptămâni", "30 de minute", "2h", "definitiv", ""].map(minutesOf)).toEqual([720, 60, 1_440, 20_160, 30, 120, null, null]);
    expect(["Prima abatere", "A doua abatere", "A 3-a oară", "Abaterea 5", "Dacă repeți"].map(stepNumber)).toEqual([1, 2, 3, 5, null]);
  });
  it("urcă treaptă cu treaptă și rămâne la ultima", () => {
    const at = (n: number) => penaltyFor(n, steps, config.escalation);
    expect([at(1), at(2), at(3), at(9)]).toEqual([{ type: "warn", minutes: null }, { type: "mute", minutes: 720 }, { type: "ban", minutes: null }, { type: "ban", minutes: null }]);
    const rare = { ...steps, steps: [{ when: "Prima", action: "warn" as const, detail: "" }, { when: "A 3-a", action: "mute" as const, detail: "1 oră" }] };
    expect(penaltyFor(2, rare, config.escalation).type).toBe("warn");
    expect(penaltyFor(1, NO_PENALTIES, config.escalation)).toEqual({ type: "warn", minutes: null });
  });
  it("numără o greșeală o dată și lasă deoparte ce e vechi, eșuat sau contestat cu succes", () => {
    const now = Date.now(), same = { ...past("mute", 2), createdAt: new Date(now - 2 * 3_600_000 + 5_000) };
    expect(countOffenses([past("warn", 2), same, past("warn", 24 * 40), past("mute", 5, { metadata: { outcome: "failed" } }), past("ban", 6, { appealStatus: "accepted" }), past("purge", 1)] as any, 30)).toBe(1);
  });
});

describe("Sancționează din click dreapta", () => {
  it("e doar pentru staff și nu dă nimic fără confirmare", async () => {
    expect((await click(MOD, false)).reply.mock.calls[0][0].content).toContain("doar staff-ul");
    cases.list = [past("warn", 48)];
    const view = (await click()).editReply.mock.calls[0][0];
    expect(json(view)).toContain("A câta abatere: 2");
    expect(json(view)).toContain("Fără jigniri.");
    expect(json(view)).toContain("Alege întâi regula");
    await press("go");
    expect(act).not.toHaveBeenCalled();
  });
  it("propune mute 12 ore la a doua abatere, îl dă, șterge mesajul și lasă dovada la staff", async () => {
    cases.list = [past("warn", 48)];
    await click();
    expect(json((await select("rule", "0")).update.mock.calls[0][0])).toContain("Dă Mute 12 ore");
    const done = await press("go");
    expect(act.mock.calls[0]![0]).toMatchObject({ type: "mute", durationMinutes: 720, targetId: BAD, actorId: MOD, reason: "Fără jigniri.", channelId: CHAT });
    expect(JSON.stringify(act.mock.calls[0]![0].evidence)).toContain("ești un prost");
    expect(remove).toHaveBeenCalledWith(MSG);
    expect(send.mock.calls[0]![0].embeds[0].toJSON().title).toContain("Mute 12 ore");
    expect(done.editReply.mock.calls[0][0].content).toContain("c1");
  });
  it("doi oameni din staff nu sancționează același mesaj de două ori", async () => {
    await click(MOD); await click(MOD2); await select("rule", "0", MOD); await select("rule", "0", MOD2);
    await Promise.all([press("go", MOD), press("go", MOD2)]);
    expect(act).toHaveBeenCalledTimes(1);
    expect((await click(MOD2)).editReply.mock.calls[0][0]).toContain("a dat deja");
  });
  it("dacă botul refuză, spune de ce și se poate încerca din nou", async () => {
    act.mockRejectedValueOnce(new Error("Membrul are rol mai mare."));
    await click(); await select("rule", "1");
    expect((await press("go")).followUp.mock.calls[0][0].content).toContain("rol mai mare");
    expect(remove).not.toHaveBeenCalled();
    await press("go");
    expect(act).toHaveBeenCalledTimes(2);
  });
  it("nu oferă pedepsele pe care omul din staff n-are voie să le dea", async () => {
    refuse.mockImplementation(async (_g, _u, kind) => (kind === "ban" || kind === "kick" ? "Nu ai voie." : null));
    cases.list = [past("warn", 48), past("mute", 24)];
    await click();
    const view = (await select("rule", "0")).update.mock.calls[0][0];
    expect(json(view)).toContain("Tu nu ai voie să dai asta");
    expect(json(view)).not.toContain('"value":"ban"');
    await select("pen", "ban"); await press("go");
    expect(act).not.toHaveBeenCalled();
    await select("pen", "mute:1440"); await press("go");
    expect(act.mock.calls[0]![0]).toMatchObject({ type: "mute", durationMinutes: 1_440 });
  });
  it("cu regulament mare alege întâi capitolul, în limitele Discordului", async () => {
    book.value = { penalties: steps, chapters: Array.from({ length: 15 }, (_, c) => ({ title: `Capitol ${c}`, sanction: "", rules: Array.from({ length: 25 }, (_, r) => `Regula ${c}.${r} ${"x".repeat(300)}`) })) };
    await click();
    const view = (await select("ch", "14")).update.mock.calls[0][0];
    for (const row of view.components) for (const part of row.toJSON().components) if (part.options) { expect(part.options.length).toBeLessThanOrEqual(25); expect(part.options.every((o: any) => o.label.length <= 100)).toBe(true); }
    expect(json((await select("rule", String(14 * 25 + 24))).update.mock.calls[0][0])).toContain("Regula 14.24");
    await press("go"); expect(act.mock.calls[0]![0].reason.length).toBeGreaterThan(100);
  });
  it("AI-ul doar propune o regulă care există", async () => {
    const ai = (text: string): any => ({ chat: { completions: { create: async () => ({ choices: [{ message: { content: text } }] }) } } }), rules = [{ chapter: "a", text: "b" }];
    expect(await guessRule("prost", rules, ai('{"regula":1,"sigur":90}'))).toBe(0);
    expect(await guessRule("prost", rules, ai('{"regula":7,"sigur":90}'))).toBeNull();
    expect(await guessRule("prost", rules, ai('{"regula":1,"sigur":20}'))).toBeNull();
  });
});
