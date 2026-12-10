import { describe, expect, it, vi } from "vitest";

vi.mock("../notify", () => ({ notify: async () => {}, removedNotice: (userId: string, name: string) => ({ userId, name }) }));
import type { InviteResolver, ResolvedInvite } from "../../promo/service";
import { revalidateDirectory } from "../revalidate";

const valid: ResolvedInvite = { status: "valid", guildId: "1", guildName: "X", guildIcon: null, memberCount: 50, onlineCount: 9 };

function setup(due: Array<{ id: number; inviteCode: string }>, answers: Record<string, ResolvedInvite[]>) {
  const store = {
    dueForRevalidation: vi.fn(async () => due),
    setInviteStatus: vi.fn(async () => {}),
    removeDead: vi.fn(async (id: number) => ({ name: `Server ${id}`, submittedBy: "123" })),
    addNotification: vi.fn(async () => {}),
  };
  const invites: InviteResolver = { resolve: async (code) => (answers[code] ?? [{ status: "invalid" }]).shift()! };
  const send = vi.fn(async () => {});
  return { store, invites, send };
}

describe("revalidateDirectory", () => {
  it("șterge serverul cu invitația moartă confirmată de două ori și anunță proprietarul", async () => {
    const { store, invites, send } = setup([{ id: 1, inviteCode: "moarta" }], { moarta: [{ status: "invalid" }, { status: "invalid" }] });
    expect(await revalidateDirectory(store, invites, { confirmMs: 0, send })).toEqual({ checked: 1, removed: 1 });
    expect(store.removeDead).toHaveBeenCalledWith(1);
    expect(send).toHaveBeenCalledOnce();
  });

  it("un „invalid” trecător nu șterge nimic", async () => {
    const { store, invites, send } = setup([{ id: 2, inviteCode: "ok" }], { ok: [{ status: "invalid" }, valid] });
    expect(await revalidateDirectory(store, invites, { confirmMs: 0, send })).toEqual({ checked: 1, removed: 0 });
    expect(store.removeDead).not.toHaveBeenCalled();
    expect(store.setInviteStatus).toHaveBeenCalledWith(2, "valid", { memberCount: 50, onlineCount: 9 });
  });

  it("dacă Discord nu răspunde, păstrează serverul și amână verificarea", async () => {
    const { store, invites, send } = setup([{ id: 3, inviteCode: "x" }], { x: [{ status: "unknown" }] });
    expect(await revalidateDirectory(store, invites, { confirmMs: 0, send })).toEqual({ checked: 1, removed: 0 });
    expect(store.removeDead).not.toHaveBeenCalled();
    expect(store.setInviteStatus).toHaveBeenCalledWith(3, "unknown");
  });
});
