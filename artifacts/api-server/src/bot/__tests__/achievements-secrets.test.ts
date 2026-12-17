import { describe, expect, it, vi } from "vitest";

const settings = { enabled: true, announceChannelId: "300000000000000002", dmMember: false, roles: {}, images: {} };
vi.mock("../moderation/engine", () => ({ getConfig: vi.fn(async () => ({ achievements: settings })) }));

import { pool } from "@workspace/db";
import { checkMessageSecrets } from "../achievements";

function fakeGuild(id: string) {
  const send = vi.fn(async () => ({}));
  const channel = { isTextBased: () => true, send };
  const guild = {
    id, name: "Regatul Cenușii", createdAt: new Date("2025-06-04T15:00:00Z"),
    channels: { cache: { get: () => channel }, fetch: vi.fn(async () => channel) },
    roles: { cache: { get: () => undefined } },
    members: { me: null },
  };
  return { guild, send };
}

function fakeMember(id: string) {
  return {
    id, displayName: "Andrei", joinedAt: new Date("2026-01-01T00:00:00Z"), premiumSince: null,
    user: { bot: false },
    roles: { cache: { has: () => false }, add: vi.fn() },
    displayAvatarURL: () => "https://cdn.discordapp.com/embed/avatars/0.png",
    send: vi.fn(async () => ({})),
  };
}

describe("secretele din mesaje", () => {
  it("Bufnița se dă o singură dată, cu anunț pe canal", async () => {
    const gid = "999000000000000444";
    await pool.query("CREATE TABLE IF NOT EXISTS member_achievements (guild_id text, user_id text, achievement_id text, earned_at timestamptz DEFAULT now(), PRIMARY KEY (guild_id, user_id, achievement_id))");
    await pool.query("DELETE FROM member_achievements WHERE guild_id = $1", [gid]);
    const { guild, send } = fakeGuild(gid);
    const member = fakeMember("585841275765522442");
    const threeAm = new Date("2026-02-10T01:30:00Z");

    const first = await checkMessageSecrets(guild as never, member as never, threeAm);
    expect(first.map((item) => item.id)).toEqual(["secret_bufnita"]);
    expect(send).toHaveBeenCalledTimes(1);
    const payload = (send.mock.calls[0] as unknown[])[0] as { embeds: Array<{ toJSON(): { title?: string; author?: { name: string } } }> };
    expect(payload.embeds[0]!.toJSON().title).toContain("Bufnița");
    expect(payload.embeds[0]!.toJSON().author?.name).toContain("secretă");

    const again = await checkMessageSecrets(guild as never, member as never, new Date("2026-02-11T01:40:00Z"));
    expect(again).toEqual([]);
    expect(send).toHaveBeenCalledTimes(1);

    const saved = await pool.query("SELECT achievement_id FROM member_achievements WHERE guild_id = $1", [gid]);
    expect(saved.rows.map((row) => row.achievement_id)).toEqual(["secret_bufnita"]);
  });

  it("un mesaj la prânz nu deschide nimic și nu întreabă baza de date", async () => {
    const { guild, send } = fakeGuild("999000000000000555");
    const spy = vi.spyOn(pool, "query");
    const result = await checkMessageSecrets(guild as never, fakeMember("111111111111111111") as never, new Date("2026-03-03T10:00:00Z"));
    expect(result).toEqual([]);
    expect(spy).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("oprite din panou, nu dau nimic", async () => {
    settings.enabled = false;
    const { guild, send } = fakeGuild("999000000000000556");
    const result = await checkMessageSecrets(guild as never, fakeMember("222222222222222222") as never, new Date("2026-12-25T12:00:00Z"));
    expect(result).toEqual([]);
    expect(send).not.toHaveBeenCalled();
    settings.enabled = true;
  });
});
