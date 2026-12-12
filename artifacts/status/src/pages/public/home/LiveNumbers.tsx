import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { fmt } from "./format";

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function calm(): boolean {
  return typeof window.matchMedia !== "function" || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Un număr întreg care crește de la 0 până la valoare, o singură dată, când
 * ajunge pe ecran. Fără animații (reduce motion) sau fără IntersectionObserver
 * apare direct valoarea. Dacă valoarea se schimbă mai târziu, se pune direct.
 */
export function CountUp({ value, delay = 0 }: { value: number; delay?: number }) {
  const el = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState(value);
  const played = useRef(false);

  useLayoutEffect(() => {
    const node = el.current;
    if (played.current || !node || calm() || typeof IntersectionObserver === "undefined") {
      setShown(value);
      return;
    }
    setShown(0); // înainte de prima desenare, ca să nu se vadă valoarea finală o clipă
    let raf = 0;
    const run = () => {
      played.current = true;
      const from = performance.now() + delay;
      const tick = (now: number) => {
        const t = clamp((now - from) / 1500, 0, 1);
        setShown(Math.round(value * (t === 1 ? 1 : 1 - Math.pow(2, -10 * t))));
        if (t < 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    };
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        run();
      },
      { threshold: 0.6 },
    );
    io.observe(node);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
      setShown(value);
    };
  }, [value, delay]);

  return <span ref={el}>{fmt(shown)}</span>;
}

/**
 * Când cifra live se schimbă la o nouă actualizare, apare o clipă diferența
 * (+3 / −2) lângă ea. Se așază în locul unde ar fi fost în rând, fără să mute nimic.
 */
export function LiveDelta({ value }: { value: number | null }) {
  const prev = useRef<number | null>(null);
  const [tick, setTick] = useState<{ n: number; d: number } | null>(null);

  useEffect(() => {
    if (value == null) return;
    const before = prev.current;
    prev.current = value;
    if (before == null || before === value) return;
    setTick((t) => ({ n: (t?.n ?? 0) + 1, d: value - before }));
    const id = window.setTimeout(() => setTick(null), 5200);
    return () => window.clearTimeout(id);
  }, [value]);

  if (!tick) return null;
  return (
    <span key={tick.n} className={tick.d > 0 ? "oc-delta up" : "oc-delta down"} aria-hidden="true">
      {tick.d > 0 ? "+" : "−"}
      {fmt(Math.abs(tick.d))}
    </span>
  );
}
