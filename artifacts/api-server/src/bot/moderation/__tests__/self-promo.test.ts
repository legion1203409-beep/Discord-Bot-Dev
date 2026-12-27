import { describe, expect, it, vi } from "vitest";
import { ModerationConfigSchema } from "../../../moderation/config";
import { detectSelfPromo, promoLevel } from "../self-promo";

const ALE = "buna cine ar dori sa intre într un servar de discord in care se joaca minecraft?";
let n = 0;
const run = (content: string, judge: unknown, invite: unknown = null) => detectSelfPromo({
  client: { fetchInvite: vi.fn(async () => { if (!invite) throw new Error("expirat"); return invite; }) } as never,
  guild: { id: "g", name: "Regatul" }, userId: `u${++n}`, content,
}, judge as never);
const says = (promo: boolean, confidence: number) => vi.fn(async () => ({ promo, confidence }));

describe("autopromovare fără link", () => {
  it("prinde mesajul real, și cu AI-ul picat", async () => {
    expect(promoLevel(ALE)).toBe(2);
    expect((await run(ALE, says(true, 95)))?.kind).toBe("promo");
    expect((await run(ALE, vi.fn(async () => null)))?.kind).toBe("promo");
  });

  it("nu întreabă AI-ul la discuții obișnuite", async () => {
    const judge = says(true, 99);
    for (const text of ["salut, ce faceți?", "hai pe voce", "serverul merge greu azi", "cine vrea minecraft?", "ce canal de youtube îți place"]) expect(await run(text, judge)).toBeNull();
    expect(judge).not.toHaveBeenCalled();
  });

  it("ce e neclar trece dacă AI-ul zice nu, nu e sigur sau nu răspunde", async () => {
    const text = "cine vrea să intre pe un server de minecraft cu mine?";
    expect(promoLevel(text)).toBe(1);
    expect(await run(text, says(false, 90))).toBeNull();
    expect(await run(text, says(true, 50))).toBeNull();
    expect(await run(text, vi.fn(async () => null))).toBeNull();
    expect((await run("abonați-vă la canalul meu de youtube", says(true, 90)))?.kind).toBe("promo");
  });

  it("lasă linkul propriu și cel expirat, oprește alt server", async () => {
    const judge = says(true, 99);
    expect(await run("discord.gg/AbC", judge, { guild: { id: "g" } })).toBeNull();
    expect(await run("discord.gg/AbC", judge)).toBeNull();
    expect((await run("discord.gg/AbC", judge, { guild: { id: "alt" } }))?.detail).toContain("invitație");
    expect(judge).not.toHaveBeenCalled();
  });

  it("e oprită la început; pornită, șterge, avertizează și anunță staff-ul", () => {
    expect(ModerationConfigSchema.parse({}).autoMod.promoFilter).toMatchObject({ enabled: false, action: "warn", deleteMessage: true, alertStaff: true, allowedChannelIds: [] });
  });
});
