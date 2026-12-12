import { useLayoutEffect, useState, type RefObject } from "react";
import { nextTypeStep } from "./typing";

/**
 * Textul se scrie singur, o dată, când `ref` ajunge pe ecran (Oracolul își
 * salută vizitatorul). Fără animații (reduce motion) sau fără
 * IntersectionObserver apare întreg de la început.
 */
export function useTypedOnView(text: string, ref: RefObject<Element | null>): string {
  const [shown, setShown] = useState(text);

  useLayoutEffect(() => {
    const el = ref.current;
    const calm = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!el || calm || typeof IntersectionObserver === "undefined") return;

    setShown("");
    let timer = 0;
    let started = false;
    const type = (at: number) => {
      const next = nextTypeStep(text, at);
      setShown(text.slice(0, next.end));
      if (next.end < text.length) timer = window.setTimeout(() => type(next.end), next.delay);
    };
    const io = new IntersectionObserver(
      (entries) => {
        if (started || !entries.some((e) => e.isIntersecting)) return;
        started = true;
        io.disconnect();
        timer = window.setTimeout(() => type(0), 500);
      },
      { threshold: 0.35 },
    );
    io.observe(el);

    return () => {
      io.disconnect();
      window.clearTimeout(timer);
      setShown(text);
    };
  }, [text, ref]);

  return shown;
}
