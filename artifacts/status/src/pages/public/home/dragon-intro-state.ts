/**
 * Introul cu dragonul apare o singură dată pe sesiune. Starea e într-un modul,
 * ca videoclipul din hero să știe când poate porni (după intro).
 */
const KEY = "oc_dragon_intro";

function computeShow(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return false;
  if (typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent)) return false;
  try {
    return window.sessionStorage.getItem(KEY) !== "1";
  } catch {
    return true;
  }
}

let active = computeShow();

export function isIntroActive(): boolean {
  return active;
}

export function markIntroSeen(): void {
  try {
    window.sessionStorage.setItem(KEY, "1");
  } catch {
    /* fără stocare: introul se poate repeta, nu e grav */
  }
}

export function finishIntroState(): void {
  active = false;
  markIntroSeen();
  window.dispatchEvent(new Event("oc-intro-done"));
}
