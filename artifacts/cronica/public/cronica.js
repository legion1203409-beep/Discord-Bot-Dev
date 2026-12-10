"use strict";
const PAGE = 12;
const $ = (id) => document.getElementById(id);
let statsLoaded = false, formReady = false;
const state = { search: "", sort: "recent", page: 1, total: 0, items: [], token: 0, cat: "", autoLoads: 0, more: false };
const catNames = {};

// Categorii ghicite din nume și text (cuvinte cheie). Sunt orientative: serverul nu are încă o categorie salvată.
const CATS = [
  ["gaming", "Gaming", /\b(gaming|gamer|gameri|jocuri|joc|minecraft|roblox|fortnite|valorant|cs2?|counter|lol|league|gta|fivem|rp|roleplay|pubg|fifa|steam|turnee|clan)\b/i],
  ["anime", "Anime", /\b(anime|manga|otaku|weeb|cosplay|k-?pop)\b/i],
  ["muzica", "Muzică", /\b(muzic[ăa]|music|rap|trap|manele|dj|beat|producători|producatori|cântăreți|cantareti|hip-?hop)\b/i],
  ["arta", "Artă", /\b(art[ăa]|artiști|artisti|desen|pixel|design|fotografi\w*|creativ\w*|video|edit\w*)\b/i],
  ["tech", "Tech", /\b(programatori|programare|dev|developer|cod|coding|python|javascript|it|tech|open source|linux|boți|boti|bot)\b/i],
  ["comunitate", "Comunitate", /\b(comunitate|prieteni|chat|vorbim|socializ\w*|hangout|români|romani|romania|românia|voce)\b/i],
];
const catOf = (item) => { if (item.category) return item.category; const text = `${item.server.name} ${item.excerpt}`; return CATS.find(([, , re]) => re.test(text))?.[0] ?? "altele"; };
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
  if (item.rating && item.rating.count) m.append(el("span", { class: "stars-line", title: `${item.rating.average} din 5, ${item.rating.count} evaluări` }, `★ ${String(item.rating.average).replace(".", ",")} (${item.rating.count})`));
  m.append(el("span", {}, `postat ${ago(item.postedAt)}`));
  return m;
}
function tagList(item) {
  if (!item.tags?.length) return null;
  return el("ul", { class: "tags", "aria-label": "Etichete" }, ...item.tags.map((t) => el("li", {}, `#${t}`)));
}
function starRow(value, onPick) {
  const row = el("div", { class: "star-pick", role: "radiogroup", "aria-label": "Evaluare în stele" });
  const btns = [1, 2, 3, 4, 5].map((n) => {
    const b = el("button", { type: "button", class: "star", role: "radio", "aria-label": `${n} ${n === 1 ? "stea" : "stele"}`, "aria-checked": "false" }, "★");
    b.addEventListener("click", () => { onPick(n); paint(n); });
    return b;
  });
  function paint(n) { btns.forEach((b, i) => { b.classList.toggle("on", i < n); b.setAttribute("aria-checked", String(i + 1 === n)); }); }
  row.append(...btns); paint(value || 0);
  return row;
}
function stars(n) { return "★".repeat(n) + "☆".repeat(5 - n); }
function reviewsBox(item) {
  if (item.src !== "dir") return null;
  const num = Number(item.id.slice(1));
  const box = el("section", { class: "reviews", "aria-labelledby": "rv-h" }, el("h2", { id: "rv-h" }, "Evaluări"));
  const body = el("div", {}); box.append(body);
  async function load() {
    let data;
    try { const res = await fetch(`${API}/api/directory/servers/${num}/reviews`, { headers: { accept: "application/json", ...authHeaders() } }); data = await res.json(); if (!res.ok) throw new Error(); }
    catch { body.replaceChildren(el("p", { class: "empty" }, "Evaluările nu s-au putut încărca.")); return; }
    const { summary, items, mine, canReview } = data;
    const top = el("div", { class: "rv-sum" }, summary.count
      ? el("p", {}, el("b", { class: "rv-avg" }, String(summary.average).replace(".", ",")), el("span", { class: "rv-stars", "aria-hidden": "true" }, " " + stars(Math.round(summary.average))), el("small", {}, ` din ${summary.count} ${summary.count === 1 ? "evaluare" : "evaluări"}`))
      : el("p", { class: "empty" }, "Nicio evaluare încă."));
    const parts = [top];
    if (!user.me) parts.push(el("button", { type: "button", class: "ghost" }, "Conectează-te ca să evaluezi"));
    else if (!canReview) parts.push(el("p", { class: "empty" }, "Nu poți evalua propriul server."));
    else {
      let pick = mine ? mine.stars : 0;
      const text = el("textarea", { rows: "3", maxlength: "600", placeholder: "Scrie ce ți-a plăcut (opțional)" }); text.value = mine?.body || "";
      const out = el("p", { class: "form-out", role: "status" });
      const send = el("button", { type: "button", class: "ghost" }, mine ? "Actualizează evaluarea" : "Trimite evaluarea");
      send.addEventListener("click", async () => {
        if (!pick) { out.className = "form-out err"; out.textContent = "Alege câte stele dai."; return; }
        send.disabled = true;
        const { res, data: r } = await authApi(`/api/directory/servers/${num}/review`, "PUT", { stars: pick, body: text.value.trim() || undefined });
        send.disabled = false;
        if (res.ok) { toast("Evaluare salvată."); load(); } else { out.className = "form-out err"; out.textContent = r.error || "Nu am putut salva evaluarea."; }
      });
      const rm = mine ? el("button", { type: "button", class: "linkbtn" }, "Șterge evaluarea mea") : null;
      rm?.addEventListener("click", async () => { const { res } = await authApi(`/api/directory/servers/${num}/review`, "DELETE"); if (res.ok) { toast("Evaluare ștearsă."); load(); } });
      parts.push(el("div", { class: "rv-form" }, starRow(pick, (n) => { pick = n; }), text, el("div", { class: "dact" }, send, rm), out));
    }
    if (!user.me) parts[1].addEventListener("click", () => goLogin(location.hash));
    const list = el("ul", { class: "rv-list" });
    for (const r of items) {
      const rep = el("button", { type: "button", class: "linkbtn" }, "Raportează");
      rep.addEventListener("click", async () => {
        if (!user.me) { goLogin(location.hash); return; }
        const { res, data: d } = await authApi(`/api/directory/reviews/${r.id}/report`, "POST", {});
        toast(res.ok ? (d.alreadyReported ? "Ai raportat deja recenzia." : "Mulțumim, recenzia va fi verificată.") : "Nu am putut trimite raportarea.");
      });
      list.append(el("li", {}, el("div", { class: "rv-h2" }, el("b", {}, r.author), el("span", { class: "rv-stars", "aria-label": `${r.stars} din 5` }, " " + stars(r.stars)), el("small", {}, ` ${ago(r.updatedAt)}`)), el("p", {}, r.body), r.mine ? null : rep));
    }
    parts.push(list);
    body.replaceChildren(...parts.filter(Boolean));
  }
  load();
  return box;
}
function reportBox(item) {
  if (item.src !== "dir") return null;
  const box = el("div", { class: "report" });
  const open = el("button", { type: "button", class: "linkbtn" }, user.me ? "Raportează serverul" : "Conectează-te ca să raportezi");
  const form = el("form", { class: "form", hidden: true, novalidate: true });
  const reasons = [["invalid_link", "Link invalid"], ["inactive", "Server inactiv"], ["inappropriate", "Conținut necorespunzător"], ["spam", "Spam"], ["scam", "Înșelătorie"], ["misleading", "Descriere înșelătoare"]];
  const select = el("select", { name: "reason", required: true }, el("option", { value: "" }, "Alege motivul"), ...reasons.map(([v, l]) => el("option", { value: v }, l)));
  const details = el("textarea", { name: "details", rows: "3", maxlength: "500", placeholder: "Ce nu e în regulă? (opțional)" });
  const trap = el("input", { name: "company", tabindex: "-1", autocomplete: "off" });
  const send = el("button", { type: "submit", class: "ghost" }, "Trimite raportarea");
  const out = el("p", { class: "form-out", role: "status" });
  form.append(el("label", {}, "Motiv", select), el("label", {}, "Detalii", details), el("label", { class: "hp", "aria-hidden": "true" }, "Companie", trap), send);
  open.addEventListener("click", () => { if (!user.me) { goLogin(location.hash); return; } form.hidden = !form.hidden; });
  form.addEventListener("submit", async (e) => {
    e.preventDefault(); out.className = "form-out"; out.textContent = "";
    if (!select.value) { out.className = "form-out err"; out.textContent = "Alege un motiv."; return; }
    send.disabled = true;
    try {
      const { res, data: body } = await authApi(`/api/directory/servers/${item.id.slice(1)}/reports`, "POST", { reason: select.value, details: details.value.trim(), company: trap.value });
      if (res.ok) { form.hidden = true; out.className = "form-out ok"; out.textContent = body.alreadyReported ? "Ai raportat deja serverul pentru motivul ăsta." : "Mulțumim. Echipa va analiza raportarea."; toast("Raportare trimisă."); }
      else { out.className = "form-out err"; out.textContent = body.error || "Nu am putut trimite raportarea."; }
    } catch { out.className = "form-out err"; out.textContent = "Nu s-a putut ajunge la server. Încearcă din nou."; }
    finally { send.disabled = false; }
  });
  box.append(open, form, out);
  return box;
}
function toast(text) {
  const t = el("div", { class: "toast", role: "status" }, text); document.body.append(t);
  setTimeout(() => t.remove(), 2600);
}
function favButton(item) {
  if (item.src !== "dir") return null;
  const num = Number(item.id.slice(1));
  const b = el("button", { type: "button", class: "ghost fav" });
  const paint = () => { const on = user.favorites.has(num); b.textContent = on ? "★ La favorite" : "☆ Adaugă la favorite"; b.setAttribute("aria-pressed", String(on)); };
  paint();
  b.addEventListener("click", async () => {
    if (!user.me) { goLogin(location.hash); return; }
    const on = !user.favorites.has(num); b.disabled = true;
    const { res } = await authApi(`/api/directory/servers/${num}/favorite`, on ? "PUT" : "DELETE");
    b.disabled = false;
    if (res.ok) { on ? user.favorites.add(num) : user.favorites.delete(num); paint(); toast(on ? "Adăugat la favorite." : "Scos de la favorite."); }
    else toast("Nu am putut salva. Încearcă din nou.");
  });
  return b;
}
function copyButton(item) {
  const href = item.inviteUrl && safeDiscord(item.inviteUrl); if (!href) return null;
  const b = el("button", { type: "button", class: "ghost" }, "Copiază invitația");
  b.addEventListener("click", async () => { try { await navigator.clipboard.writeText(href); toast("Invitația a fost copiată."); } catch { toast("Nu am putut copia. Selectează linkul manual."); } });
  return b;
}
function joinButton(item, cls = "join") {
  const href = item.inviteUrl && safeDiscord(item.inviteUrl);
  return href ? el("a", { class: cls, href, target: "_blank", rel: "noopener noreferrer" }, "Intră pe server") : el("a", { class: cls, "aria-disabled": "true" }, "Invitație indisponibilă");
}

