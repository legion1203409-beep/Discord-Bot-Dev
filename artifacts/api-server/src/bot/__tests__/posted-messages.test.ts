import { beforeEach, describe, expect, it, vi } from "vitest";

const G = "884000000000000001";
const state = vi.hoisted(() => ({ recruitment: { channelId: "10", messageId: "11" }, daily: { channelId: "20", messageId: "21" }, map: { channelId: "30", messageId: "31" } as null | { channelId: string; messageId: string }, tickets: {} as any, lobbies: { updated: 1, missing: 0, failed: 0 } }));
const publish = vi.hoisted(() => ({ recruitment: vi.fn(), daily: vi.fn(), map: vi.fn(), tickets: vi.fn(), rulebook: vi.fn() }));
vi.mock("../license-core", async (original) => ({ ...await original<object>(), MAIN_GUILD_ID: "884000000000000001" }));
vi.mock("../db", () => ({ loadInviteTrackingConfig: async () => ({ recruitment: { enabled: true } }), loadVerificationConfig: async () => { throw new Error("baza nu merge"); } }));
vi.mock("../recruitment-panel", () => ({ loadRecruitmentPanel: async () => state.recruitment, publishRecruitmentPanel: publish.recruitment }));
vi.mock("../daily-xp", () => ({ loadDailyXpConfig: async () => state.daily }));
vi.mock("../daily-xp-panel", () => ({ publishDailyXpPanel: publish.daily }));
vi.mock("../kingdom-map", () => ({ MapPostError: class extends Error {}, postedMap: async () => state.map, postMap: publish.map }));
vi.mock("../rulebook", () => ({ RulebookError: class extends Error {}, loadRulebook: async () => ({ posted: null, channelId: "" }), publishRulebook: publish.rulebook }));
vi.mock("../verification", () => ({ normalizeVerificationConfig: (value: unknown) => value, publishVerificationPanel: vi.fn() }));
vi.mock("../support-tickets", () => ({ loadSupportTicketsConfig: async () => state.tickets, saveSupportTicketsConfig: vi.fn(), publishSupportTicketPanels: publish.tickets, panelGroups: (config: any) => config.groups }));
vi.mock("../ticket-ui", () => ({ ticketLobbies: () => [{ id: "50" }], updateTicketLobbies: async () => state.lobbies }));
import { listPosted, updatePosted } from "../posted-messages";

const alive = new Set<string>();
const fetchMessage = async ({ message }: { message: string }) => { if (!alive.has(message)) throw Object.assign(new Error("Unknown Message"), { code: 10008 }); return { id: message }; };
const guild: any = { id: G, channels: { fetch: async () => ({ isTextBased: () => true, messages: { fetch: fetchMessage } }) } };
const client: any = {};

beforeEach(() => {
  alive.clear(); for (const id of ["11", "21", "31", "41"]) alive.add(id);
  for (const fn of Object.values(publish)) fn.mockReset().mockResolvedValue({ ok: true });
  state.tickets = { enabled: true, panelMessageId: "41", extraPanels: [], groups: [{ channelId: "40", own: false }] };
  state.lobbies = { updated: 1, missing: 0, failed: 0 };
});

describe("actualizează tot ce e postat", () => {
  it("arată doar ce e postat, chiar dacă o parte nu se poate citi; harta doar proprietarului", async () => {
    expect((await listPosted(guild, true)).map((item) => item.id)).toEqual(["tickets", "forms", "daily-xp", "recruitment", "map"]);
    expect((await listPosted(guild, false)).map((item) => item.id)).not.toContain("map");
    await expect(updatePosted(client, guild, "map", false)).rejects.toMatchObject({ status: 404 });
    expect(publish.map).not.toHaveBeenCalled();
  });
  it("schimbă mesajul care există", async () => {
    await updatePosted(client, guild, "recruitment", false);
    await updatePosted(client, guild, "map", true);
    expect(publish.recruitment).toHaveBeenCalledTimes(1);
    expect(publish.map).toHaveBeenCalledWith(client, G, "30");
  });
  it("nu postează altul în locul unui mesaj șters sau nepublicat", async () => {
    alive.delete("21");
    await expect(updatePosted(client, guild, "daily-xp", false)).rejects.toMatchObject({ status: 409 });
    state.tickets.groups.push({ channelId: "60", own: true });
    await expect(updatePosted(client, guild, "tickets", false)).rejects.toMatchObject({ status: 409 });
    expect(publish.daily).not.toHaveBeenCalled();
    expect(publish.tickets).not.toHaveBeenCalled();
  });
  it("spune de ce n-a mers", async () => {
    publish.recruitment.mockResolvedValue({ ok: false, error: "Botul nu poate scrie." });
    await expect(updatePosted(client, guild, "recruitment", false)).rejects.toThrow("Botul nu poate scrie.");
    publish.daily.mockRejectedValue(new Error("Missing Access"));
    await expect(updatePosted(client, guild, "daily-xp", false)).rejects.toMatchObject({ status: 502 });
    state.lobbies = { updated: 1, missing: 0, failed: 1 };
    await expect(updatePosted(client, guild, "forms", false)).rejects.toMatchObject({ status: 502 });
  });
});
