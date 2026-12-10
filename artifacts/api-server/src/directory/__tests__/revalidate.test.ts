import { describe, expect, it, vi } from "vitest";

vi.mock("../notify", () => ({
  notify: async () => {},
  removedNotice: (userId: string, name: string) => ({ userId, name }),
}));

import type { InviteResolver, ResolvedInvite } from "../../promo/service";
import { revalidateDirectory } from "../revalidate";

const valid: ResolvedInvite = {
  status: "valid",
  guildId: "1",
  guildName: "X",
  guildIcon: null,
  memberCount: 50,
  onlineCount: 9,
};

function setup(
  due: Array<{ id: number; inviteCode: string }>,
  answers: Record<string, ResolvedInvite[]>,
) {
  const store = {
    dueForRevalidation: vi.fn(async () => due),
    setInviteStatus: vi.fn(async () => {}),
    hideDeadInvite: vi.fn(async (id: number, inviteCode: string) => ({
      id,
      inviteCode,
      name: `Server ${id}`,
      submittedBy: "123",
    })),
    addNotification: vi.fn(async () => {}),
  };
  const invites: InviteResolver = {
    resolve: async (code) => (answers[code] ?? [{ status: "invalid" }]).shift()!,
  };
  const send = vi.fn(async () => {});
  return { store, invites, send };
}

describe("revalidateDirectory", () => {
  it("ascunde listarea doar după două răspunsuri consecutive invalid și anunță proprietarul", async () => {
    const { store, invites, send } = setup(
      [{ id: 1, inviteCode: "moarta" }],
      { moarta: [{ status: "invalid" }, { status: "invalid" }] },
    );

    expect(await revalidateDirectory(store, invites, { confirmMs: 0, send }))
      .toEqual({ checked: 1, removed: 1 });
    expect(store.hideDeadInvite).toHaveBeenCalledWith(1, "moarta");
    expect(store.setInviteStatus).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledOnce();
  });

  it("o invitație care devine validă la confirmare păstrează listarea", async () => {
    const { store, invites, send } = setup(
      [{ id: 2, inviteCode: "ok" }],
      { ok: [{ status: "invalid" }, valid] },
    );

    expect(await revalidateDirectory(store, invites, { confirmMs: 0, send }))
      .toEqual({ checked: 1, removed: 0 });
    expect(store.hideDeadInvite).not.toHaveBeenCalled();
    expect(store.setInviteStatus).toHaveBeenCalledWith(2, "valid", {
      memberCount: 50,
      onlineCount: 9,
    });
    expect(send).not.toHaveBeenCalled();
  });

  it("Discord fără răspuns păstrează listarea și o reîncearcă mai târziu", async () => {
    const { store, invites, send } = setup(
      [{ id: 3, inviteCode: "necunoscuta" }],
      { necunoscuta: [{ status: "unknown" }] },
    );

    expect(await revalidateDirectory(store, invites, { confirmMs: 0, send }))
      .toEqual({ checked: 1, removed: 0 });
    expect(store.hideDeadInvite).not.toHaveBeenCalled();
    expect(store.setInviteStatus).toHaveBeenCalledWith(3, "unknown");
    expect(send).not.toHaveBeenCalled();
  });

  it("o invitație blocată nu este tratată ca invalidă", async () => {
    const { store, invites, send } = setup(
      [{ id: 4, inviteCode: "blocata" }],
      {
        blocata: [{
          status: "blocked",
          guildId: "4",
          guildName: "Blocat",
          guildIcon: null,
          memberCount: null,
          onlineCount: null,
        }],
      },
    );

    expect(await revalidateDirectory(store, invites, { confirmMs: 0, send }))
      .toEqual({ checked: 1, removed: 0 });
    expect(store.hideDeadInvite).not.toHaveBeenCalled();
    expect(store.setInviteStatus).toHaveBeenCalledWith(4, "unknown");
  });

  it("o eroare temporară la verificare păstrează listarea", async () => {
    const { store, invites, send } = setup([{ id: 5, inviteCode: "eroare" }], {});
    vi.spyOn(invites, "resolve").mockRejectedValueOnce(new Error("temporary Discord error"));

    expect(await revalidateDirectory(store, invites, { confirmMs: 0, send }))
      .toEqual({ checked: 1, removed: 0 });
    expect(store.hideDeadInvite).not.toHaveBeenCalled();
    expect(store.setInviteStatus).toHaveBeenCalledWith(5, "unknown");
  });
});
