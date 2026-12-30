import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { climbBlock, guideBlocks } from "./staff-guide-text";
import { staffGuideProblem } from "./staff-guide-model";

it.each(["voice-panel-text.ts", "staff-guide-text.ts"])("%s e la fel în panou și în bot", (file) => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  expect(read(`./${file}`)).toBe(read(`../../../../../api-server/src/bot/${file}`));
});

it("ghidul arată ce poate și ce e blocat, fără comenzile oprite", () => {
  const rank = { id: "trial", name: "Trial Helperi", icon: "🕳️", roleIds: ["1"], commands: ["warn"] };
  const [first, how] = guideBlocks([rank], { trial: "Învață." }, "", ["role"]);
  expect(first).toContain("Învață.");
  expect(first).toContain("**Poate:** avertisment");
  expect(first).toContain("**Blocat:** mute");
  expect(`${first}${how}`).not.toContain("un rol");
  expect(guideBlocks([{ ...rank, commands: [] }], {}, "")[0]).toContain("doar să răspundă la tichete");
  const ladder = [{ ...rank, id: "helpers", name: "Helperi", how: "210 mesaje", counted: true }, { ...rank, how: "prin cerere" }];
  expect(guideBlocks(ladder, {}, "").at(-1)).toMatch(/Trial Helperi:\*\* prin cerere\n.*Helperi:\*\* 210 mesaje\n-# Se numără/);
  expect(climbBlock(ladder, { helpers: "", trial: "vorbești cu ownerul" })).toBe("### 📈 Cum urci în grad\n> 🕳️ **Trial Helperi:** vorbești cu ownerul");
  expect(staffGuideProblem({ title: " " })).toContain("Titlul");
});
