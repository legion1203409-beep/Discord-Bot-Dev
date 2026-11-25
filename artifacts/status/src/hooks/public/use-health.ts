import { useState, useCallback, useEffect } from "react";
import { API_BASE } from "../../lib/public-constants";

export interface OracleHealth {
  reachable: boolean;
  botOnline: boolean;
  shardStatus: string | null;
  botUptime: number;
  oracleReplyMode: "full" | "degraded";
  oracleReplyReason: "active" | "disabled" | "portal_toggle_missing";
  oracleAiReady: boolean;
  alertsConfigured: boolean;
  alertThresholdMs: number;
}

export function useOracleHealth() {
  const [health, setHealth] = useState<OracleHealth | null>(null);
  
  const fetchHealth = useCallback(async (signal: AbortSignal) => {
    try {
      const response = await fetch(`${API_BASE}/api/healthz`, { signal });
      if (!response.ok) throw new Error("bad response");
      const data = await response.json();
      setHealth({
        reachable: true,
        botOnline: Boolean(data.botOnline),
        shardStatus: typeof data.shardStatus === "string" ? data.shardStatus : null,
        botUptime: typeof data.botUptime === "number" ? data.botUptime : 0,
        oracleReplyMode: data.oracleReplyMode === "full" ? "full" : "degraded",
        oracleReplyReason: data.oracleReplyReason === "active" || data.oracleReplyReason === "portal_toggle_missing" ? data.oracleReplyReason : "disabled",
        oracleAiReady: data.oracleAiReady === true,
        alertsConfigured: Boolean(data.alertsConfigured),
        alertThresholdMs: typeof data.alertThresholdMs === "number" ? data.alertThresholdMs : 300_000,
      });
    } catch {
      if (signal.aborted && signal.reason === "unmounted") return;
      setHealth({
        reachable: false, botOnline: false, shardStatus: null, botUptime: 0,
        oracleReplyMode: "degraded", oracleReplyReason: "disabled",
        oracleAiReady: false,
        alertsConfigured: false, alertThresholdMs: 300_000,
      });
    }
  }, []);

  useEffect(() => {
    let stopped = false;
    let controller: AbortController;
    let next: ReturnType<typeof setTimeout>;
    const poll = async () => {
      controller = new AbortController();
      const deadline = setTimeout(() => controller.abort("timeout"), 10_000);
      await fetchHealth(controller.signal);
      clearTimeout(deadline);
      if (!stopped) next = setTimeout(() => void poll(), 15_000);
    };
    void poll();
    return () => {
      stopped = true;
      controller?.abort("unmounted");
      clearTimeout(next);
    };
  }, [fetchHealth]);

  return health;
}
