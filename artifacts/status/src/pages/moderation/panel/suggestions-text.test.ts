import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("previzualizarea cutiei cu sugestii se scrie după aceleași reguli ca pe Discord", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  expect(read("./suggestions-text.ts")).toBe(read("../../../../../api-server/src/bot/suggestions-text.ts"));
});
