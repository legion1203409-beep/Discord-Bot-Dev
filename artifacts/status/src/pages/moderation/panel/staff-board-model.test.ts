import { describe, expect, it } from "vitest";
import { assignRoles, draftProblem, draftOf, moveCategory, newCategory, type StaffBoardConfig } from "./staff-board-model";

const config: StaffBoardConfig = {
  enabled: true, channelId: "123", messageId: "", title: "Staff", subtitle: "",
  categories: [{ id: "mods", name: "Moderatori", icon: "⚔️", color: "#4FB6FF", roleIds: ["1"], hidden: false }],
  showAvatars: true, showActivity: false, showLastSeen: true, showOfflineTime: true, showOnSite: true,
  refreshSeconds: 60, bannerKey: "", lastError: "", lastPublishedAt: "",
};

describe("staff board draft model", () => {
  it("validates a draft and reports required settings", () => {
    const draft = draftOf(config);
    expect(draftProblem(draft)).toBeNull();
    expect(draftProblem({ ...draft, channelId: "" })).toContain("canalul");
    expect(draftProblem({ ...draft, title: "" })).toContain("Titlul");
  });
  it("moves categories and keeps role assignments unique", () => {
    const next = newCategory(config.categories);
    const categories = [...config.categories, next];
    expect(moveCategory(categories, 0, 1)[0]?.id).toBe(next.id);
    expect(assignRoles([{ ...categories[0]! }, { ...categories[1]!, roleIds: ["2"] }], 0, ["2"])[1]?.roleIds).toEqual([]);
  });
});
