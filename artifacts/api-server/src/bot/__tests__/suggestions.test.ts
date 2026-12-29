import { beforeAll, describe, expect, it, vi } from "vitest";
import { pool } from "@workspace/db";
import { ModerationConfigSchema } from "../../moderation/config";
import { componentIds, panelNodes } from "../panel-view";
import { castVote, ensureSuggestionsTables, handleSuggestionButton, ideaLabel, ideasView, listIdeas, suggestionEmbed, suggestionRows, suggestionsIntro, updateSuggestionsIntro, voteCounts, type Idea } from "../suggestions";
import { SUGGESTIONS_TEXTS } from "../suggestions-text";

const settings = (own: Record<string, unknown> = {}) => ModerationConfigSchema.parse({ suggestions: { enabled: true, channelId: "123456789012345678", ...own } }).suggestions;
const written = (payload: { components: readonly unknown[] }) => panelNodes(payload.components).map((node) => node.content).filter(Boolean).join("\n");
const idea = (own: Partial<Idea>): Idea => ({
  id: 7, guildId: "1", channelId: "2", messageId: "3", authorId: "4", body: "Un canal de muzică", status: "open", decidedBy: null, reason: null, forwardedAt: null, createdAt: new Date(), up: 0, down: 0, mine: 0, ...own,
});

describe("suggestion box", () => {
  it("is off by default with sensible rules", () => {
    const config = ModerationConfigSchema.parse({});
    expect(config.suggestions).toEqual({ enabled: false, channelId: null, postChannelId: null, staffChannelId: null, threshold: 10, threads: true, cooldownMinutes: 10, title: null, text: null, imageUrl: "" });
  });

  it("shows votes, the score and who decided, and closes the vote after a decision", () => {
    const open = suggestionEmbed({ id: 7, body: "Un canal de muzică", status: "open", decidedBy: null, reason: null }, { name: "Ana" }, { up: 5, down: 2 }).toJSON();
    expect(open.fields?.[1]?.value).toContain("scor **+3**");
    expect(suggestionRows(7, { up: 5, down: 2 }, "open")).toHaveLength(2);
    const closed = suggestionRows(7, { up: 5, down: 2 }, "accepted");
    expect(closed).toHaveLength(1);
    expect(closed[0]!.components.every((button) => button.toJSON().disabled)).toBe(true);
    const done = suggestionEmbed({ id: 7, body: "x", status: "rejected", decidedBy: "1", reason: "Există deja" }, { name: "Ana" }, { up: 0, down: 0 }).toJSON();
    expect(done.fields?.at(-1)?.value).toContain("Există deja");
  });
});

describe("mesajul cu butonul", () => {
  it("scrie regulile adevărate ale serverului", () => {
    const plain = suggestionsIntro(settings());
    expect(componentIds(plain.components)).toEqual(["sugg_new", "sugg_list"]);
    expect(written(plain)).toContain(SUGGESTIONS_TEXTS.title);
    for (const part of ["Staff-ul o acceptă sau o respinge", "Fiecare idee are discuția ei", "la **10 minute**"]) expect(written(plain)).toContain(part);
    const other = written(suggestionsIntro(settings({ staffChannelId: "223456789012345678", postChannelId: "323456789012345678", threshold: 20, threads: false, cooldownMinutes: 0 })));
    expect(other).toContain("Cu **20 de voturi** 👍 peste 👎 ajunge la staff");
    expect(other).toContain("Ideile apar în <#323456789012345678>\n");
    expect(other).not.toContain("⏳");
  });

  it("textele și poza serverului au întâietate", () => {
    const own = suggestionsIntro(settings({ title: "Idei", text: "Spune-ne ceva", imageUrl: "https://x.test/a.png" }), "attachment://hall.gif");
    expect(written(own)).toContain("## Idei\nSpune-ne ceva");
    expect(JSON.stringify(own)).toContain("https://x.test/a.png");
    expect(JSON.stringify(own)).not.toContain("hall.gif");
    expect(JSON.stringify(suggestionsIntro(settings(), "attachment://hall.gif"))).toContain("attachment://hall.gif");
  });

  it("actualizarea păstrează mesajul; dacă Discord cere altul, îl fixează", async () => {
    const pin = vi.fn(async () => undefined), bot = { id: "9" };
    const channel = { guild: { id: "1" }, isTextBased: () => true, send: vi.fn(async () => ({ id: "56" })), messages: { fetchPins: async () => ({ items: [{ message }] }), fetch: vi.fn(async () => ({ pin })) } };
    const message = { id: "55", author: bot, components: suggestionsIntro(settings()).components, channel, edit: vi.fn(async (_payload: unknown) => undefined as unknown), delete: vi.fn(async () => undefined), flags: { has: () => false } };
    const guild = { client: { user: bot }, channels: { fetch: async () => channel } } as never;
    expect(await updateSuggestionsIntro(guild, settings())).toBe(true);
    expect(message.edit.mock.calls[0]![0]).toMatchObject({ content: null, embeds: [], attachments: [] });
    expect(pin).not.toHaveBeenCalled();
    message.edit.mockRejectedValueOnce(Object.assign(new Error("Invalid Form Body"), { code: 50035 }));
    expect(await updateSuggestionsIntro(guild, settings())).toBe(true);
    expect(channel.send).toHaveBeenCalledTimes(1);
    expect(message.delete).toHaveBeenCalledTimes(1);
    expect(pin).toHaveBeenCalledTimes(1);
    expect(await updateSuggestionsIntro(guild, settings({ enabled: false }))).toBe(false);
  }, 15_000);
});

