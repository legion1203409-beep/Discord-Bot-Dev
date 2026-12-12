/**
 * Cardul Daily XP (GIF animat), desenat de `daily-xp/render.py`. Dacă Python
 * nu merge, întoarce null și panoul/răspunsul rămân doar text.
 */
import { spawn } from "node:child_process";
import path from "node:path";
import { logger } from "../lib/logger";

export interface DailyXpCardInput {
  reward: number;
  /** În loc de „+XP”: un nume (pentru /profil și anunțurile de streak). */
  headline?: string;
  /** Mărimea focului animat, 0..1 (crește cu streak-ul). */
  intensity: number;
  /** Zilele la rând: aleg culoarea focului (portocaliu, auriu, albastru, violet, smarald, legendar). */
  days?: number;
  badge: { kind: "ready" | "claimed" | "wait" | "off"; text: string };
  level: number | null;
  progress?: number;
  xp_text?: string;
  subtitle?: string;
  streak: number;
  slots: number;
  streak_text: string;
}

const TIMEOUT_MS = 8_000;
const MAX_BYTES = 2_000_000;
let running = 0;

export async function renderDailyXpCard(input: DailyXpCardInput): Promise<Buffer | null> {
  if (running >= 3) return null; // prea multe deodată: textul e suficient
  running += 1;
  try {
    return await run(Buffer.from(JSON.stringify(input)));
  } catch (err) {
    logger.warn({ err }, "Daily XP card could not be rendered");
    return null;
  } finally {
    running -= 1;
  }
}

function run(input: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn("python3", ["-I", path.join(import.meta.dirname, "daily-xp", "render.py")], { stdio: ["pipe", "pipe", "pipe"] });
    const out: Buffer[] = [];
    let bytes = 0;
    let err = "";
    const timer = setTimeout(() => { child.kill("SIGKILL"); reject(new Error("Daily XP card render timed out")); }, TIMEOUT_MS);
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.stdout.on("data", (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > MAX_BYTES) { child.kill("SIGKILL"); return; }
      out.push(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => { if (err.length < 4_000) err += chunk.toString("utf8"); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0 && bytes <= MAX_BYTES && bytes > 0) resolve(Buffer.concat(out));
      else reject(new Error(`Daily XP card render failed (${code}): ${err.slice(0, 500)}`));
    });
    child.stdin.end(input);
  });
}
