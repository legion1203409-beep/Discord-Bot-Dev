import { expect, it } from "vitest";
import { defaultPicks, guardProblem, nothingToRestore, picksToBody, type Diff, type GuardSettings } from "./guard-model";

const diff: Diff = { missingRoles: [{ id: "1", name: "a", what: [] }], missingChannels: [{ id: "1", name: "b", what: [] }], changedRoles: [{ id: "2", name: "c", what: ["permisiuni"] }], changedChannels: [], newRoles: [], newChannels: [] };

it("bifează doar ce lipsește și nu încurcă rolurile cu canalele", () => {
  expect(picksToBody(defaultPicks(diff))).toEqual({ roleIds: ["1"], channelIds: ["1"] });
  expect(nothingToRestore(diff)).toBe(false);
  expect(nothingToRestore({ ...diff, missingRoles: [], missingChannels: [], changedRoles: [] })).toBe(true);
});

it("nu lasă garda pornită fără canal de alertă", () => {
  const settings = { enabled: true, alertChannelId: null, twoPerson: { enabled: false, actions: [] } } as unknown as GuardSettings;
  expect(guardProblem(settings)).toContain("canalul de alertă");
  expect(guardProblem({ ...settings, enabled: false })).toBeNull();
  expect(guardProblem({ ...settings, alertChannelId: "1", twoPerson: { enabled: true, actions: [] } })).toContain("ban, kick");
});
