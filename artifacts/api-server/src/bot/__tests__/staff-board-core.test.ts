import { describe, expect, it } from "vitest";
import {
  DEFAULT_STAFF_BOARD, applyPresence, buildBoardView, classifyMember, countRo, durationRo, lastSeenLabel,
  normalizeStaffBoardConfig, offlineLabel, presenceChanged, suggestRoles, viewKey,
  type BoardMemberInput, type PresenceStatus, type StaffBoardConfig, type StaffPresenceRow,
} from "../staff-board-core";

const OWNER = "100000000000000001";
const ADMIN = "100000000000000002";
const MOD = "100000000000000003";
const MOD2 = "100000000000000013";
const HELPER = "100000000000000005";

function config(over: Partial<StaffBoardConfig> = {}): StaffBoardConfig {
  return normalizeStaffBoardConfig({
    ...DEFAULT_STAFF_BOARD,
    enabled: true,
    categories: DEFAULT_STAFF_BOARD.categories.map((c) => ({
      ...c,
      roleIds: c.id === "owners" ? [OWNER] : c.id === "admins" ? [ADMIN] : c.id === "mods" ? [MOD, MOD2] : c.id === "helpers" ? [HELPER] : [],
    })),
    ...over,
  });
}

const t0 = new Date("2026-12-12T12:00:00Z");
const at = (minutes: number) => new Date(+t0 + minutes * 60_000);
const names = { [OWNER]: "Owner", [ADMIN]: "Admin", [MOD]: "Moderator", [MOD2]: "Moderator Senior", [HELPER]: "Helper" };

function member(id: string, name: string, roles: string[], status: PresenceStatus, row: Partial<StaffPresenceRow> | null = null): BoardMemberInput {
  return {
    userId: id, displayName: name, avatarUrl: `https://cdn.discordapp.com/avatars/${id}.png`, roleIds: roles, roleNames: names, status,
    row: row ? { guildId: "g", userId: id, displayName: name, roleId: roles[0]!, roleCategory: "", status, lastOnlineAt: null, lastOfflineAt: null, lastSeenAt: null, lastActivity: "", updatedAt: t0, ...row } : null,
  };
}

describe("setări și categorii", () => {
  it("păstrează mai multe roluri pe categorie și curăță ce nu e valid", () => {
    const c = normalizeStaffBoardConfig({ categories: [{ id: "mods", name: "Moderatori", icon: "⚔️", color: "#4fb6ff", roleIds: [MOD, MOD2, MOD, "nu"], hidden: false }], refreshSeconds: 5 });
    expect(c.categories[0]!.roleIds).toEqual([MOD, MOD2]);
    expect(c.categories[0]!.color).toBe("#4FB6FF");
    expect(c.refreshSeconds).toBe(30);
    expect(normalizeStaffBoardConfig({ refreshSeconds: 9999 }).refreshSeconds).toBe(300);
  });

  it("pune membrul în prima categorie din ordinea panoului", () => {
    expect(classifyMember([MOD, OWNER], config())).toEqual({ categoryId: "owners", roleId: OWNER });
    expect(classifyMember([MOD2], config())).toEqual({ categoryId: "mods", roleId: MOD2 });
    expect(classifyMember(["999"], config())).toBeNull();
    const reordered = config();
    reordered.categories = [reordered.categories[2]!, reordered.categories[0]!];
    expect(classifyMember([MOD, OWNER], reordered)!.categoryId).toBe("mods");
  });

  it("o categorie ascunsă nu apare și nu prinde membri", () => {
    const c = config();
    c.categories = c.categories.map((cat) => (cat.id === "owners" ? { ...cat, hidden: true } : cat));
    expect(classifyMember([OWNER], c)).toBeNull();
    expect(classifyMember([OWNER, MOD], c)!.categoryId).toBe("mods");
  });

  it("două servere cu setări diferite clasifică diferit același rol", () => {
    const a = config();
    const b = config({ categories: [{ id: "x", name: "Echipa", icon: "✦", color: "#FFFFFF", roleIds: [HELPER], hidden: false }] });
    expect(classifyMember([MOD], a)!.categoryId).toBe("mods");
    expect(classifyMember([MOD], b)).toBeNull();
    expect(classifyMember([HELPER], b)!.categoryId).toBe("x");
  });

  it("propune roluri după nume doar la prima configurare", () => {
    const empty = normalizeStaffBoardConfig({});
    const roles = [{ id: "1", name: "👑 Owner" }, { id: "2", name: "Admin" }, { id: "3", name: "Moderator" }, { id: "4", name: "Trial Mod" }, { id: "5", name: "Helper" }, { id: "6", name: "Bot", managed: true }];
    const suggested = suggestRoles(empty, roles);
    expect(Object.fromEntries(suggested.categories.map((c) => [c.id, c.roleIds]))).toEqual({ owners: ["1"], admins: ["2"], mods: ["3"], trial: ["4"], helpers: ["5"], support: [] });
    expect(suggestRoles(config(), roles)).toEqual(config());
  });
});

