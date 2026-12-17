// Cronica Cenușii: site separat de promovare a serverelor Discord.
// Fără dependențe: servește fișierele din public/ și trece /api/promo/* spre botul care are datele.
// Pornire: API_ORIGIN=https://adresa-botului PORT=3000 node artifacts/cronica/server.mjs
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "public");
const port = Number(process.env.PORT ?? 3000);
const apiOrigin = (process.env.API_ORIGIN ?? "").replace(/\/+$/, "");
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".txt": "text/plain; charset=utf-8", ".xml": "application/xml", ".ico": "image/x-icon" };
const SECURITY = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "content-security-policy": "default-src 'self'; img-src 'self' https://cdn.discordapp.com https://media.discordapp.net data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'",
};

/** Doar listele publice, nimic altceva din bot. */
const PROXIED = /^\/api\/(promo\/listings(\/\d+)?|directory\/(categories|servers(\/\d+)?|me|mine|favorites)|discord\/stats)$/;

async function proxy(req, res, url) {
  if (!apiOrigin) { res.writeHead(503, { "content-type": "application/json" }); res.end('{"error":"API_ORIGIN lipsește"}'); return; }
  try {
    const upstream = await fetch(`${apiOrigin}${url.pathname}${url.search}`, { headers: { accept: "application/json", ...(req.headers.authorization ? { authorization: req.headers.authorization } : {}) }, signal: AbortSignal.timeout(8000) });
    const body = Buffer.from(await upstream.arrayBuffer());
    res.writeHead(upstream.status, { "content-type": "application/json", "cache-control": upstream.headers.get("cache-control") ?? "public, max-age=30", ...SECURITY });
    res.end(body);
  } catch {
    res.writeHead(502, { "content-type": "application/json" });
    res.end('{"error":"Lista nu este disponibilă momentan."}');
  }
}

http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405); res.end(); return; }
  if (url.pathname === "/config.js") { // în modul cu server, datele trec prin el
    res.writeHead(200, { "content-type": TYPES[".js"], "cache-control": "no-cache", ...SECURITY });
    res.end('window.CRONICA = { api: "" };'); return;
  }
  if (url.pathname.startsWith("/api/")) {
    if (PROXIED.test(url.pathname)) return proxy(req, res, url);
    res.writeHead(404); res.end(); return;
  }
  let file = path.normalize(path.join(root, url.pathname === "/" ? "index.html" : url.pathname));
  if (!file.startsWith(root + path.sep)) { res.writeHead(403); res.end(); return; }
  try {
    const data = await readFile(file);
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream", "cache-control": "public, max-age=300", ...SECURITY });
    res.end(req.method === "HEAD" ? undefined : data);
  } catch {
    // orice altă adresă duce la pagina principală (linkurile #/id se rezolvă în browser)
    const data = await readFile(path.join(root, "index.html"));
    res.writeHead(200, { "content-type": TYPES[".html"], "cache-control": "no-cache", ...SECURITY });
    res.end(req.method === "HEAD" ? undefined : data);
  }
}).listen(port, "0.0.0.0", () => console.log(`Cronica Cenușii pe portul ${port}${apiOrigin ? ` (date de la ${apiOrigin})` : " (fără API_ORIGIN)"}`));
