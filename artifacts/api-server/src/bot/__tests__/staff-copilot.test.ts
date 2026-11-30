import { describe, expect, it } from "vitest";
import {
  assessTicketCompleteness,
  buildCopilotEmbed,
  copilotAiAvailable,
  fallbackAnalysis,
  guessSubject,
  mergeRisk,
  parseAiAnalysis,
  resolveStaffCopilotOpenAIConfig,
  sanctionRisk,
  summarizeSanctions,
  transcriptForAi,
  type CopilotMessage,
} from "../staff-copilot";

const now = new Date("2026-11-06T12:00:00Z");
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);
const msg = (over: Partial<CopilotMessage>): CopilotMessage => ({
  authorId: "1", authorName: "Ion", staff: false, bot: false, content: "", createdAt: now, ...over,
});

describe("staff copilot", () => {
  it("counts sanctions and ignores other actions", () => {
    const summary = summarizeSanctions([
      { actionType: "warn", reason: "spam", createdAt: daysAgo(2), status: "closed", actorId: "staff-1" },
      { actionType: "mute", reason: null, createdAt: daysAgo(60), status: "closed", actorId: null },
      { actionType: "purge", reason: null, createdAt: daysAgo(1), status: "closed", actorId: null },
    ], now);
    expect(summary.total).toBe(2);
    expect(summary.recent).toBe(1);
    expect(summary.counts).toEqual({ warn: 1, mute: 1 });
    expect(summary.lines[0]).toContain("spam");
  });

  it("rates the history: bans are high, one recent warn is medium, nothing is low", () => {
    expect(sanctionRisk(summarizeSanctions([{ actionType: "ban", reason: null, createdAt: daysAgo(300), status: "closed", actorId: null }], now)).level).toBe("ridicat");
    expect(sanctionRisk(summarizeSanctions([{ actionType: "warn", reason: null, createdAt: daysAgo(3), status: "open", actorId: null }], now)).level).toBe("mediu");
    expect(sanctionRisk(summarizeSanctions([], now)).level).toBe("scazut");
  });

  it("the history can raise the risk, never lower it", () => {
    const low = {
      problem: "p", risk: "scazut" as const, riskWhy: "ok.", recommendation: "r", tips: ["t"],
      ticketCompleteness: "parțial" as const, ticketAssessment: "Lipsesc pași.", missingDetails: [],
    };
    expect(mergeRisk(low, { level: "ridicat", why: "are ban" }).risk).toBe("ridicat");
    expect(mergeRisk(low, { level: "ridicat", why: "are ban" }).riskWhy).toContain("are ban");
    const high = { ...low, risk: "ridicat" as const };
    expect(mergeRisk(high, { level: "scazut", why: null })).toBe(high);
  });

  it("without AI it still finds the problem from the words", () => {
    const scam = fallbackAnalysis({ messages: [msg({ content: "mi-a trimis un link de free nitro si mi-a furat contul" })] });
    expect(scam.risk).toBe("ridicat");
    expect(scam.problem).toMatch(/înșelătorie/);
    const plain = fallbackAnalysis({ messages: [msg({ content: "Salut, cum ajung nivel 10?" })], categoryLabel: "Întrebări" });
    expect(plain.risk).toBe("scazut");
    expect(plain.problem).toContain("cum ajung nivel 10");
    expect(plain.tips[0]).toContain("Preia");
  });

  it("only reads the member's words, not staff or bot messages", () => {
    const result = fallbackAnalysis({ messages: [
      msg({ content: "Bun venit! Nu da click pe linkuri de scam.", bot: true }),
      msg({ content: "Am o problemă cu rolul de verificare", authorId: "2" }),
    ] });
    expect(result.risk).toBe("scazut");
  });

  it("accepts only well formed AI answers", () => {
    expect(parseAiAnalysis(JSON.stringify({
      problem: "x", risk: "mediu", riskWhy: "y", recommendation: "z", tips: ["a", "b"],
      ticketCompleteness: "parțial", ticketAssessment: "Lipsesc pașii.", missingDetails: ["Ce ai încercat?"],
    }))?.risk).toBe("mediu");
    expect(parseAiAnalysis(JSON.stringify({
      problem: "x", risk: "extrem", riskWhy: "y", recommendation: "z", tips: ["a"],
      ticketCompleteness: "parțial", ticketAssessment: "Lipsesc pașii.", missingDetails: [],
    }))).toBeNull();
    expect(parseAiAnalysis("nu e json")).toBeNull();
  });

  it("evaluează completitudinea fără AI și ignoră mesajele staff-ului", () => {
    const result = assessTicketCompleteness({
      reason: null,
      messages: [msg({ content: "Nu merge." }), msg({ content: "Am încercat din nou, apare eroarea 404 după autentificare. https://example.test", staff: true })],
    });
    expect(result.ticketCompleteness).toBe("incomplet");
    expect(result.missingDetails).toContain("Spune ce ai încercat deja sau cum se reproduce problema.");
  });

  it("preferă integrarea OpenAI configurată și suportă cheia directă ca fallback", () => {
    expect(resolveStaffCopilotOpenAIConfig({
      AI_INTEGRATIONS_OPENAI_API_KEY: "integration",
      AI_INTEGRATIONS_OPENAI_BASE_URL: "https://integration.test/v1",
      OPENAI_API_KEY: "direct",
    })).toEqual({ apiKey: "integration", baseURL: "https://integration.test/v1" });
    expect(resolveStaffCopilotOpenAIConfig({ OPENAI_API_KEY: "direct" })).toEqual({ apiKey: "direct" });
    expect(resolveStaffCopilotOpenAIConfig({})).toBeNull();
    expect(copilotAiAvailable()).toBe(resolveStaffCopilotOpenAIConfig() !== null);
  });

  it("labels who wrote what and keeps the end of a long conversation", () => {
    const text = transcriptForAi([
      msg({ content: "început" }),
      ...Array.from({ length: 40 }, (_, i) => msg({ content: `mesaj ${i} ${"x".repeat(300)}` })),
      msg({ content: "sfârșit", staff: true, authorName: "Adina" }),
    ]);
    expect(text.length).toBeLessThan(7_100);
    expect(text).toContain("[STAFF] Adina: sfârșit");
    expect(text).not.toContain("început");
  });

  it("guesses the member: whoever wrote most and is not staff", () => {
    expect(guessSubject([
      msg({ authorId: "s", staff: true }), msg({ authorId: "s", staff: true }), msg({ authorId: "s", staff: true }),
      msg({ authorId: "a" }), msg({ authorId: "b" }), msg({ authorId: "b" }),
    ])).toBe("b");
    expect(guessSubject([msg({ bot: true })])).toBeNull();
  });

  it("builds the embed with ticket, member, activity and sanction details", () => {
    const sanctions = summarizeSanctions([{ actionType: "warn", reason: "spam", createdAt: daysAgo(1), status: "open", actorId: "staff-1" }], now);
    const embed = buildCopilotEmbed({
      analysis: {
        problem: "Cere rol", risk: "mediu", riskWhy: "un warn recent", recommendation: "Verifică rolurile", tips: ["Fii calm"],
        ticketCompleteness: "parțial", ticketAssessment: "Lipsesc detalii.", missingDetails: ["Ce ai încercat?"],
      },
      sanctions,
      subject: {
        id: "42", name: "Ion", createdAt: daysAgo(400), joinedAt: daysAgo(90), roles: ["Moderator"],
      },
      memberInsights: {
        tickets: { total: 2, open: 1, latest: [{ category: "Ajutor", status: "open", openedAt: daysAgo(1) }] },
        activity: { messages: 48, activeDays: 6, voiceMinutes: 120, voiceActiveDays: 3 },
      },
      categoryLabel: "Ajutor", messageCount: 7, usedAi: true,
    }).toJSON();
    expect(embed.fields?.map((field) => field.name)).toEqual([
      "🎯 Problema principală", "📝 Cum a fost completat tichetul", "⚠️ Risc: 🟡 Mediu",
      "👤 Detalii despre membru", "🎫 Tickete anterioare", "📈 Activitate recentă",
      "🛡️ Sancțiuni anterioare", "✅ Recomandare", "💡 Sfaturi pentru staff",
    ]);
    expect(embed.fields?.[6]?.value).toContain("1 ⚠️ avertismente");
    expect(embed.fields?.[1]?.value).toContain("parțial");
    expect(embed.fields?.[3]?.value).toContain("Moderator");
    expect(embed.fields?.[4]?.value).toContain("Total:** 2");
    expect(embed.fields?.[5]?.value).toContain("48 mesaje");
    expect(embed.fields?.[6]?.value).toContain("staff <@staff-1>");
    expect(embed.footer?.text).toContain("Analiză AI");
    expect(embed.footer?.text).toContain("răspuns public în canal");
    expect(embed.footer?.text).not.toContain("doar tu vezi asta");
  });
});