describe("statusuri", () => {
  const base = { guildId: "g", userId: "u", displayName: "Alex", roleId: MOD, roleCategory: "mods", activity: "" };

  it("online, idle și DND sunt prezente; offline și necunoscut nu", () => {
    const c = config();
    const view = buildBoardView(c, [
      member("1", "Ana", [MOD], "online"), member("2", "Bob", [MOD], "idle"), member("3", "Cip", [MOD], "dnd"),
      member("4", "Dan", [MOD], "offline"), member("5", "Eli", [MOD], "unknown"),
    ], t0);
    expect(view.totals).toMatchObject({ online: 1, idle: 1, dnd: 1, offline: 1, unknown: 1, present: 3, all: 5 });
    expect(view.categories[0]!.members.map((m) => [m.name, m.icon])).toEqual([["Ana", "🟢"], ["Bob", "🌙"], ["Cip", "⛔"], ["Dan", "⚫"], ["Eli", "❔"]]);
    expect(view.categories[0]!.members[4]!.line).toBe("Moderator • Status necunoscut");
  });

  it("online → offline pornește timpul offline, offline → online îl oprește", () => {
    const on = applyPresence(null, { ...base, status: "online" }, t0);
    expect(on.lastOnlineAt).toEqual(t0);
    expect(on.lastSeenAt).toEqual(t0);
    const off = applyPresence(on, { ...base, status: "offline" }, at(3));
    expect(off.lastOfflineAt).toEqual(at(3));
    expect(off.lastSeenAt).toEqual(t0);
    const back = applyPresence(off, { ...base, status: "online" }, at(40));
    expect(back.lastOfflineAt).toBeNull();
    expect(back.lastSeenAt).toEqual(at(40));
  });

  it("nu inventează când a plecat cineva pe care nu l-am văzut online", () => {
    const first = applyPresence(null, { ...base, status: "offline" }, t0);
    expect(first.lastOfflineAt).toBeNull();
    const afterRestart = applyPresence({ ...first, status: "unknown", lastSeenAt: at(-120) }, { ...base, status: "offline" }, t0);
    expect(afterRestart.lastOfflineAt).toBeNull();
    expect(afterRestart.lastSeenAt).toEqual(at(-120));
  });

  it("un status necunoscut nu schimbă timpii", () => {
    const off = applyPresence(applyPresence(null, { ...base, status: "online" }, t0), { ...base, status: "offline" }, at(1));
    const unknown = applyPresence(off, { ...base, status: "unknown" }, at(5));
    expect(unknown.lastOfflineAt).toEqual(at(1));
    expect(unknown.lastSeenAt).toEqual(t0);
  });

  it("scrie în baza de date doar când se schimbă ceva", () => {
    const on = applyPresence(null, { ...base, status: "online" }, t0);
    expect(presenceChanged(null, on)).toBe(true);
    expect(presenceChanged(on, applyPresence(on, { ...base, status: "online" }, at(1)))).toBe(false);
    expect(presenceChanged(on, applyPresence(on, { ...base, status: "online" }, at(6)))).toBe(true);
    expect(presenceChanged(on, applyPresence(on, { ...base, status: "idle" }, at(1)))).toBe(true);
  });
});

