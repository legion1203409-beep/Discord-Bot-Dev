import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pool } from "@workspace/db";
import { AttemptLimiter, MAIN_GUILD_ID, generateLicenseCode, guildIdFromEventArgs, normalizeLicenseCode } from "../license-core";
import { activateGuild, createLicenseCode, deleteLicenseCode, ensureLicenseTable, listLicenseCodes, loadLicenses } from "../license";
import { isGuildLicensed, licenseCodeOf } from "../license-state";

describe("forma codului", () => {
  it("generează RC-XXXX-XXXX-XXXX fără litere care se încurcă", () => {
    for (let i = 0; i < 50; i += 1) {
      const code = generateLicenseCode();
      expect(code).toMatch(/^RC-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/);
    }
  });
  it("citește codul cum îl scrie omul", () => {
    expect(normalizeLicenseCode(" rc-ab23-cd45-ef67 ")).toBe("RC-AB23-CD45-EF67");
    expect(normalizeLicenseCode("AB23CD45EF67")).toBe("RC-AB23-CD45-EF67");
    expect(normalizeLicenseCode("RC AB23 CD45 EF67")).toBe("RC-AB23-CD45-EF67");
    expect(normalizeLicenseCode("RC-AB23-CD45-EF6")).toBeNull();
    expect(normalizeLicenseCode("RC-AB23-CD45-EF60")).toBeNull();
  });
  it("găsește serverul unui eveniment", () => {
    const isGuild = (value: unknown) => (value as { kind?: string }).kind === "guild";
    expect(guildIdFromEventArgs([{ guildId: "1" }], isGuild)).toBe("1");
    expect(guildIdFromEventArgs([{ guild: { id: "2" } }], isGuild)).toBe("2");
    expect(guildIdFromEventArgs([{ message: { guildId: "3" } }, {}], isGuild)).toBe("3");
    expect(guildIdFromEventArgs([{ kind: "guild", id: "4" }], isGuild)).toBe("4");
    expect(guildIdFromEventArgs([{ d: { guild_id: "5" } }], isGuild)).toBe("5");
    expect(guildIdFromEventArgs([{ guildId: null }], isGuild)).toBeNull();
  });
  it("limitează încercările greșite", () => {
    const limiter = new AttemptLimiter(2, 1000);
    limiter.fail("g", 0); limiter.fail("g", 10);
    expect(limiter.blocked("g", 20)).toBe(true);
    expect(limiter.blocked("g", 2000)).toBe(false);
  });
});

describe("codurile în baza de date", () => {
  beforeAll(async () => { await ensureLicenseTable(); await pool.query("DELETE FROM bot_license_codes"); await loadLicenses(); });
  afterAll(async () => { await pool.query("DELETE FROM bot_license_codes"); });

  it("un server fără cod e blocat, serverul principal nu", () => {
    expect(isGuildLicensed("900")).toBe(false);
    expect(isGuildLicensed(MAIN_GUILD_ID)).toBe(true);
  });

  it("activează un server o singură dată și blochează iar la ștergere", async () => {
    const created = await createLicenseCode("585841275765522442", "pentru test");
    expect(created.guildId).toBeNull();
    const ok = await activateGuild({ id: "901", name: "Test" }, created.code.toLowerCase(), "7");
    expect(ok).toEqual({ ok: true, code: created.code });
    expect(isGuildLicensed("901")).toBe(true);
    expect(licenseCodeOf("901")).toBe(created.code);

    expect(await activateGuild({ id: "902", name: "Altul" }, created.code, "8")).toEqual({ ok: false, reason: "used" });
    expect(await activateGuild({ id: "901", name: "Test" }, created.code, "7")).toEqual({ ok: false, reason: "already" });
    expect(await activateGuild({ id: "903", name: "X" }, "RC-2222-2222-2222", "8")).toEqual({ ok: false, reason: "unknown" });
    expect(await activateGuild({ id: MAIN_GUILD_ID, name: "Main" }, created.code, "8")).toEqual({ ok: false, reason: "main" });

    const listed = await listLicenseCodes();
    expect(listed[0]).toMatchObject({ code: created.code, guildId: "901", guildName: "Test", usedBy: "7", note: "pentru test" });

    expect(await deleteLicenseCode(created.code)).toEqual({ deleted: true, guildId: "901" });
    expect(isGuildLicensed("901")).toBe(false);
    expect(await deleteLicenseCode(created.code)).toEqual({ deleted: false, guildId: null });
  });

  it("se reîncarcă din baza de date la pornire", async () => {
    const created = await createLicenseCode("585841275765522442", "");
    await activateGuild({ id: "910", name: "R" }, created.code, "1");
    await loadLicenses();
    expect(isGuildLicensed("910")).toBe(true);
  });
});

describe("poarta pe client", () => {
  it("evenimentele de pe un server blocat nu ajung la module", async () => {
    const { EventEmitter } = await import("node:events");
    const { installLicenseGate } = await import("../license");
    await pool.query("DELETE FROM bot_license_codes");
    await loadLicenses();
    const client = new EventEmitter() as unknown as import("discord.js").Client;
    installLicenseGate(client, {});
    const seen: string[] = [];
    client.on("messageCreate", (message: { guildId: string | null }) => seen.push(String(message.guildId)));
    client.emit("messageCreate", { guildId: "999" });
    client.emit("messageCreate", { guildId: MAIN_GUILD_ID });
    client.emit("messageCreate", { guildId: null });
    expect(seen).toEqual([MAIN_GUILD_ID, "null"]);

    const replies: string[] = [];
    let reached = false;
    client.on("interactionCreate", () => { reached = true; });
    client.emit("interactionCreate", {
      guildId: "999", isChatInputCommand: () => true, commandName: "rank", isAutocomplete: () => false, isRepliable: () => true,
      reply: async (payload: { content: string }) => { replies.push(payload.content); },
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(reached).toBe(false);
    expect(replies[0]).toContain("blocat");
  });
});
