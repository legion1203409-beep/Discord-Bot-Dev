import { describe, expect, it, vi } from "vitest";

const ranks = [
  { id: "helper", name: "Helper", roleId: "111111111111111111", keepMessages: 50, keepVoiceMinutes: 0, keepActions: 0, promoteMessages: 200, promoteVoiceMinutes: 0, promoteActions: 0 },
  { id: "moderator", name: "Moderator", roleId: "222222222222222222", keepMessages: 100, keepVoiceMinutes: 0, keepActions: 0, promoteMessages: 0, promoteVoiceMinutes: 0, promoteActions: 0 },
];
const settings = { enabled: true, reportChannelId: "300000000000000009", mode: "any" as const, ranks };
vi.mock("../moderation/engine", () => ({ getConfig: vi.fn(async () => ({ staffRanks: settings })) }));
vi.mock("../../moderation/store", () => ({ moderationStore: { writeAudit: vi.fn(async () => undefined) } }));

import { pool } from "@workspace/db";
import { decideStaffProposal, promoteStaffMember, listStaffProposals, runWeeklyStaffCheck, ensureStaffRanksTable } from "../staff-ranks";
import { ensureDailyStatsTables } from "../daily-stats";
import { previousWeekDays } from "../staff-ranks-core";

const GUILD = "999000000000000321";

function member(id: string, name: string, roleIds: string[]) {
  const roles = new Set(roleIds);
  return {
    id, displayName: name, user: { bot: false, username: name.toLowerCase() },
    displayAvatarURL: () => "https://cdn.discordapp.com/embed/avatars/0.png",
    roles: {
      cache: { keys: () => roles.keys(), has: (r: string) => roles.has(r) },
      add: vi.fn(async (r: string) => { roles.add(r); }),
      remove: vi.fn(async (r: string) => { roles.delete(r); }),
    },
    _roles: roles,
  };
}

