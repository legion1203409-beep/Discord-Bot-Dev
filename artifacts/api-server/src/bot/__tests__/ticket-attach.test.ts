import { describe, expect, it, vi } from "vitest";
import { ensureAttach, steadyCard } from "../cards";

const channel = (has: boolean, edit = vi.fn(async (..._args: unknown[]) => ({}))) => ({ guild: { members: { me: { id: "9" } } }, permissionsFor: () => ({ has: () => has }), permissionOverwrites: { edit } });

describe("poza de pe panoul de tichete", () => {
  it("botul își dă doar dreptul de a atașa, și doar când îi lipsește", async () => {
    const missing = channel(false);
    expect(await ensureAttach(missing as never)).toBe(true);
    expect(missing.permissionOverwrites.edit.mock.calls[0]!.slice(0, 2)).toEqual(["9", { AttachFiles: true }]);
    const fine = channel(true);
    expect(await ensureAttach(fine as never)).toBe(true);
    expect(fine.permissionOverwrites.edit).not.toHaveBeenCalled();
  });
  it("dacă Discord refuză, mesajul pleacă fără poză", async () => {
    expect(await ensureAttach(channel(false, vi.fn(async () => { throw new Error("Missing Permissions"); })) as never)).toBe(false);
    expect(await ensureAttach(null)).toBe(false);
  });
  it("toate pozele ies, chiar cerute deodată, și se mai încearcă dacă una nu iese", async () => {
    let busy = 0, most = 0, tries = 0;
    const make = async () => { busy++; most = Math.max(most, busy); await new Promise((done) => setTimeout(done, 5)); busy--; return { attachment: Buffer.from("x"), name: "a.gif" }; };
    const cards = await Promise.all(Array.from({ length: 6 }, () => steadyCard(make, [1])));
    expect(cards.every(Boolean)).toBe(true);
    expect(most).toBe(1);
    expect(await steadyCard(async () => (++tries < 3 ? null : { attachment: Buffer.from("x"), name: "a.gif" }), [1, 1])).toBeTruthy();
    expect(await steadyCard(async () => { throw new Error("x"); }, [1])).toBeNull();
  });
});
