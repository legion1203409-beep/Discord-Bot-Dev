import { useCallback, useEffect, useRef, useState } from "react";
import "./ambient-sound.css";

/**
 * Muzică ambientală generată în browser (WebAudio): fără fișiere, fără drepturi de autor.
 * Pornește doar când vizitatorul apasă butonul (browserele blochează sunetul automat).
 */
const STORAGE_KEY = "regat-ambient-on";
const MASTER_VOLUME = 0.16;
// Mi minor pentatonic, grav: acord lung + clopoței rari.
const DRONE = [82.41, 123.47, 164.81];
const BELLS = [329.63, 392, 493.88, 587.33, 659.25, 783.99];

type Engine = { ctx: AudioContext; master: GainNode; stop: () => void };

function readPref(): boolean {
  try { return window.localStorage.getItem(STORAGE_KEY) === "1"; } catch { return false; }
}
function writePref(on: boolean) {
  try { window.localStorage.setItem(STORAGE_KEY, on ? "1" : "0"); } catch { /* fără stocare: ok */ }
}

function reverbImpulse(ctx: AudioContext): AudioBuffer {
  const seconds = 3.2;
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let channel = 0; channel < 2; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < length; i += 1) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 2.4);
  }
  return buffer;
}

function startEngine(): Engine | null {
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  const ctx = new Ctor();
  const master = ctx.createGain();
  master.gain.value = 0;
  master.gain.linearRampToValueAtTime(MASTER_VOLUME, ctx.currentTime + 3);
  master.connect(ctx.destination);

  const reverb = ctx.createConvolver();
  reverb.buffer = reverbImpulse(ctx);
  const wet = ctx.createGain();
  wet.gain.value = 0.55;
  reverb.connect(wet).connect(master);

  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 520;
  filter.Q.value = 0.7;
  filter.connect(master);
  filter.connect(reverb);

  // Respirație lentă a filtrului.
  const lfo = ctx.createOscillator();
  const lfoGain = ctx.createGain();
  lfo.frequency.value = 0.05;
  lfoGain.gain.value = 180;
  lfo.connect(lfoGain).connect(filter.frequency);
  lfo.start();

  const oscillators: OscillatorNode[] = [lfo];
  DRONE.forEach((freq, index) => {
    [-6, 6].forEach((detune) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = index === 0 ? "sawtooth" : "triangle";
      osc.frequency.value = freq;
      osc.detune.value = detune;
      gain.gain.value = index === 0 ? 0.16 : 0.1;
      osc.connect(gain).connect(filter);
      osc.start();
      oscillators.push(osc);
    });
  });

  let bellTimer = 0;
  const ring = () => {
    if (ctx.state === "running") {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const now = ctx.currentTime;
      osc.type = "sine";
      osc.frequency.value = BELLS[Math.floor(Math.random() * BELLS.length)]!;
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(0.22, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 5);
      osc.connect(gain);
      gain.connect(reverb);
      gain.connect(master);
      osc.start(now);
      osc.stop(now + 5.2);
    }
    bellTimer = window.setTimeout(ring, 4500 + Math.random() * 7000);
  };
  bellTimer = window.setTimeout(ring, 3500);

  return {
    ctx,
    master,
    stop: () => {
      window.clearTimeout(bellTimer);
      const now = ctx.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setValueAtTime(master.gain.value, now);
      master.gain.linearRampToValueAtTime(0, now + 0.8);
      window.setTimeout(() => {
        oscillators.forEach((osc) => { try { osc.stop(); } catch { /* deja oprit */ } });
        void ctx.close().catch(() => undefined);
      }, 900);
    },
  };
}

export function AmbientSound() {
  const engine = useRef<Engine | null>(null);
  const [on, setOn] = useState(false);

  const turnOn = useCallback(() => {
    if (engine.current) return;
    engine.current = startEngine();
    if (engine.current) { setOn(true); writePref(true); }
  }, []);
  const turnOff = useCallback(() => {
    engine.current?.stop();
    engine.current = null;
    setOn(false);
    writePref(false);
  }, []);

  // Dacă vizitatorul a ales sunet data trecută, pornește la prima atingere (regula browserelor).
  useEffect(() => {
    if (!readPref()) return;
    const resume = () => { turnOn(); };
    window.addEventListener("pointerdown", resume, { once: true });
    window.addEventListener("keydown", resume, { once: true });
    return () => {
      window.removeEventListener("pointerdown", resume);
      window.removeEventListener("keydown", resume);
    };
  }, [turnOn]);

  // Tăcere cât timp fila e ascunsă.
  useEffect(() => {
    const onVisibility = () => {
      const ctx = engine.current?.ctx;
      if (!ctx) return;
      if (document.hidden) void ctx.suspend().catch(() => undefined);
      else void ctx.resume().catch(() => undefined);
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  useEffect(() => () => { engine.current?.stop(); engine.current = null; }, []);

  return (
    <button
      type="button"
      className={`ambient-sound${on ? " is-on" : ""}`}
      onClick={on ? turnOff : turnOn}
      aria-pressed={on}
      aria-label={on ? "Oprește muzica de fundal" : "Pornește muzica de fundal"}
      title={on ? "Oprește muzica" : "Pornește muzica"}
      data-testid="button-ambient-sound"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M4 9v6h4l5 4V5L8 9H4z" />
        {on ? <path className="ambient-sound__wave" d="M16 8.5a5 5 0 0 1 0 7M18.6 6a8.5 8.5 0 0 1 0 12" /> : <path d="M16.5 9.5l5 5m0-5l-5 5" />}
      </svg>
    </button>
  );
}
