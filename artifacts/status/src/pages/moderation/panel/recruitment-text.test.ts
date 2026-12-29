import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("previzualizarea invitațiilor se scrie după aceleași reguli ca pe Discord", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  expect(read("./recruitment-text.ts")).toBe(read("../../../../../api-server/src/bot/recruitment-text.ts"));
});
