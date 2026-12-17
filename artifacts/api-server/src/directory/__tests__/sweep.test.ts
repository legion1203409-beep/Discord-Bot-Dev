import { afterEach, describe, expect, it, vi } from "vitest";
import { resetSweepForTests, sweepExpired } from "../sweep";

afterEach(() => resetSweepForTests());

describe("sweepExpired", () => {
  it("retries on the next request when the database call fails", async () => {
    const store = {
      takeExpiredPromotions: vi.fn()
        .mockRejectedValueOnce(new Error("temporary database failure"))
        .mockResolvedValueOnce([]),
    };

    await sweepExpired(store as never, 1_000_000);
    await sweepExpired(store as never, 1_000_001);

    expect(store.takeExpiredPromotions).toHaveBeenCalledTimes(2);
  });

  it("notifies owners when a promotion expires and does not remove listings", async () => {
    const store = {
      takeExpiredPromotions: vi.fn(async () => [{
        id: 9, serverId: 5, serverName: "Regatul", plan: "premium" as const, submittedBy: "700000000000000001",
      }]),
      addNotification: vi.fn(async () => undefined),
    };
    const send = vi.fn(async () => undefined);

    await sweepExpired(store as never, 1_000_000, send);

    expect(send).toHaveBeenCalledOnce();
    expect(store.takeExpiredPromotions).toHaveBeenCalledOnce();
  });
});
