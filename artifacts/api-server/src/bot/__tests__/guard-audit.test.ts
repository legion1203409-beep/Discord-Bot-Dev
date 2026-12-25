import { PermissionFlagsBits as P, PermissionsBitField } from "discord.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ModerationConfigSchema } from "../../moderation/config";
const takeBackup = vi.hoisted(() => vi.fn(async () => "1"));
vi.mock("../guard-backup", () => ({ takeBackup }));
import { drill, removePowers, rolePowers } from "../guard-audit";

const GUILD = "444000000000000000";
class Coll<V> extends Map<string, V> {
  filter(fn: (item: V) => boolean) { return new Coll([...this].filter(([, item]) => fn(item))); }
}
function world() {
  const roles = new Coll<any>(); const members = new Coll<any>(); const channels = new Coll<any>();
  const role = (id: string, name: string, bits: bigint, over = {}) => {
    const item: any = { id, name, position: roles.size, managed: false, editable: true, permissions: new PermissionsBitField(bits), ...over };
    item.setPermissions = vi.fn(async (next: bigint) => { item.permissions = new PermissionsBitField(next); });
    Object.defineProperty(item, "members", { get: () => members.filter((m) => m.roles.cache.has(id)) });
    roles.set(id, item); return item;
  };
  const everyone = role(GUILD, "@everyone", 0n);
  const member = (id: string, ids: string[], over = {}) => members.set(id, { id, displayName: id, user: { bot: false }, kickable: true, roles: { cache: new Map(ids.map((r) => [r, roles.get(r)])) }, ...over });
  const guild: any = { id: GUILD, ownerId: "owner", memberCount: 500, roles: { cache: roles, everyone }, members: { cache: members, me: { id: "me" } }, channels: { cache: channels } };
  return { guild, role, member, channels };
}
const config = () => ModerationConfigSchema.parse({ guard: { enabled: true, trustedUserIds: ["111111111111111111"] }, staffRanks: { ranks: [{ id: "helper", name: "Helper", roleId: "222222222222222222" }, { id: "admin", name: "Admin", roleId: "333333333333333333" }] } });
beforeEach(() => takeBackup.mockClear());

describe("simularea de atac", () => {
  it("spune pe cine poate opri, pe cine nu și de ce", () => {
    const w = world(); const { guard } = config();
    w.role("jos", "Admin", P.Administrator); w.role("sus", "Fondator", P.Administrator, { editable: false }); w.role("boost", "Partener", P.ManageChannels, { managed: true }); w.role("normal", "Membru", 0n);
    w.member("ok", ["jos"]); w.member("sus", ["sus"]); w.member("rest", ["jos", "boost"]); w.member("simplu", ["normal"]); w.member("owner", ["jos"]); w.member("111111111111111111", ["jos"]);
    w.member("bot", ["jos"], { user: { bot: true } }); w.member("direct", ["jos"]);
    w.channels.set("c", { name: "secret", isThread: () => false, permissionOverwrites: { cache: new Map([["direct", { type: 1, allow: new PermissionsBitField(P.ManageChannels) }]]) } });
    const rows = new Map(drill(w.guild, guard, true).map((row) => [row.userId, row]));
    expect(rows.has("simplu")).toBe(false);
    expect([...rows].map(([id, row]) => [id, row.verdict]).sort()).toEqual([["111111111111111111", "safe"], ["bot", "no"], ["direct", "partial"], ["ok", "stop"], ["owner", "safe"], ["rest", "partial"], ["sus", "no"]]);
    expect(rows.get("sus")!.why).toContain("@Fondator");
    expect(rows.get("direct")!.why).toContain("#secret");
    expect(drill(w.guild, { ...guard, mode: "alert" }, true).find((row) => row.userId === "ok")!.why).toContain("așteaptă butonul tău");
  });

  it("nu zice „oprit” dacă puterile vin de la @everyone", () => {
    const w = world(); w.guild.roles.everyone.permissions = new PermissionsBitField(P.ManageChannels);
    w.member("x", []);
    expect(drill(w.guild, config().guard, true)[0]).toMatchObject({ userId: "x", verdict: "no" });
  });
});

describe("verificarea puterilor", () => {
  it("semnalează gradele mici cu puteri mari și @everyone, nu gradul de sus", () => {
    const w = world(); w.role("222222222222222222", "Helper", P.ManageChannels | P.KickMembers); w.role("333333333333333333", "Admin", P.ManageChannels);
    w.guild.roles.everyone.permissions = new PermissionsBitField(P.MentionEveryone);
    const flags = Object.fromEntries(rolePowers(w.guild, config()).map((row) => [row.name, row.powers.filter((item) => item.tooMuch).map((item) => item.key)]));
    expect(flags).toEqual({ Helper: ["ManageChannels"], "@everyone": ["MentionEveryone"], Admin: [] });
  });

  it("ia doar ce s-a ales, după o copie, și refuză rolurile peste bot", async () => {
    const w = world(); const helper = w.role("h", "Helper", P.ManageChannels | P.KickMembers | P.SendMessages); w.role("s", "Sus", P.Administrator, { editable: false });
    expect(await removePowers(w.guild, "h", ["ManageChannels", "Administrator"], "eu")).toEqual({ name: "Helper", removed: ["Gestionează canalele"] });
    expect(helper.permissions.bitfield).toBe(P.KickMembers | P.SendMessages);
    expect(takeBackup.mock.invocationCallOrder[0]!).toBeLessThan(helper.setPermissions.mock.invocationCallOrder[0]!);
    await expect(removePowers(w.guild, "s", ["Administrator"], "eu")).rejects.toThrow("peste al botului");
    await expect(removePowers(w.guild, "h", ["ManageChannels"], "eu")).rejects.toThrow("nu mai are");
    expect(takeBackup).toHaveBeenCalledTimes(1);
  });
});