describe("„Ce se votează?”", () => {
  it("face legături curate din textul ideii", () => {
    expect(ideaLabel(idea({ body: "🎵 Un canal [tare](https://x.test/y) <:foc:123> de\n**muzică**" }))).toBe("Un canal tare de muzică");
    expect(ideaLabel(idea({ body: "🔥🔥 https://x.test" }))).toBe("Ideea #7");
    expect(ideaLabel(idea({ body: "a".repeat(200) })).length).toBe(60);
  });

  it("arată scorul, votul celui care întreabă și ideile lui", () => {
    const text = written(ideasView([idea({ up: 5, down: 2, mine: 1 }), idea({ id: 8, body: "Alt canal", down: 1 })], [idea({ status: "accepted" }), idea({ id: 9, body: "Joc nou", up: 1 })]));
    expect(text).toContain("> 🥇 [Un canal de muzică](https://discord.com/channels/1/2/3) · **+3** · ai votat 👍");
    expect(text).toContain("> 🥈 [Alt canal](https://discord.com/channels/1/2/3) · **-1**");
    expect(text).toContain("> ✅ [Un canal de muzică](https://discord.com/channels/1/2/3) · acceptată");
    expect(text).toContain("> 🗳️ [Joc nou](https://discord.com/channels/1/2/3) · la vot, **+1**");
    expect(written(ideasView([], []))).toContain("Nicio idee la vot acum");
  });
});

describe.skipIf(!process.env.DATABASE_URL)("suggestion votes", () => {
  beforeAll(async () => {
    await ensureSuggestionsTables();
    await pool.query("DELETE FROM suggestion_votes WHERE suggestion_id = 999001");
  });

  it("one vote per member: the same button again takes it back, the other one switches it", async () => {
    expect(await castVote(999001, "u1", 1)).toBe(1);
    expect(await castVote(999001, "u2", 1)).toBe(1);
    expect(await voteCounts(999001)).toEqual({ up: 2, down: 0 });
    expect(await castVote(999001, "u1", -1)).toBe(-1);
    expect(await voteCounts(999001)).toEqual({ up: 1, down: 1 });
    expect(await castVote(999001, "u1", -1)).toBe(0);
    expect(await voteCounts(999001)).toEqual({ up: 1, down: 0 });
  });

  it("pune întâi ideile cele mai dorite și știe ce a votat fiecare", async () => {
    const guild = "test-idei";
    await pool.query("DELETE FROM suggestion_votes WHERE suggestion_id IN (SELECT id FROM suggestions WHERE guild_id = $1)", [guild]);
    await pool.query("DELETE FROM suggestions WHERE guild_id = $1", [guild]);
    const add = async (body: string, author: string, status = "open", message: string | null = "1") =>
      Number((await pool.query<{ id: string }>("INSERT INTO suggestions (guild_id, channel_id, message_id, author_id, body, status) VALUES ($1, '2', $2, $3, $4, $5) RETURNING id", [guild, message, author, body, status])).rows[0]!.id);
    const calm = await add("liniște", "u1"), loved = await add("dorită", "u2"), hated = await add("nedorită", "u1");
    await add("hotărâtă", "u1", "accepted"); await add("nepostată", "u1", "open", null);
    await castVote(loved, "u1", 1); await castVote(loved, "u3", 1); await castVote(hated, "u3", -1);
    const open = await listIdeas(guild, "u3", "open", 8);
    expect(open.map(({ id, up, down, mine }) => [id, up, down, mine])).toEqual([[loved, 2, 0, 1], [calm, 0, 0, 0], [hated, 0, 1, -1]]);
    expect((await listIdeas(guild, "u1", "own", 5)).map(({ body }) => body).sort()).toEqual(["hotărâtă", "liniște", "nedorită"]);
    // Butonul: o idee ștearsă de pe Discord nu mai apare în listă.
    await pool.query("UPDATE suggestions SET message_id = 'sters' WHERE id = $1", [calm]);
    const editReply = vi.fn(async (_payload: { components: unknown[] }) => undefined);
    const fetch = async (id: string) => { if (id === "sters") throw Object.assign(new Error("Unknown Message"), { code: 10008 }); return {}; };
    await handleSuggestionButton({ customId: "sugg_list", user: { id: "u3" }, deferReply: vi.fn(async () => undefined), editReply, guild: { id: guild, channels: { fetch: async () => ({ isTextBased: () => true, messages: { fetch } }) } } } as never);
    const shown = written(editReply.mock.calls[0]![0]);
    expect(shown).toContain("🥇 [dorită]");
    expect(shown).toContain("🥈 [nedorită]");
    expect(shown).not.toContain("liniște");
    expect(shown).not.toContain("Ideile tale");
  });
});
