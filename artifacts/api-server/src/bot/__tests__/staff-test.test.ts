import { beforeEach, describe, expect, it, vi } from "vitest";
import { pool } from "@workspace/db";
import { ensureBotStateTable } from "../db";
import { DEFAULT_STAFF_TEST, normalizeStaffTest } from "../staff-test-config";
import { handleStaffTestButton, handleStaffTestModal, loadStaffTest, pickScenarios, reviewMessages, startStaffTest, summarizeTest } from "../staff-test";
import { ticketDecisionRow } from "../ticket-ui";

const CHANNEL = "777000000000000001";
const APPLICANT = "777000000000000002";
const STAFF = "777000000000000003";
const options = { staffRoleId: "777000000000000004", decisionRow: (id: string) => ticketDecisionRow("staff", id) };
const config = { enabled: true, count: 3, scenarios: ["Situația A", "Situația B", "Situația C", "Situația D"] };

function channel() {
  const sent: Array<{ content?: string; components: Array<{ toJSON(): { components: Array<{ custom_id: string }> } }> }> = [];
  return { id: CHANNEL, sent, isTextBased: () => true, send: vi.fn(async (payload: never) => { sent.push(payload); return {}; }) };
}
const ids = (payload: ReturnType<typeof channel>["sent"][number]) => payload.components.flatMap((row) => row.toJSON().components.map((item) => item.custom_id));
function modal(step: number, text: string, target: ReturnType<typeof channel>, user = APPLICANT) {
  return {
    customId: `ticket_form_stest_${step}_${APPLICANT}`, user: { id: user }, channelId: CHANNEL, channel: target, isFromMessage: () => true,
    deferUpdate: vi.fn(), editReply: vi.fn(async (_: unknown) => undefined), followUp: vi.fn(), reply: vi.fn(), fields: { getTextInputValue: () => text },
  };
}

beforeEach(async () => {
  vi.stubEnv("OPENAI_API_KEY", ""); vi.stubEnv("AI_INTEGRATIONS_OPENAI_API_KEY", "");
  await ensureBotStateTable();
  await pool.query("DELETE FROM bot_state WHERE key = $1", [`staff_test:${CHANNEL}`]);
});

describe("testul de staff", () => {
  it("merge cap-coadă: câte o situație pe rând, apoi butonul pentru staff", async () => {
    const target = channel();
    expect(await startStaffTest(target as never, APPLICANT, config, true)).toBe(true);
    expect(await startStaffTest(target as never, APPLICANT, config, true)).toBe(false);
    expect(ids(target.sent[0]!)).toEqual([`ticket_stest_answer_0_${APPLICANT}`]);

    const stranger = modal(0, "nu eu", target, STAFF);
    await handleStaffTestModal(stranger as never, options);
    expect(stranger.reply).toHaveBeenCalled();

    // Două trimiteri deodată pentru aceeași situație: se salvează una.
    await Promise.all([handleStaffTestModal(modal(0, "Îi despart calm.", target) as never, options), handleStaffTestModal(modal(0, "Îi despart calm.", target) as never, options)]);
    expect((await loadStaffTest(CHANNEL))!.state.answers).toHaveLength(1);
    await handleStaffTestModal(modal(1, "Cer dovezi.", target) as never, options);
    expect(target.sent).toHaveLength(1);
    await handleStaffTestModal(modal(2, "Întreb un admin.", target) as never, options);
    expect((await loadStaffTest(CHANNEL))!.state.finishedAt).toBeTypeOf("number");
    expect(ids(target.sent[1]!)).toEqual([`ticket_stest_view_${APPLICANT}`, `ticket_decide_accept_staff_${APPLICANT}`, `ticket_decide_reject_staff_${APPLICANT}`, `ticket_analyze_${APPLICANT}`]);

    const view = (staff: boolean) => ({ customId: `ticket_stest_view_${APPLICANT}`, user: { id: APPLICANT }, channelId: CHANNEL, reply: vi.fn(), deferReply: vi.fn(), editReply: vi.fn(), followUp: vi.fn(), message: { components: [], edit: vi.fn(async () => undefined) }, staff });
    const refused = view(false);
    await handleStaffTestButton(refused as never, () => false);
    expect(refused.deferReply).not.toHaveBeenCalled();
    const shown = view(true);
    await handleStaffTestButton(shown as never, () => true);
    expect(JSON.stringify(shown.followUp.mock.calls)).toContain("Cer dovezi.");
    // Se vede pentru toți; fără rezumat AI, butonul rămâne pentru altă încercare.
    expect(JSON.stringify([shown.deferReply.mock.calls, shown.followUp.mock.calls])).not.toContain("flags");
    expect(shown.message.edit).not.toHaveBeenCalled();
  });

  it("alege situații diferite și ține setările în limite", () => {
    const picked = pickScenarios(DEFAULT_STAFF_TEST);
    expect(new Set(picked).size).toBe(5);
    expect(normalizeStaffTest({ enabled: false, count: 99, scenarios: ["  ", "a", "a"] })).toEqual({ enabled: false, count: 5, scenarios: ["a"] });
    expect(normalizeStaffTest(undefined)).toEqual(DEFAULT_STAFF_TEST);
  });

  it("încape în limitele Discord și citește rezumatul AI", async () => {
    const scenarios = Array.from({ length: 8 }, () => "s".repeat(400));
    const state = { applicantId: APPLICANT, scenarios, answers: scenarios.map(() => ({ text: "r".repeat(900), seconds: 90 })), shownAt: 0, startedAt: 0, withDecision: false };
    const long = Array(6).fill("x".repeat(500));
    for (const embed of reviewMessages(state, { overall: "o".repeat(3000), strengths: long, concerns: long, ask: long })) {
      const json = embed.toJSON();
      const size = (json.title?.length ?? 0) + (json.description?.length ?? 0) + (json.footer?.text.length ?? 0) + (json.fields ?? []).reduce((sum, field) => sum + field.name.length + field.value.length, 0);
      expect(size).toBeLessThanOrEqual(6000);
    }
    const client = (content: string) => ({ chat: { completions: { create: async () => ({ choices: [{ message: { content } }] }) } } }) as never;
    expect(await summarizeTest(state, client('{"overall":"Calm.","strengths":["a"]}'))).toEqual({ overall: "Calm.", strengths: ["a"], concerns: [], ask: [] });
    expect(await summarizeTest(state, client("nu e json"))).toBeNull();
  });
});
