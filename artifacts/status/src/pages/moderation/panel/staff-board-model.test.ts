import { describe, expect, it } from "vitest";
import { assignRoles, draftProblem, moveCategory, newCategory, type StaffBoardDraft, type StaffCategory } from "./staff-board-model";

const cat = (id: string, roleIds: string[] = []): StaffCategory => ({ id, name: id, icon: "✦", color: "#E2B467", roleIds, hidden: false });
const draft = (over: Partial<StaffBoardDraft> = {}): StaffBoardDraft => ({
  enabled: true, channelId: "300000000000000001", title: "Staff Hall", subtitle: "", categories: [cat("owners", ["1"]), cat("mods", ["2"])],
  showAvatars: true, showActivity: false, showLastSeen: true, showOfflineTime: true, showOnSite: true, refreshSeconds: 60, ...over,
});

describe("Staff Hall în site", () => {
  it("schimbă ordinea categoriilor fără să iasă din listă", () => {
    const list = [cat("a"), cat("b"), cat("c")];
    expect(moveCategory(list, 0, 1).map((c) => c.id)).toEqual(["b", "a", "c"]);
    expect(moveCategory(list, 2, 1)).toBe(list);
    expect(moveCategory(list, 0, -1)).toBe(list);
  });

  it("un rol stă într-o singură categorie", () => {
    const next = assignRoles([cat("owners", ["1", "2"]), cat("mods", ["3"])], 1, ["3", "2"]);
    expect(next.map((c) => c.roleIds)).toEqual([["1"], ["3", "2"]]);
  });

  it("o categorie nouă are id unic", () => {
    const list = [cat("cat-2")];
    expect(newCategory(list).id).toBe("cat-3");
  });

  it("spune ce lipsește înainte de salvare", () => {
    expect(draftProblem(draft())).toBeNull();
    expect(draftProblem(draft({ channelId: "" }))).toContain("canalul");
    expect(draftProblem(draft({ categories: [cat("a")] }))).toContain("rol");
    expect(draftProblem(draft({ enabled: false, channelId: "", categories: [cat("a")] }))).toBeNull();
    expect(draftProblem(draft({ title: " " }))).toContain("Titlul");
    expect(draftProblem(draft({ refreshSeconds: 10 }))).toContain("Refresh");
  });
});
