import { ChannelType } from "discord.js";
import { pool } from "@workspace/db";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../cards", () => ({ renderCard: vi.fn(async () => ({ attachment: Buffer.from("x"), name: "rulebook.gif" })) }));
import { renderCard } from "../cards";
import { DEFAULT_THEME, saveCardTheme, themeFromWish } from "../card-theme";
import { ModerationConfigSchema } from "../../moderation/config";
import { chapterText, chaptersFromGroups, chaptersFromHeadings, loadRulebook, publishRulebook, readRulesFromChannel, penaltiesFromConfig, roman, textPages, decoratedTitle, ruleLines, rulebookPreview, rulebookSchema, saveRulebook, handleRulesAccept, writeRulebook, BASIC_CHAPTERS } from "../rulebook";

const OLD = "# 📜 Regulament\n━━━━━━━━\n**💬 Chat**\n1. Fără injurii.\n2) Fără spam\nSancțiune: mute o oră\n\n**🔊 Voce**\n• Nu striga în microfon";
const G = "880000000000000001", CH = "880000000000000002", CH2 = "880000000000000003";
afterAll(async () => { await pool.query("DELETE FROM bot_state WHERE key = $1", [`rulebook:${G}`]).catch(() => undefined); });

// Fiecare test pornește fără regulament postat: numerele mesajelor de probă se repetă de la un test la altul.
beforeEach(async () => { await pool.query("DELETE FROM bot_state WHERE key = $1", [`rulebook:${G}`]).catch(() => undefined); });

describe("citirea regulilor vechi", () => {
  it("curăță numerele și decorul și recunoaște titlurile", () => {
    expect(ruleLines(OLD).map((line) => [line.text, line.heading])).toEqual([["📜 Regulament", true], ["💬 Chat", true], ["Fără injurii.", false], ["Fără spam", false], ["Sancțiune: mute o oră", false], ["🔊 Voce", true], ["Nu striga în microfon", false]]);
  });
  it("fără AI, titlurile fac capitolele", () => {
    expect(chaptersFromHeadings(ruleLines(OLD))).toEqual([{ title: "💬 Chat", rules: ["Fără injurii.", "Fără spam"], sanction: "mute o oră" }, { title: "🔊 Voce", rules: ["Nu striga în microfon"], sanction: "" }]);
  });
  it("AI-ul doar grupează: textul rămâne original, numerele inventate cad, regulile uitate nu se pierd", () => {
    const chapters = chaptersFromGroups(ruleLines(OLD), { chapters: [{ title: "Chat", rules: [3, 3, 99], sanctions: [5] }] });
    expect(chapters).toEqual([{ title: "Chat", rules: ["Fără injurii."], sanction: "mute o oră" }, { title: "Alte reguli", rules: ["Fără spam", "Nu striga în microfon"], sanction: "" }]);
  });
  it("regulile foarte lungi se împart, dar tot intră în limitele de salvare", () => {
    const words = "cuvant ".repeat(900).trim();
    const chapters = chaptersFromHeadings([{ text: words, heading: false }]);
    expect(chapters.length).toBeGreaterThan(1);
    expect(chapters.flatMap((chapter) => chapter.rules).join(" ")).toBe(words);
    expect(rulebookSchema.safeParse({ channelId: "", chapters }).success).toBe(true);
  });
  it("textul capitolului și numerele romane", () => {
    expect(chapterText({ title: "x", rules: ["a", "b"], sanction: "ban" })).toBe("**1.** a\n**2.** b\n\n⚖️ **Sancțiune:** ban");
    expect([1, 4, 9, 15].map(roman)).toEqual(["I", "IV", "IX", "XV"]);
  });
});

