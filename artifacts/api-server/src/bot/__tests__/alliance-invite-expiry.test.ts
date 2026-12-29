import { beforeEach, describe, expect, it, vi } from "vitest";
import { removeDeadAlliance } from "../alliance-invite-expiry";

const mark = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("../db", async (original) => ({ ...await original<typeof import("../db")>(), markTicketAllianceInviteRemoved: mark }));

const gone = Object.assign(new Error("Unknown Invite"), { code: 10006, status: 404 });
const alive = { guild: { id: "1", name: "Umbre", nsfwLevel: 0, iconURL: () => null }, memberCount: 5 };
const setup = (answers: Array<unknown>) => {
  const remove = vi.fn(async (_id: string) => undefined);
  const fetchInvite = vi.fn(async () => { const next = answers.shift(); if (next instanceof Error) throw next; return next; });
  return { remove, fetchInvite, client: { fetchInvite, channels: { fetch: async () => ({ isTextBased: () => true, messages: { delete: remove } }) } } as any };
};
const post = { sourceChannelId: "s", applicantId: "a", invite: "https://discord.gg/umbra", channelId: "c", messageId: "m" };

describe("alianțele cu invitația moartă", () => {
  beforeEach(() => mark.mockClear());

  it("dispar din canal și de pe site doar după două răspunsuri că linkul nu există", async () => {
    const { client, remove } = setup([gone, gone]);
    expect(await removeDeadAlliance(client, post, 0)).toBe("removed");
    expect(remove).toHaveBeenCalledWith("m");
    expect(mark).toHaveBeenCalledWith("s", "a");
  });

  it("rămân dacă linkul merge, merge la a doua încercare sau Discord nu răspunde", async () => {
    for (const [answers, outcome] of [[[alive], "kept"], [[gone, alive], "kept"], [[new Error("timeout")], "unknown"], [[gone, new Error("timeout")], "unknown"]] as const) {
      const { client, remove } = setup([...answers]);
      expect(await removeDeadAlliance(client, post, 0)).toBe(outcome);
      expect(remove).not.toHaveBeenCalled();
    }
    expect(mark).not.toHaveBeenCalled();
  });

  it("dacă anunțul e deja șters de mână, doar îl uită; dacă ștergerea nu merge, mai încearcă altă dată", async () => {
    const first = setup([gone, gone]);
    first.remove.mockRejectedValueOnce(Object.assign(new Error("Unknown Message"), { code: 10008 }));
    expect(await removeDeadAlliance(first.client, post, 0)).toBe("removed");
    mark.mockClear();
    const second = setup([gone, gone]);
    second.remove.mockRejectedValueOnce(Object.assign(new Error("Discord"), { code: 500 }));
    await expect(removeDeadAlliance(second.client, post, 0)).rejects.toThrow("Discord");
    expect(mark).not.toHaveBeenCalled();
  });
});
