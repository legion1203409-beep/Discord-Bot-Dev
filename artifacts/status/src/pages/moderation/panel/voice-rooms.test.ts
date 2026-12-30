import { describe, expect, it } from "vitest";
import { voiceRoomsProblem } from "./voice-rooms-model";

describe("camera ta", () => {
  it("cere canalul înainte de pornire și numere în limite", () => {
    expect(voiceRoomsProblem({ enabled: false, hubChannelId: null })).toBe("");
    expect(voiceRoomsProblem({ enabled: true, hubChannelId: null })).toContain("canalul");
    expect(voiceRoomsProblem({ enabled: true, hubChannelId: "1", maxRooms: 100 })).toContain("limitelor");
  });
});
