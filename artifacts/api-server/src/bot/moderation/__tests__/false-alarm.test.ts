import { pool } from "@workspace/db";
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { moderationStore } from "../../../moderation/store";
import { handleFalseAlarmButton, undoIncident } from "../false-alarm";

const G = "660000000000000001", USER = "660000000000000002", STAFF = "660000000000000003", MSG = "660000000000000004";
const clean = async () => { for (const table of ["moderation_cases", "moderation_offenses", "moderation_audit_logs"]) await pool.query(`DELETE FROM ${table} WHERE guild_id = $1`, [G]); };
beforeEach(async () => { await moderationStore.ensureSchema(); await clean(); });
afterAll(clean);

async function incident(types: string[], outcome = "applied") {
  for (const actionType of types) await moderationStore.createCase({ guildId: G, subjectId: USER, actorId: "1", actionType, reason: "x", evidence: [{ messageId: MSG, channelId: "660000000000000009" }], metadata: { outcome } });
  await pool.query("INSERT INTO moderation_offenses (guild_id, user_id, count) VALUES ($1, $2, 2)", [G, USER]);
}
const offenses = async () => (await pool.query("SELECT count FROM moderation_offenses WHERE guild_id = $1", [G])).rows[0]?.count;

it("închide toate cazurile mesajului și scade o singură abatere, o singură dată", async () => {
  await incident(["delete", "warn", "mute"]);
  await moderationStore.createCase({ guildId: G, subjectId: USER, actorId: "1", actionType: "warn", reason: "alt mesaj", evidence: [{ messageId: "660000000000000005" }], metadata: { outcome: "applied" } });
  expect(await undoIncident(G, USER, MSG, STAFF)).toHaveLength(3);
  expect(await undoIncident(G, USER, MSG, STAFF)).toBeNull();
  expect(await offenses()).toBe(1);
  expect((await pool.query("SELECT count(*)::int AS n FROM moderation_cases WHERE guild_id = $1 AND status = 'open'", [G])).rows[0].n).toBe(1);
});

it("ce n-a ajuns aplicat nu scade abaterea", async () => {
  await incident(["mute"], "failed");
  await undoIncident(G, USER, MSG, STAFF);
  expect(await offenses()).toBe(2);
});

function press(userId: string, allowed = true, canBan = false) {
  const timeout = vi.fn(async () => undefined), send = vi.fn(async (_payload: unknown) => undefined), remove = vi.fn(async () => undefined);
  const interaction = {
    customId: `falsealarm_${USER}_${MSG}`, guildId: G, user: { id: userId }, member: null, memberPermissions: { has: (flag: bigint) => flag === 4n ? canBan : allowed },
    guild: { id: G, name: "Regatul", members: { fetch: async () => ({ isCommunicationDisabled: () => true, timeout, user: { send } }) }, bans: { remove } },
    client: {}, message: { embeds: [{ title: "Autopromovare oprită", fields: [] }] }, reply: vi.fn(async (_payload: { content: string }) => undefined), deferUpdate: vi.fn(), followUp: vi.fn(), editReply: vi.fn(async (_payload: unknown) => undefined),
  };
  return { interaction, timeout, send, remove };
}

it("scoate mute-ul, îi scrie membrului și schimbă alerta", async () => {
  await incident(["delete", "mute"]);
  const { interaction, timeout, send } = press(STAFF);
  await handleFalseAlarmButton(interaction as never);
  expect(timeout).toHaveBeenCalledWith(null, expect.any(String));
  expect(JSON.stringify(send.mock.calls)).toContain("A fost o greșeală");
  expect(JSON.stringify(interaction.editReply.mock.calls)).toContain("mute scos");
  expect(interaction.editReply.mock.calls[0]![0]).toMatchObject({ components: [] });
});

it("nu merge pentru membri, pentru propria sancțiune, iar banul cere Ban Members", async () => {
  await incident(["ban"]);
  for (const [who, allowed, text] of [["9".repeat(18), false, "doar pentru staff"], [USER, true, "singur"], [STAFF, true, "Ban Members"]] as const) {
    const { interaction } = press(who, allowed);
    await handleFalseAlarmButton(interaction as never);
    expect(interaction.reply.mock.calls[0]![0].content).toContain(text);
  }
  expect(await offenses()).toBe(2);
  const { interaction, remove } = press(STAFF, true, true);
  await handleFalseAlarmButton(interaction as never);
  expect(remove).toHaveBeenCalledWith(USER, expect.any(String));
});
