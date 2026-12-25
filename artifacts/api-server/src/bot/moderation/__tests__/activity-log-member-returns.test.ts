import { describe, expect, it } from "vitest";
import { buildActivityLogPresentation } from "../activity-log-presentation";

const field = (presentation: ReturnType<typeof buildActivityLogPresentation>, name: string) =>
  presentation.fields.find((item) => item.name === name)?.value;

describe("member log: has this member been here before?", () => {
  it("a returning member shows how many times they came and went", () => {
    const join = buildActivityLogPresentation("discord.member_join", "member", "123456789012345678", {
      serverJoinedAt: "2026-12-19T12:00:00.000Z", previousJoins: 2, previousLeaves: 2,
      lastLeftAt: "2026-12-10T08:00:00.000Z", firstSeenAt: "2026-06-01T08:00:00.000Z",
    }, "—", "—");
    expect(join.description).toBe("Un membru s-a întors pe server.");
    const value = field(join, "A mai fost pe server?")!;
    expect(value).toContain("A intrat **de 3 ori** și a ieșit **de 2 ori** (cu asta).");
    expect(value).toContain("Ultima plecare:");
    expect(value).toContain("Prima intrare știută:");
  });

  it("a first-time member says so, and a leave counts this leave", () => {
    const first = buildActivityLogPresentation("discord.member_join", "member", "123456789012345678", {
      serverJoinedAt: "2026-12-19T12:00:00.000Z", previousJoins: 0, previousLeaves: 0,
    }, "—", "—");
    expect(first.description).toBe("Un membru nou s-a alăturat serverului.");
    expect(field(first, "A mai fost pe server?")).toContain("prima lui intrare");
    const leave = buildActivityLogPresentation("discord.member_leave", "member", "123456789012345678", {
      serverJoinedAt: "2026-12-19T12:00:00.000Z", serverLeftAt: "2026-12-19T13:00:00.000Z", previousJoins: 3, previousLeaves: 2,
    }, "—", "—");
    expect(field(leave, "Intrări și ieșiri")).toContain("A intrat **de 3 ori** și a ieșit **de 3 ori**");
  });

  it("without history (older logs) nothing extra is shown", () => {
    const join = buildActivityLogPresentation("discord.member_join", "member", "123456789012345678", { serverJoinedAt: "2026-12-19T12:00:00.000Z" }, "—", "—");
    expect(field(join, "A mai fost pe server?")).toBeUndefined();
  });
});

import { moderationStore } from "../../../moderation/store";

describe.skipIf(!process.env.DATABASE_URL)("counting a member's past joins and leaves", () => {
  it("reads them from the server's log", async () => {
    const guildId = "990000000000000555", userId = "880000000000000555";
    const { pool } = await import("@workspace/db");
    await moderationStore.getMemberJoinAt(guildId, userId);
    await pool.query("DELETE FROM moderation_audit_logs WHERE guild_id = $1", [guildId]);
    for (const eventType of ["discord.member_join", "discord.member_leave", "discord.member_join", "discord.member_leave"]) {
      await moderationStore.writeAudit({ guildId, actorId: null, eventType, targetType: "member", targetId: userId, detail: {} } as never);
    }
    const history = await moderationStore.getMemberPresenceHistory(guildId, userId);
    expect(history).toMatchObject({ joins: 2, leaves: 2 });
    expect(history.lastLeftAt).toBeInstanceOf(Date);
    expect(await moderationStore.getMemberPresenceHistory(guildId, "880000000000000999")).toMatchObject({ joins: 0, leaves: 0, lastLeftAt: null });
  });
});
