import { pool } from "@workspace/db";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { ensureBotStateTable } from "../db";
import { updateAlliances } from "../posted-alliances";

const CH = "885000000000000001", edits: any[] = [];
const messages = { fetch: async (id: string) => { if (id === "gone") throw Object.assign(new Error("x"), { code: 10008 }); return { id, content: "@everyone\nvechi", createdTimestamp: 1_700_000_000_000, edit: async (payload: any) => { edits.push([id, payload]); } }; } };
const guild: any = { id: "885000000000000009", channels: { cache: new Map([[CH, {}]]), fetch: async () => ({ isTextBased: () => true, messages, send: vi.fn() }) } };
const put = (n: number, extra: object) => pool.query("INSERT INTO bot_state (key, value) VALUES ($1, $2)", [`ticket_progress:88500000000000010${n}:88500000000000020${n}`, JSON.stringify({ alliancePosted: true, alliancePublicChannelId: CH, answers: { server_name: `Server ${n}` }, ...extra })]);
const clean = () => pool.query("DELETE FROM bot_state WHERE key LIKE 'ticket_progress:8850%'");
beforeAll(async () => { await ensureBotStateTable(); await clean(); });
afterAll(async () => { await clean(); });

it("schimbă pe bucăți anunțurile publicate, fără cele șterse, expirate sau de pe alt server", async () => {
  await put(1, { alliancePublicMessageId: "m1" }); await put(2, { alliancePublicMessageId: "gone" }); await put(3, { alliancePublicMessageId: "m3" });
  await put(4, { alliancePublicMessageId: "m4", allianceInviteRemoved: true }); await put(5, { alliancePublicMessageId: "m5", alliancePublicChannelId: "1" });
  const first = await updateAlliances({} as any, guild, "", 2);
  expect(first).toEqual({ next: expect.stringContaining("ticket_progress:"), failed: 0 });
  expect(await updateAlliances({} as any, guild, first.next!, 2)).toEqual({ next: null, failed: 0 });
  expect(edits.map(([id]) => id)).toEqual(["m1", "m3"]);
  expect(edits[0][1].content.startsWith("@everyone")).toBe(true);
  expect(JSON.stringify(edits[0][1])).toContain("Server 1");
  expect(edits[0][1].allowedMentions).toEqual({ parse: [] });
});
