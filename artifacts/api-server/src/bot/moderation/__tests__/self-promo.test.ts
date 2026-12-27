import { describe, expect, it, vi } from "vitest";
import { ModerationConfigSchema } from "../../../moderation/config";
import { decodeText, detectSelfPromo, promoLevel } from "../self-promo";

const ALE = "buna cine ar dori sa intre într un servar de discord in care se joaca minecraft?";
let n = 0;
const run = (content: string, judge: unknown, invite: unknown = null) => detectSelfPromo({
  client: { fetchInvite: vi.fn(async () => { if (!invite) throw new Error("expirat"); return invite; }) } as never,
  guild: { id: "g", name: "Regatul" }, userId: `u${++n}`, channelId: "c", content,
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

  it("descifrează cuvintele stricate", () => {
    for (const text of ["s3rv3r", "s e r v e r", "s.e.r.v.e.r", "serverrrr", "𝓼𝓮𝓻𝓿𝓮𝓻", "🇸 🇪 🇷 🇻 🇪 🇷", "sеrvеr"]) expect(decodeText(text)).toBe("server");
    expect(decodeText("am 3 mere si 15 lei!")).toBe("am 3 mere si 15 lei!");
    expect(decodeText("a venit si el")).toBe("a venit si el");
  });

  it("trimite la AI chemările pe ocolite și lasă conversația în pace", () => {
    for (const text of [
      "stiu eu un server", "știu eu un server fain", "am si eu un s3rv3r daca vreti", "link in bio", "cine vrea link, dm", "dm pt invitatie", "va dau eu linkul",
      "e unul mai activ decat aici", "hai pe d1sc0rdul meu", "s e r v e r nou de gta, haideti", "discord punct gg / abc",
    ]) expect(promoLevel(text), text).toBeGreaterThan(0);
    for (const text of ["buna dimineata", "am 3 mere", "hai la joc", "ce mai faci", "cine vrea sa jucam cs", "gg wp", "mi-am pus poza noua", "serverul e frumos"]) expect(promoLevel(text), text).toBe(0);
  });

  it("leagă mesajele despărțite ale aceluiași om, o singură dată", async () => {
    const judge = says(true, 90);
    const say = (content: string, now: number, userId = "split", channelId = "c") => detectSelfPromo({ client: {} as never, guild: { id: "g", name: "R" }, userId, channelId, content, now }, judge as never);
    expect(await say("cine vrea sa intre", 1_000)).toBeNull();
    expect(await say("pe discord", 2_000, "altcineva")).toBeNull();
    expect((await say("pe un server", 3_000))?.detail).toContain("cine vrea sa intre");
    expect(judge).toHaveBeenLastCalledWith("pe un server", "R", ["cine vrea sa intre"]);
    expect(await say("ce faceti?", 4_000)).toBeNull();
    expect(await say("cine vrea sa intre", 10_000)).toBeNull();
    expect(await say("pe un server", 200_000)).toBeNull();
  });

  it("nu leagă o supărare de un „hai toți dm” (caz real), nici cu un AI prea sigur pe el", async () => {
    const judge = says(true, 99);
    const chat = async (userId: string, ...lines: string[]) => {
      let hit: unknown = null;
      for (const [index, content] of lines.entries()) hit ??= await detectSelfPromo({ client: {} as never, guild: { id: "g", name: "R" }, userId, channelId: "c", content, now: 1_000 * (index + 1) }, judge as never);
      return hit;
    };
    expect(await chat("graur", "Aaaa ce rost mai are un server??", "Hai toti dm nu?")).toBeNull();
    expect(await chat("b", "serverul asta e mort", "hai pe voce")).toBeNull();
    expect(judge).not.toHaveBeenCalled();
    expect(await chat("c", "am un server de gta", "hai toti dm")).not.toBeNull();
    expect(await chat("d", "intrati si voi", "pe serverul lui vlad")).not.toBeNull();
  });

  it("mesajele legate cer mai multă siguranță decât unul întreg", async () => {
    const say = (content: string, now: number, confidence: number) => detectSelfPromo({ client: {} as never, guild: { id: "g", name: "R" }, userId: `prag${confidence}`, channelId: "c", content, now }, says(true, confidence) as never);
    await say("cine vrea sa intre", 1_000, 80); expect(await say("pe un server", 2_000, 80)).toBeNull();
    await say("cine vrea sa intre", 1_000, 95); expect(await say("pe un server", 2_000, 95)).not.toBeNull();
  });

  it("e oprită la început; pornită, șterge, avertizează și anunță staff-ul", () => {
    expect(ModerationConfigSchema.parse({}).autoMod.promoFilter).toMatchObject({ enabled: false, action: "warn", deleteMessage: true, alertStaff: true, allowedChannelIds: [] });
  });
});
