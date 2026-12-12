import { useEffect, useRef } from "react";
import { isIntroActive } from "./dragon-intro-state";

const BASE = import.meta.env.BASE_URL;

/**
 * Fundalul hero-ului: dragonul se ridică o singură dată (după intro, când hero-ul e vizibil)
 * și rămâne pe ultimul cadru. Cu „reduce motion" se vede doar imaginea.
 */
export function HeroVideo() {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const v = ref.current;
    if (!v || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches || typeof IntersectionObserver === "undefined") return;
    let visible = false;
    let played = false;
    const tryPlay = () => {
      if (played || !visible || isIntroActive()) return;
      played = true;
      v.preload = "auto";
      const p = v.play?.();
      if (p && typeof p.catch === "function") p.catch(() => undefined);
    };
    const io = new IntersectionObserver(
      (entries) => {
        visible = entries.some((e) => e.isIntersecting);
        tryPlay();
      },
      { threshold: 0.25 },
    );
    io.observe(v);
    window.addEventListener("oc-intro-done", tryPlay);
    return () => {
      io.disconnect();
      window.removeEventListener("oc-intro-done", tryPlay);
    };
  }, []);

  return (
    <>
      <video
        ref={ref}
        className="oc-herovid"
        poster={`${BASE}dragon/poster.jpg`}
        muted
        playsInline
        preload="none"
        aria-hidden="true"
        tabIndex={-1}
      >
        <source src={`${BASE}dragon/intro.mp4`} type="video/mp4" />
        <source src={`${BASE}dragon/intro.webm`} type="video/webm" />
      </video>
      <div className="oc-herovid-shade" aria-hidden="true" />
    </>
  );
}
