import { beforeAll, describe, expect, it, vi } from "vitest";
import { pool } from "@workspace/db";
import { addCard, avatarOf, renderCard } from "../cards";
import { externalTicketCard } from "../external-ticket-rating";
import { DEFAULT_SUPPORT_TICKETS_CONFIG, askForRating, handleSupportTicketInteraction } from "../support-tickets";
import { postTicketPanelIfMissing, ticketProgressBar } from "../ticket-ui";
import { TICKET_LOBBY_TOPIC, ownedTicketTopic } from "../ticket-lobby";

const maria = { displayName: "Maria", displayAvatarURL: () => "", user: { bot: false } };
const guild = { id: "g1", name: "Regatul", members: { me: {}, cache: new Map(), fetch: vi.fn(async () => maria) }, channels: { fetch: vi.fn(async () => null) } };
const closed = { id: 7, guild_id: "g1", channel_id: "c1", opener_id: "999999999", category_id: "ext:appeal", category_label: "Contestație", rated_staff_id: "555555555", rating: 4,
  opened_at: new Date(Date.now() - 134 * 60_000), closed_at: new Date() };

describe("biletele tichetelor", () => {
  // Prima încărcare a modulelor de desen e lentă doar în teste.
  beforeAll(async () => { await avatarOf(null); await renderCard({ kind: "ticket", id: 1, type: "staff", label: "x", name: "x", avatar: null }); }, 30_000);

  it("întrebarea cu stele pleacă imediat, biletul închis intră apoi în ea, iar fără date despre durată rămâne simplă", async () => {
    const query = vi.spyOn(pool, "query").mockResolvedValue({ rows: [] } as never);
    const edit = vi.fn(async (_payload: { files: Array<{ name: string }> }) => ({}));
    const send = vi.fn(async (_payload: { files?: Array<{ name: string }>; embeds: unknown[] }) => ({ edit }));
    const client = { guilds: { cache: new Map([["g1", guild]]) }, users: { fetch: async () => ({ send }) } };
    try {
      expect(await askForRating(client as never, DEFAULT_SUPPORT_TICKETS_CONFIG, closed, "555555555", "Regatul", null)).toBe("dm");
      expect(send.mock.calls[0]![0].files).toBeUndefined();
      expect(edit).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(edit).toHaveBeenCalledTimes(1), 20_000);
      expect(edit.mock.calls[0]![0].files[0]!.name).toBe("ticket-done.gif");
      await askForRating(client as never, DEFAULT_SUPPORT_TICKETS_CONFIG, { id: 8, opener_id: "999999999", category_label: "x" }, "555555555", "Regatul", null);
      expect(send.mock.calls[1]![0].files).toBeUndefined();
      expect(send.mock.calls[1]![0].embeds).toHaveLength(1);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(edit).toHaveBeenCalledTimes(1);
    } finally { query.mockRestore(); }
  }, 30_000);

  it("cine dă stelele înainte să fie gata biletul îl vede doar pe cel cu stele", async () => {
    const drawn: Array<(card: { attachment: Buffer; name: string } | null) => void> = [];
    const make = () => new Promise<{ attachment: Buffer; name: string } | null>((resolve) => { drawn.push(resolve); });
    const first = { edit: vi.fn(async () => undefined) }, second = { edit: vi.fn(async () => undefined) };
    addCard(first, make, { key: "t" });
    addCard(second, make, { key: "t", replace: true });
    for (const done of drawn) done({ attachment: Buffer.from("x"), name: "ticket-done.gif" });
    await vi.waitFor(() => expect(second.edit).toHaveBeenCalledWith({ files: [{ attachment: Buffer.from("x"), name: "ticket-done.gif" }], attachments: [] }));
    expect(first.edit).not.toHaveBeenCalled();
    // Mesajul șters sau desenul picat nu strică nimic.
    addCard(undefined, make);
    addCard({ edit: async () => { throw new Error("mesaj șters"); } }, async () => ({ attachment: Buffer.from("x"), name: "a.gif" }));
    addCard(first, async () => { throw new Error("n-a ieșit"); });
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

  it("după evaluare, biletul e înlocuit cu cel cu stelele aprinse", async () => {
    const query = vi.spyOn(pool, "query").mockImplementation(async (sql) => ({ rows: String(sql).includes("SET rating =") ? [closed] : [] }) as never);
    const editReply = vi.fn(async (_payload: unknown) => ({}));
    try {
      await handleSupportTicketInteraction({
        customId: "tichet_rate_7_4", isButton: () => true, user: { id: "999999999" }, channelId: "dm", message: { attachments: new Map([["1", {}]]) },
        client: { guilds: { cache: new Map([["g1", guild]]) }, users: { fetch: async () => null } }, update: vi.fn(), reply: vi.fn(), editReply,
      } as never);
      await vi.waitFor(() => expect(editReply).toHaveBeenCalledTimes(1), 20_000);
      expect(editReply.mock.calls[0]![0]).toMatchObject({ files: [{ name: "ticket-done.gif" }], attachments: [] });
    } finally { query.mockRestore(); }
  }, 30_000);

  it("la deschidere apare în tichetul privat, dar nu în canalul public", async () => {
    const channel = (topic: string, allowed = true) => ({ id: "c9", guildId: "g1", parentId: null, topic, guild, client: { guilds: { cache: new Map() } }, isTextBased: () => true, permissionsFor: () => ({ has: () => allowed }) });
    expect(await externalTicketCard(channel(TICKET_LOBBY_TOPIC), "staff")).toBeNull();
    expect(await externalTicketCard(channel(ownedTicketTopic("staff", "999999999"), false), "staff")).toBeNull();
    expect((await externalTicketCard(channel(ownedTicketTopic("staff", "999999999")), "staff"))?.name).toBe("ticket.gif");
  }, 15_000);

  it("panoul public are bannerul, un buton care zice ce face și „Ce îmi trebuie?”, și nu se repune de două ori", async () => {
    const existing = { id: "old", author: { id: "bot" }, content: "", attachments: new Map(), components: [{ components: [{ customId: "ticket_start_appeal" }] }], edit: vi.fn(async (_payload: unknown) => ({})) };
    const make = (id: string, messages: unknown[]) => ({
      id, guildId: "g1", topic: TICKET_LOBBY_TOPIC, guild, isTextBased: () => true, permissionsFor: () => ({ has: () => true }), send: vi.fn(async (_payload: unknown) => ({})),
      messages: { fetch: async () => Object.assign([...messages], { size: messages.length }) },
    });
    const fresh = make("lobby-new", []);
    expect(await postTicketPanelIfMissing(fresh as never, "staff", "bot")).toBe(true);
    const sent = fresh.send.mock.calls[0]![0] as { files: Array<{ name: string }>; components: any[]; flags: number };
    expect(sent.files[0]!.name).toBe("hall.gif");
    expect(sent.components[0].components.find((item: any) => item.type === 1).components.map((button: any) => button.label)).toEqual(["Aplică acum", "Ce îmi trebuie?"]);
    expect(JSON.stringify(sent.components)).toContain("tag-ul serverului");
    const old = make("lobby-old", [existing]);
    expect(await postTicketPanelIfMissing(old as never, "appeal", "bot")).toBe(false);
    expect(old.send).not.toHaveBeenCalled();
    expect(existing.edit.mock.calls[0]![0]).toMatchObject({ files: [{ name: "hall.gif" }], embeds: [], content: null, attachments: [] });
    // Panoul nou, cu butonul în container, e recunoscut și nu se mai pune încă unul.
    const nested = make("lobby-nested", [{ ...existing, edit: vi.fn(async () => ({})), components: sent.components.map((box) => ({ components: box.components })) }]);
    expect(await postTicketPanelIfMissing(nested as never, "staff", "bot")).toBe(false);
    expect(nested.send).not.toHaveBeenCalled();
    // Arată deja ca acum: la pornirea botului nu se mai desenează și nu se mai editează.
    const same = { ...existing, edit: vi.fn(async () => ({})), components: JSON.parse(JSON.stringify(sent.components).replace("attachment://", "https://cdn.discordapp.com/attachments/1/2/")) };
    expect(await postTicketPanelIfMissing(make("lobby-same", [same]) as never, "staff", "bot")).toBe(false);
    expect(same.edit).not.toHaveBeenCalled();
  }, 20_000);

  it("bara de progres se umple pe măsură ce răspunzi", () => {
    expect(ticketProgressBar(3, 8)).toBe("▰▰▰▱▱▱▱▱ **3 din 8**");
    expect(ticketProgressBar(20, 20)).toBe("▰▰▰▰▰▰▰▰▰▰ **20 din 20**");
  });
});
