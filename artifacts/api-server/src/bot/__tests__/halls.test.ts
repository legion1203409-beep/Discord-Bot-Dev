import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { RECRUITMENT_HALL } from "../recruitment-text";
import { HALLS } from "../rulebook-text";
import { GUIDE_HALL } from "../staff-guide-text";
import { VOICE_PANEL_HALL } from "../voice-panel-text";
import { SUGGESTIONS_HALL } from "../suggestions-text";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const names = (source: string, before: string, after: string) => {
  const from = source.indexOf(before) + before.length;
  return [...source.slice(from, source.indexOf(after, from)).matchAll(/"(\w+)"/g)].map((match) => match[1]!);
};

describe("sălile 3D", () => {
  const hall = read("../announce/hall.py");
  const scenes = [...new Set([...HALLS, "verify", "general", "staff", "partnership", "help_report", "appeal", RECRUITMENT_HALL.scene, SUGGESTIONS_HALL.scene, VOICE_PANEL_HALL.scene, GUIDE_HALL.scene])];

  it("fiecare sală are film pentru Discord, copie mică pentru panou și culoarea titlului", () => {
    const tones = names(hall, "TONES = {", "}");
    for (const scene of scenes) {
      expect(tones, scene).toContain(scene);
      expect(existsSync(new URL(`../../../assets/sali/${scene}.webp`, import.meta.url)), scene).toBe(true);
      for (const kind of ["webp", "jpg"]) expect(existsSync(new URL(`../../../../status/public/sali/${scene}.${kind}`, import.meta.url)), `${scene}.${kind}`).toBe(true);
    }
    expect([...tones].sort()).toEqual([...scenes].sort());
  });

  it("aceleași săli iau culoarea temei în desen, în mesaj și în previzualizare", () => {
    const warm = names(hall, "WARM = {", "}").sort();
    expect(names(read("../card-theme.ts"), "WARM_HALLS = new Set([", "])").sort()).toEqual(warm);
    expect(names(read("../../../../status/src/pages/moderation/panel/card-theme-model.ts"), "WARM_HALLS = new Set([", "])").sort()).toEqual(warm);
  });
});
