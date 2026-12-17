/** Bound gateway recovery without confusing a deliberate disconnect with failure. */
export function watchConnection(
  isReady: () => boolean,
  onTimeout: () => void,
  timeoutMs = 120_000,
): () => void {
  let offlineSince: number | null = null;
  const timer = setInterval(() => {
    if (isReady()) {
      offlineSince = null;
      return;
    }
    offlineSince ??= Date.now();
    if (Date.now() - offlineSince >= timeoutMs) {
      clearInterval(timer);
      onTimeout();
    }
  }, 5_000);
  timer.unref?.();
  return () => clearInterval(timer);
}