describe("regulamentul scris de AI", () => {
  const config = ModerationConfigSchema.parse({ escalation: { enabled: true, resetAfterDays: 30, levels: [{ level: 1, violations: 1, action: "warn" }, { level: 2, violations: 2, action: "mute", muteMinutes: 60 }, { level: 3, violations: 5, action: "ban" }] } });
  it("treptele sunt cele pe care le aplică botul", () => {
    const { penalties, real } = penaltiesFromConfig(config, "https://codelinked.app/contestatie");
    expect(real).toBe(true);
    expect(penalties.steps).toEqual([{ when: "Prima abatere", action: "warn", detail: "" }, { when: "A doua abatere", action: "mute", detail: "o oră" }, { when: "A cincea abatere", action: "ban", detail: "definitiv" }]);
    expect(penalties.note).toContain("30 de zile");
    expect(penaltiesFromConfig(ModerationConfigSchema.parse({}), "").real).toBe(false);
  });
  it("trimite regulile de acum ca bază; un răspuns stricat nu le șterge", async () => {
    const mine = [{ title: "Ale mele", rules: ["Regula mea"], sanction: "" }];
    const input = { guildName: "R", config, appealUrl: "", current: mine };
    const write = vi.fn(async () => ({ chapters: [1, 2, 3].map((n) => ({ title: `C${n}`, rules: ["r"], sanction: "" })) }));
    const good = await writeRulebook(input, write);
    expect(write).toHaveBeenCalledWith(expect.objectContaining({ reguli_de_acum: mine }));
    expect(good).toMatchObject({ ai: true, penalties: { enabled: true } });
    expect(rulebookSchema.safeParse({ channelId: "", chapters: good.chapters, penalties: good.penalties }).success).toBe(true);
    expect((await writeRulebook(input, async () => ({ prostii: 1 }))).chapters).toEqual(mine);
    expect((await writeRulebook({ ...input, current: [] }, async () => null)).chapters).toEqual(BASIC_CHAPTERS);
    expect(rulebookSchema.safeParse({ channelId: "", chapters: BASIC_CHAPTERS }).success).toBe(true);
  });
});

function world() {
  let next = 0;
  const make = (id: string) => {
    const messages = new Map<string, any>();
    const channel: any = { id, name: id, guildId: G, type: ChannelType.GuildText, permissionsFor: () => ({ has: () => true }), messages: { fetch: async (what: any) => typeof what === "string" ? messages.get(what) ?? Promise.reject(new Error("404")) : messages } };
    channel.add = (payload: any, content = "") => {
      const key = `8900000000000000${String(++next).padStart(2, "0")}`;
      const message: any = { id: key, url: `u/${key}`, content, embeds: [], payload, createdTimestamp: next, edit: vi.fn(async (value: any) => { message.payload = value; return message; }), delete: vi.fn(async () => { messages.delete(key); }) };
      messages.set(key, message); return message;
    };
    channel.send = vi.fn(async (payload: any) => channel.add(payload)); channel.stored = messages;
    return channel;
  };
  const channels: Record<string, any> = { [CH]: make(CH), [CH2]: make(CH2) };
  const guild = { id: G, name: "Regatul", members: { me: {} }, channels: { fetch: async (id: string) => channels[id] ?? null } };
  for (const channel of Object.values(channels)) channel.guild = guild;
  return { channels, client: { isReady: () => true, guilds: { fetch: async () => guild }, channels: { fetch: async (id: string) => channels[id] } } as never };
}
const chapter = (title: string) => ({ title, rules: ["regula"], sanction: "" });

describe("tema pergamentelor", () => {
  it("ia de la AI doar culori adevărate", async () => {
    const ice = { ...DEFAULT_THEME, name: "Gheață", paper: "#D6EBF7", motion: "snow" };
    expect(await themeFromWish("gheață", DEFAULT_THEME, async () => ice)).toEqual({ ...ice, paper: "#d6ebf7" });
    await expect(themeFromWish("x", DEFAULT_THEME, async () => ({ ...ice, paper: "albastru" }))).rejects.toThrow("tema acum");
    await expect(themeFromWish("x", DEFAULT_THEME, async () => null)).rejects.toThrow("tema acum");
  });
  it("tema aleasă ajunge pe pergamentele postate și se păstrează", async () => {
    const { client } = world();
    const theme = { ...DEFAULT_THEME, name: "Gheață", seal: "#1f6fb2" };
    await saveCardTheme(G, theme);
    await saveRulebook(G, { channelId: CH, chapters: [chapter("A")] });
    vi.mocked(renderCard).mockClear();
    const { book } = await publishRulebook(client, G);
    // Pozele își iau tema după server; cardul de text ia culoarea sigiliului.
    for (const [, guildId] of vi.mocked(renderCard).mock.calls) expect(guildId).toBe(G);
    expect(book.posted?.messageIds).toHaveLength(2);
    await saveCardTheme(G, DEFAULT_THEME);
  });
});

