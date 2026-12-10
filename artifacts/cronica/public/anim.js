/* Cronica – mișcare: reveal la scroll, spotlight, tilt, count-up, parallax, ripple. Fără dependențe. */
(() => {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce) return;
  document.documentElement.classList.add("js-anim");
  const fine = matchMedia("(hover:hover) and (pointer:fine)").matches;

  // Bară de progres la scroll
  const bar = document.createElement("div"); bar.className = "scrollbar"; document.body.prepend(bar);

  // Reveal la scroll (și pentru elemente adăugate ulterior)
  const SEL = ".card,.mini,.r-cards li,.r-links a,.r-event,.r-stats>div,.pin,.royal,.form,.review,.dhead,.shelf h2,.r-sec h2";
  const io = new IntersectionObserver((es) => {
    for (const e of es) if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
  }, { rootMargin: "0px 0px -6% 0px", threshold: 0.08 });
  const seen = new WeakSet();
  const watch = (root) => {
    const list = root.matches?.(SEL) ? [root] : [];
    list.push(...(root.querySelectorAll?.(SEL) || []));
    let i = 0;
    for (const n of list) {
      if (seen.has(n)) continue; seen.add(n);
      n.classList.add("rv"); n.style.setProperty("--i", String(Math.min(i++, 8)));
      io.observe(n);
    }
  };
  watch(document.body);
  new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) watch(n); })
    .observe(document.body, { childList: true, subtree: true });

  // Count-up pe cifre
  const countUp = (node) => {
    const m = /^(\D*)([\d.,\s]+)(.*)$/.exec(node.textContent.trim());
    if (!m) return;
    const target = parseInt(m[2].replace(/\D/g, ""), 10);
    if (!Number.isFinite(target) || target < 10 || target > 1e7) return;
    const nf = new Intl.NumberFormat("ro-RO"); const t0 = performance.now(), d = 900;
    const tick = (t) => {
      const p = Math.min(1, (t - t0) / d), e = 1 - Math.pow(1 - p, 4);
      node.textContent = m[1] + nf.format(Math.round(target * e)) + m[3];
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };
  const cio = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { cio.unobserve(e.target); countUp(e.target); } }, { threshold: 0.6 });
  const cseen = new WeakSet();
  const scanCounts = () => document.querySelectorAll("#r-stats dd,#r-stats b,.stat b").forEach((n) => { if (!cseen.has(n) && /\d{2}/.test(n.textContent)) { cseen.add(n); cio.observe(n); } });
  new MutationObserver(scanCounts).observe(document.body, { childList: true, subtree: true }); scanCounts();

  // Spotlight + tilt (doar mouse)
  if (fine) {
    document.addEventListener("pointermove", (e) => {
      const c = e.target.closest?.(".card,.mini,.r-cards li,.r-links a");
      if (c) { const r = c.getBoundingClientRect(); c.style.setProperty("--mx", `${e.clientX - r.left}px`); c.style.setProperty("--my", `${e.clientY - r.top}px`); }
      const t = e.target.closest?.(".royal,.pin");
      if (t) {
        const r = t.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
        t.style.transform = `perspective(1100px) rotateX(${(-y * 3).toFixed(2)}deg) rotateY(${(x * 4).toFixed(2)}deg)`;
      }
    }, { passive: true });
    document.addEventListener("pointerout", (e) => { const t = e.target.closest?.(".royal,.pin"); if (t && !t.contains(e.relatedTarget)) t.style.transform = ""; });
  }

  // Ripple pe butoane
  document.addEventListener("pointerdown", (e) => {
    const b = e.target.closest?.(".join,.ghost,.chip"); if (!b) return;
    const r = b.getBoundingClientRect(), s = Math.max(r.width, r.height) * 2;
    const rp = document.createElement("span"); rp.className = "ripple";
    rp.style.cssText = `width:${s}px;height:${s}px;left:${e.clientX - r.left - s / 2}px;top:${e.clientY - r.top - s / 2}px`;
    if (getComputedStyle(b).position === "static") b.style.position = "relative";
    b.style.overflow = "hidden"; b.append(rp); rp.addEventListener("animationend", () => rp.remove());
  });

  // Scroll: progres + parallax hero
  let raf = 0;
  const onScroll = () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const h = document.documentElement, max = h.scrollHeight - innerHeight;
      bar.style.transform = `scaleX(${max > 0 ? Math.min(1, scrollY / max) : 0})`;
      document.documentElement.style.setProperty("--py", `${Math.min(scrollY, 700) * 0.18}px`);
    });
  };
  addEventListener("scroll", onScroll, { passive: true }); onScroll();

  /* ===== Nivel 2: scântei pe tot site-ul, titlu litera cu litera, butoane magnetice, lumină la cursor ===== */
  // Scântei (canvas fix, în spatele conținutului)
  const cv = document.createElement("canvas"); cv.className = "embers"; cv.setAttribute("aria-hidden", "true"); document.body.prepend(cv);
  const cx = cv.getContext("2d"); let W = 0, H = 0, dpr = 1;
  const size = () => { dpr = Math.min(devicePixelRatio || 1, 2); W = innerWidth; H = innerHeight; cv.width = W * dpr; cv.height = H * dpr; cx.setTransform(dpr, 0, 0, dpr, 0, 0); };
  size(); addEventListener("resize", size);
  const N = innerWidth < 700 ? 28 : 60;
  const mk = (init) => ({ x: Math.random() * W, y: init ? Math.random() * H : H + 20, r: 1 + Math.random() * 2.2, v: .35 + Math.random() * 1.1, s: Math.random() * 6.28, a: .55 + Math.random() * .45, h: Math.random() < .25 ? 42 : 24 });
  const ps = Array.from({ length: N }, () => mk(true));
  let last = 0, mxs = 0;
  const frame = (t) => {
    requestAnimationFrame(frame);
    if (document.hidden || t - last < 30) return; last = t;
    cx.clearRect(0, 0, W, H);
    for (const p of ps) {
      p.y -= p.v; p.x += Math.sin(t / 1400 + p.s) * .4 + mxs * .02;
      if (p.y < -20) Object.assign(p, mk(false));
      const fade = Math.min(1, p.y / (H * .35)), fl = .7 + .3 * Math.sin(t / 180 + p.s);
      const g = cx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 6);
      g.addColorStop(0, `hsla(${p.h},95%,65%,${p.a * fade * fl})`); g.addColorStop(1, `hsla(${p.h},95%,55%,0)`);
      cx.fillStyle = g; cx.beginPath(); cx.arc(p.x, p.y, p.r * 6, 0, 6.283); cx.fill();
    }
  };
  requestAnimationFrame(frame);

  // Titlul din hero: literele intră pe rând
  const h1 = document.querySelector(".hero h1");
  if (h1 && !h1.dataset.split) {
    h1.dataset.split = "1"; const txt = h1.textContent; h1.setAttribute("aria-label", txt); h1.textContent = "";
    [...txt].forEach((ch, i) => { const s = document.createElement("span"); s.className = "ch"; s.setAttribute("aria-hidden", "true"); s.style.setProperty("--c", String(i)); s.textContent = ch === " " ? "\u00a0" : ch; h1.append(s); });
  }

  // Lumină caldă care urmărește cursorul pe toată pagina
  if (fine) {
    const glow = document.createElement("div"); glow.className = "cursor-glow"; document.body.append(glow);
    addEventListener("pointermove", (e) => { glow.style.transform = `translate(${e.clientX}px,${e.clientY}px)`; mxs = (e.clientX / innerWidth - .5) * 20; }, { passive: true });
    // Butoane magnetice
    const mags = () => document.querySelectorAll(".join.big,.hero-act .ghost,.pin .join,.royal .join");
    addEventListener("pointermove", (e) => {
      for (const b of mags()) {
        const r = b.getBoundingClientRect(), dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
        const d = Math.hypot(dx, dy), R = Math.max(r.width, 120);
        b.style.translate = d < R ? `${(dx * .22).toFixed(1)}px ${(dy * .3).toFixed(1)}px` : "";
      }
    }, { passive: true });
  }
})();
