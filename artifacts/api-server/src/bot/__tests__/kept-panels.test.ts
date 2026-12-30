import { Collection, ChannelType } from "discord.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ModerationConfigSchema } from "../../moderation/config";
import { DEFAULT_STAFF_BOARD } from "../staff-board-core";

const G = "900000000000000001", CH = "900000000000000002", TRIAL = "900000000000000031", MODS = "900000000000000032", OWNER = "900000000000000033";
const kept = new Map<string, string>();
vi.mock("@workspace/db", () => ({
  pool: { query: vi.fn(async (sql: string, [key, value]: string[]) => { if (sql.startsWith("INSERT")) kept.set(key!, value!); return { rows: kept.has(key!) ? [{ value: kept.get(key!) }] : [] }; }) },
}));
vi.mock("../db", () => ({ ensureBotStateTable: async () => undefined }));
vi.mock("../cards", () => ({ ensureAttach: async () => true, renderCard: vi.fn(async () => ({ attachment: Buffer.from("GIF89a"), name: "hall.gif" })), steadyCard: (make: () => unknown) => make() }));
vi.mock("../card-theme", () => ({ hallColor: async () => null }));
const board = { ...DEFAULT_STAFF_BOARD, categories: DEFAULT_STAFF_BOARD.categories.map((c) => ({ ...c, roleIds: ({ owners: [OWNER], mods: [MODS], trial: [TRIAL] } as Record<string, string[]>)[c.id] ?? [] })) };
vi.mock("../staff-board", () => ({ staffBoard: { getConfig: async () => board } }));
import { guideRanks, loadKept, rankGuide, publishKept, refreshStaffGuide } from "../kept-panels";

const config = ModerationConfigSchema.parse({
  voiceRooms: { enabled: true, panelChannelId: CH }, staffGuide: { channelId: CH, duties: { trial: "Învață meserie." } },
  manualTools: { enabled: true, commandGrants: { warn: [TRIAL, MODS], kick: [MODS] }, disabledCommands: ["role"] },
  staffRanks: { enabled: true, ranks: [{ id: "a", name: "Novice", roleId: TRIAL, promoteMessages: 210, promoteActions: 10 }, { id: "b", name: "Mod", roleId: MODS }] },
});
let messages: Collection<string, any>; let guild: any;
beforeEach(() => {
  kept.clear(); messages = new Collection();
  const channel: any = {
    id: CH, type: ChannelType.GuildText, isTextBased: () => true, permissionsFor: () => ({ has: () => true }), messages: { fetch: async (id: string) => { if (!messages.has(id)) throw new Error("gone"); return messages.get(id); } },
    send: vi.fn(async (payload: any) => { const id = String(700 + messages.size); const message: any = { id, author: { id: "bot" }, payload, edit: vi.fn(async (next: any) => { message.payload = next; }) }; messages.set(id, message); return message; }),
  };
  guild = { id: G, client: { user: { id: "bot" } }, members: { me: {} }, channels: { fetch: async () => channel } };
});
const shown = () => JSON.stringify(messages.first()!.payload.components);

describe("mesajele ținute de bot", () => {
  it("ghidul arată drepturile de acum și se schimbă pe loc, fără alt mesaj", async () => {
    expect(guideRanks(board, config).map((rank) => [rank.id, rank.commands])).toEqual([["mods", ["warn", "kick"]], ["trial", ["warn"]]]);
    expect((await publishKept(guild, "staff-guide", config)).edited).toBe(false);
    expect(shown()).toContain("Învață meserie.");
    expect(shown()).not.toContain("dă un rol");
    expect(shown()).toContain("Moderatori:** 210 mesaje sau 10 acțiuni de moderare");
    expect(shown()).toContain("cerere de staff");
    const next = structuredClone(config); next.manualTools.commandGrants.ban = [TRIAL];
    await refreshStaffGuide(guild, next);
    expect(messages.size).toBe(1);
    expect(shown()).toContain("avertisment, ban");
  });

  it("cine primește primul grad vede doar ce poate el", async () => {
    await publishKept(guild, "staff-guide", config);
    const text = JSON.stringify(await rankGuide(guild, config, "42", [TRIAL], true));
    expect(text).toContain("<@42>");
    expect(text).toContain("Învață meserie.");
    expect(text).toContain("/warn membru motiv");
    expect(text).not.toContain("/kick");
    expect(text).toContain(`/${CH}/700`);
    expect(await rankGuide(guild, config, "42", ["900000000000000099"], true)).toBeNull();
  });

  it("un ghid șters sau nepostat nu apare singur la loc", async () => {
    await refreshStaffGuide(guild, config);
    expect(messages.size).toBe(0);
    await publishKept(guild, "staff-guide", config);
    messages.clear();
    await refreshStaffGuide(guild, config);
    expect(messages.size).toBe(0);
  });

  it("panoul de voce are butonul și cere camerele pornite", async () => {
    await publishKept(guild, "voice-panel", config);
    expect(shown()).toContain("room_make");
    expect(await loadKept(G, "voice-panel")).toEqual({ channelId: CH, messageId: "700" });
    const off = structuredClone(config); off.voiceRooms.enabled = false;
    await expect(publishKept(guild, "voice-panel", off)).rejects.toThrow("Pornește camerele");
  });
});
