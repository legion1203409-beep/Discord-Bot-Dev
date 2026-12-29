import { PermissionFlagsBits } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import { giveAcceptRoles, normalizeAcceptRoles } from "../accept-roles";

const role = (id: string, name: string, position: number, flag?: bigint) => ({ id, name, managed: false, permissions: { has: (bit: bigint) => bit === flag }, comparePositionTo: () => position });
const roles: Record<string, unknown> = { "10001": role("10001", "Străjer", -1), "10002": role("10002", "Sus", 1), "10003": role("10003", "Admin", -1, PermissionFlagsBits.Administrator), "10004": role("10004", "Are deja", -1) };
const world = (here = true) => {
  const add = vi.fn(async () => undefined);
  const guild = { id: "9", members: { me: { permissions: { has: () => true }, roles: { highest: {} } }, fetch: async () => here ? { roles: { cache: new Map([["10004", {}]]), add } } : Promise.reject(new Error("404")) }, roles: { fetch: async (id: string) => roles[id] ?? null } };
  return { guild: guild as never, add };
};

describe("rolurile la acceptare", () => {
  it("dă rolurile bune și spune de ce nu le-a dat pe celelalte", async () => {
    const { guild, add } = world();
    const result = await giveAcceptRoles(guild, "1", ["10001", "10002", "10003", "10004", "10005"], "2");
    expect(result.given).toEqual(["10001", "10004"]);
    expect(add).toHaveBeenCalledTimes(1);
    expect(result.failed.join("\n")).toMatch(/@Sus: E deasupra[\s\S]*@Admin: Are permisiunea Administrator[\s\S]*10005: Rolul nu mai există/);
  });
  it("un membru plecat nu primește nimic, iar setările stricate se curăță", async () => {
    expect(await giveAcceptRoles(world(false).guild, "1", ["10001"], "2")).toEqual({ given: [], failed: ["Membrul nu mai e pe server."] });
    expect(normalizeAcceptRoles(["10001", "10001", "x", 5])).toEqual(["10001"]);
    expect(normalizeAcceptRoles(undefined)).toEqual([]);
  });
});
