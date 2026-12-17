/* Cronica – nivel 3: intro cu poarta, lume 3D pe straturi, foc/scântei/cenușă, carduri 3D cu verso. Fără dependențe. */
(() => {
  const root = document.documentElement;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) { root.classList.add("ready"); return; }
  const fine = matchMedia("(hover:hover) and (pointer:fine)").matches;
  const small = innerWidth < 760;
  const el = (tag, cls, html) => { const n = document.createElement(tag); if (cls) n.className = cls; if (html) n.innerHTML = html; return n; };

  /* ---------- 1. INTRO: poarta castelului se deschide ---------- */
  const home = !location.hash || location.hash === "#" || location.hash === "#directory";
  let seen = false; try { seen = sessionStorage.getItem("cronica_intro") === "1"; } catch { /* fără stocare: arată intro */ }
  if (home && !seen) {
    try { sessionStorage.setItem("cronica_intro", "1"); } catch { /* ok */ }
    const intro = el("div", "intro", `
      <video class="intro-vid" poster="regat/intro-poster.jpg" muted playsinline preload="auto"><source src="regat/intro.mp4" type="video/mp4"><source src="regat/intro.webm" type="video/webm"></video>
      <div class="intro-flood"></div>
      <button type="button" class="intro-skip">Sari peste</button>`);
    const vid = intro.querySelector("video");
    intro.setAttribute("aria-hidden", "true");
    document.body.append(intro); root.classList.add("introing");
    let done = false;
    const finish = () => { if (done) return; done = true; intro.classList.add("out"); root.classList.remove("introing"); root.classList.add("ready"); setTimeout(() => intro.remove(), 900); };
    intro.addEventListener("click", finish);
    addEventListener("keydown", finish, { once: true });
    // Dacă videoclipul nu pornește (autoplay blocat, rețea lentă), nu blocăm site-ul.
    const giveUp = setTimeout(finish, 3500);
    vid.addEventListener("playing", () => { clearTimeout(giveUp); intro.classList.add("go"); setTimeout(finish, 9000); }, { once: true });
    vid.addEventListener("timeupdate", () => { if (vid.duration && vid.currentTime > vid.duration - 1.1) intro.classList.add("flare"); });
    vid.addEventListener("ended", finish);
    vid.querySelector("source:last-child").addEventListener("error", finish);
    vid.play().catch(finish);
  } else root.classList.add("ready");

  /* ---------- 2. LUMEA 3D: castel pe straturi care reacționează la scroll și la mouse ---------- */
  const world = el("div", "world", `<div class="w-sky"></div><div class="w-fog f1"></div><div class="w-fog f2"></div><div class="w-shade"></div>`);
  world.setAttribute("aria-hidden", "true"); document.body.prepend(world);
  const heat = el("div", "heat"); heat.setAttribute("aria-hidden", "true"); document.body.append(heat);

  let sy = 0, vel = 0, lastY = scrollY, tick = 0;
  const setScroll = () => {
    tick = 0;
    const max = Math.max(1, root.scrollHeight - innerHeight);
    sy = scrollY; vel = sy - lastY; lastY = sy;
    root.style.setProperty("--sy", sy.toFixed(0));
    root.style.setProperty("--sp", Math.min(1, sy / Math.min(max, 2400)).toFixed(3));
  };
  addEventListener("scroll", () => { if (!tick) tick = requestAnimationFrame(setScroll); }, { passive: true }); setScroll();
  if (fine) addEventListener("pointermove", (e) => {
    root.style.setProperty("--mx0", ((e.clientX / innerWidth - .5) * 2).toFixed(3));
    root.style.setProperty("--my0", ((e.clientY / innerHeight - .5) * 2).toFixed(3));
  }, { passive: true });

  /* ---------- 3. FOC: scântei cu dâre, cenușă, explozie la click, viteză după scroll ---------- */
  const cv = el("canvas", "embers"); cv.setAttribute("aria-hidden", "true"); document.body.prepend(cv);
  const cx = cv.getContext("2d"); let W = 0, H = 0;
  const fit = () => { const d = Math.min(devicePixelRatio || 1, 2); W = innerWidth; H = innerHeight; cv.width = W * d; cv.height = H * d; cx.setTransform(d, 0, 0, d, 0, 0); };
  fit(); addEventListener("resize", fit);
  const rnd = (a, b) => a + Math.random() * (b - a);
  const ember = (init) => ({ k: "e", x: rnd(0, W), y: init ? rnd(0, H) : H + 10, px: 0, py: 0, r: rnd(1, 3.4), vy: rnd(.5, 1.9), ph: rnd(0, 6.28), a: rnd(.6, 1), h: Math.random() < .3 ? 44 : rnd(18, 30) });
  const ash = (init) => ({ k: "a", x: rnd(0, W), y: init ? rnd(0, H) : -10, r: rnd(.8, 2.2), vy: rnd(.25, .7), ph: rnd(0, 6.28), a: rnd(.18, .4), rot: rnd(0, 6.28) });
  const NE = small ? 30 : 70, NA = small ? 14 : 36;
  const ps = [...Array.from({ length: NE }, () => ember(true)), ...Array.from({ length: NA }, () => ash(true))];
  const bursts = [];
  addEventListener("pointerdown", (e) => {
    if (e.target.closest?.("input,textarea,select")) return;
    for (let i = 0; i < 26; i++) { const an = rnd(0, 6.283), sp = rnd(1.5, 6); bursts.push({ x: e.clientX, y: e.clientY, vx: Math.cos(an) * sp, vy: Math.sin(an) * sp - 1.2, life: 1, r: rnd(1, 2.6), h: rnd(18, 46) }); }
  });
  let last = 0;
  const frame = (t) => {
    requestAnimationFrame(frame);
    if (document.hidden || t - last < 16) return; last = t;
    cx.clearRect(0, 0, W, H); cx.globalCompositeOperation = "lighter";
    const boost = 1 + Math.min(6, Math.abs(vel) * .12), wind = Math.sin(t / 2600) * .35 + (Number(root.style.getPropertyValue("--mx0")) || 0) * .5;
    for (const p of ps) {
      if (p.k === "e") {
        p.px = p.x; p.py = p.y; p.y -= p.vy * boost; p.x += Math.sin(t / 900 + p.ph) * .5 + wind;
        if (p.y < -30 || p.x < -30 || p.x > W + 30) { Object.assign(p, ember(false)); p.px = p.x; p.py = p.y; }
        const fade = Math.min(1, p.y / (H * .4)) * (.7 + .3 * Math.sin(t / 120 + p.ph));
        cx.strokeStyle = `hsla(${p.h},100%,62%,${p.a * fade * .55})`; cx.lineWidth = p.r * .7; cx.lineCap = "round";
        cx.beginPath(); cx.moveTo(p.px - wind * 2, p.py + Math.min(6, p.vy * boost * 1.5)); cx.lineTo(p.x, p.y); cx.stroke();
        const g = cx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 7);
        g.addColorStop(0, `hsla(${p.h},100%,70%,${p.a * fade})`); g.addColorStop(.35, `hsla(${p.h},100%,55%,${p.a * fade * .35})`); g.addColorStop(1, `hsla(${p.h},100%,50%,0)`);
        cx.fillStyle = g; cx.beginPath(); cx.arc(p.x, p.y, p.r * 7, 0, 6.283); cx.fill();
      } else {
        p.y += p.vy + Math.max(0, vel) * .05; p.x += Math.sin(t / 1800 + p.ph) * .6 + wind * .6; p.rot += .01;
        if (p.y > H + 10) Object.assign(p, ash(false));
        cx.save(); cx.globalCompositeOperation = "source-over"; cx.translate(p.x, p.y); cx.rotate(p.rot);
        cx.fillStyle = `rgba(190,185,175,${p.a})`; cx.fillRect(-p.r, -p.r * .5, p.r * 2.2, p.r); cx.restore();
      }
    }
    for (let i = bursts.length - 1; i >= 0; i--) {
      const b = bursts[i]; b.x += b.vx; b.y += b.vy; b.vy += .12; b.vx *= .985; b.life -= .022;
      if (b.life <= 0) { bursts.splice(i, 1); continue; }
      cx.fillStyle = `hsla(${b.h},100%,${55 + b.life * 20}%,${b.life})`; cx.beginPath(); cx.arc(b.x, b.y, b.r * (.4 + b.life), 0, 6.283); cx.fill();
    }
    cx.globalCompositeOperation = "source-over";
  };
  requestAnimationFrame(frame);

  /* ---------- 4. CARDURI 3D: tilt cu adâncime, strălucire, verso cu detalii ---------- */
  const TILT = ".card,.mini,.royal,.pin,.r-cards li";
  if (fine) {
    let active = null;
    addEventListener("pointermove", (e) => {
      const c = e.target.closest?.(TILT);
      if (active && active !== c) release(active);
      if (!c || c.dataset.flipping) { active = null; return; }
      active = c;
      const r = c.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      const big = c.matches(".royal,.pin"), k = big ? 3 : c.matches(".mini") ? 8 : 11;
      c.style.setProperty("--rx", ((x - .5) * 2).toFixed(3)); c.style.setProperty("--ry", ((y - .5) * 2).toFixed(3));
      c.style.setProperty("--gx", `${(x * 100).toFixed(1)}%`); c.style.setProperty("--gy", `${(y * 100).toFixed(1)}%`);
      c.style.transform = `perspective(900px) translateY(${big ? 0 : -6}px) rotateX(${((.5 - y) * k).toFixed(2)}deg) rotateY(${((x - .5) * k * 1.3).toFixed(2)}deg) scale(${big ? 1.01 : 1.025})`;
      c.classList.add("tilting");
    }, { passive: true });
    const release = (c) => { c.style.transform = ""; c.style.setProperty("--rx", "0"); c.style.setProperty("--ry", "0"); c.classList.remove("tilting"); };
    document.addEventListener("pointerleave", () => active && release(active));
  }

  // Verso: buton de răsucire pe fiecare card de server
  const back = (card) => {
    const b = el("div", "cback");
    const title = card.querySelector("h2")?.textContent || "";
    b.append(el("h3", "", ""), el("p", "cb-text", ""));
    b.firstChild.textContent = title;
    b.querySelector("p").textContent = card.querySelector(".ex")?.textContent || "";
    const meta = card.querySelector(".meta")?.cloneNode(true); if (meta) b.append(meta);
    const tags = card.querySelector(".tags")?.cloneNode(true); if (tags) b.append(tags);
    const foot = card.querySelector(".cfoot")?.cloneNode(true); if (foot) b.append(foot);
    return b;
  };
  const flip = async (card, btn) => {
    if (card.dataset.flipping) return; card.dataset.flipping = "1";
    card.style.transform = ""; card.classList.remove("tilting");
    const h = card.offsetHeight; card.style.minHeight = `${h}px`;
    const P = "perspective(1000px) ";
    await card.animate([{ transform: P + "rotateY(0)" }, { transform: P + "rotateY(90deg)" }], { duration: 240, easing: "cubic-bezier(.5,0,.9,.5)" }).finished;
    if (!card.querySelector(".cback")) card.append(back(card));
    const on = card.classList.toggle("flipped");
    btn.setAttribute("aria-label", on ? "Întoarce cardul" : "Vezi detalii"); btn.setAttribute("aria-pressed", String(on));
    await card.animate([{ transform: P + "rotateY(-90deg)" }, { transform: P + "rotateY(8deg)", offset: .7 }, { transform: P + "rotateY(0)" }], { duration: 520, easing: "cubic-bezier(.2,.8,.3,1)" }).finished;
    delete card.dataset.flipping;
  };
  const armFlip = (root2) => {
    const cards = root2.matches?.(".card") ? [root2] : [...(root2.querySelectorAll?.(".card") || [])];
    for (const c of cards) {
      if (c.dataset.flipArmed || !c.querySelector(".cbody")) continue; c.dataset.flipArmed = "1";
      const btn = el("button", "flipbtn", `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M4 12a8 8 0 0 1 13.7-5.6L20 8m0-4v4h-4M20 12a8 8 0 0 1-13.7 5.6L4 16m0 4v-4h4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`);
      btn.type = "button"; btn.setAttribute("aria-label", "Vezi detalii"); btn.setAttribute("aria-pressed", "false");
      btn.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); flip(c, btn); });
      c.append(btn);
    }
  };
  armFlip(document.body);
  new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) armFlip(n); }).observe(document.body, { childList: true, subtree: true });

  /* ---------- 5. Pagina Regat: videoclipul rulează o dată, când hero-ul e vizibil, și rămâne pe ultimul cadru ---------- */
  const rv = document.getElementById("r-video");
  if (rv) {
    let played = false;
    new IntersectionObserver((es) => {
      for (const e of es) if (e.isIntersecting && !played && !root.classList.contains("introing")) { played = true; rv.preload = "auto"; rv.play().catch(() => { /* rămâne poster-ul */ }); }
    }, { threshold: 0.35 }).observe(rv);
  }
})();
