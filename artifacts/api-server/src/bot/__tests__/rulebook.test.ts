import { ChannelType } from "discord.js";
import { pool } from "@workspace/db";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../cards", () => ({ renderCard: vi.fn(async () => ({ attachment: Buffer.from("x"), name: "hall.gif" })) }));
import { renderCard } from "../cards";
import { DEFAULT_THEME, drawPreview, saveCardTheme, themeFromWish } from "../card-theme";
import { ModerationConfigSchema } from "../../moderation/config";
import { chapterText, chaptersFromGroups, chaptersFromHeadings, loadRulebook, publishRulebook, readRulesFromChannel, penaltiesFromConfig, ruleLines, rulebookSchema, saveRulebook, handleRulesAccept, writeRulebook, BASIC_CHAPTERS } from "../rulebook";
import { chapterHalls, decoratedTitle, roman, rulePages } from "../rulebook-text";
import { componentIds, panelNodes, panelView } from "../panel-view";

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
/** Tot ce scrie într-un mesaj trimis, pe rânduri. */
const written = (payload: any): string => panelNodes(payload.components).map((node) => node.content).filter(Boolean).join("\n");

describe("tema pozelor", () => {
  it("ia de la AI doar culori adevărate", async () => {
    const ice = { ...DEFAULT_THEME, name: "Gheață", glow: "#1F5F96", motion: "snow" };
    // Hârtia din temele vechi nu mai are unde se vedea.
    expect(await themeFromWish("gheață", DEFAULT_THEME, async () => ({ ...ice, paper: "#d6ebf7" }))).toEqual({ ...ice, glow: "#1f5f96" });
    await expect(themeFromWish("x", DEFAULT_THEME, async () => ({ ...ice, glow: "albastru" }))).rejects.toThrow("tema acum");
    await expect(themeFromWish("x", DEFAULT_THEME, async () => null)).rejects.toThrow("tema acum");
  });
  it("tema aleasă ajunge pe pozele postate și pe culoarea lor", async () => {
    const { channels, client } = world();
    const theme = { ...DEFAULT_THEME, name: "Gheață", glow: "#1f5f96" };
    await saveCardTheme(G, theme);
    await saveRulebook(G, { channelId: CH, chapters: [chapter("A")] });
    vi.mocked(renderCard).mockClear();
    const { book } = await publishRulebook(client, G);
    // Pozele își iau tema după server; mesajele cu lumină caldă iau culoarea ei.
    for (const [, guildId] of vi.mocked(renderCard).mock.calls) expect(guildId).toBe(G);
    expect(channels[CH].send.mock.calls.map(([payload]: any) => payload.components[0].accent_color)).toEqual([0x1f5f96, 0x1f5f96]);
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
    expect(channels[CH].send.mock.calls.map(([payload]: any) => componentIds(payload.components))).toEqual([[], [], ["rules_accept"]]);
    expect(written(channels[CH].send.mock.calls[2][0])).toContain("primești rolul <@&990000000000000001>");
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
  it("desenează o sală o singură dată", async () => {
    vi.mocked(renderCard).mockClear();
    const card = { kind: "hall", scene: "voice", number: "IV", title: "Voce" };
    await Promise.all(Array.from({ length: 5 }, () => drawPreview(card)));
    expect(renderCard).toHaveBeenCalledTimes(1);
    await Promise.all(Array.from({ length: 6 }, (_, index) => drawPreview({ ...card, title: `T${index}` })));
    expect(renderCard).toHaveBeenCalledTimes(7);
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

  it("cuprinsul duce la fiecare capitol, iar treptele vin ultimele", async () => {
    const { channels, client } = world();
    await saveRulebook(G, { channelId: CH, chapters: [chapter("Voce"), chapter("Chat")], style: "scroll", penalties: { enabled: true, note: "Abaterile se uită după o lună.\nContestă în tichet.", steps: [{ when: "Prima abatere", action: "mute", detail: "o oră" }] } });
    const { book } = await publishRulebook(client, G);
    const sent = channels[CH].send.mock.calls.map(([payload]: any) => payload), ids = book.posted!.messageIds;
    expect(sent).toHaveLength(4);
    expect(sent.every((payload: any) => payload.files.length === 1 && payload.embeds === undefined)).toBe(true);
    expect(written(sent[3])).toBe(`🔇 **Prima abatere** ➜ Mute · o oră\n> ♻️ Abaterile se uită după o lună.\n> 🕊️ Contestă în tichet.\n-# 👆 [Citește de la început](https://discord.com/channels/${G}/${CH}/${ids[0]})`);
    // Titlul e pe sală, deci scrisul de sub ea începe direct cu regulile.
    expect(written(sent[1])).toBe("**1.** regula");
    // La început nu există mesajele; după ce sunt puse toate, coperta primește legăturile.
    expect(written(sent[0])).not.toContain("https://");
    const cover = written(channels[CH].stored.get(ids[0]).payload);
    expect(cover).toContain("## 👋 Bine ai venit pe Regatul!");
    ids.slice(1).forEach((id) => expect(cover).toContain(`https://discord.com/channels/${G}/${CH}/${id}`));
    // Un emoji în textul legăturii o strică pe Discord.
    for (const label of cover.matchAll(/\[([^\]]+)\]\(/g)) expect(label[1]).not.toMatch(/\p{Extended_Pictographic}/u);
    expect(cover).toContain("🎙️ [Voce](");
    // La actualizare, legăturile sunt deja bune: o singură editare de fiecare mesaj.
    const messages = ids.map((id) => channels[CH].stored.get(id)), before = messages.map((message) => message.edit.mock.calls.length);
    await publishRulebook(client, G);
    expect(messages.map((message, index) => message.edit.mock.calls.length - before[index]!)).toEqual([1, 1, 1, 1]);
    expect(messages[0].edit.mock.calls.at(-1)![0]).toMatchObject({ content: null, embeds: [], attachments: [] });
  });

  it("doar scris: fără poze, iar trecerea de la poze le scoate", async () => {
    const { channels, client } = world();
    const penalties = { enabled: true, note: "Contestă.", steps: [{ when: "Prima abatere", action: "ban" as const, detail: "definitiv" }] };
    await saveRulebook(G, { channelId: CH, chapters: [chapter("Voce")], style: "scroll", penalties });
    await publishRulebook(client, G);
    await saveRulebook(G, { channelId: CH, chapters: [chapter("Voce")], style: "text", penalties });
    await publishRulebook(client, G);
    const now = [...channels[CH].stored.values()].map((message: any) => message.payload);
    expect(now).toHaveLength(3);
    for (const payload of now) { expect(payload).toMatchObject({ files: [], attachments: [] }); expect(JSON.stringify(payload.components)).not.toContain("attachment://"); }
    expect(written(now[0])).toContain("### 🧭 Cuprins");
    expect(written(now[1])).toBe("## 🎙️ Voce\n**1.** regula");
    expect(written(now[2])).toContain("## ⚖️ Ce primești dacă încalci\n⛔ **Prima abatere** ➜ Ban · definitiv");
  });

  it("cel mai lung regulament permis încape, fără să se piardă nicio regulă", () => {
    const long = { title: "T".repeat(60), rules: Array.from({ length: 6 }, (_, index) => `${index}${"x".repeat(599)}`), sanction: "s".repeat(300) };
    const pages = rulePages({ server: "R".repeat(100), chapters: Array(15).fill(long), penalties: { enabled: true, note: "n\n".repeat(499), steps: Array(5).fill({ when: "w".repeat(40), action: "ban", detail: "d".repeat(40) }) }, accept: "<@&990000000000000001>", link: () => `https://discord.com/channels/${G}/${CH}/${CH2}` });
    expect(pages).toHaveLength(1 + 15 * 2 + 1);
    for (const page of pages) {
      const text = panelNodes(panelView({ color: 1, image: null, title: page.title, body: page.body, blocks: page.blocks, foot: page.foot }).components as unknown[]).map((node) => String(node.content ?? "")).join("");
      expect(text.length).toBeLessThanOrEqual(4_000);
      for (const part of [page.body, ...page.blocks]) expect(text).toContain(part.trim());
    }
    expect(pages.flatMap((page) => page.body.match(/\*\*\d+\.\*\* \d/g) ?? [])).toHaveLength(15 * 6);
    // A doua parte a unui capitol lung nu mai are sală, dar spune al cui e.
    expect(pages[2]).toMatchObject({ hall: null, title: `📖 ${"T".repeat(60)} · urmare` });
  });

  it("fiecare capitol are sala lui, iar cele cu același subiect nu se repetă", () => {
    expect(chapterHalls(["Respectul", "Comportamentul", "Chatul", "Diverse", "Altele", "Încă ceva"]).map((hall) => hall.scene)).toEqual(["respect", "scroll", "chat", "hourglass", "lantern", "lantern"]);
    expect(decoratedTitle("🔥 Al meu")).toBe("🔥 Al meu");
  });

  it("un mesaj vechi, cu embed, trece pe forma nouă; dacă Discord nu-l lasă, se pun altele în ordine", async () => {
    const { channels, client } = world();
    await saveRulebook(G, { channelId: CH, chapters: [chapter("A"), chapter("B")], style: "scroll" });
    const first = await publishRulebook(client, G), old = first.book.posted!.messageIds.map((id) => channels[CH].stored.get(id));
    for (const message of old) message.edit.mockImplementation(async () => { throw Object.assign(new Error("Invalid Form Body"), { code: 50035 }); });
    const second = await publishRulebook(client, G);
    expect(channels[CH].stored.size).toBe(3);
    expect(second.book.posted!.messageIds).toEqual([...channels[CH].stored.keys()]);
    expect(second.book.posted!.messageIds.some((id) => first.book.posted!.messageIds.includes(id))).toBe(false);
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
