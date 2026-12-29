import { describe, expect, it, vi } from "vitest";
import { ensureAttach } from "../cards";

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
});
