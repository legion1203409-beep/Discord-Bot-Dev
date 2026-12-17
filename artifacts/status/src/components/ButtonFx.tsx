import { useEffect, useRef } from "react";
import "./button-fx.css";

/**
 * Efectele de foc pentru butoane și carduri, pe tot site-ul și în panou.
 * Nu umblă la stilurile butoanelor: desenează un strat deasupra lor.
 * - peste un buton: o lumină caldă care urmează mouse-ul, marginea care se
 *   aprinde lângă mouse și o licărire care trece o dată când intri pe el;
 * - la click (și la atingere pe telefon): un val de foc din punctul apăsat;
 * - peste un card din panou: marginea se aprinde discret lângă mouse;
 * - când pornești un comutator: o explozie mică de scântei (prin gheară).
 * Cine a cerut mai puțină mișcare vede doar lumina, fără animații.
 */
const BUTTONS =
  'button, a[href], [role="button"], [role="tab"], [role="menuitem"], [role="option"], [role="switch"], summary, input[type="submit"], input[type="button"]';
const CARDS = ".pn-card, .hb-card";
// Au deja efectele lor (ochiul, cardurile și butonul mare de pe pagina publică).
const SKIP = "[data-fx-off], .claw-cursor, .oracle-seer, .oc-home .card, .oc-home .tile";
const NO_SHINE = '.btnP, [role="switch"], .pn-sw';
const MAX_RIPPLES = 8;

const reducedMotion = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "reduced";

function buttonFor(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const element = target.closest<HTMLElement>(BUTTONS);
  if (!element || element.closest(SKIP)) return null;
  if ((element as HTMLButtonElement).disabled || element.getAttribute("aria-disabled") === "true") return null;
  const box = element.getBoundingClientRect();
  if (box.width < 14 || box.height < 14 || box.width > 560 || box.height > 180) return null;
  if (element.tagName === "A") {
    // Linkurile simple din text nu primesc efecte de buton.
    const style = getComputedStyle(element);
    const transparent = style.backgroundColor === "rgba(0, 0, 0, 0)" || style.backgroundColor === "transparent";
    if (style.display === "inline" && style.backgroundImage === "none" && transparent && style.borderTopStyle === "none") return null;
  }
  return element;
}

function cardFor(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const card = target.closest<HTMLElement>(CARDS);
  return card && !card.closest(SKIP) ? card : null;
}

const radii = new WeakMap<HTMLElement, string>();
function radiusOf(element: HTMLElement) {
  let radius = radii.get(element);
  if (radius === undefined) {
    radius = getComputedStyle(element).borderRadius;
    radii.set(element, radius);
  }
  return radius;
}

function place(layer: HTMLElement, element: HTMLElement, box: DOMRect, x: number, y: number) {
  layer.style.width = `${box.width}px`;
  layer.style.height = `${box.height}px`;
  layer.style.transform = `translate3d(${box.left}px, ${box.top}px, 0)`;
  layer.style.borderRadius = radiusOf(element);
  layer.style.setProperty("--mx", `${(x - box.left).toFixed(1)}px`);
  layer.style.setProperty("--my", `${(y - box.top).toFixed(1)}px`);
}

const inside = (box: DOMRect, x: number, y: number) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;

function ripple(element: HTMLElement, x: number, y: number, calm: boolean) {
  const box = element.getBoundingClientRect();
  const wave = document.createElement("div");
  wave.className = `fx-ripple${calm ? " is-calm" : ""}`;
  wave.setAttribute("aria-hidden", "true");
  wave.style.left = `${box.left}px`;
  wave.style.top = `${box.top}px`;
  wave.style.width = `${box.width}px`;
  wave.style.height = `${box.height}px`;
  wave.style.borderRadius = getComputedStyle(element).borderRadius;
  const size = Math.max(40, Math.hypot(box.width, box.height) * 2.1);
  wave.style.setProperty("--x", `${x - box.left}px`);
  wave.style.setProperty("--y", `${y - box.top}px`);
  wave.style.setProperty("--d", `${size}px`);
  wave.innerHTML = "<i></i><b></b>";
  document.body.appendChild(wave);
  const all = document.querySelectorAll(".fx-ripple");
  if (all.length > MAX_RIPPLES) all[0]?.remove();
  window.setTimeout(() => wave.remove(), calm ? 260 : 720);
}