describe("timpul offline", () => {
  it("vorbește românește", () => {
    expect(countRo(1, "minut", "minute")).toBe("1 minut");
    expect(countRo(12, "minut", "minute")).toBe("12 minute");
    expect(countRo(25, "minut", "minute")).toBe("25 de minute");
    expect(durationRo(30_000)).toBeNull();
    expect(offlineLabel(t0, at(1))).toBe("Offline de 1 minut");
    expect(offlineLabel(t0, at(12))).toBe("Offline de 12 minute");
    expect(offlineLabel(t0, at(125))).toBe("Offline de 2 ore");
    expect(offlineLabel(t0, at(60 * 24 * 3 + 5))).toBe("Offline de 3 zile");
    expect(offlineLabel(t0, at(0.5))).toBe("Offline de mai puțin de un minut");
    expect(offlineLabel(null, at(5))).toBe("Offline");
  });

  it("ultima activitate observată, sau necunoscută", () => {
    expect(lastSeenLabel(t0, at(18))).toBe("Ultima activitate observată acum 18 minute");
    expect(lastSeenLabel(null, at(18))).toBe("Activitate necunoscută");
  });

  it("textul crește odată cu timpul, fără evenimente noi (refresh la 60 s)", () => {
    const c = config();
    const m = member("4", "Elena", [MOD], "offline", { lastOfflineAt: t0, lastSeenAt: t0 });
    const at1 = buildBoardView(c, [m], at(1));
    const at2 = buildBoardView(c, [m], at(2));
    expect(at1.categories[0]!.members[0]!.line).toBe("Moderator • Offline de 1 minut");
    expect(at2.categories[0]!.members[0]!.line).toBe("Moderator • Offline de 2 minute");
    expect(viewKey(at1)).not.toBe(viewKey(at2));
    // În aceeași oră, peste 61 și 62 de minute textul e același: mesajul nu se editează degeaba.
    expect(viewKey(buildBoardView(c, [m], at(61)))).toBe(viewKey(buildBoardView(c, [m], at(62))));
  });

  it("utilizator fără activitate cunoscută", () => {
    const view = buildBoardView(config(), [member("4", "Elena", [MOD], "offline")], at(5));
    expect(view.categories[0]!.members[0]!.line).toBe("Moderator • Offline");
    expect(view.categories[0]!.members[0]!.detail).toBe("Activitate necunoscută");
  });

  it("ascunde ultima activitate și timpul offline, dacă așa e setat", () => {
    const m = member("4", "Elena", [MOD], "offline", { lastOfflineAt: t0, lastSeenAt: t0 });
    const view = buildBoardView(config({ showLastSeen: false, showOfflineTime: false }), [m], at(30));
    expect(view.categories[0]!.members[0]!.line).toBe("Moderator • Offline");
    expect(view.categories[0]!.members[0]!.detail).toBe("");
  });

  it("activitatea apare doar dacă e pornită", () => {
    const m = member("1", "Ana", [MOD], "online", { lastActivity: "Joacă Minecraft" });
    expect(buildBoardView(config(), [m], t0).categories[0]!.members[0]!.detail).toBe("");
    expect(buildBoardView(config({ showActivity: true }), [m], t0).categories[0]!.members[0]!.detail).toBe("Joacă Minecraft");
  });
});

describe("ordinea pe panou", () => {
  it("categoriile în ordinea setată, goale ascunse, membrii online întâi", () => {
    const view = buildBoardView(config(), [
      member("9", "Zed", [HELPER], "online"),
      member("4", "Elena", [MOD], "offline"),
      member("3", "Alex", [MOD], "idle"),
      member("2", "Maria", [MOD2], "online"),
      member("1", "Andrei", [OWNER, MOD], "online"),
    ], t0);
    expect(view.categories.map((c) => c.id)).toEqual(["owners", "mods", "helpers"]);
    expect(view.categories[1]!.members.map((m) => m.name)).toEqual(["Maria", "Alex", "Elena"]);
    expect(view.categories[1]!.members[0]!.role).toBe("Moderator Senior");
    expect(view.categories[0]!.online).toBe(1);
    expect(view.availability).toBe("Echipa e disponibilă acum");
  });

  it("membru care pierde rolul de staff nu mai apare", () => {
    const before = buildBoardView(config(), [member("3", "Alex", [MOD], "online")], t0);
    const after = buildBoardView(config(), [member("3", "Alex", ["777"], "online")], t0);
    expect(before.totals.all).toBe(1);
    expect(after.totals.all).toBe(0);
    expect(after.categories).toEqual([]);
  });
});
