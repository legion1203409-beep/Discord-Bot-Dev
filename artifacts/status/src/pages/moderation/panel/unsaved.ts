/** Ce nu e salvat acum în panou, văzut și de bara de sus, de meniu și de fereastra „Pleci fără să salvezi?”. */
import { useEffect, useRef, useSyncExternalStore } from "react";

export type UnsavedState = { pending: readonly string[]; saving: boolean; savedAt: number | null };
let state: UnsavedState = { pending: [], saving: false, savedAt: null };
const listeners = new Set<() => void>();
const entries = new Map<symbol, { labels: readonly string[]; saving: boolean }>();

function publish(savedAt = state.savedAt) {
  const all = [...entries.values()];
  state = { pending: [...new Set(all.flatMap((entry) => entry.labels))], saving: all.some((entry) => entry.saving), savedAt };
  listeners.forEach((listener) => listener());
}
export const unsavedStore = {
  get: () => state,
  subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  report(key: symbol, labels: readonly string[], saving: boolean) { entries.set(key, { labels, saving }); publish(); },
  /** O salvare s-a terminat și nu a mai rămas nimic de salvat. */
  saved(now = Date.now()) { publish(now); },
  forget(key: symbol) { if (entries.delete(key)) publish(); },
};
export const useUnsaved = () => useSyncExternalStore(unsavedStore.subscribe, unsavedStore.get, unsavedStore.get);

/** Spune consolei ce e nesalvat în pagina asta. Se folosește în bara de salvare, care stă montată și când e ascunsă. */
export function useReportUnsaved(labels: readonly string[], saving: boolean): void {
  const key = useRef(Symbol("unsaved"));
  const before = useRef(false);
  const text = labels.join("\n");
  useEffect(() => {
    unsavedStore.report(key.current, text ? text.split("\n") : [], saving);
    if (before.current && !saving && !text) unsavedStore.saved();
    before.current = saving;
  }, [text, saving]);
  useEffect(() => { const mine = key.current; return () => unsavedStore.forget(mine); }, []);
}
