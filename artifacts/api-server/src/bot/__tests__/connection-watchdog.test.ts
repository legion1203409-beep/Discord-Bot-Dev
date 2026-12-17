import { afterEach, describe, expect, it, vi } from "vitest";
import { watchConnection } from "../connection-watchdog";

afterEach(() => vi.useRealTimers());
describe("gateway recovery watchdog", () => {
  it("restarts a stuck gateway once, even without disconnect events", () => {
    vi.useFakeTimers();
    const restart = vi.fn();
    watchConnection(() => false, restart);
    vi.advanceTimersByTime(125_000);
    expect(restart).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(300_000);
    expect(restart).toHaveBeenCalledTimes(1);
  });
  it("allows transient reconnects and resets the outage deadline", () => {
    vi.useFakeTimers();
    let ready = false;
    const restart = vi.fn();
    const stop = watchConnection(() => ready, restart);
    vi.advanceTimersByTime(90_000);
    ready = true;
    vi.advanceTimersByTime(5_000);
    ready = false;
    vi.advanceTimersByTime(90_000);
    expect(restart).not.toHaveBeenCalled();
    stop();
  });
  it("does not restart a healthy or deliberately stopped client", () => {
    vi.useFakeTimers();
    let ready = true;
    const restart = vi.fn();
    const stop = watchConnection(() => ready, restart);
    vi.advanceTimersByTime(300_000);
    ready = false;
    stop();
    vi.advanceTimersByTime(300_000);
    expect(restart).not.toHaveBeenCalled();
  });
});
