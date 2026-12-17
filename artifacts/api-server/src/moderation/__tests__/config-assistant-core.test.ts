import { describe, expect, it } from "vitest";
import { ModerationConfigSchema } from "../config";
import { applyPlanToConfig, checkPlan, normalizePlan, planIsEmpty, planLines } from "../config-assistant-core";

const G = "100000000000000000";
const ctx = { guildId: G, roles: [
  { id: G, name: "@everyone" },
  { id: "200000000000000001", name: "Moderator" },
  { id: "200000000000000002", name: "Oracol", managed: true },
] };

describe("config assistant", () => {
  it("keeps only safe, known parts of the AI answer", () => {
    const plan = normalizePlan({
      summary: "Helper nou",
      newRoles: [{ key: "Helper!", name: "Helper", color: "#ff0000" }, { key: "mod", name: "moderator" }, { key: "x", name: "Nefolosit" }],
      grants: [
        { role: "helper", commands: ["warn", "mute", "admin", "warn"] },
        { role: "200000000000000002", commands: ["ban"] },
        { role: G, commands: ["ban"] },
        { role: "mod", commands: ["kick"] },
      ],
      staffRoles: ["helper", "999999999999999999", "Moderator"],
      ranks: [{ role: "helper", name: "Helper", position: "bottom", keepMessages: "100", keepVoiceMinutes: 999999 }],
      permissions: ["Administrator"],
    }, ctx);
    expect(plan.newRoles).toEqual([{ key: "helper", name: "Helper", color: 0xff0000 }]);
    expect(plan.grants).toEqual([
      { role: "helper", commands: ["warn", "mute"] },
      { role: "200000000000000001", commands: ["kick"] },
    ]);
    expect(plan.staffRoles).toEqual(["helper", "200000000000000001"]);
    expect(plan.ranks[0]).toMatchObject({ role: "helper", position: "bottom", keepMessages: 100, keepVoiceMinutes: 0 });
    expect(planLines(plan, ctx)[0]).toContain("Creez rolul nou „Helper”");
    expect(checkPlan(plan, ctx)).toBeNull();
  });

  it("treats garbage as an empty plan", () => {
    expect(planIsEmpty(normalizePlan("nimic", ctx))).toBe(true);
    expect(planIsEmpty(normalizePlan({ grants: [{ role: "ghost", commands: ["warn"] }] }, ctx))).toBe(true);
  });

  it("refuses a plan that points to a role that is gone", () => {
    const plan = normalizePlan({ grants: [{ role: "200000000000000001", commands: ["warn"] }] }, ctx);
    expect(checkPlan(plan, { ...ctx, roles: ctx.roles.filter((role) => role.name !== "Moderator") })).toMatch(/nu mai există/);
  });

  it("applies grants, staff roles and ranks without duplicates", () => {
    const base = ModerationConfigSchema.parse({});
    base.manualTools.disabledCommands = ["mute"];
    base.staffRanks.ranks = [{ id: "moderator", name: "Moderator", roleId: "200000000000000001", keepMessages: 0, keepVoiceMinutes: 0, keepActions: 0, promoteMessages: 0, promoteVoiceMinutes: 0, promoteActions: 0 }];
    const plan = normalizePlan({
      newRoles: [{ key: "helper", name: "Helper" }],
      grants: [{ role: "helper", commands: ["warn", "mute"] }],
      staffRoles: ["helper"],
      ranks: [{ role: "helper", name: "Helper", position: "bottom", keepMessages: 50 }, { role: "Moderator", name: "Moderator", position: "top" }],
    }, ctx);
    const { config, notes } = applyPlanToConfig(base, plan, { helper: "300000000000000003" });
    expect(config.manualTools.enabled).toBe(true);
    expect(config.manualTools.commandGrants.warn).toEqual(["300000000000000003"]);
    expect(config.manualTools.disabledCommands).toEqual([]);
    expect(config.permissions.staffRoleIds).toEqual(["300000000000000003"]);
    expect(config.staffRanks.ranks.map((rank) => rank.id)).toEqual(["helper", "moderator"]);
    expect(notes.join(" ")).toMatch(/repornit.*\/mute/);
    expect(notes.join(" ")).toMatch(/Moderator era deja/);
    expect(() => ModerationConfigSchema.parse(config)).not.toThrow();
    expect(base.manualTools.enabled).toBe(false);
  });
});
