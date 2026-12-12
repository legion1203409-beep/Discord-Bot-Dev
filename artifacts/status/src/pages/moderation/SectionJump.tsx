import { useEffect, useRef, useState, type RefObject } from "react";
import "./SectionJump.css";

type Mark = { id: string; label: string };

/** Cât ocupă bara fixă de sus a consolei, ca bara „Sari la” să stea sub ea. */
const headerBottom = () => {
  const header = document.querySelector<HTMLElement>(".oracle-top");
  const rect = header?.getBoundingClientRect();
  return rect && getComputedStyle(header!).position !== "static" ? Math.max(0, rect.bottom) : 0;
};

/** Textul unui titlu, fără contoarele mici puse lângă el (<small>). */
function headingText(heading: HTMLElement): string {
  const copy = heading.cloneNode(true) as HTMLElement;
  copy.querySelectorAll("small, .pn-sr, svg").forEach((node) => node.remove());
  return (copy.textContent || "").replace(/\s+/g, " ").trim();
}

function slug(text: string, used: Set<string>): string {
  const base = `sec-${text.toLocaleLowerCase("ro").normalize("NFD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "parte"}`;
  let id = base;
  for (let n = 2; used.has(id) || (document.getElementById(id) && !document.getElementById(id)?.dataset.jump); n += 1) id = `${base}-${n}`;
  used.add(id);
  return id;
}

/**
 * Bara „Sari la” de sus, pe paginile lungi: strânge titlurile secțiunilor (h2) din pagină
 * și te duce la oricare dintre ele. Apare doar când pagina are cel puțin 4 secțiuni
 * și e mult mai lungă decât ecranul.
 */
export function SectionJump({ root, disabled }: { root: RefObject<HTMLElement | null>; disabled?: boolean }) {
  const [marks, setMarks] = useState<Mark[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [top, setTop] = useState(8);
  const bar = useRef<HTMLElement>(null);

  useEffect(() => {
    const container = root.current;
    if (!container || disabled) { setMarks([]); return; }
    let timer: number | undefined;
    const collect = () => {
      const used = new Set<string>();
      const next: Mark[] = [];
      container.querySelectorAll<HTMLElement>("h2").forEach((heading) => {
        if (heading.closest("[role=dialog], .mod-jump") || heading.offsetParent === null) return;
        const label = headingText(heading);
        if (!label || label.length > 60) return;
        if (!heading.id || heading.dataset.jump) { heading.id = slug(label, used); heading.dataset.jump = "1"; } else used.add(heading.id);
        next.push({ id: heading.id, label });
      });
      const long = container.scrollHeight > window.innerHeight * 1.8;
      const shown = long && next.length >= 4 ? next : [];
      setMarks((prev) => (prev.length === shown.length && prev.every((m, i) => m.id === shown[i]!.id && m.label === shown[i]!.label) ? prev : shown));
    };
    const schedule = () => { window.clearTimeout(timer); timer = window.setTimeout(collect, 250); };
    collect();
    const observer = new MutationObserver(schedule);
    observer.observe(container, { childList: true, subtree: true });
    window.addEventListener("resize", schedule);
    return () => { observer.disconnect(); window.removeEventListener("resize", schedule); window.clearTimeout(timer); };
  }, [root, disabled]);

  useEffect(() => {
    if (!marks.length) return;
    const onScroll = () => {
      setTop(headerBottom() + 8);
      const line = (bar.current?.getBoundingClientRect().bottom ?? 0) + 40;
      let active: string | null = null;
      for (const mark of marks) {
        const el = document.getElementById(mark.id);
        if (el && el.getBoundingClientRect().top <= line) active = mark.id;
      }
      setCurrent(active);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [marks]);

  if (!marks.length) return null;
  const go = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    const offset = headerBottom() + (bar.current?.offsetHeight ?? 0) + 24;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "reduced";
    window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - offset, behavior: reduced ? "auto" : "smooth" });
  };
  return (
    <nav ref={bar} className="mod-jump" style={{ top }} aria-label="Secțiunile paginii" data-testid="section-jump">
      <span>Sari la</span>
      {marks.map((mark) => (
        <button key={mark.id} type="button" onClick={() => go(mark.id)} aria-current={current === mark.id ? "true" : undefined}>{mark.label}</button>
      ))}
    </nav>
  );
}
