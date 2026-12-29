/** Intrarea spre Harta Regatului, cu filmul insulei. */
import { useEffect, useRef } from "react";
import { Link } from "wouter";
import { useMap } from "../../../hooks/public/use-map";
import { nowText } from "../map/map-text";
import { PLACE_NAMES } from "../map/places";
import { Eyebrow, Lede, SectionTitle, sectionBox } from "./parts";

const BASE = import.meta.env.BASE_URL;

/** Filmul cu insula merge doar cât se vede; cine a cerut mai puțină mișcare vede poza. */
function Island() {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = video.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches || typeof IntersectionObserver === "undefined") return;
    const seen = new IntersectionObserver(([entry]) => { if (entry?.isIntersecting) void el.play().catch(() => undefined); else el.pause(); }, { rootMargin: "120px" });
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  return <video ref={video} className="isle-film" src={`${BASE}map/insula.mp4`} poster={`${BASE}map/insula.jpg`} width={1280} height={640} preload="none" muted loop playsInline aria-hidden="true" />;
}

export function MapSection() {
  const { map, failed } = useMap(30_000);
  return (
    <section id="harta" aria-labelledby="h-harta" data-testid="section-map" style={sectionBox}>
      <Link href="/harta" className="isle rv vt" data-testid="link-kingdom-map">
        <Island />
        <div className="isle-copy">
          <Eyebrow>Harta Regatului</Eyebrow>
          <SectionTitle id="h-harta" first="Vezi regatul" second="de sus." />
          <Lede>Fiecare loc e un canal de pe Discord și se luminează când se vorbește acolo. Te plimbi prin el pe jos, aduni scânteile zilei și zbori pe dragon.</Lede>
          {map?.enabled || (!map && !failed) ? <span className="isle-now">{nowText(map, failed, PLACE_NAMES)}</span> : null}
          <span className="isle-go">Intră pe hartă</span>
        </div>
      </Link>
    </section>
  );
}
