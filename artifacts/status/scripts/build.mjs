/**
 * Build-ul panoului pentru Publish. Dacă `prebuilt/` e făcut exact din sursele
 * de acum, doar îl copiază (vite cere ~1 GB, iar mașina de Publish îl oprea la
 * jumătate). Altfel construiește normal, deci nu se poate publica ceva vechi.
 *   node scripts/build.mjs           → folosit la Publish
 *   node scripts/build.mjs --refresh → reface `prebuilt/` după ce schimbi sursele
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const at = (...parts) => path.join(root, ...parts);
const out = at("dist/public");
const prebuilt = at("prebuilt");
// Animațiile sunt regenerate la pornirea de dezvoltare și nu intră în cod.
const skipped = (file) => /\.test\.[jt]sx?$|[\\/]__tests__[\\/]|[\\/]activity-bars[\\/]|[\\/]node_modules[\\/]|[\\/]dist[\\/]|\.tsbuildinfo$/.test(file);

function filesOf(target) {
  if (!existsSync(target)) return [];
  if (statSync(target).isFile()) return [target];
  return readdirSync(target).sort().flatMap((name) => filesOf(path.join(target, name)));
}

function sourceHash() {
  const hash = createHash("sha256");
  const sources = ["src", "public", "index.html", "vite.config.ts", "package.json", "tsconfig.json", "../../lib/api-client-react/src"];
  for (const file of sources.flatMap((item) => filesOf(at(item))).filter((item) => !skipped(item))) {
    hash.update(path.relative(root, file).split(path.sep).join("/")).update("\0").update(readFileSync(file)).update("\0");
  }
  return hash.digest("hex");
}

function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, stdio: "inherit", env: process.env });
  if (result.status !== 0) {
    console.error(result.signal ? `${command} a fost oprit din afară (${result.signal}); de obicei e lipsă de memorie.` : `${command} s-a oprit cu codul ${result.status}.`);
    process.exit(result.status || 1);
  }
}

const refresh = process.argv.includes("--refresh");
const hash = sourceHash();
const stamp = at("prebuilt/source.sha256");
const fresh = existsSync(stamp) && readFileSync(stamp, "utf8").trim() === hash;

if (!refresh && fresh && process.env.BASE_PATH === "/") {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  cpSync(at("public"), out, { recursive: true });
  for (const name of ["index.html", "assets"]) cpSync(path.join(prebuilt, name), path.join(out, name), { recursive: true });
  console.log("Panoul era construit dinainte din aceleași surse; l-am copiat.");
} else {
  if (!refresh) {
    console.log("Panoul construit dinainte nu e la zi; îl construiesc acum.");
    run("python3", ["../api-server/src/bot/activity-bars/sync_previews.py"]);
  }
  run(process.execPath, [at("node_modules/vite/bin/vite.js"), "build", "--config", "vite.config.ts"]);
  if (refresh) {
    rmSync(prebuilt, { recursive: true, force: true });
    mkdirSync(prebuilt);
    cpSync(path.join(out, "index.html"), at("prebuilt/index.html"));
    // Ce vine din public/ se copiază oricum de acolo.
    cpSync(path.join(out, "assets"), at("prebuilt/assets"), { recursive: true, filter: (file) => statSync(file).isDirectory() || !existsSync(at("public/assets", path.relative(path.join(out, "assets"), file))) });
    writeFileSync(stamp, `${hash}\n`);
  }
}
