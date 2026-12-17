import { describe, expect, it, vi } from "vitest";
import type { InviteResolver, ResolvedInvite } from "../../promo/service";
import { createSubmitLimiters, submitServer, type SubmitDeps } from "../service";
import type { DirectoryStore } from "../store";

const body = { invite: "discord.gg/regat", category: "gaming", description: "O comunitate prietenoasă de oameni care joacă împreună.", tags: "fun" };
const valid: ResolvedInvite = { status: "valid", guildId: "400000000000000001", guildName: "Regatul Cenușii", guildIcon: "https://cdn.discordapp.com/icons/1/x.png", memberCount: 120, onlineCount: 30, expiresAt: new Date("2027-01-01T00:00:00.000Z") };

function setup(invite: ResolvedInvite | null, submit: DirectoryStore["submit"] = async () => ({ created: true, status: "pending" })) {
  const store = { categorySlugs: vi.fn(async () => new Set(["gaming"])), submit: vi.fn(submit) } as unknown as DirectoryStore;
  const resolve = vi.fn(async () => invite as ResolvedInvite);
  const invites: SubmitDeps["invites"] = () => (invite ? ({ resolve } as InviteResolver) : null);
  return { deps: { store, invites, ...createSubmitLimiters() } as SubmitDeps, store, resolve };
}

describe("trimiterea unui server", () => {
  it("salvează cu datele de la Discord, nu cele scrise de vizitator", async () => {
    const { deps, store, resolve } = setup(valid);
    const out = await submitServer(deps, "1.1.1.1", { ...body, name: "Nume fals", memberCount: 999999 });
    expect(out).toEqual({ status: 201, body: { ok: true, state: "pending", name: "Regatul Cenușii", alreadyListed: false } });
    expect(resolve).toHaveBeenCalledWith("regat", { fresh: true });
    expect(store.submit).toHaveBeenCalledWith(expect.objectContaining({ guildId: "400000000000000001", name: "Regatul Cenușii", memberCount: 120, categorySlug: "gaming", tags: ["fun"], inviteExpiresAt: valid.expiresAt }));
    const saved = (store.submit as any).mock.calls[0][0];
    expect(JSON.stringify(saved)).not.toContain("Nume fals");
  });

  it("capcana pentru roboți: răspunde ca la succes și nu salvează", async () => {
    const { deps, store } = setup(valid);
    const out = await submitServer(deps, "bot", { ...body, company: "SpamCo" });
    expect(out.status).toBe(201);
    expect(store.submit).not.toHaveBeenCalled();
  });

  it("spune de ce nu merge invitația", async () => {
    expect((await submitServer(setup({ status: "invalid" }).deps, "a", body)).status).toBe(422);
    expect((await submitServer(setup({ status: "blocked", guildId: "1", guildName: "x", guildIcon: null, memberCount: null, onlineCount: null }).deps, "a", body)).status).toBe(422);
    expect((await submitServer(setup({ status: "unknown" }).deps, "a", body)).status).toBe(503);
    expect((await submitServer(setup(null).deps, "a", body)).status).toBe(503);
  });

  it("nu dublează un server care e deja în listă", async () => {
    const pending = await submitServer(setup(valid, async () => ({ created: false, status: "pending" })).deps, "a", body);
    expect(pending).toMatchObject({ status: 409, body: { message: expect.stringContaining("așteaptă") } });
    const approved = await submitServer(setup(valid, async () => ({ created: false, status: "approved" })).deps, "a", body);
    expect(approved).toMatchObject({ status: 409, body: { message: expect.stringContaining("deja în listă") } });
  });

  it("limitează trimiterile după vizitator", async () => {
    const { deps } = setup(valid);
    for (let i = 0; i < 3; i += 1) expect((await submitServer(deps, "acelasi", body)).status).toBe(201);
    expect((await submitServer(deps, "acelasi", body)).status).toBe(429);
    expect((await submitServer(deps, "altul", body)).status).toBe(201);
  });

  it("încercările greșite de formular nu consumă limita", async () => {
    const { deps } = setup(valid);
    for (let i = 0; i < 5; i += 1) expect((await submitServer(deps, "v", { ...body, description: "scurt" })).status).toBe(400);
    expect((await submitServer(deps, "v", body)).status).toBe(201);
  });
});
