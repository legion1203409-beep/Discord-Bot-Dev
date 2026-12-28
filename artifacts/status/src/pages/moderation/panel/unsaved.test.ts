import { describe, expect, it } from "vitest";
import { unsavedStore } from "./unsaved";

describe("modificările nesalvate", () => {
  it("strânge ce e nesalvat din toate barele și uită paginile închise", () => {
    const a = Symbol("a"), b = Symbol("b");
    unsavedStore.report(a, ["Fazan"], false);
    unsavedStore.report(b, ["Fazan", "Garda"], true);
    expect(unsavedStore.get()).toMatchObject({ pending: ["Fazan", "Garda"], saving: true });
    unsavedStore.forget(b);
    expect(unsavedStore.get()).toMatchObject({ pending: ["Fazan"], saving: false, savedAt: null });
    unsavedStore.report(a, [], false);
    unsavedStore.saved(5);
    expect(unsavedStore.get()).toEqual({ pending: [], saving: false, savedAt: 5 });
    unsavedStore.forget(a);
  });
});
