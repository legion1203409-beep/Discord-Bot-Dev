import { beforeEach, describe, expect, it, vi } from "vitest";

const query = vi.hoisted(() => vi.fn());

vi.mock("@workspace/db", () => ({ pool: { query } }));

import { loadMemberInsights } from "../member-insights";

describe("member insights", () => {
  beforeEach(() => query.mockReset());

  it("loads ticket history and 30-day chat and voice totals", async () => {
    query
      .mockResolvedValueOnce({
        rows: [
          { category_label: "Ajutor", status: "open", opened_at: new Date("2026-11-29T12:00:00Z"), total_count: 3, open_count: 1 },
          { category_label: "Raport", status: "closed", opened_at: new Date("2026-11-20T12:00:00Z"), total_count: 3, open_count: 1 },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ messages: 48, active_days: 6 }] })
      .mockResolvedValueOnce({ rows: [{ voice_minutes: 120, active_days: 3 }] });

    const result = await loadMemberInsights("guild-1", "member-1", new Date("2026-11-30T12:00:00Z"));

    expect(result.tickets).toEqual({
      total: 3,
      open: 1,
      latest: [
        { category: "Ajutor", status: "open", openedAt: new Date("2026-11-29T12:00:00Z") },
        { category: "Raport", status: "closed", openedAt: new Date("2026-11-20T12:00:00Z") },
      ],
    });
    expect(result.activity).toEqual({ messages: 48, activeDays: 6, voiceMinutes: 120, voiceActiveDays: 3 });
    expect(query).toHaveBeenCalledTimes(3);
    expect(query.mock.calls[1]?.[1]).toEqual(["guild-1", "member-1", "2026-11-01", "2026-11-30"]);
  });

  it("marks a data source unavailable instead of pretending it has no history", async () => {
    query
      .mockRejectedValueOnce(new Error("tickets unavailable"))
      .mockResolvedValueOnce({ rows: [{ messages: 0, active_days: 0 }] })
      .mockRejectedValueOnce(new Error("voice unavailable"));

    const result = await loadMemberInsights("guild-1", "member-1", new Date("2026-11-30T12:00:00Z"));
    expect(result.tickets).toBeNull();
    expect(result.activity).toBeNull();
  });
});
