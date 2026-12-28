/**
 * Pagina de verificare cu poarta 3D: tragi flacăra, torțele se aprind, poarta
 * se deschide și ajungi deasupra regatului. Verificarea e în VerificationPage;
 * aici e doar cum arată. Dacă desenul nu pornește, `onFail` lasă pagina simplă.
 */
import "./gate.css";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { useMap } from "../../../hooks/public/use-map";
import { DEFAULT_VERIFICATION_PAGE } from "../../../lib/verification-page-texts";
import type { Verification } from "../VerificationPage";
import { useWelcomeRune } from "../VerificationWelcome";
import { armorFor, builtFor, dateLook } from "../map/growth";
import type { KingdomWorld } from "../map/world";
import { startFlame } from "./flame";
import type { GateScene } from "./gate-scene";

const MARKS = Array.from({ length: 8 }, (_, index) => (index + .8) / 9);
/** Textele din panou rămân; doar cele nescrise de server vorbesc despre poartă. */
const own = (text: string, key: "lead" | "ctaLabel" | "sliderLabel", gate: string) => (text === DEFAULT_VERIFICATION_PAGE[key] ? gate : text);

/** Placa video poate desena poarta? Pe cele fără accelerare ar merge sacadat. */
export function canDrawGate(): boolean {
  try {
    const gl = document.createElement("canvas").getContext("webgl2", { failIfMajorPerformanceCaveat: true });
    if (!gl) return false;
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const card = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return !/swiftshader|llvmpipe|softpipe|basic render/i.test(card);
  } catch { return false; }
}

