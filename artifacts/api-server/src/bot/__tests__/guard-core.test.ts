import { AuditLogEvent, PermissionFlagsBits } from "discord.js";
import { describe, expect, it } from "vitest";
import { ModerationConfigSchema } from "../../moderation/config";
import { blockedReason } from "../../moderation/config-assistant-core";
import { classifyAudit, diffSnapshots, extendIdMap, overLimit, remapSnapshot, type GuardEvent, type GuardKind, type Snapshot } from "../guard-core";

const limits = ModerationConfigSchema.parse({}).guard.limits;
const many = (kind: GuardKind, count: number, at = 1_000): GuardEvent[] => Array.from({ length: count }, () => ({ kind, at, targetId: "1", name: "x", weight: 1 }));
const bits = (value: bigint) => value.toString();

describe("ce urmărește garda", () => {
  it("recunoaște acțiunile din jurnal și puterile date", () => {
    const see = (entry: object) => classifyAudit({ targetId: "9", ...entry } as never, (id) => (id === "admin" ? PermissionFlagsBits.Administrator : 0n), 5)?.kind ?? null;
    expect(see({ action: AuditLogEvent.ChannelDelete })).toBe("channelDelete");
    expect(see({ action: AuditLogEvent.MemberRoleUpdate, changes: [{ key: "$add", new: [{ id: "admin", name: "Admin" }] }] })).toBe("adminGrant");
    expect(see({ action: AuditLogEvent.MemberRoleUpdate, changes: [{ key: "$add", new: [{ id: "culoare" }] }] })).toBeNull();
    expect(see({ action: AuditLogEvent.RoleUpdate, changes: [{ key: "permissions", old: "0", new: bits(PermissionFlagsBits.ManageGuild) }] })).toBe("adminGrant");
    // Puterea era deja acolo, sau a fost luată: nu e un pericol nou.
    expect(see({ action: AuditLogEvent.RoleUpdate, changes: [{ key: "permissions", old: bits(PermissionFlagsBits.Administrator), new: "0" }] })).toBeNull();
    expect(see({ action: AuditLogEvent.MessageDelete })).toBeNull();
    expect(classifyAudit({ action: AuditLogEvent.MemberPrune, targetId: null, extra: { removed: 40 } } as never, () => 0n)).toMatchObject({ kind: "kick", weight: 40 });
  });

  it("limita e maximum: a patra trece de 3, iar cele vechi nu se pun", () => {
    expect(overLimit(many("channelDelete", 3), limits, 60_000, 2_000)).toBeNull();
    expect(overLimit(many("channelDelete", 4), limits, 60_000, 2_000)).toContain("canal șters × 4");
    expect(overLimit(many("channelDelete", 4), limits, 60_000, 70_000)).toBeNull();
    expect(overLimit(many("channelDelete", 50), { ...limits, channelDelete: 0 }, 60_000, 2_000)).toBeNull();
    // Câte puțin din toate, sub fiecare limită.
    expect(overLimit([...many("channelDelete", 3), ...many("roleDelete", 2), ...many("ban", 3)], limits, 60_000, 2_000)).toContain("mai multe acțiuni");
  });

  it("asistentul AI nu poate schimba garda", () => {
    expect(blockedReason("moderation", "guard.enabled")).toContain("owner");
  });
});

describe("copia de siguranță", () => {
  const role = (id: string, over = {}) => ({ id, name: id, colors: { primaryColor: 1, secondaryColor: null, tertiaryColor: null }, hoist: false, mentionable: false, permissions: "0", position: 1, managed: false, members: [], ...over });
  const channel = (id: string, over = {}) => ({ id, name: id, type: 0, parentId: null, position: 0, topic: null, nsfw: false, slowmode: 0, bitrate: null, userLimit: null, overwrites: [], ...over });
  const saved: Snapshot = { roles: [role("r1", { members: ["u"] }), role("r2"), role("bot", { managed: true })], channels: [channel("cat", { type: 4 }), channel("c1", { parentId: "cat", overwrites: [{ id: "r1", type: 0, allow: "1", deny: "0" }] })] };

  it("spune ce lipsește, ce s-a schimbat și ce e nou", () => {
    const diff = diffSnapshots(saved, { roles: [role("r2", { permissions: "8" }), role("r9")], channels: [channel("c1", { parentId: null, overwrites: [] })] });
    expect(diff.missingRoles).toEqual([{ id: "r1", name: "r1", what: ["1 membri îl aveau"] }]);
    expect(diff.missingChannels.map((item) => item.id)).toEqual(["cat"]);
    expect(diff.changedRoles[0]!.what).toEqual(["permisiuni"]);
    expect(diff.changedChannels[0]!.what).toEqual(["categorie", "permisiuni"]);
    expect(diff.newRoles.map((item) => item.id)).toEqual(["r9"]);
  });

  it("ține minte ID-urile noi, și după două refaceri", () => {
    const ids = extendIdMap(extendIdMap({}, "c1", "c1b"), "c1b", "c1c");
    expect(ids).toEqual({ c1: "c1c", c1b: "c1c" });
    const mapped = remapSnapshot(saved, { ...ids, r1: "r1b", cat: "catb" });
    expect(mapped.channels[1]).toMatchObject({ id: "c1c", parentId: "catb", overwrites: [{ id: "r1b" }] });
  });
});
