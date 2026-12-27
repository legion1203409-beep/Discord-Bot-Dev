import { pool } from "@workspace/db";
import { afterAll, beforeAll, expect, it } from "vitest";
import { castVote, ensureSuggestionsTables, memberSuggestions } from "../../bot/suggestions";
import { ensureThanksTable, memberThanks } from "../../bot/thanks";

const G = "profile-social";
const clean = async () => { await pool.query("DELETE FROM member_thanks WHERE guild_id = $1", [G]); await pool.query("DELETE FROM suggestion_votes WHERE suggestion_id IN (SELECT id FROM suggestions WHERE guild_id = $1)", [G]); await pool.query("DELETE FROM suggestions WHERE guild_id = $1", [G]); };
beforeAll(async () => { await ensureThanksTable(); await ensureSuggestionsTables(); await clean(); });
afterAll(clean);

it("numără mulțumirile și dă motivele doar când sunt cerute", async () => {
  for (const [from, reason] of [["a", "m-a ajutat"], ["b", null]]) await pool.query("INSERT INTO member_thanks (guild_id, from_id, to_id, reason) VALUES ($1, $2, 'me', $3)", [G, from, reason]);
  expect(await memberThanks(G, "me", 0)).toEqual({ total: 2, rows: [] });
  expect((await memberThanks(G, "me", 3)).rows.map((row) => row.reason).sort()).toEqual(["m-a ajutat", null].sort());
  expect((await memberThanks(G, "altul", 3)).total).toBe(0);
});

it("arată altora doar ideile acceptate, cu voturile lor", async () => {
  const add = async (body: string, status: string, message: string | null) => Number((await pool.query<{ id: string }>("INSERT INTO suggestions (guild_id, channel_id, message_id, author_id, body, status) VALUES ($1, 'c', $2, 'me', $3, $4) RETURNING id", [G, message, body, status])).rows[0]!.id);
  const good = await add("Seară  de\nfilme", "accepted", "m1"); await add("Altceva", "open", "m2"); await add("Nepublicată", "accepted", null);
  await castVote(good, "x", 1); await castVote(good, "y", 1); await castVote(good, "z", -1);
  expect((await memberSuggestions(G, "me", false)).total).toBe(2);
  expect(await memberSuggestions(G, "me", true)).toMatchObject({ total: 1, items: [{ id: good, body: "Seară de filme", up: 2, down: 1, url: `https://discord.com/channels/${G}/c/m1` }] });
});