export function GateView({ verification: v, onFail }: { verification: Verification; onFail: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const kingdom = useRef<HTMLDivElement>(null);
  const pins = useRef<HTMLDivElement>(null);
  const flame = useRef<HTMLCanvasElement>(null);
  const slider = useRef<HTMLInputElement>(null);
  const gate = useRef<GateScene | null>(null);
  const world = useRef<KingdomWorld | null>(null);
  const pressed = useRef(false);
  const [dragging, setDragging] = useState(false);
  const [light, setLight] = useState(false);
  const [phase, setPhase] = useState<"ask" | "open" | "hello">("ask");
  const { map } = useMap(60_000);
  const progress = v.sliderValue / 1000;
  const now = useRef({ progress, map, phase, asks: v.view === "ask", onFail });
  now.current = { progress, map, phase, asks: v.view === "ask", onFail };

  useEffect(() => {
    let alive = true;
    void import("./gate-scene").then(({ createGate }) => {
      if (!alive || now.current.phase !== "ask") return;
      gate.current = createGate(host.current!, dateLook(new Date()));
      gate.current.progress(now.current.progress);
      void import("../map/world");
    }).catch(() => { if (alive) now.current.onFail(); });
    return () => { alive = false; gate.current?.destroy(); gate.current = null; world.current?.destroy(); world.current = null; };
  }, []);
  useEffect(() => { gate.current?.progress(progress); }, [progress]);
  useEffect(() => { world.current?.update(map?.places ?? []); }, [map]);
  useEffect(() => (v.view === "ask" && flame.current ? startFlame(flame.current, () => now.current.progress, () => now.current.phase === "ask") : undefined), [v.view]);

  // Contul e verificat: poarta se deschide, lumina umple ecranul, apoi se vede regatul.
  const verified = v.view === "success";
  useEffect(() => {
    if (!verified) return;
    let alive = true, arrived = false;
    const timers: number[] = [];
    const later = (work: () => void, ms: number) => timers.push(window.setTimeout(() => { if (alive) work(); }, ms));
    const showKingdom = async () => {
      gate.current?.destroy(); gate.current = null;
      try {
        const { createWorld } = await import("../map/world");
        if (!alive) return;
        const known = now.current.map;
        world.current = createWorld(kingdom.current!, pins.current!, { onChoose: () => undefined, onFollow: () => undefined }, { ...dateLook(new Date()), built: builtFor(known?.members ?? 0), armor: armorFor(known?.boosts ?? 0), hello: true });
        world.current.update(known?.places ?? []);
        later(() => world.current?.celebrate(), 1_600);
      } catch { /* Fără insulă rămâne cerul; mesajul apare oricum. */ }
      if (!alive) return;
      setPhase("hello");
      later(() => setLight(false), 250);
    };
    const arrive = () => { if (arrived || !alive) return; arrived = true; setLight(true); later(() => void showKingdom(), 700); };
    setPhase("open");
    if (gate.current) { gate.current.open(arrive); later(arrive, 7_000); } else arrive();
    return () => { alive = false; timers.forEach((timer) => window.clearTimeout(timer)); };
  }, [verified]);

  useEffect(() => {
    const release = (event: PointerEvent) => {
      if (pressed.current && event.type === "pointerup" && slider.current && event.clientX >= slider.current.getBoundingClientRect().right - 40) v.setSliderValue(1000);
      pressed.current = false;
      setDragging(false);
    };
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    return () => { window.removeEventListener("pointerup", release); window.removeEventListener("pointercancel", release); };
  }, [v.setSliderValue]);

  const lit = Math.min(8, Math.floor(progress * 9 + .2));
  const hint = progress === 0 ? own(v.texts.sliderLabel, "sliderLabel", "Trage flacăra spre dreapta") : v.sliderCompleted ? "Poarta te așteaptă" : `${lit} din 8 torțe aprinse`;
  const hello = phase === "hello";
  return (
    <div className={`gt${v.textsReady ? "" : " is-waiting"}`} data-testid="verification-gate">
      <div className="gt-scene" ref={kingdom} hidden={!hello}><div ref={pins} hidden /></div>
      <div className="gt-scene" ref={host} hidden={hello} />
      <div className={`gt-light${light ? " is-on" : ""}`} aria-hidden="true" />
      <p className="gt-brand">Oracolul Cenușii</p>
      <div className={`gt-shade${hello ? " is-hello" : phase === "open" ? " is-off" : ""}`} aria-hidden="true" />
      <main>
        {verified ? (
          <section className={`gt-panel${hello ? "" : " is-gone"}`} data-testid="status-verification-success" role="status">
            {hello ? <Hello v={v} onPick={() => world.current?.celebrate()} /> : null}
          </section>
        ) : (
          <section className="gt-panel">
            <h1>{v.texts.title}</h1>
            {v.view === "ask" ? (
              <>
                <p>{own(v.texts.lead, "lead", "Du flacăra până la capăt. Runele se aprind și poarta se deschide.")}</p>
                <div className={`gt-fuse${dragging ? " is-drag" : ""}`} style={{ "--p": progress } as CSSProperties}>
                  <span className="gt-rail" /><span className="gt-burn" />
                  {MARKS.map((at) => <i key={at} className={`gt-mark${progress >= at ? " is-lit" : ""}`} style={{ left: `calc(32px + (100% - 64px) * ${at})` }} />)}
                  <span className="gt-knob" /><canvas ref={flame} aria-hidden="true" />
                  <input
                    ref={slider} type="range" min={0} max={1000} step={1} value={v.sliderValue}
                    onChange={(event) => v.setSliderValue(Number(event.currentTarget.value))}
                    onPointerDown={() => { pressed.current = true; setDragging(true); }}
                    aria-label="Trage flacăra până la capăt pentru a finaliza verificarea" aria-describedby="gate-hint"
                    aria-valuetext={v.sliderCompleted ? "Traseu complet" : `${Math.round(progress * 100)} din 100`} data-testid="slider-verification-completion"
                  />
                </div>
                <p className="gt-hint" id="gate-hint" aria-live="polite">{hint}</p>
                {v.completionError ? <p className="gt-error" role="alert" data-testid="status-verification-completion-error">{v.completionError}</p> : null}
                <div className="gt-end">
                  <p className={v.sliderCompleted ? "is-off" : ""}>Biletul nu dezvăluie identitatea ta pe această pagină. Verificarea este confirmată de serverul Discord.</p>
                  <button type="button" className="gt-cta" disabled={!v.sliderCompleted || v.busy} data-ready={v.sliderCompleted} aria-busy={v.busy} onClick={v.complete} data-testid="button-complete-verification">
                    {v.busy ? "Se confirmă…" : own(v.texts.ctaLabel, "ctaLabel", "Deschide poarta")}
                  </button>
                </div>
              </>
            ) : v.view === "loading" ? (
              <p role="status" data-testid="status-verification-status-loading">Se verifică starea contului în Discord…</p>
            ) : v.view === "missing" ? (
              <p role="status" data-testid="status-verification-ticket-missing">Deschide butonul personal de verificare primit în Discord. Biletul este unic și nu poate fi înlocuit cu autentificarea pe site.</p>
            ) : (
              <>
                <p className="gt-error" role="alert" data-testid={v.view === "status-error" ? "status-verification-status-error" : "status-verification-error"}>{v.errorText}</p>
                {v.view === "status-error" ? <button type="button" className="gt-quiet" onClick={v.retry} data-testid="button-retry-verification-status">Încearcă din nou</button> : null}
              </>
            )}
          </section>
        )}
      </main>
    </div>
  );
}

function Hello({ v, onPick }: { v: Verification; onPick: () => void }) {
  const rune = useWelcomeRune(v.guildId);
  const { picked, remembered, flipped } = rune;
  const cards = remembered && flipped === null ? [remembered] : rune.cards;
  return (
    <div className="gt-hello" data-testid="verification-welcome">
      <h1>{v.texts.welcomeLabel}</h1>
      <p><strong>{v.successHeading}</strong> {v.texts.successText}</p>
      {v.texts.runesEnabled ? (
        <>
          {picked ? (
            <div className="gt-rune" data-testid="text-rune"><strong>„{picked.title}”</strong><p>{picked.prophecy}</p></div>
          ) : (
            <div className="gt-rune"><strong>{v.texts.runesTitle}</strong><p>{v.texts.runesText}</p></div>
          )}
          <div className="gt-cards" role="group" aria-label="Cărți cu rune">
            {cards.map((card, index) => {
              const open = flipped === index || remembered === card;
              return (
                <button key={card.id} type="button" className={open ? "is-open" : picked ? "is-rest" : ""} disabled={Boolean(picked)} onClick={() => { rune.pick(index); onPick(); }} aria-label={open ? `${card.name}: ${card.title}` : `Cartea ${index + 1}`} data-testid={`button-rune-${index}`}>
                  <span className="gt-back"><svg viewBox="0 0 44 56" aria-hidden="true"><path d="M22 3 41 28 22 53 3 28ZM22 14 32 28 22 42 12 28Z" /><circle cx="22" cy="28" r="3.5" /></svg></span>
                  <span className="gt-front" aria-hidden="true"><b>{card.glyph}</b><i>{card.name}</i></span>
                </button>
              );
            })}
          </div>
        </>
      ) : null}
      {rune.serverUrl ? <a className="gt-cta" data-ready="true" href={rune.serverUrl} target="_blank" rel="noreferrer" data-testid="link-open-discord">Intră pe server</a> : null}
      {v.texts.runesEnabled && picked ? <button type="button" className="gt-quiet" onClick={() => void rune.copy()} data-testid="button-copy-rune">{rune.copied ? "Copiat! Lipește-l pe chat" : "Copiază runa, ca să te lauzi pe chat"}</button> : null}
    </div>
  );
}
