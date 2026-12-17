import { describe, expect, it, vi } from "vitest";
vi.mock("../db", async (importOriginal) => ({
  ...await importOriginal<typeof import("../db")>(),
  loadTicketProgress: vi.fn(async () => null),
  loadTicketProgressForChannel: vi.fn(async () => []),
}));
import { analysisFlags, analysisRisk, buildMemberAnalysisEmbed, daysBetween, plural, voiceText, type MemberAnalysisInput } from "../member-analysis";
import { summarizeSanctions } from "../staff-copilot";

const GUILD = "1382035307607883816";
const NOW = new Date("2026-12-16T20:00:00Z");
const days = (count: number) => new Date(NOW.getTime() - count * 86_400_000);

const base = (patch: Partial<MemberAnalysisInput> = {}): MemberAnalysisInput => ({
  subject: { id: "585841275765522442", name: "Legion", username: "legion.rc", avatarUrl: null, createdAt: days(900) },
  member: { inGuild: true, joinedAt: days(200), firstJoinAt: days(200), boostingSince: null, roles: [
    { id: GUILD, name: "@everyone", position: 0 }, { id: "77", name: "Membru", position: 3 },
  ] },
  activity: { level: 12, totalXp: 7020, monthlyXp: 860, monthlyPlace: 3 },
  chat: {
    messages: 4821, voiceMinutes: 7385, messages7: 312, voice7: 540, messagesToday: 37, voiceToday: 95,
    messageRank: 2, voiceRank: 5, activeDays: 143, bestDay: { day: "2026-11-28", messages: 388, minutes: 120 },
    since: "2026-06-01", days: [],
  },
  daily: { streak: 6, bestStreak: 14 },
  invites: 9,
  tickets: { open: 0, closed: 2, lastAt: days(5), lastLabel: "Ajutor" },
  sanctions: summarizeSanctions([], NOW),
  cases: { open: 0, appeals: 0 },
  now: NOW,
  ...patch,
});

const sanctions = (items: Array<{ actionType: string; days: number; reason?: string }>) =>
  summarizeSanctions(items.map((item) => ({ actionType: item.actionType, actorId: null, reason: item.reason ?? null, createdAt: days(item.days), status: "closed" as const })), NOW);

