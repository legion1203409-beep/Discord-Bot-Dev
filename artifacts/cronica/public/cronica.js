"use strict";
const PAGE = 12;
const $ = (id) => document.getElementById(id);
let statsLoaded = false;
const state = { search: "", sort: "recent", page: 1, total: 0, items: [], token: 0, cat: "", autoLoads: 0 };

// Categorii ghicite din nume și text (cuvinte cheie). Sunt orientative: serverul nu are încă o categorie salvată.
const CATS = [
  ["gaming", "Gaming", /\b(gaming|gamer|gameri|jocuri|joc|minecraft|roblox|fortnite|valorant|cs2?|counter|lol|league|gta|fivem|rp|roleplay|pubg|fifa|steam|turnee|clan)\b/i],
  ["anime", "Anime", /\b(anime|manga|otaku|weeb|cosplay|k-?pop)\b/i],
  ["muzica", "Muzică", /\b(muzic[ăa]|music|rap|trap|manele|dj|beat|producători|producatori|cântăreți|cantareti|hip-?hop)\b/i],
  ["arta", "Artă", /\b(art[ăa]|artiști|artisti|desen|pixel|design|fotografi\w*|creativ\w*|video|edit\w*)\b/i],
  ["tech", "Tech", /\b(programatori|programare|dev|developer|cod|coding|python|javascript|it|tech|open source|linux|boți|boti|bot)\b/i],
  ["comunitate", "Comunitate", /\b(comunitate|prieteni|chat|vorbim|socializ\w*|hangout|români|romani|romania|românia|voce)\b/i],
];
const catOf = (item) => { const text = `${item.server.name} ${item.excerpt}`; return CATS.find(([, , re]) => re.test(text))?.[0] ?? "altele"; };
const inCat = (item) => !state.cat || catOf(item) === state.cat;

function el(tag, attrs = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = value; else node.setAttribute(key, value === true ? "" : value);
  }
  for (const kid of kids) if (kid != null) node.append(kid);
  return node;
}
// Doar linkuri discord, ca nimic din postare să nu poată duce în altă parte.
const safeDiscord = (url) => { try { const u = new URL(url); return u.protocol === "https:" && /(^|\.)discord(app)?\.(gg|com)$/.test(u.hostname) ? u.href : null; } catch { return null; } };
const safeImage = (url) => { try { const u = new URL(url); return u.protocol === "https:" && /(^|\.)discord(app)?\.(com|net)$/.test(u.hostname) ? u.href : null; } catch { return null; } };

