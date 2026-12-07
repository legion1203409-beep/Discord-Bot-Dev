import { describe, expect, it } from "vitest";
import { RateLimiter, cleanText, cleanWebsite, normalizeTags, parseSubmission, slugify } from "../validate";

const CATS = new Set(["gaming", "music"]);
const ok = { invite: "https://discord.gg/regatulcenusii", category: "gaming", description: "O comunitate prietenoasă de oameni care joacă împreună.", tags: "minecraft, Română, #fun" };

describe("validare", () => {
  it("curăță textul de caractere ascunse", () => {
    expect(cleanText("  Salut\u0000​   lume\n\n\n\nbun  ", 100)).toBe("Salut lume\n\nbun");
    expect(cleanText(42, 10)).toBe("");
    expect(cleanText("abcdef", 3)).toBe("abc");
  });

  it("face taguri curate, fără dubluri, maxim 5", () => {
    expect(normalizeTags("Minecraft, #Fun, minecraft, a, rpg server")).toEqual(["minecraft", "fun", "rpg-server"]);
    expect(normalizeTags(["x", "ok-tag", 3, "<script>"])).toEqual(["ok-tag", "script"]);
    expect(normalizeTags("a1,b2,c3,d4,e5,f6,g7")).toHaveLength(5);
    expect(normalizeTags(undefined)).toEqual([]);
  });

  it("face slug fără diacritice", () => {
    expect(slugify("Comunități românești")).toBe("comunitati-romanesti");
    expect(slugify("  !!  ")).toBe("");
  });

  it("primește doar site-uri https fără parolă", () => {
    expect(cleanWebsite("https://exemplu.ro/x")).toBe("https://exemplu.ro/x");
    expect(cleanWebsite("http://exemplu.ro")).toBeNull();
    expect(cleanWebsite("javascript:alert(1)")).toBeNull();
    expect(cleanWebsite("https://user:pw@exemplu.ro")).toBeNull();
    expect(cleanWebsite("")).toBeNull();
  });

  it("acceptă linkul întreg sau doar codul", () => {
    const full = parseSubmission(ok, CATS);
    expect(full).toMatchObject({ ok: true, value: { inviteCode: "regatulcenusii", categorySlug: "gaming", tags: ["minecraft", "română", "fun"] } });
    expect(parseSubmission({ ...ok, invite: "regatulcenusii" }, CATS)).toMatchObject({ ok: true, value: { inviteCode: "regatulcenusii" } });
  });

  it("respinge ce nu e bun, cu câmpul greșit", () => {
    expect(parseSubmission({ ...ok, invite: "salut lume" }, CATS)).toMatchObject({ ok: false, field: "invite" });
    expect(parseSubmission({ ...ok, invite: "https://exemplu.ro/x" }, CATS)).toMatchObject({ ok: false, field: "invite" });
    expect(parseSubmission({ ...ok, category: "inventata" }, CATS)).toMatchObject({ ok: false, field: "category" });
    expect(parseSubmission({ ...ok, description: "prea scurt" }, CATS)).toMatchObject({ ok: false, field: "description" });
    expect(parseSubmission({ ...ok, description: "x".repeat(700) }, CATS)).toMatchObject({ ok: false, field: "description" });
    expect(parseSubmission({ ...ok, description: `${ok.description} discord.gg/aaa discord.gg/bbb` }, CATS)).toMatchObject({ ok: false, field: "description" });
    expect(parseSubmission({ ...ok, website: "ftp://x" }, CATS)).toMatchObject({ ok: false, field: "website" });
    expect(parseSubmission(null, CATS)).toMatchObject({ ok: false });
  });

  it("limitează încercările într-o fereastră glisantă", () => {
    let now = 1_000;
    const limiter = new RateLimiter(2, 1000, () => now);
    expect(limiter.take("a")).toBe(true);
    expect(limiter.take("a")).toBe(true);
    expect(limiter.take("a")).toBe(false);
    expect(limiter.take("b")).toBe(true);
    now += 1001;
    expect(limiter.take("a")).toBe(true);
  });
});