describe("verificarea staffului, cap-coadă", () => {
  it("propune coborârea celui inactiv și urcarea celui activ; aprobarea schimbă rolurile", async () => {
    await ensureDailyStatsTables();
    await ensureStaffRanksTable();
    await pool.query("DELETE FROM staff_rank_proposals WHERE guild_id = $1", [GUILD]);
    await pool.query("DELETE FROM discord_daily_users WHERE guild_id = $1", [GUILD]);
    const now = new Date("2026-12-14T09:00:00Z");
    const days = previousWeekDays("2026-12-14");
    // Ana scrie mult (urcă), Bogdan aproape deloc (coboară / iese), Cristi e la limită (rămâne).
    for (const [user, perDay] of [["401", 40], ["402", 1], ["403", 10]] as const) {
      for (const day of days) {
        await pool.query("INSERT INTO discord_daily_users (guild_id, day, user_id, message_count) VALUES ($1, $2, $3, $4)", [GUILD, day, user, perDay]);
      }
    }
    const ana = member("401", "Ana", ["111111111111111111"]);
    const bogdan = member("402", "Bogdan", ["111111111111111111"]);
    const cristi = member("403", "Cristi", ["111111111111111111"]);
    const all = [ana, bogdan, cristi];
    const send = vi.fn(async () => ({}));
    const helperRole = { id: "111111111111111111", managed: false, members: new Map(all.map((m) => [m.id, m])) };
    const modRole = { id: "222222222222222222", managed: false, members: new Map() };
    const guild = {
      id: GUILD, client: { user: { id: "999" } },
      roles: { cache: new Map([[helperRole.id, helperRole], [modRole.id, modRole]]) },
      members: {
        fetch: vi.fn(async (id?: string) => (id ? all.find((m) => m.id === id) ?? null : undefined)),
        cache: new Map(all.map((m) => [m.id, m])),
        me: { permissions: { has: () => true }, roles: { highest: { comparePositionTo: () => 1 } } },
      },
      channels: { cache: { get: () => ({ isTextBased: () => true, send }) }, fetch: vi.fn() },
    };

    const proposals = await runWeeklyStaffCheck(guild as never, { now });
    const byUser = Object.fromEntries(proposals.map((p) => [p.userId, [p.kind, p.toRank]]));
    expect(byUser).toEqual({ "401": ["promote", "moderator"], "402": ["demote", null] });
    expect(send).toHaveBeenCalledTimes(2);
    const sent = (send.mock.calls[0] as unknown[])[0] as { components: Array<{ toJSON(): { components: Array<{ custom_id: string }> } }> };
    expect(sent.components[0]!.toJSON().components[0]!.custom_id).toMatch(/^staffrank_approve_\d+$/);

    // A doua rulare pentru aceeași săptămână nu dublează propunerile.
    await runWeeklyStaffCheck(guild as never, { now });
    expect((await listStaffProposals(GUILD)).filter((p) => p.status === "pending")).toHaveLength(2);

    const promote = (await listStaffProposals(GUILD)).find((p) => p.userId === "401")!;
    const decided = await decideStaffProposal(guild as never, promote.id, true, "585841275765522442");
    expect(decided.status).toBe("approved");
    expect([...ana._roles]).toEqual(["222222222222222222"]);
    await expect(decideStaffProposal(guild as never, promote.id, true, "585841275765522442")).rejects.toThrow("deja decisă");

    const demote = (await listStaffProposals(GUILD)).find((p) => p.userId === "402")!;
    expect((await decideStaffProposal(guild as never, demote.id, false, "585841275765522442")).status).toBe("rejected");
    expect([...bogdan._roles]).toEqual(["111111111111111111"]);

    // Aprobarea directă din „Cine poate urca”: Dana e gata, Cristi nu; Ana a urcat deja.
    const dana = member("404", "Dana", ["111111111111111111"]);
    all.push(dana);
    helperRole.members.set("404", dana);
    guild.members.cache.set("404", dana);
    for (const day of days) await pool.query("INSERT INTO discord_daily_users (guild_id, day, user_id, message_count) VALUES ($1, $2, '404', 40)", [GUILD, day]);
    const me = guild.members.me.roles.highest;
    me.comparePositionTo = () => -1;
    await expect(promoteStaffMember(guild as never, "404", "helper", "585841275765522442", now)).rejects.toThrow("sub rolul botului");
    expect((await listStaffProposals(GUILD)).filter((p) => p.userId === "404")).toHaveLength(0);
    me.comparePositionTo = () => 1;
    await expect(promoteStaffMember(guild as never, "404", "moderator", "585841275765522442", now)).rejects.toThrow("s-a schimbat");
    await expect(promoteStaffMember(guild as never, "403", "helper", "585841275765522442", now)).rejects.toThrow("Nu mai îndeplinește");
    Object.assign(settings, { announceChannelId: "300000000000000008", promoteMessage: "{membru} e {grad}" });
    Object.assign(guild, { iconURL: () => null });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 404 })));
    send.mockClear();
    expect((await promoteStaffMember(guild as never, "404", "helper", "585841275765522442", now)).status).toBe("approved");
    expect([...dana._roles]).toEqual(["222222222222222222"]);
    vi.unstubAllGlobals();
    // Anunțul are cardul desenat, chiar dacă avatarul nu s-a putut lua.
    const announced = (send.mock.calls[0] as unknown[])[0] as { content: string; files: Array<{ name: string; attachment: Buffer }> };
    expect(announced.content).toBe("<@404> e Moderator");
    expect(announced.files[0]!.name).toBe("grad.gif");
    expect(announced.files[0]!.attachment.length).toBeGreaterThan(1000);
    ana._roles.clear(); ana._roles.add("111111111111111111");
    await expect(promoteStaffMember(guild as never, "401", "helper", "585841275765522442", now)).rejects.toThrow("urcat deja");
  });
});
