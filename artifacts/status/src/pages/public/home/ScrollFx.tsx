import { useEffect, useRef } from "react";

/**
 * Mișcarea paginii la derulare, pusă peste designul existent:
 *
 * - bara de progres de sus, cu un cap de jar care luminează; apare în toate
 *   browserele (cea din antet depinde de „scroll-driven animations” și lipsește
 *   în unele) și o înlocuiește pe aceea cât timp pagina e pe ecran;
 * - fundalul fix, cu trei pete de lumină care se mută și își schimbă
 *   intensitatea de la o secțiune la alta și se mișcă ușor în paralaxă;
 * - titlurile de secțiune și panourile Oracolului apar cu blur și o săritură
 *   elastică, când ajung pe ecran;
 * - unde browserul nu știe animațiile legate de scroll (Firefox, Safari mai
 *   vechi), cifrele, barele și cardurile primesc aceeași intrare, pornită la
 *   timp, ca să nu rămână statice.
 *
 * Nimic nu se ascunde pentru ce e deja pe ecran la încărcare, iar fără
 * IntersectionObserver sau cu „reduce motion” pagina rămâne exact ca în design.
 */

const SECTION = ".oc-home > section, .oc-home main > section";
const ALWAYS = ".oc-home main section[aria-labelledby] > div:first-child, .oc-home .orcStage, .oc-home .orcChat";
const FALLBACK_REVEAL = ".oc-home .rv";
const FALLBACK_PLAY = ".oc-home .odw.s, .oc-home .bar";

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function ScrollFx() {
  const bar = useRef<HTMLDivElement>(null);
  const fill = useRef<HTMLElement>(null);
  const head = useRef<HTMLElement>(null);
  const bg = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (typeof window.matchMedia !== "function" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const barEl = bar.current;
    const fillEl = fill.current;
    const headEl = head.current;
    const bgEl = bg.current;
    if (!barEl || !fillEl || !headEl || !bgEl) return;

    const root = document.documentElement;
    root.classList.add("oc-spb-on");

    // 1. Progres + paralaxă
    let frame = 0;
    const paint = () => {
      frame = 0;
      const y = window.scrollY;
      const max = Math.max(1, root.scrollHeight - window.innerHeight);
      const p = clamp(y / max, 0, 1);
      fillEl.style.transform = `scaleX(${p.toFixed(4)})`;
      headEl.style.left = (p * 100).toFixed(2) + "%";
      barEl.classList.toggle("show", y > 6);
      bgEl.style.setProperty("--sy", String(Math.round(y)));
      bgEl.style.setProperty("--sp", p.toFixed(3));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(paint);
    };
    paint();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);

    // 2. Fundalul se schimbă după secțiunea din mijlocul ecranului
    const cleanups: Array<() => void> = [];
    if (typeof IntersectionObserver !== "undefined") {
      const mid = new IntersectionObserver(
        (entries) => {
          entries.forEach((e) => {
            if (e.isIntersecting) bgEl.dataset.s = (e.target as HTMLElement).id || "top";
          });
        },
        { rootMargin: "-48% 0px -48% 0px" },
      );
      document.querySelectorAll<HTMLElement>(SECTION).forEach((s) => mid.observe(s));
      cleanups.push(() => mid.disconnect());

      // 3. Apariția cu blur și săritură
      const timeline = typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("animation-timeline: view()");
      const seen = new WeakSet<Element>();
      const timers = new Set<number>();
      const reveal = new IntersectionObserver(
        (entries) => {
          let order = 0;
          entries.forEach((e) => {
            const el = e.target as HTMLElement;
            if (!e.isIntersecting) {
              // Trecut deja de el (salt la o ancoră): apare fără animație.
              if (e.boundingClientRect.top < 0) {
                reveal.unobserve(el);
                el.classList.remove("oc-sp");
              }
              return;
            }
            reveal.unobserve(el);
            const delay = Math.min(order++, 4) * 90;
            el.style.transitionDelay = delay + "ms";
            el.classList.add("oc-in");
            const t = window.setTimeout(() => {
              timers.delete(t);
              el.classList.remove("oc-sp", "oc-in");
              el.style.transitionDelay = "";
            }, 1600 + delay);
            timers.add(t);
          });
        },
        { threshold: 0.1, rootMargin: "0px 0px -6% 0px" },
      );
      const play = new IntersectionObserver(
        (entries) => {
          entries.forEach((e) => {
            if (!e.isIntersecting) return;
            play.unobserve(e.target);
            e.target.classList.add("go");
          });
        },
        { threshold: 0.35 },
      );
      const scan = () => {
        const below = window.innerHeight * 0.92;
        document.querySelectorAll<HTMLElement>(timeline ? ALWAYS : ALWAYS + "," + FALLBACK_REVEAL).forEach((el) => {
          if (seen.has(el)) return;
          seen.add(el);
          if (el.getBoundingClientRect().top > below) {
            el.classList.add("oc-sp");
            reveal.observe(el);
          }
        });
        if (!timeline) {
          document.querySelectorAll<HTMLElement>(FALLBACK_PLAY).forEach((el) => {
            if (seen.has(el)) return;
            seen.add(el);
            play.observe(el);
          });
        }
      };
      scan();
      // Raportul și recrutarea apar după ce sosesc datele: le prindem și pe ele.
      let pending = 0;
      const watcher =
        typeof MutationObserver !== "undefined"
          ? new MutationObserver(() => {
              if (pending) return;
              pending = requestAnimationFrame(() => {
                pending = 0;
                scan();
              });
            })
          : null;
      const host = document.querySelector(".oc-home");
      if (host) watcher?.observe(host, { childList: true, subtree: true });
      cleanups.push(() => {
        watcher?.disconnect();
        if (pending) cancelAnimationFrame(pending);
        reveal.disconnect();
        play.disconnect();
        timers.forEach((t) => window.clearTimeout(t));
        document.querySelectorAll<HTMLElement>(".oc-sp, .oc-in").forEach((el) => {
          el.classList.remove("oc-sp", "oc-in");
          el.style.transitionDelay = "";
        });
      });
    }

    return () => {
      root.classList.remove("oc-spb-on");
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      if (frame) cancelAnimationFrame(frame);
      cleanups.forEach((undo) => undo());
    };
  }, []);

  return (
    <>
      <div ref={bar} className="oc-spb" aria-hidden="true">
        <i ref={fill} className="oc-spb-fill" />
        <i ref={head} className="oc-spb-head" />
      </div>
      <div ref={bg} className="oc-bgx" data-s="top" aria-hidden="true">
        <i className="b1" />
        <i className="b2" />
        <i className="b3" />
        <i className="b4" />
      </div>
    </>
  );
}