export function ButtonFx() {
  const buttonLayer = useRef<HTMLDivElement>(null);
  const cardLayer = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const hoverLayer = buttonLayer.current;
    const edgeLayer = cardLayer.current;
    if (!hoverLayer || !edgeLayer) return;
    const canHover = window.matchMedia("(hover: hover) and (pointer: fine)").matches;

    let lastTarget: EventTarget | null = null;
    let button: HTMLElement | null = null;
    let card: HTMLElement | null = null;
    let x = 0;
    let y = 0;
    let frame = 0;

    const draw = () => {
      frame = 0;
      // Întâi citim pozițiile, apoi scriem, ca browserul să nu recalculeze pagina de două ori.
      const buttonBox = button?.isConnected ? button.getBoundingClientRect() : null;
      const cardBox = card?.isConnected ? card.getBoundingClientRect() : null;
      // Elementul a plecat de sub mouse (derulare, schimbare de pagină): stinge stratul.
      if (button && (!buttonBox || !inside(buttonBox, x, y))) setButton(null);
      else if (button && buttonBox) place(hoverLayer, button, buttonBox, x, y);
      if (card && (!cardBox || !inside(cardBox, x, y))) setCard(null);
      else if (card && cardBox) place(edgeLayer, card, cardBox, x, y);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(draw); };

    function setButton(next: HTMLElement | null) {
      if (next === button) return;
      button = next;
      hoverLayer!.classList.toggle("is-on", Boolean(next));
      hoverLayer!.classList.remove("is-enter");
      if (!next) return;
      const shine = !reducedMotion() && !next.matches(NO_SHINE);
      hoverLayer!.classList.toggle("is-light", isLight(next));
      if (shine) {
        void hoverLayer!.offsetWidth;
        hoverLayer!.classList.add("is-enter");
      }
    }
    function setCard(next: HTMLElement | null) {
      if (next === card) return;
      card = next;
      edgeLayer!.classList.toggle("is-on", Boolean(next));
    }
    // Pe butoanele deschise la culoare (portocalii), lumina e mai albă.
    function isLight(element: HTMLElement) {
      const match = getComputedStyle(element).backgroundColor.match(/\d+(\.\d+)?/g);
      if (!match || match.length < 3) return false;
      const [r, g, b, a = "1"] = match;
      if (Number(a) < 0.5) return /linear-gradient|radial-gradient/.test(getComputedStyle(element).backgroundImage);
      return 0.2126 * Number(r) + 0.7152 * Number(g) + 0.0722 * Number(b) > 120;
    }

    const handleMove = (event: PointerEvent) => {
      if (!canHover || event.pointerType === "touch") return;
      x = event.clientX;
      y = event.clientY;
      if (event.target !== lastTarget) {
        lastTarget = event.target;
        setButton(buttonFor(event.target));
        setCard(cardFor(event.target));
      }
      if (button || card) schedule();
    };
    const handleLeave = (event: PointerEvent) => {
      if (event.relatedTarget) return;
      lastTarget = null;
      setButton(null);
      setCard(null);
    };
    const handleScroll = () => { if (button || card) { lastTarget = null; schedule(); } };

    const handleDown = (event: PointerEvent) => {
      const pressed = buttonFor(event.target);
      if (!pressed) return;
      ripple(pressed, event.clientX, event.clientY, reducedMotion());
    };
    // Comutatoarele și bifele: când trec pe „pornit”, sar scântei din ele.
    const handleClick = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      const toggle = event.target.closest<HTMLElement>('[role="switch"], [role="checkbox"], input[type="checkbox"]');
      if (!toggle || reducedMotion()) return;
      requestAnimationFrame(() => requestAnimationFrame(() => {
        const on = toggle.getAttribute("aria-checked") === "true" || toggle.dataset.state === "checked" || (toggle instanceof HTMLInputElement && toggle.checked);
        if (!on || !toggle.isConnected) return;
        const box = toggle.getBoundingClientRect();
        window.dispatchEvent(new CustomEvent("fx:burst", { detail: { x: box.left + box.width * 0.72, y: box.top + box.height / 2, size: "switch" } }));
        toggle.classList.remove("fx-switch-flash");
        void toggle.offsetWidth;
        toggle.classList.add("fx-switch-flash");
        window.setTimeout(() => toggle.classList.remove("fx-switch-flash"), 650);
      }));
    };

    document.addEventListener("pointermove", handleMove, { passive: true });
    document.addEventListener("pointerout", handleLeave, { passive: true });
    document.addEventListener("pointerdown", handleDown, { passive: true });
    document.addEventListener("click", handleClick, { capture: true, passive: true });
    window.addEventListener("scroll", handleScroll, { capture: true, passive: true });
    window.addEventListener("resize", handleScroll, { passive: true });
    return () => {
      document.removeEventListener("pointermove", handleMove);
      document.removeEventListener("pointerout", handleLeave);
      document.removeEventListener("pointerdown", handleDown);
      document.removeEventListener("click", handleClick, { capture: true });
      window.removeEventListener("scroll", handleScroll, { capture: true });
      window.removeEventListener("resize", handleScroll);
      if (frame) cancelAnimationFrame(frame);
      document.querySelectorAll(".fx-ripple").forEach((item) => item.remove());
    };
  }, []);

  return (
    <>
      <div ref={cardLayer} className="fx-card-edge" aria-hidden="true"><span className="fx-glow" /><span className="fx-rim" /></div>
      <div ref={buttonLayer} className="fx-hover" aria-hidden="true">
        <span className="fx-glow" />
        <span className="fx-rim" />
        <span className="fx-shine" />
      </div>
    </>
  );
}
