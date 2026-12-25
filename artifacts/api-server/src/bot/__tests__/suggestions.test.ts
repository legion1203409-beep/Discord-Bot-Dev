import { beforeAll, describe, expect, it } from "vitest";
import { pool } from "@workspace/db";
import { ModerationConfigSchema } from "../../moderation/config";
import { castVote, ensureSuggestionsTables, suggestionEmbed, suggestionRows, voteCounts } from "../suggestions";

describe("suggestion box", () => {
  it("is off by default with sensible rules", () => {
    const config = ModerationConfigSchema.parse({});
    expect(config.suggestions).toEqual({ enabled: false, channelId: null, postChannelId: null, staffChannelId: null, threshold: 10, threads: true, cooldownMinutes: 10 });
  });

  it("shows votes, the score and who decided, and closes the vote after a decision", () => {
    const open = suggestionEmbed({ id: 7, body: "Un canal de muzică", status: "open", decidedBy: null, reason: null }, { name: "Ana" }, { up: 5, down: 2 }).toJSON();
    expect(open.fields?.[1]?.value).toContain("scor **+3**");
    expect(suggestionRows(7, { up: 5, down: 2 }, "open")).toHaveLength(2);
    const closed = suggestionRows(7, { up: 5, down: 2 }, "accepted");
    expect(closed).toHaveLength(1);
    expect(closed[0]!.components.every((button) => button.toJSON().disabled)).toBe(true);
    const done = suggestionEmbed({ id: 7, body: "x", status: "rejected", decidedBy: "1", reason: "Există deja" }, { name: "Ana" }, { up: 0, down: 0 }).toJSON();
    expect(done.fields?.at(-1)?.value).toContain("Există deja");
  });
});

describe.skipIf(!process.env.DATABASE_URL)("suggestion votes", () => {
  beforeAll(async () => {
    await ensureSuggestionsTables();
    await pool.query("DELETE FROM suggestion_votes WHERE suggestion_id = 999001");
  });

  it("one vote per member: the same button again takes it back, the other one switches it", async () => {
    expect(await castVote(999001, "u1", 1)).toBe(1);
    expect(await castVote(999001, "u2", 1)).toBe(1);
    expect(await voteCounts(999001)).toEqual({ up: 2, down: 0 });
    expect(await castVote(999001, "u1", -1)).toBe(-1);
    expect(await voteCounts(999001)).toEqual({ up: 1, down: 1 });
    expect(await castVote(999001, "u1", -1)).toBe(0);
    expect(await voteCounts(999001)).toEqual({ up: 1, down: 0 });
  });
});
