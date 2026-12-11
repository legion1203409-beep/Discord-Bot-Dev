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
const validWithExpiry: ResolvedInvite = {
  ...valid,
  expiresAt: new Date("2027-01-01T00:00:00.000Z"),
};

function setup(
  due: Array<{ id: number; inviteCode: string; inviteExpiresAt?: Date | null }>,
  answers: Record<string, ResolvedInvite[]>,
) {
  const store = {
    dueForRevalidation: vi.fn(async () => due),
    setInviteStatus: vi.fn(async () => {}),
    hideExpiredInvite: vi.fn(async (id: number, inviteCode: string) => ({
      id,
      inviteCode,
      name: `Server ${id}`,
      submittedBy: "123",
    })),
    addNotification: vi.fn(async () => {}),
  };
  const invites: InviteResolver = {
    resolve: vi.fn(async (code) => (answers[code] ?? [{ status: "invalid" }]).shift()!),
  };
  const send = vi.fn(async () => {});
  return { store, invites, send };
}

describe("revalidateDirectory", () => {
  it("ascunde listarea când expirarea este confirmată și anunță proprietarul", async () => {
    const { store, invites, send } = setup(
      [{ id: 1, inviteCode: "expirata", inviteExpiresAt: new Date(Date.now() - 60_000) }],
      {},
    );

    expect(await revalidateDirectory(store, invites, { confirmMs: 0, send }))
      .toEqual({ checked: 1, removed: 1 });
    expect(store.hideExpiredInvite).toHaveBeenCalledWith(1, "expirata");
    expect(store.setInviteStatus).not.toHaveBeenCalled();
    expect(invites.resolve).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledOnce();
  });

  it("un cod invalid fără o expirare cunoscută rămâne în listă pentru verificare", async () => {
    const { store, invites, send } = setup(
      [{ id: 2, inviteCode: "revocata" }],
      { revocata: [{ status: "invalid" }, { status: "invalid" }] },
    );

    expect(await revalidateDirectory(store, invites, { confirmMs: 0, send }))
      .toEqual({ checked: 1, removed: 0 });
    expect(store.hideExpiredInvite).not.toHaveBeenCalled();
    expect(store.setInviteStatus).toHaveBeenCalledWith(2, "unknown", undefined, null);
    expect(send).not.toHaveBeenCalled();
  });

  it("înregistrează data exactă când Discord confirmă o invitație cu expirare", async () => {
    const { store } = setup([{ id: 6, inviteCode: "temporara" }], {
      temporara: [validWithExpiry],
    });

    await revalidateDirectory(store, {
      resolve: async () => validWithExpiry,
    }, { send: vi.fn() });

    expect(store.setInviteStatus).toHaveBeenCalledWith(6, "valid", {
      memberCount: 50,
      onlineCount: 9,
    }, validWithExpiry.expiresAt);
  });

  it("Discord fără răspuns păstrează listarea și o reîncearcă mai târziu", async () => {
    const { store, invites, send } = setup(
      [{ id: 3, inviteCode: "necunoscuta" }],
      { necunoscuta: [{ status: "unknown" }] },
    );

    expect(await revalidateDirectory(store, invites, { confirmMs: 0, send }))
      .toEqual({ checked: 1, removed: 0 });
    expect(store.hideExpiredInvite).not.toHaveBeenCalled();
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
    expect(store.hideExpiredInvite).not.toHaveBeenCalled();
    expect(store.setInviteStatus).toHaveBeenCalledWith(4, "unknown", {
      memberCount: null,
      onlineCount: null,
    }, null);
  });

  it("o eroare temporară la verificare păstrează listarea", async () => {
    const { store, invites, send } = setup([{ id: 5, inviteCode: "eroare" }], {});
    vi.spyOn(invites, "resolve").mockRejectedValueOnce(new Error("temporary Discord error"));

    expect(await revalidateDirectory(store, invites, { confirmMs: 0, send }))
      .toEqual({ checked: 1, removed: 0 });
    expect(store.hideExpiredInvite).not.toHaveBeenCalled();
    expect(store.setInviteStatus).toHaveBeenCalledWith(5, "unknown");
  });
});
