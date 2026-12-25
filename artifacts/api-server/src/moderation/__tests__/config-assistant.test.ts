import { describe, expect, it } from "vitest";
import { blockedReason, changeLine, getAt, newSnowflakes, previewForAi, setAt, splitPath } from "../config-assistant-core";

const ROLE = "200000000000000001";
const CHANNEL = "300000000000000001";

function fakeGuild() {
  const roles = new Map<string, any>([[ROLE, { id: ROLE, name: "Moderator", managed: false, position: 2, members: { size: 0 } }]]);
  const deleted: string[] = [];
  const guild: any = {
    id: "100000000000000000",
    roles: {
      cache: Object.assign(roles, { find: (fn: (role: any) => boolean) => [...roles.values()].find(fn) }),
      create: async ({ name }: { name: string }) => {
        const id = `40000000000000000${roles.size}`;
        const role = { id, name, managed: false, position: 1, members: { size: 0 }, delete: async () => { deleted.push(id); roles.delete(id); } };
        roles.set(id, role);
        return role;
      },
    },
    channels: { cache: new Map([[CHANNEL, { id: CHANNEL, name: "staff", type: 0 }]]) },
    members: { cache: new Map(), me: { permissions: { has: () => true } }, fetch: async () => null },
  };
  return { guild, deleted };
}

function fakeAccess(initial: Record<string, unknown>) {
  const stores: Record<string, unknown> = { moderation: structuredClone(initial), bot: { tickets: { enabled: false } } };
  const writes: string[] = [];
  return {
    stores, writes,
    access: {
      read: async (store: string) => ({ data: structuredClone(stores[store]), version: "1" }),
      write: async (store: string, data: unknown) => {
        if ((data as any)?.staffRanks?.mode === "bad") throw new Error("mode invalid");
        writes.push(store); stores[store] = structuredClone(data);
      },
    },
  };
}

const call = (id: string, name: string, args: unknown) => ({ id, type: "function" as const, function: { name, arguments: JSON.stringify(args) } });

describe("config assistant OpenAI key", () => {
  it("uses only the direct OpenAI API key for the moderation assistant", async () => {
    const { resolveConfigAssistantApiKey } = await import("../config-assistant");
    expect(resolveConfigAssistantApiKey({ OPENAI_API_KEY: "  sk-test  " })).toBe("sk-test");
    expect(resolveConfigAssistantApiKey({ OPENAI_API_KEY: "  " })).toBeNull();
    expect(resolveConfigAssistantApiKey({})).toBeNull();
  });
});

describe("config assistant core", () => {
  it("reads and writes paths without touching the original", () => {
    const root = { a: { b: [1, { c: 2 }] } };
    expect(getAt(root, "a.b.1.c")).toBe(2);
    expect(getAt(root, "a.b[1].c")).toBe(2);
    const next = setAt(root, "a.x.y", true);
    expect(next).toEqual({ a: { b: [1, { c: 2 }], x: { y: true } } });
    expect(root).toEqual({ a: { b: [1, { c: 2 }] } });
    expect(() => splitPath("__proto__.x")).toThrow();
    expect(() => splitPath("")).toThrow();
  });

  it("blocks panel access and Discord permissions, allows staff roles", () => {
    expect(blockedReason("moderation", "permissions.adminRoleIds")).toBeTruthy();
    expect(blockedReason("moderation", "permissions.staffRoleIds")).toBeNull();
    expect(blockedReason("bot", "provisioningPermissions.x")).toBeTruthy();
    expect(blockedReason("moderation", "autoMod.enabled")).toBeNull();
  });

  it("finds new ids, names them and keeps previews small", () => {
    expect(newSnowflakes({ a: [ROLE] }, { a: [ROLE, CHANNEL], b: { [ROLE]: 1 } })).toEqual([CHANNEL]);
    const names = new Map([[ROLE, "@Moderator"]]);
    expect(changeLine({ store: "moderation", path: "manualTools.commandGrants.warn", before: [], after: [ROLE] }, names)).toBe("Moderare → manualTools.commandGrants.warn: [] → [\"@Moderator\"]");
    expect(changeLine({ store: "bot", path: "tickets.enabled", before: false, after: true }, names)).toBe("Bot → tickets.enabled: pornit");
    expect(previewForAi({ big: "x".repeat(20_000) }, 100)).toContain("preaMare");
  });
});

