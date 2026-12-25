import { pool } from "@workspace/db";
import { afterAll, expect, it } from "vitest";
import { deleteRoom, loadPrefs, loadRooms, savePrefs, saveRoom, type VoiceRoom } from "../voice-rooms-store";

const GUILD = "vr-test";
afterAll(async () => { await pool.query("DELETE FROM voice_room_prefs WHERE guild_id = $1", [GUILD]); });

it("ține minte camera și preferințele, schimbând doar ce primește", async () => {
  const room: VoiceRoom = { channelId: "vr-1", guildId: GUILD, ownerId: "a", locked: true, hidden: false, guests: ["b"], blocked: [], panelMessageId: null, lfg: null };
  await saveRoom(room); await saveRoom({ ...room, ownerId: "b" });
  expect((await loadRooms()).filter((item) => item.guildId === GUILD)).toEqual([{ ...room, ownerId: "b" }]);
  await deleteRoom("vr-1");
  expect((await loadRooms()).some((item) => item.guildId === GUILD)).toBe(false);
  expect(await loadPrefs(GUILD, "a")).toBeNull();
  await savePrefs(GUILD, "a", { name: "La Ana" }); await savePrefs(GUILD, "a", { friends: ["b"] });
  expect(await loadPrefs(GUILD, "a")).toEqual({ name: "La Ana", userLimit: null, locked: false, hidden: false, friends: ["b"], blocked: [] });
});
