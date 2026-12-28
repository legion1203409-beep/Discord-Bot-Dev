import { AutoModerationRuleTriggerType as Trigger, Collection } from "discord.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ModerationConfigSchema } from "../../moderation/config";
import { phishingReason } from "../moderation/anti-scam";
import { SHIELD_PATTERNS, desiredRules, nativeRuleKind, nativeRuleTotal, syncNativeAutoMod } from "../native-automod";

const BOT = "1", G = "883000000000000001";
const config = (patch: object = { autoMod: { enabled: true } }) => ModerationConfigSchema.parse(patch);
/** Regex-ul Rust `(?i)…` ca expresie JavaScript. */
const js = (pattern: string) => new RegExp(pattern.replace("(?i)", ""), pattern.startsWith("(?i)") ? "i" : "");
const hits = (kind: keyof typeof SHIELD_PATTERNS, text: string) => SHIELD_PATTERNS[kind].some((pattern) => js(pattern).test(text));

function server(admin: Array<{ name: string; triggerType: Trigger }> = [], manage = true) {
  const rules = new Collection<string, any>();
  let id = 0;
  const put = (options: any, creatorId: string) => {
    const rule = { id: String(++id), creatorId, enabled: true, ...options, triggerMetadata: { keywordFilter: [], regexPatterns: [], allowList: [], mentionTotalLimit: null, ...options.triggerMetadata },
      exemptRoles: new Collection((options.exemptRoles ?? []).map((key: string) => [key, {}])), exemptChannels: new Collection((options.exemptChannels ?? []).map((key: string) => [key, {}])) };
    rules.set(rule.id, rule);
  };
  admin.forEach((rule) => put(rule, "999"));
  const manager = {
    fetch: async () => rules.clone(),
    create: vi.fn(async (options: any) => put(options, BOT)),
    edit: vi.fn(async () => undefined),
    delete: vi.fn(async (rule: any) => { rules.delete(rule.id); }),
  };
  const guild: any = { id: G, autoModerationRules: manager, members: { me: { permissions: { has: () => manage } } }, roles: { cache: new Collection([["883000000000000021", {}]]) }, channels: { cache: new Collection() } };
  const client: any = { user: { id: BOT }, guilds: { cache: new Collection([[G, guild]]) } };
  return { client, manager, rules };
}

