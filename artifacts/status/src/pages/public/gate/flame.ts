/** Flacăra de pe glisor: limbi de foc și scântei, desenate pe un canvas mai lat decât șina. */
interface Bit { x: number; y: number; vx: number; vy: number; age: number; life: number; size: number; spark: boolean }
const PAD = 50, KNOB = 64, FLOOR = 40;

export function startFlame(canvas: HTMLCanvasElement, progress: () => number, alive: () => boolean): () => void {
  const context = canvas.getContext("2d");
  if (!context) return () => undefined;
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const bits: Bit[] = [];
  let last = 0, before = 0, width = 0, height = 0, due = 0, raf = 0;
  const some = (range: number) => (Math.random() - .5) * range;

  const frame = (now: number) => {
    if (!calm) raf = requestAnimationFrame(frame);
    if (!alive() && !bits.length) return;
    const dt = Math.min(.05, (now - last) / 1000 || .016);
    last = now;
    const done = progress(), x = PAD + KNOB / 2 + (width - PAD * 2 - KNOB) * done, y = height - FLOOR, speed = (x - before) / Math.max(dt, .008);
    before = x;
    due += dt * (62 + done * 60);
    while (due > 1) {
      due--;
      if (!alive()) continue;
      const lift = Math.random();
      bits.push({ x: x + some(26), y: y + 8 + Math.random() * 6, vx: -speed * .05 + some(16), vy: -58 - lift * 62 - done * 34, age: 0, life: .5 + lift * .4, size: 11 + Math.random() * 9 + done * 4, spark: false });
      if (Math.random() < .14 + done * .2) bits.push({ x: x + some(20), y: y - 10, vx: -speed * .12 + some(90), vy: -90 - Math.random() * 90, age: 0, life: .7 + Math.random() * .6, size: 1.7, spark: true });
    }
    context.clearRect(0, 0, width, height);
    context.globalCompositeOperation = "lighter";
    for (let index = bits.length - 1; index >= 0; index--) {
      const bit = bits[index]!;
      bit.age += dt;
      const old = bit.age / bit.life;
      if (old >= 1) { bits.splice(index, 1); continue; }
      bit.x += bit.vx * dt;
      bit.y += bit.vy * dt;
      if (bit.spark) bit.vy += 130 * dt;
      const radius = bit.spark ? bit.size * (1 - old * .5) * 3 : bit.size * (1 - old) ** .7 * 1.25, alpha = (1 - old) * (bit.spark ? 1 : .55);
      const fill = context.createRadialGradient(bit.x, bit.y, 0, bit.x, bit.y, radius);
      fill.addColorStop(0, `rgba(255,${Math.round(238 - old * 120)},${Math.round(170 - old * 150)},${alpha})`);
      fill.addColorStop(.5, `rgba(255,${Math.round(130 - old * 60)},30,${alpha * .55})`);
      fill.addColorStop(1, "rgba(180,30,10,0)");
      context.fillStyle = fill;
      context.beginPath();
      context.arc(bit.x, bit.y, radius, 0, Math.PI * 2);
      context.fill();
    }
  };
  const fit = () => {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    width = canvas.clientWidth; height = canvas.clientHeight;
    canvas.width = width * ratio; canvas.height = height * ratio;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    // Fără animații rămâne o flacără desenată o singură dată.
    if (calm) for (let step = 0; step < 14; step++) frame(step * 40);
  };
  const sizer = new ResizeObserver(fit);
  sizer.observe(canvas);
  fit();
  if (!calm) raf = requestAnimationFrame(frame);
  return () => { cancelAnimationFrame(raf); sizer.disconnect(); };
}
