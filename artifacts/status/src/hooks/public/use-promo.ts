import { useCallback, useEffect, useRef, useState } from "react";
import { API_BASE } from "../../lib/public-constants";
import type { PromoAlliance, PromoServer, PromoSort } from "../../pages/public/promo-model";

const PAGE_SIZE = 12;
const UNAVAILABLE = "Lista nu este disponibilă momentan.";

interface ListResponse {
  enabled: boolean;
  total: number;
  page: number;
  items: PromoServer[];
  alliances?: PromoAlliance[];
  allianceTotal?: number;
}

/** Lista serverelor promovate, cu căutare și sortare; „mai multe” adaugă următoarea pagină. */
export function usePromoListings(search: string, sort: PromoSort) {
  const [items, setItems] = useState<PromoServer[]>([]);
  const [alliances, setAlliances] = useState<PromoAlliance[]>([]);
  const [allianceTotal, setAllianceTotal] = useState(0);
  const [total, setTotal] = useState(0);
  const [enabled, setEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const page = useRef(1);
  const request = useRef(0);

  const fetchPage = useCallback(async (nextPage: number): Promise<ListResponse> => {
    const params = new URLSearchParams({ sort, page: String(nextPage), pageSize: String(PAGE_SIZE) });
    if (search.trim()) params.set("q", search.trim());
    const response = await fetch(`${API_BASE}/api/promo/listings?${params}`);
    if (!response.ok) throw new Error(UNAVAILABLE);
    return await response.json() as ListResponse;
  }, [search, sort]);

  const reload = useCallback(async () => {
    const mine = ++request.current;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchPage(1);
      if (mine !== request.current) return;
      page.current = 1;
      setItems(data.items);
      setAlliances(data.alliances ?? []);
      setAllianceTotal(data.allianceTotal ?? 0);
      setTotal(data.total);
      setEnabled(data.enabled);
    } catch (failure) {
      if (mine !== request.current) return;
      setError(failure instanceof Error ? failure.message : UNAVAILABLE);
    } finally {
      if (mine === request.current) setLoading(false);
    }
  }, [fetchPage]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const loadMore = useCallback(async () => {
    const mine = request.current;
    setLoadingMore(true);
    setError(null);
    try {
      const data = await fetchPage(page.current + 1);
      if (mine !== request.current) return;
      page.current += 1;
      setItems((current) => {
        const seen = new Set(current.map((item) => item.id));
        return [...current, ...data.items.filter((item) => !seen.has(item.id))];
      });
      setTotal(data.total);
    } catch (failure) {
      if (mine === request.current) setError(failure instanceof Error ? failure.message : UNAVAILABLE);
    } finally {
      if (mine === request.current) setLoadingMore(false);
    }
  }, [fetchPage]);

  return { items, total, alliances, allianceTotal, enabled, loading, loadingMore, error, reload, loadMore };
}

export type PromoDetailState =
  | { status: "loading" }
  | { status: "missing" }
  | { status: "error"; message: string }
  | { status: "ready"; listing: PromoServer };

/** O postare deschisă singură. */
export function usePromoListing(id: string | undefined): PromoDetailState & { retry: () => void } {
  const [state, setState] = useState<PromoDetailState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: "loading" });
    void (async () => {
      try {
        const response = await fetch(`${API_BASE}/api/promo/listings/${encodeURIComponent(id ?? "")}`, { signal: controller.signal });
        if (response.status === 404) return setState({ status: "missing" });
        if (!response.ok) throw new Error(UNAVAILABLE);
        const data = await response.json() as { listing: PromoServer };
        setState({ status: "ready", listing: data.listing });
      } catch (failure) {
        if (controller.signal.aborted) return;
        setState({ status: "error", message: failure instanceof Error ? failure.message : UNAVAILABLE });
      }
    })();
    return () => controller.abort();
  }, [id, attempt]);

  return { ...state, retry: () => setAttempt((value) => value + 1) };
}
