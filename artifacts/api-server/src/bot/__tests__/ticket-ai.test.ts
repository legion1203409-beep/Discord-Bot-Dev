import { describe, expect, it, vi } from "vitest";
import { ticketQuestionList } from "../ticket-ui";
import { normalizeTicketConfig } from "../ticket-config";
import { TicketAiError, cleanTicketSuggestion, suggestTicket } from "../ticket-ai";

const flows = normalizeTicketConfig({}).flows;
const q = (key: string, over: object = {}) => ({ key, label: "Vârsta ta", question: "Câți ani ai?", example: "21", ...over });

describe("tichete propuse de AI", () => {
  it("curăță numele și întrebările", () => {
    const made = cleanTicketSuggestion("staff", { category: " 🛡️・Sala  Străjerilor ", channel: "🛡️・Devino Străjer!", questions: [q("Vârstă mea"), q("varsta_mea"), q("", {}), q("lung", { label: "x".repeat(90), long: true, required: false })] }, flows.staff);
    expect([made.category, made.lobby]).toEqual(["🛡️・Sala Străjerilor", "🛡️・devino-străjer"]);
    expect(made.questions.map((item) => item.key)).toEqual(["server_tag", "varsta_mea", "lung"]);
    expect(made.questions[2]).toMatchObject({ multiline: true, required: false });
    expect(made.questions[2]!.label).toHaveLength(45);
  });
  it("parteneriatul păstrează toate cheile din care se face anunțul", () => {
    const made = cleanTicketSuggestion("partnership", { questions: [q("offer", { required: false }), q("extra")] }, flows.partnership);
    expect(made.questions.map((item) => item.key)).toEqual([...flows.partnership.questions.map((item) => item.key), "extra"]);
    expect(made.questions.find((item) => item.key === "offer")).toMatchObject({ label: "Vârsta ta", required: true });
  });
  it("contestația începe tot cu ID-ul cazului, neschimbat", () => {
    const made = cleanTicketSuggestion("appeal", { questions: [q("case_id"), q("why")] }, flows.appeal);
    expect(made.questions[0]).toEqual(flows.appeal.questions[0]);
    expect(made.questions.map((item) => item.key)).toEqual(["case_id", "why"]);
  });
  it("un răspuns gol lasă totul cum era", () => {
    const made = cleanTicketSuggestion("staff", { questions: "nu" }, flows.staff);
    expect(made.questions).toEqual(flows.staff.questions);
    expect(made.lobby).toBe("📨・aplica-staff");
    expect(made.texts.title).toBe(flows.staff.title);
  });
  it("mesajul din canal își păstrează rândurile, fără mențiuni", () => {
    const made = cleanTicketSuggestion("staff", { title: "🛡️ Străjerii  Regatului", description: "Salut!\n\n\n\n**Vino** @everyone <@&123456>\n> foc", button: "Vreau", guide: "• una\n• două" }, flows.staff);
    expect(made.texts).toMatchObject({ title: "🛡️ Străjerii Regatului", panelDescription: "Salut!\n\n**Vino** everyone\n> foc", startButtonLabel: "Vreau", requirementsText: "• una\n• două", completionMessage: flows.staff.completionMessage });
  });
  it("lista de întrebări încape în limita Discord", () => {
    const many = Array.from({ length: 20 }, (_, index) => ({ key: `k${index}`, label: "e".repeat(45), description: "d".repeat(900), placeholder: "x", multiline: true, required: index > 0 }));
    expect(ticketQuestionList(many, true, 4_000).length).toBeLessThanOrEqual(4_000);
    expect(ticketQuestionList(many, true, 4_000)).toMatch(/…și încă \d+$/);
    expect(ticketQuestionList(many, false, 1_024)).toContain("*(opțional)*");
    expect(ticketQuestionList(many.slice(0, 2), false, 1_024)).not.toContain("…și");
  });
  it("spune clar când AI-ul nu merge", async () => {
    const client = (create: () => Promise<unknown>) => ({ chat: { completions: { create } } }) as never;
    await expect(suggestTicket("staff", "", flows.staff, "R", client(vi.fn(async () => { throw new Error("x"); })))).rejects.toThrow(TicketAiError);
    await expect(suggestTicket("staff", "", flows.staff, "R", client(async () => ({ choices: [{ message: { content: "nu e json" } }] })))).rejects.toThrow(/nu l-am înțeles/);
    await expect(suggestTicket("staff", "", flows.staff, "R", null)).rejects.toThrow(/cheia OpenAI/);
  });
});
