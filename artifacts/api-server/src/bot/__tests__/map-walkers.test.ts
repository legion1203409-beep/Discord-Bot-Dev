import { Collection } from "discord.js";
import { beforeEach, expect, it, vi } from "vitest";
const kingdomMap = { enabled: true, walkers: true }, hidden = new Set<string>();
vi.mock("../config-cache", () => ({ getConfigCached: async () => ({ kingdomMap }) }));
vi.mock("../homes", () => ({ isHomeHidden: async (_g: string, id: string) => hidden.has(id) }));
import { __walkers, stepWalker, walkerCount, watchWalkers } from "../map-walkers";

const guild: any = { id: "1", members: { cache: new Collection([["7", { displayName: " Ana  Maria " }], ["8", { displayName: "Vlad" }]]), fetch: async () => null } };
beforeEach(() => { __walkers.people.clear(); hidden.clear(); kingdomMap.walkers = true; });

it("oamenii se văd între ei, fără cheia sau contul celuilalt", async () => {
  const ana = await stepWalker(guild, "7", { x: 1, z: 2 }, 1_000), guest = await stepWalker(guild, null, { x: 3, z: 4, wave: true }, 1_100);
  expect(ana.name).toBe("Ana Maria");
  expect(guest.people).toEqual([{ id: expect.any(String), name: "Ana Maria", x: 1, z: 2, wave: false }]);
  const seen = await stepWalker(guild, "7", { token: ana.token, x: 5, z: 2 }, 1_200);
  expect(seen.people).toEqual([expect.objectContaining({ name: "Vizitator", wave: true })]);
  expect(JSON.stringify([seen.people, guest.people])).not.toMatch(new RegExp(`${ana.token}|${guest.token}|"7"`));
  expect((await watchWalkers(guild, 1_300)).map((item) => item.x)).toEqual([5, 3]);
});
it("dispari când pleci, când închizi pagina și nu apari de două ori", async () => {
  const one = await stepWalker(guild, "7", { x: 0, z: 0 }, 0);
  await stepWalker(guild, "7", { x: 9, z: 0 }, 10);
  expect(walkerCount(20)).toBe(1);
  await stepWalker(guild, null, { token: one.token, x: 0, z: 0 }, 30);
  expect(walkerCount(30)).toBe(2);
  expect(walkerCount(9_000)).toBe(0);
  const two = await stepWalker(guild, "8", { x: 0, z: 0 }, 9_000);
  await stepWalker(guild, "8", { token: two.token, x: 0, z: 0, leave: true }, 9_010);
  expect(walkerCount(9_020)).toBe(0);
});
it("ascunde numele cui și-a ascuns casa, are limită și se poate opri", async () => {
  hidden.add("8");
  expect((await stepWalker(guild, "8", { x: 0, z: 0 }, 0)).name).toBe("Un membru");
  for (let i = 0; i < 40; i++) await stepWalker(guild, null, { x: 0, z: 0 }, 0);
  expect(walkerCount(0)).toBe(26);
  expect((await stepWalker(guild, "7", { x: 0, z: 0 }, 0)).token).toBeTruthy();
  await expect(stepWalker(guild, null, { x: 900, z: 0 }, 0)).rejects.toMatchObject({ status: 400 });
  kingdomMap.walkers = false;
  await expect(stepWalker(guild, null, { x: 0, z: 0 }, 0)).rejects.toMatchObject({ status: 403 });
  expect(await watchWalkers(guild, 0)).toEqual([]);
});