describe("Am citit și accept", () => {
  const role = (over: object = {}) => ({ id: "990000000000000001", name: "Citit", managed: false, permissions: { has: () => false }, comparePositionTo: () => -1, ...over });
  const setRole = (channels: Record<string, any>, value: any) => {
    const guild = channels[CH].guild;
    guild.members.me = { permissions: { has: () => true }, roles: { highest: {} } };
    guild.roles = { fetch: async () => value, create: vi.fn(async () => role()) };
    return guild;
  };
  it("face singur rolul, pune butonul doar pe ultimul mesaj și refuză un rol cu puteri", async () => {
    const { channels, client } = world();
    const guild = setRole(channels, role());
    await saveRulebook(G, { channelId: CH, chapters: [chapter("A"), chapter("B")], accept: { enabled: true, roleId: "" } });
    const { book } = await publishRulebook(client, G);
    expect(book.accept.roleId).toBe("990000000000000001");
    expect(guild.roles.create).toHaveBeenCalledWith(expect.objectContaining({ permissions: [] }));
    expect(channels[CH].send.mock.calls.map(([payload]: any) => payload.components.length)).toEqual([0, 0, 1]);
    setRole(channels, role({ permissions: { has: () => true } }));
    await expect(publishRulebook(client, G)).rejects.toThrow("permisiuni de staff");
  });
  it("dă rolul o singură dată", async () => {
    const { channels } = world();
    const guild = setRole(channels, role());
    await saveRulebook(G, { channelId: CH, chapters: [chapter("A")], accept: { enabled: true, roleId: "990000000000000001" } });
    const has = new Set<string>();
    const add = vi.fn(async (value: any) => { has.add(value.id); });
    guild.members.fetch = async () => ({ roles: { cache: has, add } });
    const press = async () => { const editReply = vi.fn(async (_text: string) => undefined); await handleRulesAccept({ customId: "rules_accept", guild, user: { id: "1" }, deferReply: vi.fn(), editReply } as never); return editReply.mock.calls[0]![0]; };
    expect(await press()).toContain("ai primit rolul");
    expect(await press()).toContain("deja");
    expect(add).toHaveBeenCalledTimes(1);
  });
});

describe("previzualizarea", () => {
  it("desenează pergamentul adevărat o singură dată și refuză altceva", async () => {
    vi.mocked(renderCard).mockClear();
    const card = { kind: "rulebook", number: "IV", title: "Voce", note: "" };
    await Promise.all(Array.from({ length: 5 }, () => rulebookPreview(card)));
    expect(renderCard).toHaveBeenCalledTimes(1);
    await Promise.all(Array.from({ length: 6 }, (_, index) => rulebookPreview({ ...card, title: `T${index}` })));
    expect(renderCard).toHaveBeenCalledTimes(7);
    await expect(rulebookPreview({ kind: "ban", name: "x" })).rejects.toThrow();
  });
});

