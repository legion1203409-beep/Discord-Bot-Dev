import { ChannelType, Collection } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import { OLD_TICKET_LOBBY_TOPIC, TICKET_LOBBY_TOPIC, isTicketLobby, ensureTicketCategory, ensureTicketLobby, isTicketLobbyTopic, ownedTicketTopic, privateTicketName, seenByEveryone, ticketOwnerFromTopic } from "../ticket-lobby";

describe("tichetele deschise de Oracol", () => {
  it("recunoaște canalul public cu panoul", () => {
    expect(isTicketLobbyTopic(TICKET_LOBBY_TOPIC)).toBe(true);
    expect(isTicketLobbyTopic(` ${TICKET_LOBBY_TOPIC} `)).toBe(true);
    expect(isTicketLobbyTopic(OLD_TICKET_LOBBY_TOPIC)).toBe(true);
    const rule = (sees: boolean) => ({ topic: "alt text", guild: { roles: { everyone: { id: "e" } } }, permissionOverwrites: { cache: new Map([["e", { allow: { has: () => sees }, deny: { has: () => true } }]]) } });
    expect(isTicketLobby(rule(true))).toBe(true);
    expect(isTicketLobby(rule(false))).toBe(false);
    expect(isTicketLobby(null)).toBe(false);
    expect(isTicketLobbyTopic("altceva")).toBe(false);
    expect(isTicketLobbyTopic(null)).toBe(false);
  });

  it("un canal pe care îl vede tot serverul nu e tichet", () => {
    const channel = (sees: boolean) => ({ topic: "", guild: { roles: { everyone: { id: "e" } } }, permissionsFor: () => ({ has: () => sees }) });
    expect(seenByEveryone(channel(true))).toBe(true);
    expect(seenByEveryone(channel(false))).toBe(false);
    expect(seenByEveryone({ topic: TICKET_LOBBY_TOPIC })).toBe(true);
    expect(seenByEveryone(undefined)).toBe(false);
  });

  it("leagă ticketul privat de proprietarul lui, pentru fiecare fel", () => {
    for (const kind of ["staff", "partnership", "help_report", "appeal"] as const) {
      expect(ticketOwnerFromTopic(ownedTicketTopic(kind, "123456789012345678"))).toEqual({ kind, userId: "123456789012345678" });
    }
    expect(ownedTicketTopic("appeal", "1")).toBe("moderation-appeal:v1:1");
    expect(ticketOwnerFromTopic(TICKET_LOBBY_TOPIC)).toBeNull();
    expect(ticketOwnerFromTopic("oracle-ticket:v1:altceva:1")).toBeNull();
  });

  it("face nume de canal curate", () => {
    expect(privateTicketName("staff", "Ștefan.Ionuț__99")).toBe("aplicatie-stefan-ionut-99");
    expect(privateTicketName("help_report", "😀😀")).toBe("ajutor-membru");
  });

  it("canalul nou intră în categoria aleasă deja; alta se face doar dacă aceea nu mai există", async () => {
    const all = new Collection<string, any>([["40", { id: "40", name: "Staff vechi", type: ChannelType.GuildCategory }]]);
    const create = vi.fn(async (options: any) => { const made = { id: `9${all.size}`, parentId: options.parent ?? null, ...options }; all.set(made.id, made); return made; });
    const guild = { roles: { everyone: { id: "1" } }, channels: { fetch: async () => all, create } } as any;
    expect(await ensureTicketCategory(guild, "staff", "x", "40")).toEqual({ id: "40", name: "Staff vechi", created: false });
    const lobby = await ensureTicketLobby(guild, "staff", "40", "2", "x");
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]![0]).toMatchObject({ parent: "40", topic: TICKET_LOBBY_TOPIC });
    expect(await ensureTicketLobby(guild, "staff", "40", "2", "x")).toEqual({ id: lobby.id, name: lobby.name, created: false });
    expect((await ensureTicketCategory(guild, "staff", "x", "șters")).created).toBe(true);
  });
});
