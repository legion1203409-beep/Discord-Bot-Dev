import { useCallback, useEffect, useRef, useState } from "react";
import { finishIntroState, isIntroActive } from "./dragon-intro-state";

const BASE = import.meta.env.BASE_URL;

/** Videoclipul cu dragonul, pe tot ecranul, o singură dată pe sesiune. Click sau orice tastă îl sare. */
export function DragonIntro() {
  const [show, setShow] = useState(isIntroActive);
  const [go, setGo] = useState(false);
  const [flare, setFlare] = useState(false);
  const [out, setOut] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const closing = useRef(false);

  const finish = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    setOut(true);
    document.documentElement.classList.remove("oc-intro-on");
    finishIntroState();
    window.setTimeout(() => setShow(false), 900);
  }, []);

  useEffect(() => {
    if (!show) return;
    document.documentElement.classList.add("oc-intro-on");
    const v = video.current;
    // Dacă videoclipul nu pornește (autoplay blocat, rețea lentă), nu blocăm site-ul.
    const giveUp = window.setTimeout(finish, 3500);
    let safety = 0;
    const onPlaying = () => {
      window.clearTimeout(giveUp);
      setGo(true);
      safety = window.setTimeout(finish, 9000);
    };
    v?.addEventListener("playing", onPlaying, { once: true });
    const started = v?.play?.();
    if (started && typeof started.catch === "function") started.catch(finish);
    else if (!started) window.setTimeout(finish, 0);
    window.addEventListener("keydown", finish, { once: true });
    return () => {
      window.clearTimeout(giveUp);
      window.clearTimeout(safety);
      window.removeEventListener("keydown", finish);
      document.documentElement.classList.remove("oc-intro-on");
    };
  }, [show, finish]);

  if (!show) return null;
  return (
    <div className={`oc-intro${go ? " go" : ""}${flare ? " flare" : ""}${out ? " out" : ""}`} onClick={finish} aria-hidden="true">
      <video
        ref={video}
        className="oc-intro-vid"
        poster={`${BASE}dragon/poster.jpg`}
        muted
        playsInline
        preload="auto"
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          if (el.duration && el.currentTime > el.duration - 1.1) setFlare(true);
        }}
        onEnded={finish}
        onError={finish}
      >
        <source src={`${BASE}dragon/intro.mp4`} type="video/mp4" />
        <source src={`${BASE}dragon/intro.webm`} type="video/webm" onError={finish} />
      </video>
      <div className="oc-intro-flood" />
      <button type="button" className="oc-intro-skip" onClick={finish}>
        Sari peste
      </button>
    </div>
  );
}