describe("regulile AutoMod de pe Discord", () => {
  let all: ReturnType<typeof config>;
  beforeEach(() => { all = config({ antiSpam: { enabled: true }, autoMod: { enabled: true, wordFilter: { enabled: true }, forbiddenWords: ["urat"] } }); });

  it("pune scutul doar unde moderarea e pornită și toate cele 8 reguli când e totul pornit", async () => {
    const quiet = server();
    await syncNativeAutoMod(quiet.client, G, config({}));
    expect(quiet.manager.create).not.toHaveBeenCalled();
    const base = server();
    expect(await syncNativeAutoMod(base.client, G, config())).toBe("synced");
    expect(base.manager.create).toHaveBeenCalledTimes(5);
    expect(nativeRuleTotal(base.client)).toBe(5);
    const full = server();
    await syncNativeAutoMod(full.client, G, all);
    expect(full.rules.size).toBe(8);
    expect(nativeRuleTotal(full.client)).toBe(8);
  });

  it("a doua sincronizare nu mai scrie nimic la Discord", async () => {
    const { client, manager } = server();
    await syncNativeAutoMod(client, G, all);
    manager.create.mockClear();
    await syncNativeAutoMod(client, G, all);
    expect(manager.create).not.toHaveBeenCalled();
    expect(manager.edit).not.toHaveBeenCalled();
  });

  it("nu atinge regulile adminului și respectă limitele Discord", async () => {
    const admin = [...Array.from({ length: 4 }, (_, i) => ({ name: `a${i}`, triggerType: Trigger.Keyword })), { name: "s", triggerType: Trigger.Spam }];
    const { client, manager, rules } = server(admin);
    expect(await syncNativeAutoMod(client, G, all)).toBe("conflict");
    expect(rules.filter((rule) => rule.triggerType === Trigger.Keyword).size).toBe(6);
    expect(rules.filter((rule) => rule.triggerType === Trigger.Spam).size).toBe(1);
    expect(rules.filter((rule) => rule.creatorId === "999").size).toBe(5);
    expect(manager.edit).not.toHaveBeenCalled();
    expect(manager.delete).not.toHaveBeenCalled();
  });

  it("le scoate doar pe ale lui când oprești scutul sau protecția", async () => {
    const { client, rules } = server([{ name: "admin", triggerType: Trigger.Keyword }]);
    await syncNativeAutoMod(client, G, all);
    await syncNativeAutoMod(client, G, { ...all, protection: { enabled: true, shield: false } });
    expect(rules.size).toBe(4);
    await syncNativeAutoMod(client, G, { ...all, protection: { enabled: false, shield: true } });
    expect(rules.map((rule) => rule.name)).toEqual(["admin"]);
    expect(nativeRuleTotal(client)).toBe(0);
  });

  it("o regulă refuzată de Discord nu le oprește pe celelalte", async () => {
    const { client, manager, rules } = server();
    manager.create.mockRejectedValueOnce(new Error("Invalid Form Body"));
    expect(await syncNativeAutoMod(client, G, config())).toBe("conflict");
    expect(rules.size).toBe(4);
  });

  it("scutește rolurile scutite în panou și se oprește fără permisiune", async () => {
    const { client, rules } = server();
    await syncNativeAutoMod(client, G, { ...config(), roles: { ...config().roles, ignoredAutoModRoleIds: ["883000000000000021", "883000000000000099"] } });
    expect([...rules.first()!.exemptRoles.keys()]).toEqual(["883000000000000021"]);
    const closed = server([], false);
    expect(await syncNativeAutoMod(closed.client, G, config())).toBe("missing_permission");
    expect(closed.manager.create).not.toHaveBeenCalled();
  });

  it("respectă limitele Discord la lungimi", () => {
    for (const patterns of Object.values(SHIELD_PATTERNS)) {
      expect(patterns.length).toBeLessThanOrEqual(10);
      for (const pattern of patterns) { expect(pattern.length).toBeLessThanOrEqual(260); expect(pattern).not.toMatch(/\(\?[=!<]/); }
    }
    for (const rule of desiredRules(all)) expect(rule.tell?.length ?? 0).toBeLessThanOrEqual(150);
  });
});

describe("ce prinde scutul", () => {
  it("linkurile false, la fel ca protecția botului", () => {
    for (const url of ["https://dlscord-nitro.com/x", "https://discord-nitro.xyz", "https://discorcl.gift/a", "http://disc0rd.com", "https://steamcommunlty.ru/id", "https://steancommunity.com", "https://discord.com.verifica.xyz/login", "https://roblox-free.site"]) {
      expect(hits("phishing", `uite ${url}`), url).toBe(true);
      expect(phishingReason(new URL(url)), url).not.toBeNull();
    }
  });
  it("lasă în pace linkurile și discuțiile normale", () => {
    for (const text of ["https://discord.com/channels/1/2", "https://discord.gift/abc", "https://discord.gg/regat", "https://discordapp.com/x", "https://cdn.discordapp.com/a.png", "https://steamcommunity.com/id/a", "https://store.steampowered.com/app/1", "https://www.roblox.com/games/1", "https://roblox.com.br/x", "https://codelinked.app/harta", "https://discord.js.org/docs", "am scris discrod in loc de discord", "https://youtube.com/watch?v=dlscord"]) {
      for (const kind of Object.keys(SHIELD_PATTERNS) as Array<keyof typeof SHIELD_PATTERNS>) expect(hits(kind, text), `${kind}: ${text}`).toBe(false);
    }
    expect(hits("scam", "cine da nitro pentru 3 luni la concurs? https://discord.gift/abc")).toBe(false);
    expect(hits("scam", "a luat un crypto airdrop ieri")).toBe(false);
  });
  it("IP-uri furate, înșelătorii și chei scăpate", () => {
    expect(hits("grabber", "https://grabify.link/ABC")).toBe(true);
    expect(hits("scam", "crypto giveaway acum! https://x.top")).toBe(true);
    expect(hits("scam", "nitro for free https://x.xyz/a")).toBe(true);
    expect(hits("secret", `token: M${"a".repeat(25)}.GabcdE.${"b".repeat(38)}`)).toBe(true);
    expect(hits("secret", `https://discord.com/api/webhooks/123456789012345678/${"a".repeat(68)}`)).toBe(true);
  });
  it("spune protecției ce fel de regulă a prins mesajul", () => {
    expect(nativeRuleKind("Regatul Cenușii • AutoMod • cuvinte")).toBe("word");
    expect(nativeRuleKind("Regatul Cenușii • AutoMod • linkuri false")).toBe("scam");
    expect(nativeRuleKind("regula adminului")).toBeNull();
  });
});