describe("postarea", () => {
  it("postează în ordine, apoi editează aceleași mesaje, adaugă și șterge ce e în plus", async () => {
    const { channels, client } = world();
    const old = channels[CH].add({}, OLD);
    await saveRulebook(G, { channelId: CH, chapters: [chapter("A"), chapter("B")], style: "scroll" });
    const first = await publishRulebook(client, G);
    expect(first.book.posted?.messageIds).toHaveLength(3);
    expect(channels[CH].send).toHaveBeenCalledTimes(3);

    // Citirea sare peste mesajele puse de bot.
    const read = await readRulesFromChannel(client, G, CH, async () => null);
    expect(read.chapters.map((item) => item.title)).toEqual(["💬 Chat", "🔊 Voce"]);

    await saveRulebook(G, { channelId: CH, chapters: [chapter("A2")], style: "scroll" });
    const second = await publishRulebook(client, G);
    expect(second.book.posted?.messageIds).toEqual(first.book.posted!.messageIds.slice(0, 2));
    expect(channels[CH].send).toHaveBeenCalledTimes(3);
    expect(channels[CH].stored.size).toBe(3);
    expect(old.delete).not.toHaveBeenCalled();
  });

  it("treptele vin ultimele, ca pergament", async () => {
    const { channels, client } = world();
    await saveRulebook(G, { channelId: CH, chapters: [chapter("A")], style: "scroll", penalties: { enabled: true, note: "Contestă în tichet.", steps: [{ when: "Prima abatere", action: "mute", detail: "o oră" }] } });
    await publishRulebook(client, G);
    expect(channels[CH].send).toHaveBeenCalledTimes(3);
    const last = channels[CH].send.mock.calls[2][0];
    expect(last.files).toHaveLength(1);
    expect(last.embeds[0].data.description).toBe("🔇 **Prima abatere** ➜ Mute · o oră\n\n> Contestă în tichet.");
    // Titlul e pe pergament, deci scrisul de sub el începe direct cu regulile.
    expect(channels[CH].send.mock.calls[1][0].embeds[0].data.description).toBe("**1.** regula");
  });

  it("doar scris: fără poze, iar trecerea de la pergament le scoate", async () => {
    const { channels, client } = world();
    const penalties = { enabled: true, note: "Contestă.", steps: [{ when: "Prima abatere", action: "ban" as const, detail: "definitiv" }] };
    await saveRulebook(G, { channelId: CH, chapters: [chapter("Voce")], style: "scroll", penalties });
    await publishRulebook(client, G);
    await saveRulebook(G, { channelId: CH, chapters: [chapter("Voce")], style: "text", penalties });
    await publishRulebook(client, G);
    const now = [...channels[CH].stored.values()].map((message: any) => message.payload);
    expect(now).toHaveLength(3);
    for (const payload of now) expect(payload).toMatchObject({ files: [], attachments: [] });
    expect(now[0].embeds[0].data.description).toContain("# 📜 Regulament");
    expect(now[1].embeds[0].data.description).toBe("## 🎙️ Voce\n**1.** regula");
    expect(now[2].embeds[0].data.description).toContain("⛔ **Prima abatere** ➜ Ban · definitiv");
  });

  it("cel mai lung regulament permis încape în mesajele Discord", () => {
    const long = { title: "T".repeat(60), rules: Array(6).fill("x".repeat(600)), sanction: "s".repeat(300) };
    const pages = textPages("R".repeat(100), Array(15).fill(long), { enabled: true, note: "n\n".repeat(499), steps: Array(5).fill({ when: "w".repeat(40), action: "ban", detail: "d".repeat(40) }) });
    for (const page of pages) expect(page.data.description!.length).toBeLessThanOrEqual(4096);
    expect(decoratedTitle("🔥 Al meu")).toBe("🔥 Al meu");
  });

  it("mutat în alt canal sau cu un mesaj șters: se pune din nou, fără dubluri", async () => {
    const { channels, client } = world();
    await saveRulebook(G, { channelId: CH, chapters: [chapter("A"), chapter("B")], style: "scroll" });
    const first = await publishRulebook(client, G);
    channels[CH].stored.delete(first.book.posted!.messageIds[1]);
    await publishRulebook(client, G);
    expect(channels[CH].stored.size).toBe(3);
    await saveRulebook(G, { channelId: CH2, chapters: [chapter("A")], style: "scroll" });
    await publishRulebook(client, G);
    expect(channels[CH].stored.size).toBe(0);
    expect(channels[CH2].stored.size).toBe(2);
  });

  it("dacă pică la mijloc, ține minte ce a postat", async () => {
    const { channels, client } = world();
    await saveRulebook(G, { channelId: CH, chapters: [chapter("A"), chapter("B")], style: "scroll" });
    const send = channels[CH].send.getMockImplementation();
    let calls = 0;
    channels[CH].send.mockImplementation(async (payload: unknown) => { if (++calls === 3) throw new Error("Discord"); return send(payload); });
    await expect(publishRulebook(client, G)).rejects.toThrow("Discord");
    expect((await loadRulebook(G)).posted?.messageIds).toHaveLength(2);
    await publishRulebook(client, G);
    expect(channels[CH].stored.size).toBe(3);
  });
});
