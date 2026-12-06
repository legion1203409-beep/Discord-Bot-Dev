import { describe, expect, it } from "vitest";
import {
  attachmentExpiry,
  cleanPromoText,
  deriveTitle,
  discordMessageUrl,
  extractImages,
  extractInviteCodes,
  inviteUrl,
  parsePromoMessage,
  promoExcerpt,
  type PromoMessageLike,
} from "../parse";

function message(over: Partial<PromoMessageLike> & { text?: string; files?: Array<{ url: string; name?: string; contentType?: string }> } = {}): PromoMessageLike {
  const { text = "", files = [], ...rest } = over;
  return {
    id: "900000000000000001",
    guildId: "100000000000000001",
    channelId: "200000000000000001",
    cleanContent: text,
    createdTimestamp: Date.parse("2026-12-05T20:00:00Z"),
    editedTimestamp: null,
    author: { id: "300000000000000001", bot: false, username: "ion", globalName: "Ion" },
    member: { displayName: "Ion din Regat" },
    attachments: new Map(files.map((file, index) => [String(index), file])),
    embeds: [],
    ...rest,
  };
}

describe("invitații", () => {
  it("găsește invitațiile în toate formele de link, fără dubluri", () => {
    const text = [
      "Intră pe https://discord.gg/regatulcenusii sau discord.gg/RegatulCenusii",
      "http://www.discord.com/invite/abc-123 și https://discordapp.com/invite/xyz789!",
      "<https://discord.gg/alt>",
    ].join("\n");
    expect(extractInviteCodes(text)).toEqual(["regatulcenusii", "abc-123", "xyz789", "alt"]);
  });

  it("nu se lasă păcălit de adrese care doar seamănă", () => {
    expect(extractInviteCodes("evildiscord.gg/abc https://discord.gg.evil.com/abc https://discord.com/channels/1/2/3 discord.gg/")).toEqual([]);
    expect(extractInviteCodes("https://notdiscord.gg/abc")).toEqual([]);
  });

  it("ia cel mult cinci invitații dintr-un mesaj", () => {
    const text = Array.from({ length: 9 }, (_, index) => `discord.gg/cod${index}`).join(" ");
    expect(extractInviteCodes(text)).toHaveLength(5);
  });

  it("linkul de pe site se face doar din cod, spre discord.gg", () => {
    expect(inviteUrl("regatulcenusii")).toBe("https://discord.gg/regatulcenusii");
    expect(discordMessageUrl("1", "2", "3")).toBe("https://discord.com/channels/1/2/3");
  });
});

describe("textul", () => {
  it("scoate invitațiile și semnele de formatare, dar păstrează rândurile", () => {
    const text = cleanPromoText("# **Regatul** Cenușii\n\n\n\n> o comunitate __caldă__\nVino: https://discord.gg/regat <https://discord.gg/alt>\n||secret|| ~~vechi~~ <:fun:123456789> <a:dans:987654321>");
    expect(text).toBe("Regatul Cenușii\n\no comunitate caldă\nVino:\nsecret vechi");
  });

  it("scoate caracterele invizibile ale mențiunilor", () => {
    expect(cleanPromoText("salut @​everyone")).toBe("salut @everyone");
  });

  it("taie textul lung la un cuvânt întreg, cu semnul „…”", () => {
    const long = `${"cuvânt ".repeat(500)}final`;
    const cut = cleanPromoText(long, 100);
    expect(cut.length).toBeLessThanOrEqual(100);
    expect(cut.endsWith("…")).toBe(true);
    expect(cut.slice(0, -1).trimEnd().endsWith("cuvânt")).toBe(true);
  });

  it("face din text un rezumat pe un singur rând", () => {
    expect(promoExcerpt("Prima linie\n\nA doua    linie", 100)).toBe("Prima linie A doua linie");
    expect(promoExcerpt("a ".repeat(400), 50).length).toBeLessThanOrEqual(50);
  });

  it("alege titlul din prima linie fără linkuri, altfel numele de rezervă", () => {
    expect(deriveTitle("https://exemplu.ro\nRegatul Cenușii\naltceva", "Server")).toBe("Regatul Cenușii");
    expect(deriveTitle("", "Server")).toBe("Server");
    expect(deriveTitle("https://exemplu.ro", "Server")).toBe("Server");
  });
});