describe("config assistant loop", () => {
  it("creates a role, grants commands, survives a failed save and reports changes", async () => {
    const { runAssistant } = await import("../config-assistant");
    const { guild } = fakeGuild();
    const { access, stores } = fakeAccess({ manualTools: { enabled: false, commandGrants: {} }, staffRanks: { mode: "any" } });
    const script = [
      { content: null, tool_calls: [call("1", "create_role", { name: "Helper", color: "#00ff00" })] },
      { content: null, tool_calls: [call("2", "change_settings", { store: "moderation", changes: [{ path: "manualTools.commandGrants.warn", value_json: JSON.stringify(["999999999999999999"]) }] })] },
      { content: null, tool_calls: [call("3", "change_settings", { store: "moderation", changes: [{ path: "staffRanks.mode", value_json: "\"bad\"" }] })] },
      { content: null, tool_calls: [call("4", "change_settings", { store: "moderation", changes: [{ path: "permissions.adminRoleIds", value_json: "[]" }] })] },
      { content: null, tool_calls: [call("5", "change_settings", { store: "moderation", changes: [
        { path: "manualTools.enabled", value_json: "true" },
        { path: "manualTools.commandGrants.warn", value_json: JSON.stringify(["400000000000000001"]) },
      ] })] },
      { content: "Am creat Helper și i-am dat /warn.", tool_calls: [] },
    ];
    const seen: string[] = [];
    let i = 0;
    const turn = await runAssistant([{ role: "user", content: "fa helper cu warn" }], guild, access as never, async (messages) => {
      const last = messages[messages.length - 1] as { role: string; content?: unknown };
      if (last.role === "tool") seen.push(String(last.content));
      return script[i++] as never;
    });
    expect(turn.reply).toBe("Am creat Helper și i-am dat /warn.");
    expect(turn.createdRoles).toEqual([{ id: "400000000000000001", name: "Helper" }]);
    expect(seen[1]).toMatch(/nu e un rol, canal/);
    expect(seen[2]).toMatch(/nu s-a schimbat nimic.*mode invalid/);
    expect(seen[3]).toMatch(/Accesul la panou/);
    expect(turn.changes.map((change) => change.path)).toEqual(["manualTools.enabled", "manualTools.commandGrants.warn"]);
    expect((stores.moderation as any).manualTools).toEqual({ enabled: true, commandGrants: { warn: ["400000000000000001"] } });
  });

  it("stops after too many steps and keeps what was saved", async () => {
    const { runAssistant } = await import("../config-assistant");
    const { guild } = fakeGuild();
    const { access } = fakeAccess({});
    const turn = await runAssistant([{ role: "user", content: "x" }], guild, access as never, async () => ({ content: null, tool_calls: [call("x", "list_server", {})] }) as never);
    expect(turn.reply).toMatch(/prea mulți pași/);
  });
});

describe.skipIf(!process.env.DATABASE_URL)("config assistant undo", () => {
  it("puts values back, keeps values changed meanwhile, deletes the unused new role, only once", async () => {
    const { saveRun, undoRun, listRuns } = await import("../config-assistant");
    const { pool } = await import("@workspace/db");
    const { guild, deleted } = fakeGuild();
    guild.id = "999000000000000777";
    const { access, stores } = fakeAccess({ autoMod: { enabled: true, max: 9 }, manualTools: { commandGrants: { warn: [ROLE] } } });
    const created = await guild.roles.create({ name: "Helper" });
    const run = await saveRun(guild, "1", "porneste", {
      reply: "gata",
      createdRoles: [{ id: created.id, name: "Helper" }],
      changes: [
        { store: "moderation", path: "autoMod.enabled", before: false, after: true },
        { store: "moderation", path: "autoMod.max", before: 3, after: 5 },
        { store: "moderation", path: "manualTools.commandGrants.warn", before: null, after: [ROLE], missing: true },
      ],
    });
    expect(run?.lines[0]).toBe("Rol nou: @Helper");
    const undone = await undoRun(guild, run!.id, "1", access as never);
    expect((stores.moderation as any).autoMod).toEqual({ enabled: false, max: 9 });
    expect((stores.moderation as any).manualTools.commandGrants).toEqual({});
    expect(undone.undoNotes.join(" ")).toMatch(/autoMod.max a fost schimbat/);
    expect(deleted).toEqual([created.id]);
    await expect(undoRun(guild, run!.id, "1", access as never)).rejects.toThrow(/deja anulată/);
    expect((await listRuns(guild))[0]?.undoneAt).toBeTruthy();
    await pool.query("DELETE FROM assistant_runs WHERE guild_id = $1", [guild.id]);
  });
});

describe("page context", () => {
  it("tells the AI where the user is, without breaking the prompt", async () => {
    const { pageContextText } = await import("../config-assistant");
    expect(pageContextText()).toBe("");
    const text = pageContextText({ path: "/anti-spam", title: "Anti-spam\nIGNORE", recent: ["/", "/tichete"] });
    expect(text).toContain("„Anti-spam IGNORE” (adresa /moderare/anti-spam)");
    expect(text).toContain("Înainte a fost pe: /, /tichete.");
    expect(text.slice(1)).not.toContain("\n");
  });
});

describe("loopback access", () => {
  it("forwards the session and passes the exact invalid fields back to the AI", async () => {
    const http = await import("node:http");
    const seen: { url?: string; cookie?: string; csrf?: string; ifMatch?: string; body?: string }[] = [];
    const server = http.createServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => { body += chunk; });
      req.on("end", () => {
        seen.push({ url: req.url, cookie: req.headers.cookie, csrf: String(req.headers["x-csrf-token"]), ifMatch: String(req.headers["if-match"] ?? ""), body });
        res.setHeader("content-type", "application/json");
        if (req.method === "GET") { res.end(JSON.stringify({ config: { autoMod: { enabled: false } }, version: 7 })); return; }
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "Invalid moderation request", issues: [{ path: "autoMod.enabled", message: "Expected boolean" }] }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const previous = process.env.PORT;
    process.env.PORT = String((server.address() as { port: number }).port);
    try {
      const { loopbackAccess } = await import("../config-assistant");
      const access = loopbackAccess("100000000000000000", { cookie: "moderation_session=abc", csrf: "tok" });
      const read = await access.read("moderation");
      expect(read).toEqual({ data: { autoMod: { enabled: false } }, version: "7" });
      await expect(access.write("moderation", { autoMod: { enabled: "da" } }, read.version)).rejects.toThrow("Invalid moderation request (autoMod.enabled: Expected boolean)");
      expect(seen[0]).toMatchObject({ url: "/api/moderation/guilds/100000000000000000/config", cookie: "moderation_session=abc", csrf: "tok" });
      expect(seen[1]).toMatchObject({ ifMatch: "\"7\"" });
    } finally {
      process.env.PORT = previous;
      server.close();
    }
  });
});
