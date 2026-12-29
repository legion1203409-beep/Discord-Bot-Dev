import { describe, expect, it } from "vitest";
import { getAt, setAt } from "./model";
import { resetPaths } from "./reset";

const draft = (config: any) => { const api = { config, now: config, set(path: any, value: unknown) { api.now = setAt(api.now, path, value); } }; return api; };

describe("revino la setările de început", () => {
  it("schimbă doar pagina deschisă", () => {
    const api = draft({ tickets: { flows: { staff: { title: "Al meu" }, appeal: { title: "Altul" } }, categories: { staff: "1" } }, oracle: { enabled: true } });
    expect(resetPaths(api, { tickets: { flows: { staff: { title: "Baza" }, appeal: { title: "Baza" } }, categories: { staff: "" } }, oracle: { enabled: false } }, ["tickets.flows.staff", "tickets.categories.staff"])).toBe(true);
    expect(getAt(api.now, ["tickets", "flows"])).toEqual({ staff: { title: "Baza" }, appeal: { title: "Altul" } });
    expect(api.now.tickets.categories.staff).toBe("");
    expect(api.now.oracle.enabled).toBe(true);
  });
  it("spune când pagina e deja ca la început și nu leagă ciorna de valorile primite", () => {
    const defaults = { fazan: { words: ["a"] } };
    expect(resetPaths(draft({ fazan: { words: ["a"] } }), defaults, ["fazan"])).toBe(false);
    const api = draft({ fazan: { words: [] } });
    resetPaths(api, defaults, ["fazan"]);
    api.now.fazan.words.push("b");
    expect(defaults.fazan.words).toEqual(["a"]);
  });
});