describe("pozele", () => {
  const cdn = "https://cdn.discordapp.com/attachments/1/2/poza.png";

  it("ia pozele atașate și le ignoră pe celelalte fișiere", () => {
    const { urls } = extractImages(message({ files: [
      { url: cdn, name: "poza.png", contentType: "image/png" },
      { url: "https://cdn.discordapp.com/attachments/1/2/doc.pdf", name: "doc.pdf", contentType: "application/pdf" },
      { url: "https://cdn.discordapp.com/attachments/1/2/fara-tip.webp?ex=1", name: "fara-tip.webp" },
    ] }));
    expect(urls).toEqual([cdn, "https://cdn.discordapp.com/attachments/1/2/fara-tip.webp?ex=1"]);
  });

  it("nu arată pozele marcate spoiler și nici imagini de pe alte site-uri", () => {
    const { urls } = extractImages({
      attachments: new Map([["a", { url: "https://cdn.discordapp.com/attachments/1/2/SPOILER_x.png", name: "SPOILER_x.png", contentType: "image/png" }]]),
      embeds: [
        { image: { url: "https://exemplu.ro/pixel.png" } },
        { image: { url: "https://cdn.discordapp.com/emojis/1.png" } },
        { image: { url: "http://cdn.discordapp.com/attachments/1/2/nesigur.png" } },
        { image: { url: "https://exemplu.ro/x.png", proxyURL: "https://images-ext-1.discordapp.net/external/abc/x.png" } },
      ],
    });
    expect(urls).toEqual(["https://images-ext-1.discordapp.net/external/abc/x.png"]);
  });

  it("păstrează cel mult patru poze și află când expiră prima", () => {
    const files = Array.from({ length: 6 }, (_, index) => ({
      url: `https://cdn.discordapp.com/attachments/1/2/p${index}.png?ex=${(0x69000000 + index * 1000).toString(16)}&is=aa&hm=bb`,
      name: `p${index}.png`, contentType: "image/png",
    }));
    const { urls, expiresAt } = extractImages(message({ files }));
    expect(urls).toHaveLength(4);
    expect(expiresAt).toEqual(new Date(0x69000000 * 1000));
  });

  it("citește data de expirare doar dacă arată a dată", () => {
    expect(attachmentExpiry("https://cdn.discordapp.com/a.png?ex=69000000")).toEqual(new Date(0x69000000 * 1000));
    expect(attachmentExpiry("https://cdn.discordapp.com/a.png?ex=nu-e-hex")).toBeNull();
    expect(attachmentExpiry("https://cdn.discordapp.com/a.png")).toBeNull();
    expect(attachmentExpiry("nu e link")).toBeNull();
  });
});

describe("mesajul întreg", () => {
  it("scoate invitația, textul, pozele, autorul și datele", () => {
    const draft = parsePromoMessage(message({
      text: "**Regatul Cenușii**\nO comunitate caldă. https://discord.gg/regatulcenusii",
      files: [{ url: "https://cdn.discordapp.com/attachments/1/2/banner.png?ex=69000000", name: "banner.png", contentType: "image/png" }],
      editedTimestamp: Date.parse("2026-12-05T21:00:00Z"),
    }));
    expect(draft).toMatchObject({
      guildId: "100000000000000001",
      channelId: "200000000000000001",
      messageId: "900000000000000001",
      authorName: "Ion din Regat",
      inviteCodes: ["regatulcenusii"],
      text: "Regatul Cenușii\nO comunitate caldă.",
      images: ["https://cdn.discordapp.com/attachments/1/2/banner.png?ex=69000000"],
      postedAt: new Date("2026-12-05T20:00:00Z"),
      editedAt: new Date("2026-12-05T21:00:00Z"),
    });
    expect(draft.imagesExpireAt).toEqual(new Date(0x69000000 * 1000));
  });

  it("numele autorului: cel de pe server, apoi cel global, apoi cel de utilizator", () => {
    expect(parsePromoMessage(message({ member: null })).authorName).toBe("Ion");
    expect(parsePromoMessage(message({ member: null, author: { id: "1", bot: false, username: "ion" } })).authorName).toBe("ion");
  });
});
