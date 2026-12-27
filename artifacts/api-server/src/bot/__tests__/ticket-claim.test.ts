import { afterEach, describe, expect, it, vi } from "vitest";
import { PermissionFlagsBits } from "discord.js";
import { pool } from "@workspace/db";
vi.mock("../db", async (importOriginal) => ({ ...await importOriginal<typeof import("../db")>(), loadSupportTicketsSetting: vi.fn() }));
import * as db from "../db";
import { DEFAULT_SUPPORT_TICKETS_CONFIG, TICKET_DELETE_DELAY_MS, announceTicketOpenerLeft, handleSupportTicketInteraction, resumeTicketDeletions } from "../support-tickets";
import { botTicketOpener, botTicketTopic, ticketOwnerFromTopic } from "../ticket-lobby";

const OPENER = "111111111", STAFF = "222222222", ROLE = "555555555";
const ON = { ...DEFAULT_SUPPORT_TICKETS_CONFIG, enabled: true, staffRoleIds: [ROLE] };
const base = { id: 7, guild_id: "g1", channel_id: "c1", opener_id: OPENER, category_id: "ajutor", category_label: "Ajutor", reason: null, status: "open", claimed_by: null as string | null, opened_at: new Date(Date.now() - 60_000), closed_at: null };
const person = (id: string, roles: string[]) => ({ id, displayName: id, roles: { cache: new Map(roles.map((role) => [role, {}])) }, permissions: { has: () => false } });

function setup(row: Partial<typeof base>, messages: unknown[] = []) {
  vi.mocked(db.loadSupportTicketsSetting).mockResolvedValue(ON);
  const ticket = { ...base, ...row };
  const query = vi.spyOn(pool, "query").mockImplementation((async (sql: string) => {
    if (sql.includes("SET status = 'closed'")) return { rows: [{ ...ticket, status: "closed", closed_at: new Date() }], rowCount: 1 };
    return sql.includes("SELECT") ? { rows: [ticket], rowCount: 1 } : { rows: [{ id: 7 }], rowCount: 1 };
  }) as never);
  const channel = {
    id: "c1", send: vi.fn(async (_payload: { content?: string }) => ({})), delete: vi.fn(async () => undefined), isTextBased: () => true,
    permissionOverwrites: { edit: vi.fn(async (..._args: unknown[]) => ({})), delete: vi.fn(async () => ({})), cache: new Map() },
    permissionsFor: () => ({ has: (bit: bigint) => bit === PermissionFlagsBits.ViewChannel }),
    messages: { fetch: async () => Object.assign(new Map(messages.map((message, index) => [String(index), message])), { last: () => undefined }) },
  };
  const press = async (customId: string, userId: string, roles: string[] = []) => {
    const interaction = {
      customId, guildId: "g1", guild: { id: "g1", name: "Regatul" }, channel, channelId: "c1", inGuild: () => true, isButton: () => true, isStringSelectMenu: () => false, isModalSubmit: () => false,
      user: { id: userId }, member: person(userId, roles), client: { guilds: { cache: new Map() }, users: { fetch: async () => null } },
      update: vi.fn(async (_payload: unknown) => ({})), reply: vi.fn(async (_payload: unknown) => ({})), deferReply: vi.fn(), editReply: vi.fn(async (_payload: unknown) => ({})),
    };
    await handleSupportTicketInteraction(interaction as never);
    return interaction;
  };
  return { channel, query, press };
}

describe("Preia, închide și șterge", () => {
  afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

  it("cine preia primește dreptul de a scrie și poate elibera tichetul", async () => {
    const free = setup({});
    const claimed = await free.press("tichet_claim_7", STAFF, [ROLE]);
    expect(free.channel.permissionOverwrites.edit).toHaveBeenCalledWith(STAFF, expect.objectContaining({ SendMessages: true }));
    expect(JSON.stringify(claimed.update.mock.calls[0]![0])).toContain("tichet_release_7");
    vi.restoreAllMocks();
    const taken = setup({ claimed_by: STAFF });
    expect((await taken.press("tichet_release_7", "333333333", [ROLE])).update).not.toHaveBeenCalled();
    await taken.press("tichet_release_7", STAFF, [ROLE]);
    expect(taken.channel.permissionOverwrites.delete).toHaveBeenCalledWith(STAFF);
  });

  it("fără Manage Roles nu rămâne preluat degeaba", async () => {
    const { channel, press, query } = setup({});
    channel.permissionOverwrites.edit.mockRejectedValueOnce(new Error("50013"));
    const pressed = await press("tichet_claim_7", STAFF, [ROLE]);
    expect(pressed.update).not.toHaveBeenCalled();
    expect(JSON.stringify(pressed.reply.mock.calls[0]![0])).toContain("Gestionează rolurile");
    expect(query.mock.calls.some(([sql]) => String(sql).includes("SET claimed_by = NULL"))).toBe(true);
  });

  it("când închide membrul, votul apare în tichet, chiar dacă nimeni n-a apăsat Preia, iar canalul stă 10 minute", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { channel, press } = setup({}, [{ createdAt: new Date(), author: { username: "s" }, member: person(STAFF, [ROLE]), content: "te ajut" }]);
    await press("tichet_confirm_7", OPENER);
    const sent = channel.send.mock.calls.map(([payload]) => JSON.stringify(payload));
    expect(sent.some((text) => text.includes("tichet_rate_7_5") && text.includes(STAFF))).toBe(true);
    expect(sent.some((text) => /Canalul se șterge \*\*<t:\d+:R>/.test(text) && text.includes("tichet_delete_7"))).toBe(true);
    await vi.advanceTimersByTimeAsync(TICKET_DELETE_DELAY_MS - 1_000);
    expect(channel.delete).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(channel.delete).toHaveBeenCalledTimes(1);
  });

  it("„Șterge acum” e doar pentru staff", async () => {
    const { channel, press } = setup({ status: "closed" });
    await press("tichet_delete_7", OPENER);
    expect(channel.delete).not.toHaveBeenCalled();
    await press("tichet_delete_7", STAFF, [ROLE]);
    expect(channel.delete).toHaveBeenCalledTimes(1);
  });

  it("după o repornire numărătoarea continuă", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { channel } = setup({ status: "closed", closed_at: new Date(Date.now() - 9 * 60_000) as never });
    await resumeTicketDeletions({ channels: { cache: new Map([["c1", channel]]) } } as never);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(channel.delete).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(40_000);
    expect(channel.delete).toHaveBeenCalledTimes(1);
  });

  it("anunță în tichet când membrul iese de pe server; la tichetele altui bot fără butonul nostru", async () => {
    for (const [category_id, button] of [["ajutor", true], ["ext:staff", false]] as const) {
      const { channel } = setup({ category_id });
      await announceTicketOpenerLeft({ id: OPENER, displayName: "Ana", guild: { id: "g1", channels: { cache: new Map([["c1", channel]]) } } } as never);
      const text = JSON.stringify(channel.send.mock.calls[0]![0]);
      expect(text).toContain("a ieșit de pe server");
      expect(text.includes("tichet_close_7")).toBe(button);
      vi.restoreAllMocks();
    }
  });

  it("topicul spune cine a deschis tichetul, fără să se confunde cu celelalte", () => {
    const topic = botTicketTopic("Aplică la staff", "ana · x", OPENER);
    expect(botTicketOpener(topic)).toBe(OPENER);
    expect(ticketOwnerFromTopic(topic)).toBeNull();
    expect(botTicketOpener("moderation-appeal:v1:111111111")).toBeNull();
  });
});