describe("analiza membrului", () => {
  it("scrie pluralul românesc cu „de”", () => {
    expect(plural(1, "zi", "zile")).toBe("o zi");
    expect(plural(5, "zi", "zile")).toBe("5 zile");
    expect(plural(23, "zi", "zile")).toBe("23 de zile");
    expect(plural(100, "zi", "zile")).toBe("100 de zile");
    expect(plural(119, "zi", "zile")).toBe("119 zile");
  });

  it("numără zilele și scrie timpul pe voice", () => {
    expect(daysBetween(days(30), NOW)).toBe(30);
    expect(daysBetween(null, NOW)).toBeNull();
    expect(voiceText(45)).toBe("45 min");
    expect(voiceText(200)).toBe("3 h 20 min");
    expect(voiceText(7385)).toBe("123 h");
  });

  it("nu semnalează nimic la un membru vechi și curat", () => {
    expect(analysisFlags(base())).toEqual([]);
    expect(analysisRisk(base()).level).toBe("scazut");
  });

  it("semnalează contul nou, revenirea, sancțiunile și tichetele deschise", () => {
    const flags = analysisFlags(base({
      subject: { ...base().subject, createdAt: days(9) },
      member: { ...base().member, joinedAt: days(2), firstJoinAt: days(120) },
      sanctions: sanctions([{ actionType: "warn", days: 3 }]),
      cases: { open: 1, appeals: 1 },
      tickets: { open: 2, closed: 1, lastAt: days(1), lastLabel: "Ajutor" },
    })).join(" | ");
    expect(flags).toContain("Cont nou, de 9 zile");
    expect(flags).toContain("A intrat pe server săptămâna asta");
    expect(flags).toContain("A mai fost pe server și a revenit");
    expect(flags).toContain("o sancțiune recentă");
    expect(flags).toContain("o cauză deschisă");
    expect(flags).toContain("2 tichete deschise");
  });

  it("ridică riscul la kick sau ban, și la cont nou fără sancțiuni", () => {
    expect(analysisRisk(base({ sanctions: sanctions([{ actionType: "ban", days: 400 }]) })).level).toBe("ridicat");
    expect(analysisRisk(base({ sanctions: sanctions([{ actionType: "warn", days: 2 }]) })).level).toBe("mediu");
    expect(analysisRisk(base({ subject: { ...base().subject, createdAt: days(10) } })).level).toBe("mediu");
  });

  it("spune clar când membrul nu mai e pe server și când nu are activitate", () => {
    const flags = analysisFlags(base({
      member: { ...base().member, inGuild: false },
      chat: { ...base().chat, messages: 0, voiceMinutes: 0 },
    }));
    expect(flags[0]).toContain("Nu mai e pe server");
    expect(flags.join(" ")).not.toContain("Nicio activitate");
  });

  it("pune în mesaj mesajele, voice-ul, sancțiunile și tichetele", () => {
    const embed = buildMemberAnalysisEmbed(base({
      sanctions: sanctions([{ actionType: "warn", days: 3, reason: "spam în general" }, { actionType: "mute", days: 40 }]),
    }), GUILD).toJSON();
    const text = JSON.stringify(embed);
    expect(embed.title).toContain("Legion");
    expect(text).toContain("4.821");
    expect(text).toContain("123 h");
    expect(text).toContain("locul **#3**");
    expect(text).toContain("spam în general");
    expect(text).toContain("Deschise acum: **0**");
    expect(text).toContain("1 avertisment");
    expect(text).toContain("28 nov.");
    expect(text).toContain("<@&77>");
    expect(text).not.toContain(`<@&${GUILD}>`);
    expect(embed.footer?.text).toContain("Risc");
    expect(embed.fields?.every((field) => field.value.length <= 1024)).toBe(true);
  });

  it("scrie frumos și când membrul n-are absolut nimic", () => {
    const embed = buildMemberAnalysisEmbed(base({
      activity: { level: 0, totalXp: 0, monthlyXp: 0, monthlyPlace: null },
      chat: { messages: 0, voiceMinutes: 0, messages7: 0, voice7: 0, messagesToday: 0, voiceToday: 0, messageRank: null, voiceRank: null, activeDays: 0, bestDay: null, since: null, days: [] },
      daily: { streak: 0, bestStreak: 0 }, invites: 0,
      tickets: { open: 0, closed: 0, lastAt: null, lastLabel: null },
    }), GUILD).toJSON();
    const text = JSON.stringify(embed);
    expect(text).toContain("Niciuna. Fără avertismente");
    expect(text).toContain("Niciun ticket deschis");
    expect(text).not.toContain("undefined");
    expect(text).not.toContain("NaN");
  });
});

describe("cuvintele din analiză", () => {
  it("scrie zilele pe românește și sancțiunile pe nume", async () => {
    const { dayText, sanctionCountsText, plural } = await import("../member-analysis");
    expect(dayText("2026-12-14")).toBe("14 dec.");
    expect(dayText(null)).toBe("—");
    expect(sanctionCountsText({ warn: 1, mute: 2, ban: 0 })).toBe("1 avertisment · 2 timeout-uri");
    expect(sanctionCountsText({})).toBe("");
    const { sanctionLineText } = await import("../member-analysis");
    expect(sanctionLineText("• <t:1:d> **warn**: spam")).toBe("• <t:1:d> **avertisment**: spam");
    expect(sanctionLineText("• <t:1:d> **ban**: evaziune")).toContain("**ban**");
    expect(plural(1, "ticket deschis", "tichete deschise", "un")).toBe("un ticket deschis");
  });
});
