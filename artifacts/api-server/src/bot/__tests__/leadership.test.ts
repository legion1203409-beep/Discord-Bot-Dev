import { beforeEach, describe, expect, it, vi } from "vitest";
const query = vi.hoisted(() => vi.fn());
vi.mock("@workspace/db", () => ({ pool: { query } }));
import { acquireLeadership, renewLeadership, releaseLeadership } from "../leadership";

beforeEach(() => { query.mockReset(); });
describe("bot lease storage", () => {
  it("only acquires an absent or expired marker in one atomic statement", async () => {
    query.mockResolvedValue({ rows: [{ value: "new" }] });
    expect(await acquireLeadership("new")).toBe(true);
    expect(query.mock.calls[0][0]).toContain("ON CONFLICT (key)");
    expect(query.mock.calls[0][0]).toContain("bot_state.updated_at < clock_timestamp() - interval '120 seconds'");
    query.mockResolvedValue({ rows: [] });
    expect(await acquireLeadership("other")).toBe(false);
  });
  it("renews only the live lease owned by this instance", async () => {
    query.mockResolvedValue({ rows: [] });
    expect(await renewLeadership("old")).toBe(false);
    expect(query.mock.calls[0][0]).toContain("value = $2");
    expect(query.mock.calls[0][0]).toContain("updated_at >= clock_timestamp()");
    query.mockResolvedValue({ rows: [{ value: "owner" }] });
    expect(await renewLeadership("owner")).toBe(true);
  });
  it("never removes a replacement owner's marker", async () => {
    query.mockResolvedValue({ rows: [] });
    await releaseLeadership("old");
    expect(query).toHaveBeenCalledWith(
      "DELETE FROM bot_state WHERE key = $1 AND value = $2", ["bot_instance", "old"],
    );
  });
  it("fails closed on database failure", async () => {
    query.mockRejectedValue(new Error("DB unavailable"));
    await expect(acquireLeadership("new")).rejects.toThrow("DB unavailable");
    await expect(renewLeadership("new")).rejects.toThrow("DB unavailable");
  });
});