const nf = new Intl.NumberFormat("ro-RO");
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const members = (n) => (n == null ? null : `${nf.format(n)} ${n === 1 ? "membru" : "membri"}`);
function ago(iso) {
  const t = Date.parse(iso); if (!Number.isFinite(t)) return "";
  const d = Math.max(0, Date.now() - t), f = new Intl.RelativeTimeFormat("ro", { numeric: "auto" });
  for (const [u, s] of [["year", 31536e6], ["month", 2592e6], ["week", 6048e5], ["day", 864e5], ["hour", 36e5], ["minute", 6e4]]) if (d >= s) return f.format(-Math.floor(d / s), u);
  return "chiar acum";
}
function hue(text) { let h = 0; for (const c of text) h = (h * 31 + c.codePointAt(0)) % 360; return h; }
function tint(node, name) { const h = hue(name); node.style.setProperty("--h", String(h)); return node; }
function icon(server) {
  const src = server.iconUrl && safeImage(server.iconUrl);
  if (src) return tint(el("span", { class: "ico" }, el("img", { src, alt: `Sigla ${server.name}`, loading: "lazy", referrerpolicy: "no-referrer" })), server.name);
  const letter = [...server.name.trim()].find((c) => /\p{L}|\p{N}/u.test(c)) ?? "?";
  return tint(el("span", { class: "ico fallback", "aria-hidden": "true" }, letter.toLocaleUpperCase("ro-RO")), server.name);
}
function countUp(node, target) {
  if (reduceMotion || target < 20) return;
  const start = performance.now(), dur = 900;
  const step = (now) => { const p = Math.min(1, (now - start) / dur), v = Math.round(target * (1 - Math.pow(1 - p, 3))); node.textContent = members(v); if (p < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}
function metaLine(item) {
  const m = el("div", { class: "meta" });
  const mem = members(item.server.memberCount);
  if (mem) { const s = el("span", {}, mem); countUp(s, item.server.memberCount); m.append(s); }
  if (item.server.onlineCount != null) m.append(el("span", { class: "live" }, `${nf.format(item.server.onlineCount)} online`));
  m.append(el("span", {}, `postat ${ago(item.postedAt)}`));
  return m;
}
function joinButton(item, cls = "join") {
  const href = item.inviteUrl && safeDiscord(item.inviteUrl);
  return href ? el("a", { class: cls, href, target: "_blank", rel: "noopener noreferrer" }, "Intră pe server") : el("a", { class: cls, "aria-disabled": "true" }, "Invitație indisponibilă");
}

const API = ((window.CRONICA && window.CRONICA.api) || "").replace(/\/+$/, "");
async function api(path) {
  const res = await fetch(API + path, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(res.status === 404 ? "404" : "Lista nu este disponibilă momentan.");
  return res.json();
}

async function load(append) {
  const token = ++state.token, status = $("status");
  status.className = ""; status.textContent = "Se încarcă…";
  const q = new URLSearchParams({ sort: state.sort, page: String(state.page), pageSize: String(state.cat ? 50 : PAGE) });
  if (state.search) q.set("q", state.search);
  try {
    const data = await api(`/api/promo/listings?${q}`);
    if (token !== state.token) return;
    state.total = data.total; state.items = append ? state.items.concat(data.items) : data.items;
    render(data.enabled);
    if (state.cat && state.items.filter(inCat).length < 6 && state.items.length < state.total && state.autoLoads < 6) { state.autoLoads += 1; state.page += 1; load(true); }
  } catch (error) {
    if (token !== state.token) return;
    status.className = "err"; status.textContent = error.message || "Lista nu este disponibilă momentan."; $("more").hidden = true;
  }
}
function renderChips() {
  const box = $("chips"); box.replaceChildren();
  const present = new Set(state.items.map(catOf));
  const all = [["", "Toate"], ...CATS.map(([id, label]) => [id, label]).filter(([id]) => present.has(id) || id === state.cat), ...(present.has("altele") ? [["altele", "Altele"]] : [])];
  if (all.length <= 2 && !state.cat) return;
  for (const [id, label] of all) {
    const b = el("button", { type: "button", class: "chip", "aria-pressed": String(state.cat === id) }, label);
    b.addEventListener("click", () => { state.cat = id; state.page = 1; state.autoLoads = 0; load(false); });
    box.append(b);
  }
}
function renderFresh() {
  const box = $("fresh"), row = $("fresh-row"); row.replaceChildren();
  const day = state.items.filter((i) => Date.now() - Date.parse(i.postedAt) < 864e5).slice(0, 8);
  box.hidden = !day.length || !!state.search || !!state.cat || state.sort !== "recent";
  for (const item of day) row.append(el("li", {}, el("a", { class: "mini", href: `#/${item.id}` }, icon(item.server), el("span", {}, el("b", {}, item.server.name), el("small", {}, `postat ${ago(item.postedAt)}`)))));
}
function render(enabled) {
  const rows = $("rows"); rows.replaceChildren();
  renderChips(); renderFresh();
  const shown = state.items.filter(inCat);
  $("status").textContent = ""; $("status").className = "";
  $("count").textContent = state.total ? `${nf.format(state.total)} ${state.total === 1 ? "server" : "servere"}` : "";
  if (!shown.length) {
    const msg = !enabled ? "Lista e oprită momentan. Revino curând." : state.cat || state.search ? "Niciun server nu se potrivește." : "Încă nu e niciun server aici. Primul apare imediat ce este postat.";
    rows.append(el("li", { class: "empty" }, msg));
  }
  for (const item of shown) {
    const cover = item.images.map(safeImage).find(Boolean);
    const top = tint(el("a", { class: "cover", href: `#/${item.id}`, tabindex: "-1", "aria-hidden": "true" }, cover ? el("img", { src: cover, alt: "", loading: "lazy", referrerpolicy: "no-referrer" }) : null), item.server.name);
    rows.append(el("li", { class: "card" }, top, icon(item.server),
      el("div", { class: "cbody" }, el("h2", {}, el("a", { href: `#/${item.id}` }, item.server.name)), metaLine(item), el("p", { class: "ex" }, item.excerpt)),
      el("div", { class: "cfoot" }, joinButton(item), el("a", { class: "ghost sm", href: `#/${item.id}` }, "Detalii"))));
  }
  $("more").hidden = state.items.length >= state.total || !!state.cat;
}

async function showDetail(id) {
  $("list-view").hidden = true; const view = $("detail-view"); view.hidden = false;
  view.replaceChildren(el("p", { class: "empty", role: "status" }, "Se încarcă…")); window.scrollTo(0, 0);
  const back = el("a", { class: "back", href: "#/" }, "← Toate serverele");
  try {
    const { listing: item } = await api(`/api/promo/listings/${id}`);
    document.title = `${item.server.name} · Cronica Cenușii`;
    const gal = el("div", { class: "gal" });
    for (const url of item.images) { const src = safeImage(url); if (src) gal.append(el("img", { src, alt: "", loading: "lazy", referrerpolicy: "no-referrer" })); }
    const discord = safeDiscord(item.discordUrl);
    const bannerSrc = item.images.map(safeImage).find(Boolean);
    const banner = tint(el("div", { class: "cover big", "aria-hidden": "true" }, bannerSrc ? el("img", { src: bannerSrc, alt: "", referrerpolicy: "no-referrer" }) : null), item.server.name);
    view.replaceChildren(...[back, banner,
      el("div", { class: "dhead" }, icon(item.server), el("div", {}, el("h1", {}, item.server.name), metaLine(item))),
      el("div", { class: "dact" }, joinButton(item), discord ? el("a", { class: "ghost", href: discord, target: "_blank", rel: "noopener noreferrer" }, "Vezi postarea pe Discord") : null),
      el("p", { class: "desc" }, item.description ?? item.excerpt), gal.children.length ? gal : null].filter(Boolean));
  } catch (error) {
    view.replaceChildren(back, el("p", { class: "empty", role: "alert" }, error.message === "404" ? "Serverul ăsta nu mai e în listă." : "Pagina nu a putut fi încărcată. Încearcă din nou peste puțin timp."));
  }
}
function route() {
  const m = location.hash.match(/^#\/(\d+)$/);
  $("regat-view").hidden = true;
  if (location.hash === "#/regat") {
    $("list-view").hidden = true; $("detail-view").hidden = true; $("regat-view").hidden = false;
    document.title = "Regatul Cenușii: serverul oficial · Cronica Cenușii";
    window.scrollTo(0, 0); loadRegatStats(); return;
  }
  if (m) return void showDetail(m[1]);
  document.title = "Cronica Cenușii: servere de Discord";
  $("detail-view").hidden = true; $("list-view").hidden = false;
}

let timer;
$("search").addEventListener("input", (e) => { clearTimeout(timer); timer = setTimeout(() => { state.search = e.target.value.trim(); state.page = 1; load(false); }, 300); });
for (const b of document.querySelectorAll(".sort button")) b.addEventListener("click", () => {
  state.sort = b.dataset.sort; state.page = 1;
  for (const x of document.querySelectorAll(".sort button")) x.setAttribute("aria-pressed", String(x === b));
  load(false);
});
$("more").addEventListener("click", () => { state.page += 1; load(true); });
addEventListener("hashchange", route);
route(); load(false);

// Scântei care urcă (în cardul oficial și pe bannerul regatului)
function embers(id, count) {
  const fx = document.getElementById(id);
  if (!fx || reduceMotion) return;
  for (let i = 0; i < count; i++) {
    const e = document.createElement("i"); e.className = "ember";
    e.style.setProperty("--x", `${Math.round(Math.random() * 100)}%`);
    e.style.setProperty("--s", `${(2 + Math.random() * 3).toFixed(1)}px`);
    e.style.setProperty("--d", `${(4 + Math.random() * 5).toFixed(1)}s`);
    e.style.setProperty("--w", `${(-Math.random() * 8).toFixed(1)}s`);
    e.style.setProperty("--dx", `${Math.round(Math.random() * 60 - 30)}px`);
    fx.append(e);
  }
}
embers("pin-fx", 18);
embers("r-fx", 34);

// Statistici reale ale regatului: apar doar dacă botul răspunde live
async function loadRegatStats() {
  if (statsLoaded) return;
  try {
    const data = await api("/api/discord/stats");
    if (!data.live) return;
    const box = $("r-stats"); box.replaceChildren();
    for (const [label, value] of [["Membri", data.totalMembers], ["Online acum", data.onlineCount]]) {
      if (typeof value !== "number") continue;
      box.append(el("div", {}, el("dd", {}, nf.format(value)), el("dt", {}, label)));
      const last = box.lastChild.firstChild; countUpNumber(last, value);
    }
    if (box.children.length) { $("r-stats-sec").hidden = false; statsLoaded = true; }
  } catch { /* fără cifre inventate: secțiunea rămâne ascunsă */ }
}
function countUpNumber(node, target) {
  if (reduceMotion || target < 20) return;
  const start = performance.now(), dur = 1400;
  const step = (now) => { const p = Math.min(1, (now - start) / dur); node.textContent = nf.format(Math.round(target * (1 - Math.pow(1 - p, 3)))); if (p < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}