const API = ((window.CRONICA && window.CRONICA.api) || "").replace(/\/+$/, "");
const TOKEN_KEY = "cronica_token";
const getToken = () => { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } };
const setToken = (value) => { try { value ? localStorage.setItem(TOKEN_KEY, value) : localStorage.removeItem(TOKEN_KEY); } catch { /* fără stocare: rămâi deconectat */ } };
const user = { me: null, favorites: new Set(), unread: 0 };
const authHeaders = () => { const t = getToken(); return t ? { authorization: `Bearer ${t}` } : {}; };
function loginUrl() { return `${API}/api/moderation/oauth/discord?cronica=1&returnTo=${encodeURIComponent(location.origin + location.pathname)}`; }
function goLogin(next) { try { sessionStorage.setItem("cronica_after", next || location.hash || "#/"); } catch { /* ok */ } location.href = loginUrl(); }
async function authApi(path, method = "GET", body) {
  const res = await fetch(API + path, { method, headers: { accept: "application/json", ...(body ? { "content-type": "application/json" } : {}), ...authHeaders() }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) { setToken(null); user.me = null; renderAccount(); }
  return { res, data };
}
function takeLoginResult() {
  const m = location.hash.match(/^#(auth|autherr)=(.+)$/); if (!m) return;
  if (m[1] === "auth") { setToken(m[2]); } else toast(m[2] === "cancelled" ? "Conectarea a fost anulată." : "Conectarea nu a mers. Încearcă din nou.");
  let after = "#/"; try { after = sessionStorage.getItem("cronica_after") || "#/"; sessionStorage.removeItem("cronica_after"); } catch { /* ok */ }
  history.replaceState(null, "", location.pathname + location.search + (/^#\/[a-z0-9-]*$/i.test(after) || after === "#/" ? after : "#/"));
}
async function loadMe() {
  if (!getToken()) { user.me = null; user.favorites = new Set(); return renderAccount(); }
  try {
    const { data } = await authApi("/api/directory/me");
    user.me = data.authenticated ? data.user : null; user.favorites = new Set(data.favorites || []);
    if (!data.authenticated) setToken(null);
    else { const n = await authApi("/api/directory/notifications"); user.unread = n.res.ok ? n.data.unread || 0 : 0; }
  } catch { /* rămâne cum era */ }
  renderAccount();
}
function renderAccount() {
  const box = $("account"); if (!box) return; box.replaceChildren();
  if (!user.me) { const b = el("button", { type: "button", class: "ghost sm login" }, "Conectează-te cu Discord"); b.addEventListener("click", () => goLogin()); box.append(b); return; }
  const av = user.me.avatarUrl && safeImage(user.me.avatarUrl);
  if (av) box.append(el("img", { class: "me-av", src: av, alt: "", width: "28", height: "28", referrerpolicy: "no-referrer" }));
  box.append(el("span", { class: "me-name" }, user.me.name), el("a", { href: "#/serverele-mele" }, "Serverele mele"), el("a", { href: "#/favorite" }, "Favorite"), el("a", { href: "#/notificari", class: "bell", "aria-label": user.unread ? `Notificări, ${user.unread} necitite` : "Notificări" }, "Notificări", ...(user.unread ? [el("span", { class: "badge" }, String(user.unread))] : [])));
  const out = el("button", { type: "button", class: "linkbtn" }, "Deconectare");
  out.addEventListener("click", () => { setToken(null); user.me = null; user.favorites = new Set(); renderAccount(); location.hash = "#/"; toast("Te-ai deconectat."); });
  box.append(out);
}
function loginPrompt(text, next) {
  const b = el("button", { type: "button", class: "join big" }, "Conectează-te cu Discord"); b.addEventListener("click", () => goLogin(next));
  return el("div", { class: "login-box" }, el("p", { class: "add-p" }, text), b);
}
async function api(path) {
  const res = await fetch(API + path, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(res.status === 404 ? "404" : "Lista nu este disponibilă momentan.");
  return res.json();
}

const normDir = (s) => ({ id: `d${s.id}`, src: "dir", server: { name: s.name, iconUrl: s.iconUrl, memberCount: s.memberCount, onlineCount: s.onlineCount }, excerpt: s.excerpt, description: s.description, postedAt: s.publishedAt, images: [], inviteUrl: s.inviteUrl, discordUrl: null, category: s.category, tags: s.tags || [], website: s.website, featured: !!s.featured || s.promo?.plan === "featured", promo: s.promo || null, verified: true, rating: s.rating || null });
const codeOf = (item) => (item.inviteUrl || "").toLowerCase().split("/").pop();
function merge(list, sort) {
  const seen = new Map();
  for (const item of list) { const k = codeOf(item) || item.id; if (!seen.has(k) || item.src === "dir") seen.set(k, item); }
  const out = [...seen.values()];
  out.sort(sort === "members" ? (a, b) => (b.server.memberCount ?? -1) - (a.server.memberCount ?? -1) : (a, b) => Date.parse(b.postedAt) - Date.parse(a.postedAt));
  return out;
}
async function loadCategories() {
  try { for (const c of (await api("/api/directory/categories")).categories) catNames[c.slug] = c.name; } catch { /* rămân cele ghicite */ }
}
async function load(append) {
  const token = ++state.token, status = $("status");
  status.className = ""; status.textContent = "Se încarcă…";
  const q = new URLSearchParams({ sort: state.sort, page: String(state.page) });
  if (state.search) q.set("q", state.search);
  try {
    const size = state.cat ? 48 : PAGE;
    q.set("pageSize", String(size));
    const dq = new URLSearchParams(q);
    const [promo, dir] = await Promise.all([api(`/api/promo/listings?${q}`).catch(() => null), api(`/api/directory/servers?${dq}`).catch(() => null)]);
    if (token !== state.token) return;
    if (!promo && !dir) throw new Error("Lista nu este disponibilă momentan.");
    const fresh = [...(promo?.items ?? []), ...(dir?.items ?? []).map(normDir)];
    state.total = (promo?.total ?? 0) + (dir?.total ?? 0);
    state.more = (promo?.items.length ?? 0) >= size || (dir?.items.length ?? 0) >= size;
    state.items = merge(append ? state.items.concat(fresh) : fresh, state.sort);
    render((promo?.enabled ?? false) || !!dir);
    if (state.cat && state.items.filter(inCat).length < 6 && state.more && state.autoLoads < 6) { state.autoLoads += 1; state.page += 1; load(true); }
  } catch (error) {
    if (token !== state.token) return;
    status.className = "err"; status.textContent = error.message || "Lista nu este disponibilă momentan."; $("more").hidden = true;
  }
}
function renderChips() {
  const box = $("chips"); box.replaceChildren();
  const present = new Set(state.items.map(catOf));
  const known = new Map(CATS.map(([id, label]) => [id, label]));
  for (const id of present) if (!known.has(id) && id !== "altele") known.set(id, catNames[id] || id);
  for (const [id, name] of Object.entries(catNames)) if (known.has(id)) known.set(id, name);
  const all = [["", "Toate"], ...[...known].filter(([id]) => present.has(id) || id === state.cat), ...(present.has("altele") ? [["altele", "Altele"]] : [])];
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
function miniRow(box, row, items, key) {
  row.replaceChildren();
  box.hidden = !items.length || !!state.search || !!state.cat || state.sort !== "recent";
  for (const item of items) row.append(el("li", {}, el("a", { class: "mini", href: `#/${item.id}` }, icon(item.server), el("span", {}, el("b", {}, item.server.name), el("small", {}, key(item))))));
}
function renderShelves() {
  miniRow($("rec"), $("rec-row"), state.items.filter((i) => i.featured).slice(0, 8), () => "recomandat");
  miniRow($("prm"), $("prm-row"), state.items.filter((i) => i.promo && !i.featured).slice(0, 8), () => "promovat");
  const top = state.items.filter((i) => i.server.memberCount != null).sort((a, b) => b.server.memberCount - a.server.memberCount).slice(0, 6);
  miniRow($("pop"), $("pop-row"), state.items.length > 6 ? top : [], (i) => members(i.server.memberCount));
}
function render(enabled) {
  const rows = $("rows"); rows.replaceChildren();
  renderChips(); renderFresh(); renderShelves();
  const shown = state.items.filter(inCat);
  $("status").textContent = ""; $("status").className = "";
  const shownTotal = state.more ? state.total : state.items.length;
  $("count").textContent = shownTotal ? `${nf.format(shownTotal)} ${shownTotal === 1 ? "server" : "servere"}` : "";
  if (!shown.length) {
    const msg = !enabled ? "Lista e oprită momentan. Revino curând." : state.cat || state.search ? "Niciun server nu se potrivește." : "Încă nu e niciun server aici. Primul apare imediat ce este postat.";
    rows.append(el("li", { class: "empty" }, msg));
  }
  for (const item of shown) {
    const cover = item.images.map(safeImage).find(Boolean);
    const top = tint(el("a", { class: "cover", href: `#/${item.id}`, tabindex: "-1", "aria-hidden": "true" }, cover ? el("img", { src: cover, alt: "", loading: "lazy", referrerpolicy: "no-referrer" }) : null), item.server.name);
    rows.append(el("li", { class: "card" }, top, icon(item.server),
      el("div", { class: "cbody" }, el("h2", {}, el("a", { href: `#/${item.id}` }, item.server.name), item.promo ? el("span", { class: "promo-pill" }, "Promovat") : null), metaLine(item), el("p", { class: "ex" }, item.excerpt), tagList(item)),
      el("div", { class: "cfoot" }, joinButton(item), el("a", { class: "ghost sm", href: `#/${item.id}` }, "Detalii"))));
  }
  $("more").hidden = !state.more || !!state.cat;
}

async function showDetail(id) {
  $("list-view").hidden = true; const view = $("detail-view"); view.hidden = false;
  view.replaceChildren(el("p", { class: "empty", role: "status" }, "Se încarcă…")); window.scrollTo(0, 0);
  const back = el("a", { class: "back", href: "#/" }, "← Toate serverele");
  try {
    const item = id.startsWith("d") ? normDir((await api(`/api/directory/servers/${id.slice(1)}`)).server) : (await api(`/api/promo/listings/${id}`)).listing;
    document.title = `${item.server.name} · Cronica Cenușii`;
    const gal = el("div", { class: "gal" });
    for (const url of item.images) { const src = safeImage(url); if (src) gal.append(el("img", { src, alt: "", loading: "lazy", referrerpolicy: "no-referrer" })); }
    const discord = safeDiscord(item.discordUrl);
    const bannerSrc = item.images.map(safeImage).find(Boolean);
    const banner = tint(el("div", { class: "cover big", "aria-hidden": "true" }, bannerSrc ? el("img", { src: bannerSrc, alt: "", referrerpolicy: "no-referrer" }) : null), item.server.name);
    view.replaceChildren(...[back, banner,
      el("div", { class: "dhead" }, icon(item.server), el("div", {}, el("h1", {}, item.server.name), metaLine(item))),
      el("div", { class: "dact" }, joinButton(item), favButton(item), copyButton(item), item.website && /^https:\/\//.test(item.website) ? el("a", { class: "ghost", href: item.website, target: "_blank", rel: "noopener noreferrer" }, "Site-ul serverului") : null, discord ? el("a", { class: "ghost", href: discord, target: "_blank", rel: "noopener noreferrer" }, "Vezi postarea pe Discord") : null),
      item.category ? el("p", { class: "dcat" }, catNames[item.category] || item.category) : null, tagList(item), el("p", { class: "desc" }, item.description ?? item.excerpt), reviewsBox(item), reportBox(item), gal.children.length ? gal : null].filter(Boolean));
  } catch (error) {
    view.replaceChildren(back, el("p", { class: "empty", role: "alert" }, error.message === "404" ? "Serverul ăsta nu mai e în listă." : "Pagina nu a putut fi încărcată. Încearcă din nou peste puțin timp."));
  }
}
const STATUS = { pending: "În așteptare", approved: "Aprobat", rejected: "Respins" };
async function showNotifications() {
  const view = $("page-view");
  $("list-view").hidden = true; $("detail-view").hidden = true; view.hidden = false; window.scrollTo(0, 0);
  document.title = "Notificări · Cronica Cenușii";
  const back = el("a", { class: "back", href: "#/" }, "← Toate serverele"), head = el("h1", { class: "add-h" }, "Notificări");
  if (!getToken()) { view.replaceChildren(back, head, loginPrompt("Conectează-te ca să-ți vezi notificările.", location.hash)); return; }
  view.replaceChildren(back, head, el("p", { class: "empty", role: "status" }, "Se încarcă…"));
  const { res, data } = await authApi("/api/directory/notifications");
  if (!res.ok) { view.replaceChildren(back, head, el("p", { class: "empty", role: "alert" }, "Notificările nu au putut fi încărcate.")); return; }
  const list = el("ul", { class: "rv-list" });
  for (const n of data.items) list.append(el("li", { class: n.read ? "" : "unread" }, el("b", {}, n.title), el("p", {}, n.text), el("small", { class: "empty" }, ago(n.createdAt)), n.serverId && n.kind !== "rejected" ? el("a", { href: `#/d${n.serverId}` }, " Vezi serverul") : null));
  view.replaceChildren(back, head, data.items.length ? list : el("p", { class: "empty" }, "Nicio notificare încă. Vei primi una când un server e aprobat sau respins sau când primești o evaluare."));
  if (data.unread) { await authApi("/api/directory/notifications/read", "POST", {}); user.unread = 0; renderAccount(); }
}
async function showAccountList(kind) {
  const view = $("page-view");
  $("list-view").hidden = true; $("detail-view").hidden = true; view.hidden = false; window.scrollTo(0, 0);
  const title = kind === "mine" ? "Serverele mele" : "Favorite";
  document.title = `${title} · Cronica Cenușii`;
  const back = el("a", { class: "back", href: "#/" }, "← Toate serverele"), head = el("h1", { class: "add-h" }, title);
  if (!getToken()) { view.replaceChildren(back, head, loginPrompt(kind === "mine" ? "Conectează-te ca să-ți vezi serverele trimise." : "Conectează-te ca să-ți vezi favoritele.", location.hash)); return; }
  view.replaceChildren(back, head, el("p", { class: "empty", role: "status" }, "Se încarcă…"));
  const { res, data } = await authApi(kind === "mine" ? "/api/directory/mine" : "/api/directory/favorites");
  if (res.status === 401) { view.replaceChildren(back, head, loginPrompt("Sesiunea a expirat. Conectează-te din nou.", location.hash)); return; }
  if (!res.ok) { view.replaceChildren(back, head, el("p", { class: "empty", role: "alert" }, "Lista nu a putut fi încărcată.")); return; }
  const list = el("ul", { class: "rows" });
  for (const raw of data.items) {
    const item = normDir(raw);
    const live = raw.status ? raw.status === "approved" : true;
    list.append(el("li", { class: "card" }, icon(item.server),
      el("div", { class: "cbody" }, el("h2", {}, live ? el("a", { href: `#/${item.id}` }, item.server.name) : item.server.name),
        raw.status ? el("p", { class: "ex" }, `${STATUS[raw.status] || raw.status}${raw.rejectReason ? `: ${raw.rejectReason}` : ""}`) : metaLine(item), tagList(item))));
  }
  view.replaceChildren(back, head, data.items.length ? list : el("p", { class: "empty" }, kind === "mine" ? "N-ai trimis niciun server încă." : "N-ai niciun favorit încă. Apasă „Adaugă la favorite” pe pagina unui server."));
}
function showPage(slug) {
  const page = (window.CRONICA_PAGES || {})[slug], view = $("page-view");
  $("list-view").hidden = true; $("detail-view").hidden = true; view.hidden = false; window.scrollTo(0, 0);
  const back = el("a", { class: "back", href: "#/" }, "← Toate serverele");
  if (!page) {
    document.title = "Pagina nu există · Cronica Cenușii";
    view.replaceChildren(back, el("h1", { class: "add-h" }, "Pagina asta s-a stins"), el("p", { class: "add-p" }, "Linkul e greșit sau pagina nu mai există."), el("a", { class: "join big", href: "#/" }, "Înapoi la servere"));
    return;
  }
  document.title = `${page.title} · Cronica Cenușii`;
  const body = el("div", { class: "prose" });
  for (const [kind, a, b] of page.blocks) {
    if (kind === "h") body.append(el("h2", {}, a));
    else if (kind === "ul") body.append(el("ul", {}, ...a.map((t) => el("li", {}, t))));
    else if (kind === "link") { const href = safeDiscord(a); if (href) body.append(el("a", { class: "join big", href, target: "_blank", rel: "noopener noreferrer" }, b)); }
    else body.append(el("p", {}, a));
  }
  view.replaceChildren(back, el("h1", { class: "add-h" }, page.title), body);
}
function route() {
  const m = location.hash.match(/^#\/(d?\d+)$/);
  $("regat-view").hidden = true; $("add-view").hidden = true; $("page-view").hidden = true;
  if (location.hash === "#/adauga") {
    $("list-view").hidden = true; $("detail-view").hidden = true; $("add-view").hidden = false;
    document.title = "Adaugă serverul tău · Cronica Cenușii"; window.scrollTo(0, 0); initForm(); return;
  }
  if (location.hash === "#/regat") {
    $("list-view").hidden = true; $("detail-view").hidden = true; $("regat-view").hidden = false;
    document.title = "Regatul Cenușii: serverul oficial · Cronica Cenușii";
    window.scrollTo(0, 0); loadRegatStats(); return;
  }
  if (m) return void showDetail(m[1]);
  if (location.hash === "#/notificari") return void showNotifications();
  if (location.hash === "#/serverele-mele" || location.hash === "#/favorite") return void showAccountList(location.hash === "#/favorite" ? "fav" : "mine");
  if (!["", "#", "#/", "#directory"].includes(location.hash)) return void showPage(location.hash.replace(/^#\//, ""));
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
takeLoginResult(); loadCategories().then(() => state.items.length && render(true)); loadMe().then(() => { if (location.hash === "#/adauga" || /^#\/d\d+$/.test(location.hash)) route(); }); route(); load(false);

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

// Formular de trimitere: serverul intră în așteptare până îl aprobă staff-ul

async function initForm() {
  const gate = $("add-gate"), form = $("add-form");
  gate.replaceChildren();
  if (!user.me) { form.hidden = true; gate.append(loginPrompt("Ca să trimiți un server, conectează-te cu Discord. Așa știm cine îl trimite și oprim spamul.", "#/adauga")); return; }
  if (!$("add-out").classList.contains("ok")) form.hidden = false;
  if (formReady) return; formReady = true;
  const select = $("f-category");
  try { for (const c of (await api("/api/directory/categories")).categories) select.append(el("option", { value: c.slug }, c.name)); }
  catch { select.append(el("option", { value: "" }, "Categoriile nu s-au încărcat")); }
  const out = $("add-out"), btn = $("f-send");
  form.addEventListener("submit", async (e) => {
    e.preventDefault(); out.className = "form-out"; out.textContent = ""; btn.disabled = true; btn.textContent = "Se trimite…";
    const val = (n) => form.elements[n].value.trim();
    try {
      const { res, data: body } = await authApi("/api/directory/submissions", "POST", ({ invite: val("invite"), category: val("category"), description: val("description"), website: val("website"), tags: val("tags").split(/[,\s]+/).filter(Boolean), company: val("company") }));
      if (res.status === 401) { initForm(); return; }
      if (res.ok && body.ok) { form.hidden = true; out.className = "form-out ok"; out.textContent = body.alreadyListed ? "Serverul e deja în listă." : `${body.name ? body.name + " a fost trimis" : "Serverul a fost trimis"}. Apare în listă după ce e aprobat.`; toast("Trimis spre aprobare."); return; }
      out.className = "form-out err"; out.textContent = body.error || body.message || "Nu am putut trimite serverul. Încearcă din nou.";
    } catch { out.className = "form-out err"; out.textContent = "Nu s-a putut ajunge la server. Verifică conexiunea și încearcă din nou."; }
    finally { btn.disabled = false; btn.textContent = "Trimite serverul"; }
  });
}
